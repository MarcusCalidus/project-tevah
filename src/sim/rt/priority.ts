import { SEASON_TICKS } from '../data/rt.ts';
import type { WhyId } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import type { Working, WorkingMember } from './draft.ts';
import { errandStep } from './errands.ts';
import { decide, go, idle, stay } from './loops.ts';
import type { Step, StayDoing } from './loops.ts';
import { gatheringFor, homeReach, onErrand, ticksHome } from './routine.ts';
import { escape } from './escape.ts';
import { cutOff, planRecalled, targetOf, ticksTo } from './walk.ts';
import { hexOfMember } from './zones.ts';

/*
 * Rules section 5, "What comes first": the one place where a member's next step is chosen when two
 * things call them at once. In this order:
 *   1. the recall (step 21): hurry home and stay there;
 *   2. turning round at an `unsafe` border: done on the way, in `walkTick` (walk.ts), before anything
 *      here is asked;
 *   3. comforting one another (everybody);
 *   4. talking a disagreement through (the two couples);
 *   5. an errand that is under way (a direct order begun);
 *   6. coming home for the evening and the rest;
 *   7. the role (loops.ts), which ends in
 *   8. idling.
 * The lead's decisions of 2026-12-08 set two things before 3 to 5: while the family's evening or its
 * rest is under way, every member at home takes part in it, whatever else is waiting for them (a talk
 * or comfort waits until the stay is over, routine.ts); and an errand on its way that comforting or
 * talking breaks off goes back to waiting, to begin again when all of that is over (errands.ts).
 * A member at a place asks `nextStep`; a member on a way asks `headHome` on every tick, which turns
 * them home at the end of the stretch they are on when something above the role calls them there.
 * Step 21 adds the one rule for a member cut off from home (rules section 11): they wait where they
 * are, whatever calls them, and come home unasked when a way is open.
 */

/** Home: walk there with the reason; at home, the time together (`together`) or waiting for the others. */
function toHome(here: number, together: StayDoing | null, why: WhyId): Step {
  const home = getMap().home;
  if (here !== home) return go(home, 'walk_home', why);
  return together ? stay(together) : idle(why, true);
}

/** The role's step decided with a walk's deadline (`Working.backBy`): a hauler takes only a pile it can be home from by `due`. */
function decideBy(w: Working, m: WorkingMember, due: number): Step {
  w.backBy = due;
  try {
    return decide(w, m);
  } finally {
    w.backBy = null;
  }
}

/**
 * Whether the walk a step begins, and the walk home from its end, are done by the tick `due` (the
 * walk home at the loaded pace: what the member fetches comes along). True for a step that is no walk.
 */
function backBy(w: Working, m: WorkingMember, step: Step, due: number): boolean {
  if (step.kind !== 'go') return true;
  const home = getMap().home;
  const there = ticksTo(w, m, step.target, m.load !== null);
  if (there === null) return false;
  const back = ticksTo(w, { ...m, where: { kind: 'place', hex: step.target } }, home, true);
  return back !== null && w.base.tick + there + back <= due;
}

/**
 * Coming home (rules section 7): during the evening and the rest, at home; while the family is called,
 * a member sets off when the ticks left are no more than their walk home, and until then goes on with
 * the role, but begins no walk that could not be back by then (they go home instead); at home they
 * wait for the others (going on with work at home itself until the moment is due; since decision 203
 * no role's work is done at home: the storekeeper stores at the ark and waits at home with no load).
 * Before the family is called, as far ahead of the due moment as a walk out and back can reach, a
 * walk that could not be back by the due moment is not begun either: the member goes home. Null while
 * the routine does not concern this member.
 */
function comingHome(w: Working, m: WorkingMember, here: number): Step | null {
  const r = w.base.routine;
  const home = getMap().home;
  switch (r.stay) {
    case 'evening':
      return toHome(here, 'worship', 'called_home');
    case 'rest':
      return toHome(here, 'rest', 'called_home');
    case 'called':
    case 'gathered': {
      const t = w.base.tick;
      if (here === home) {
        if (t < r.callDue) {
          const step = decide(w, m);
          if (step.kind === 'work') return step;
        }
        return idle('called_home', true);
      }
      const ticks = ticksHome(w, m);
      // With no way home they are cut off: they wait where they are (`nextStep`), and the evening is put off.
      if (ticks === null || t + ticks >= r.callDue) return go(home, 'walk_home', 'called_home');
      const step = decideBy(w, m, r.callDue);
      return step.kind === 'go' && step.target !== home && !backBy(w, m, step, r.callDue) ? go(home, 'walk_home', 'called_home') : step;
    }
    case 'put_off':
      // Rules section 7: while a member has no way home the evening is put off, and nobody is held.
      return null;
    case 'none': {
      // As routine.ts calls a date: an evening arranged, rest days on, or an evening put off still waiting.
      if (r.rotation.length === 0 && !r.rest && r.evening === null) return null;
      const due = r.dueSeason * SEASON_TICKS;
      if (due - w.base.tick > 2 * homeReach(w, m)) return null;
      const step = decideBy(w, m, due);
      return step.kind === 'go' && step.target !== home && !backBy(w, m, step, due) ? toHome(here, null, 'called_home') : step;
    }
  }
}

/**
 * 1. The recall (step 21, rules sections 6 and 11): a recalled member hurries home and stays there,
 * idle, until the recall ends; at home they take part in the family's evening and its rest, and sit
 * with the others when a talk or a comfort that calls them has them together. Their way out may cross
 * threatened land in time (escape.ts, the lead's decision of 2026-12-08). Where none leads home, they
 * hurry to the nearest safe land they reach in time and wait there (cut off), or wait where they are
 * where there is none; they hurry home unasked when a way is open.
 */
function recallStep(w: Working, m: WorkingMember, here: number): Step {
  const home = getMap().home;
  if (here !== home) {
    const out = escape(w, m);
    if (!out || out.way.length < 2) return idle('cut_off');
    return go(out.way[out.way.length - 1] as number, 'hurry_home', 'recalled');
  }
  const r = w.base.routine;
  if (r.stay === 'evening' || r.stay === 'rest') return stay(r.stay === 'evening' ? 'worship' : 'rest');
  const gathering = gatheringFor(w.base, m.id);
  return gathering?.together ? stay(gathering.kind) : idle('recalled', true);
}

/** Rules section 5: the next step of a member who stands at a place, by what comes first. */
export function nextStep(w: Working, m: WorkingMember): Step {
  const here = hexOfMember(m);
  // 1. The recall comes first of all.
  if (m.recall) return recallStep(w, m, here);
  // The family's evening and its rest: everybody at home takes part (all eight are home then).
  const r = w.base.routine;
  if ((r.stay === 'evening' || r.stay === 'rest') && here === getMap().home) {
    if (m.order?.stage === 'waiting' && m.order.waits !== 'family_home') m.order = { ...m.order, waits: 'family_home' };
    return stay(r.stay === 'evening' ? 'worship' : 'rest');
  }
  // Rules section 11, "Cut off" (step 21): a member who cannot come home without crossing land that is
  // threatened or unsafe waits where they are, in safety. What comes first is decided as for anybody;
  // work at this place (a feller whose zone is here) or time at it (a warning) goes on, and anything
  // that would walk them away waits, with the load kept. They come home unasked when a way is open: the
  // step below is a walk home then. A coming home, a talk or a comfort that calls them is put off
  // meanwhile, and nobody is held for it (routine.ts).
  const off = cutOff(w, m);
  const step = below(w, m, here);
  return off && step.kind !== 'work' && step.kind !== 'stay' ? idle('cut_off') : step;
}

/** `nextStep` from comforting down: what calls a member who is not at the evening or the rest. */
function below(w: Working, m: WorkingMember, here: number): Step {
  // 3 and 4. Comforting, then talking, for the members they call (comfort: everybody; a talk: the
  // two couples). They end an errand's time there (the warning is cut short); an errand still on its
  // way goes back to waiting. A member a talk does not call goes on with an errand under way during
  // the talk; only new errands wait until it is over (errands.ts). That is intended.
  const gathering = gatheringFor(w.base, m.id);
  if (gathering) {
    const e = m.order;
    if (e && e.stage === 'there') m.order = { ...e, stage: 'returning', until: -1 };
    else if (e && e.stage === 'going') m.order = { ...e, stage: 'waiting', waits: 'family_home', target: -1 };
    return toHome(here, gathering.together ? gathering.kind : null, gathering.kind === 'comfort' ? 'comfort_called' : 'talk_called');
  }
  // 5. An errand under way; an order that waits lets the member go on below. No errand begins that
  // could not be back before the next date; one that overran it (its way grew longer) is finished
  // first, and the family waits at home for it (routine.ts).
  const errand = errandStep(w, m, here);
  if (errand) return errand;
  // 6. Coming home.
  const home = comingHome(w, m, here);
  if (home) return home;
  // 7 and 8. The role, down to idling.
  return decide(w, m);
}

/**
 * For a member on a way, on every tick (rules sections 5 and 7): when comforting or talking calls them,
 * or the family is called and the ticks left are no more than their walk home, and they are not
 * walking home already, they finish the stretch they are on and take the way home from its end. An
 * errand under way goes on. When the coming home they walk home for is put off, they take their
 * role up again at the end of the stretch.
 */
export function headHome(w: Working, m: WorkingMember): void {
  if (m.where.kind === 'place') return;
  // Step 21: a recalled member hurries home from the end of the stretch they are on (rules section 6).
  if (m.recall) {
    hurryHome(w, m);
    return;
  }
  // A coming home, a talk or a comfort put off holds nobody: a member walking home for it turns back to
  // work at the end of the stretch.
  const putOff = (m.why === 'called_home' && w.base.routine.stay === 'put_off') || ((m.why === 'talk_called' || m.why === 'comfort_called') && !gatheringFor(w.base, m.id));
  if (putOff && m.doing === 'walk_home' && m.route.length > 0) {
    m.route = [];
    return;
  }
  if (targetOf(m) === getMap().home) return;
  let why: WhyId;
  const gathering = gatheringFor(w.base, m.id);
  if (gathering) {
    why = gathering.kind === 'comfort' ? 'comfort_called' : 'talk_called';
  } else {
    if (onErrand(m)) return;
    const r = w.base.routine;
    if (r.stay === 'none' || r.stay === 'put_off') return;
    if (r.stay === 'called' || r.stay === 'gathered') {
      const ticks = ticksHome(w, m);
      if (ticks !== null && w.base.tick + ticks < r.callDue) return;
    }
    why = 'called_home';
  }
  m.route = [];
  m.doing = 'walk_home';
  m.why = why;
}

/**
 * Step 21 (rules section 6): a recalled member on a way hurries home: once, when the recall reaches
 * them, they take their way out (escape.ts: on along the stretch or turned round on it), which they
 * take anew at every stretch's end (walk.ts). Where there is none, they finish the stretch and decide
 * at its end.
 */
export function hurryHome(w: Working, m: WorkingMember): void {
  if (m.where.kind === 'place' || m.doing === 'hurry_home') return;
  m.doing = 'hurry_home';
  m.why = 'recalled';
  planRecalled(w, m);
}
