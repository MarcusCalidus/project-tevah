import { PRODUCED_MIN } from '../data/household.ts';
import { FELL_FACTOR, GATHER_FACTOR, HEW_FACTOR, TASK_GROUP } from '../data/work.ts';
import type { WhyId } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { changePile, pileAmount, stateOf, takeTimber, working } from './draft.ts';
import type { Working, WorkingMember } from './draft.ts';
import { loadSize, TASK_OF, withPractice, workPerTick } from './labour.ts';
import { claimedByOthers, decide, WORK_DOINGS } from './loops.ts';
import type { Step } from './loops.ts';
import type { RtJob, RtState } from './types.ts';
import { setOff, walkTick } from './walk.ts';
import { hexOfMember } from './zones.ts';

/*
 * Rules section 14, "One tick", step 2: each member in the fixed order of the household decides the
 * next step if the last is done, walks, and works; land near the member is explored as they walk
 * (walk.ts). The work of the tick is added after every member has decided and walked, so that a
 * team (rules section 9: the members doing the same task at the same place in this tick) is known
 * before anyone's work is added.
 */

const NO_JOB: RtJob = { claim: null, walkTicks: 0, field: -1 };

/** The members' part of one tick: the state with every member's step, walk and work done. */
export function membersTick(base: RtState): RtState {
  const w = working(base);
  const moved = new Set<WorkingMember>();
  for (const m of w.members) {
    if (m.where.kind === 'way') {
      moved.add(m);
      moveOn(w, m);
    } else {
      carryOut(w, m, decide(w, m), true, moved);
    }
  }
  workAll(w, moved);
  return stateOf(w);
}

/** Lays a member's load of logs or raw tar on a pile where they stand (rules section 6, "A load is never lost"). */
export function layDown(w: Working, m: WorkingMember): void {
  const load = m.load;
  if (!load || load.cargo === 'food') return;
  changePile(w, hexOfMember(m), load.cargo, load.amount);
  m.load = null;
}

/**
 * Carries out a step for a member who stands at a place. With `walk`, a member who sets off walks in
 * this tick; without it (an action of the player, or the end of a tick's walk) they only set off.
 * Members who walk are added to `moved`, so that they do no work in the same tick. A walk whose target
 * is where they stand arrives at once, and the member decides once more (`again`), so that what they
 * are doing is told right; no more than once, so that nothing is carried twice in one tick.
 */
export function carryOut(w: Working, m: WorkingMember, step: Step, walk: boolean, moved: Set<WorkingMember>, again = true): void {
  const map = getMap();
  const here = hexOfMember(m);
  m.why = step.why;
  // A walk for a load keeps the ticks walked for it so far; anything else ends the errand.
  const hauling = step.kind === 'go' && (step.doing === 'walk_to_pile' || step.doing === 'carry');
  m.job = { ...m.job, claim: null, walkTicks: hauling ? m.job.walkTicks : 0 };
  if (step.kind === 'work') {
    m.doing = step.doing;
    return;
  }
  const target = step.kind === 'go' ? step.target : step.home ? map.home : here;
  if (target === here && step.kind === 'idle') {
    m.doing = 'idle';
    return;
  }
  const result = setOff(w, m, target);
  if (result === 'none') {
    // No way leads there: a load is laid down where they stand, and they wait (rules sections 5 and 6).
    layDown(w, m);
    m.job = { ...m.job, walkTicks: 0 };
    m.doing = 'idle';
    m.why = 'no_way';
    return;
  }
  m.doing = step.kind === 'go' ? step.doing : 'walk_home';
  if (step.kind === 'go' && step.claim) m.job = { ...m.job, claim: step.claim };
  if (result === 'here') {
    arrive(w, m);
    if (again) carryOut(w, m, decide(w, m), walk, moved, false);
    return;
  }
  if (walk) {
    moved.add(m);
    moveOn(w, m);
  }
}

/** One tick of walking for a member on a way, and what happens when they arrive. */
function moveOn(w: Working, m: WorkingMember): void {
  const result = walkTick(w, m);
  if (m.doing === 'walk_to_pile' || m.doing === 'carry') m.job = { ...m.job, walkTicks: m.job.walkTicks + 1 };
  if (result === 'walking') return;
  if (result === 'stopped') {
    m.doing = 'idle';
    m.why = 'no_way';
  } else {
    arrive(w, m);
  }
  // At the end of a walk the member decides the next step at once and sets off, so that what they
  // are doing is told right; they walk on in the next tick.
  carryOut(w, m, decide(w, m), false, new Set());
}

/**
 * What happens when a walk reaches its target: a hauler picks up its load (rules section 5); a load
 * arrives at the site and joins its stock, and the ticks walked for it count as practice in `haul`
 * (rules section 9); the crop arrives home.
 *
 * The rules say that a hauler speaks for its load on setting out and does not say what is picked up.
 * The reading built here: on arrival, up to one load of what the pile holds and no other member has
 * spoken for, so that logs felled while the hauler walked come along, and another's claim is never
 * taken. What was spoken for is always there: only pick-ups take from a pile.
 */
function arrive(w: Working, m: WorkingMember): void {
  const map = getMap();
  if (m.where.kind !== 'place') return;
  const here = m.where.hex;
  const claim = m.job.claim;
  if (m.doing === 'walk_to_pile' && claim && claim.hex === here) {
    const free = pileAmount(w.piles, here, claim.cargo) - claimedByOthers(w, m, here, claim.cargo);
    const amount = Math.min(Math.max(claim.amount, loadSize(w.base, m.practice)), free);
    m.job = { ...m.job, claim: null };
    if (amount > PRODUCED_MIN) {
      changePile(w, here, claim.cargo, -amount);
      m.load = { cargo: claim.cargo, amount };
    } else {
      m.job = { ...m.job, walkTicks: 0 };
    }
    return;
  }
  const load = m.load;
  if (m.doing !== 'carry' || !load) return;
  if (load.cargo !== 'food' && here === map.ark) {
    if (load.cargo === 'logs') w.stock.logs += load.amount;
    else w.stock.rawTar += load.amount;
    m.practice = withPractice(m.practice, 'haul', m.job.walkTicks);
    m.load = null;
    m.job = { ...NO_JOB };
  } else if (load.cargo === 'food' && here === map.home) {
    // Rules section 8: the crop carried home goes into the larder. Round 2 of step 19 brings it here.
    w.stock.larder += load.amount;
    m.load = null;
    m.job = { ...NO_JOB };
  }
}

/** Why a member who meant to work produced nothing in this tick. */
const NOTHING: Readonly<Record<'fell' | 'hew' | 'gather_tar', WhyId>> = { fell: 'no_timber', hew: 'no_logs', gather_tar: 'no_way' };

/**
 * The work of the tick (rules section 9), in the household's order, for every member who stands at a
 * place of work and did not walk in this tick. A team is the members with the same task at the same
 * place: the same hex of a zone, or the building ground (the site's hex). Work that produced
 * something gives practice: 1 ÷ 300 of a point in the task's group.
 */
function workAll(w: Working, moved: ReadonlySet<WorkingMember>): void {
  const workers = w.members.filter((m) => !moved.has(m) && m.where.kind === 'place' && WORK_DOINGS.includes(m.doing));
  const teams = new Map<string, number>();
  const key = (m: WorkingMember) => `${m.doing}@${hexOfMember(m)}`;
  for (const m of workers) teams.set(key(m), (teams.get(key(m)) ?? 0) + 1);
  const factors = { learned: w.base.learned, tools: w.base.tools, unity: w.base.unity };
  for (const m of workers) {
    const task = TASK_OF[m.doing];
    if (!task) continue;
    const here = hexOfMember(m);
    const rate = workPerTick(factors, m.practice, task, teams.get(key(m)) ?? 1);
    let produced = 0;
    switch (m.doing) {
      case 'fell':
        produced = takeTimber(w, here, FELL_FACTOR * rate);
        if (produced > 0) changePile(w, here, 'logs', produced);
        break;
      case 'hew':
        produced = Math.min(HEW_FACTOR * rate, w.stock.logs);
        w.stock.logs -= produced;
        w.stock.beams += produced;
        break;
      case 'gather_tar':
        produced = GATHER_FACTOR * rate;
        changePile(w, here, 'raw_tar', produced);
        break;
      default:
        // Round 2 of step 19: join, boil_tar, coat, sow, tend, reap, store.
        break;
    }
    const group = TASK_GROUP[task];
    if (produced > PRODUCED_MIN && group) {
      m.practice = withPractice(m.practice, group, 1);
      // Round 2 of step 19 adds here: a learning point's share for the skill in focus when the task is
      // one of its practice tasks, and the wear of the set of tools the task uses (rules section 9).
    } else if (m.doing === 'fell' || m.doing === 'hew' || m.doing === 'gather_tar') {
      // Another member of the team used up the timber or the logs earlier in this tick.
      m.why = NOTHING[m.doing];
      m.doing = 'idle';
    }
  }
}
