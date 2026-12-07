import { ROLE_SKILL, ROLE_ZONE } from '../data/rt.ts';
import { setDesign, stageFinished } from '../design.ts';
import { MEMBERS, ROLES, SKILLS } from '../ids.ts';
import type { FocusRefusal, MemberId, OrderRefusal, RoleId, RoleRefusal, RoutineRefusal, SkillId } from '../ids.ts';
import { canFocus } from '../work.ts';
import { getMap } from '../mapgen.ts';
import { deepFreeze, owned } from '../world.ts';
import { layDown, stateOf, working } from './draft.ts';
import type { Working } from './draft.ts';
import { checkOrderIn, errandOf, orderOf } from './errands.ts';
import { centreOf } from './geometry.ts';
import type { Point } from './geometry.ts';
import { carryOut } from './members.ts';
import { headHome, nextStep } from './priority.ts';
import { setRest, setWorship, takeComfort, takeTalk } from './routine.ts';
import type { ActResult, RtAction, RtState } from './types.ts';
import { openAt } from './walk.ts';
import { factsOf, isFinished } from './stages.ts';
import { hexOfMember, isZonePoint, zoneKindOf, zoneLand } from './zones.ts';

/**
 * Carries out one action of the player at once, also while the game is paused (rules section 4).
 * Pure: never changes `state`, and never advances time. Returns the state with the action carried
 * out, or the reason it was refused and no state.
 *
 * - `set_design`: a design change by the rules of tier 1 section 8 (`setDesign`).
 * - `set_role`, `set_zone`: a member's standing role and its zone (rules section 4); either ends a
 *   direct order under way.
 * - `set_focus`: the skill in focus (rules section 7, tier 1 section 6), refused as `canFocus` refuses.
 * - `order`: a direct order (rules section 6), refused as `checkOrder` refuses; `null` ends one.
 * - `set_worship`, `set_rest`, `talk`, `comfort`: the standing routine (rules section 7).
 * After a change to the routine, to talking or comforting, everybody's next step is decided at once,
 * so that the view shows who sets off home while the game is paused; no time passes.
 */
export function act(input: RtState, action: RtAction): ActResult {
  const state = owned(input);
  switch (action.type) {
    case 'set_design': {
      const result = setDesign(state, action.section, action.values);
      if (!result.ok) return deepFreeze({ ok: false, reason: result.reason });
      // Rules section 10: a stage the change finished is told at the next tick, before its section is checked.
      const finished = factsOf(result.state.design).list.filter((st) => isFinished(result.state, st) && !isFinished(state, st));
      const untold = finished.filter((st) => !state.finishedUntold.includes(st));
      return deepFreeze({ ok: true, state: untold.length > 0 ? { ...result.state, finishedUntold: [...state.finishedUntold, ...untold] } : result.state });
    }
    case 'set_role':
      return deepFreeze(setRole(state, action.member, action.role, action.zone ?? null));
    case 'set_zone': {
      const member = state.members.find((m) => m.id === action.member);
      if (!member) return deepFreeze(refuse('invalid_value'));
      if (member.role === null) return deepFreeze(refuse('no_role'));
      return deepFreeze(setRole(state, action.member, member.role, action.zone));
    }
    case 'set_focus':
      return deepFreeze(setFocus(state, action.skill));
    case 'order':
      return deepFreeze(giveOrder(state, action.member, action.order));
    case 'set_worship':
      return deepFreeze(settled(state, setWorship(state, action.rotation)));
    case 'set_rest':
      return deepFreeze(settled(state, setRest(state, action.on)));
    case 'talk':
      return deepFreeze(settled(state, takeTalk(state)));
    case 'comfort':
      return deepFreeze(settled(state, takeComfort(state)));
  }
  // An action of a kind the core does not know is a programming error, never a refusal.
  throw new Error('unknown_action');
}

function refuse(reason: RoleRefusal | FocusRefusal | OrderRefusal | RoutineRefusal): ActResult {
  return { ok: false, reason };
}

/**
 * Each member's next step decided at once: at a place, carried out without walking; on a way, turned
 * home at the stretch's end where something calls them there. A member who has set off and not moved
 * yet (no millimetre along the stretch) still stands where they set off: so an evening arranged at
 * tick 0 after the roles were given finds all eight at home, as at the start.
 */
function settle(w: Working): void {
  for (const m of w.members) {
    if (m.where.kind === 'way' && m.where.mm === 0) {
      m.where = { kind: 'place', hex: m.where.from };
      m.route = [];
    }
    if (m.where.kind === 'place') carryOut(w, m, nextStep(w, m), false, new Set());
    else headHome(w, m);
  }
}

/** A routine action's result with everybody's next step settled. */
function settled(before: RtState, result: { readonly ok: true; readonly state: RtState } | { readonly ok: false; readonly reason: RoutineRefusal }): ActResult {
  if (!result.ok || result.state === before) return result;
  const w = working(deepFreeze(result.state));
  settle(w);
  return { ok: true, state: stateOf(w) };
}

/**
 * Rules section 6: a direct order for a member, refused as `checkOrder` refuses; or `null`, which ends
 * the order under way (the member takes the role up again from where they are). A new order replaces
 * the one under way. It waits or begins as `nextStep` finds; a member on a way finishes the stretch
 * first. Sets already paid for at the smith's stay with the member until they are home.
 */
function giveOrder(state: RtState, id: MemberId, given: unknown): ActResult {
  const index = MEMBERS.includes(id) ? state.members.findIndex((m) => m.id === id) : -1;
  if (index < 0) return refuse('invalid_value');
  if (given !== null) {
    const check = checkOrderIn(working(state), id, given);
    if (!check.ok) return refuse(check.reason);
  }
  const order = given === null ? null : orderOf(given);
  const w = working(state);
  const m = w.members[index];
  if (!m) return refuse('invalid_value');
  if (order === null && m.order === null) return { ok: true, state };
  m.order = order === null ? null : errandOf(order);
  if (m.where.kind === 'way') m.route = [];
  else carryOut(w, m, nextStep(w, m), false, new Set());
  return { ok: true, state: stateOf(w) };
}

/**
 * Tier 1 section 6: the skill in focus, or none. A skill that is learned, or whose earlier skill is
 * not, cannot be the focus (`canFocus`). Learning points stay with each skill when the focus changes.
 */
function setFocus(state: RtState, skill: SkillId | null): ActResult {
  if (skill !== null && !SKILLS.includes(skill)) return refuse('invalid_value');
  // canFocus refuses two things: a skill that is learned, and one whose earlier skill is not.
  if (skill !== null && !canFocus(state, skill)) return refuse(state.learned.includes(skill) ? 'already_learned' : 'earlier_skill_missing');
  return { ok: true, state: state.focus === skill ? state : { ...state, focus: skill } };
}

const sameZone = (a: Point | null, b: Point | null): boolean => (a === null || b === null ? a === b : a.x === b.x && a.y === b.y);

/**
 * Rules section 4: gives a member a role, with its zone, or none (`role: null`, home). Refused when
 * the role's skill is missing (the storekeeper also needs the compartments finished and checked, as
 * tier 1's `store` does), when a role that works in a zone has none (a farmer without one gets the
 * household's fields: a zone at home's centre), when a role that works at the building ground or at
 * home is given one, and when the zone takes in no land of the fitting kind that is explored and
 * neither in an `unsafe` region nor in a `threatened` one the member is not in. A threatened one is
 * refused until step 21 lets the interface ask first.
 */
function setRole(state: RtState, id: MemberId, role: RoleId | null, given: Point | null): ActResult {
  const index = MEMBERS.includes(id) ? state.members.findIndex((m) => m.id === id) : -1;
  if (index < 0) return refuse('invalid_value');
  if (role !== null && !ROLES.includes(role)) return refuse('invalid_value');
  if (given !== null && !isZonePoint(given)) return refuse('invalid_value');
  const w = working(state);
  const m = w.members[index];
  if (!m) return refuse('invalid_value');
  let zone: Point | null = given === null ? null : { x: given.x, y: given.y };
  if (role === null) {
    if (zone !== null) return refuse('zone_not_used');
  } else {
    const skill = ROLE_SKILL[role];
    if (skill !== null && !state.learned.includes(skill)) return refuse('skill_missing');
    if (role === 'storekeeper' && !(state.passed.includes('compartments') && stageFinished(state, 'compartments'))) return refuse('compartments_not_built');
    const rule = ROLE_ZONE[role];
    if (rule === 'none' && zone !== null) return refuse('zone_not_used');
    if (rule === 'needed' && zone === null) return refuse('zone_needed');
    if (rule === 'fields' && zone === null) zone = centreOf(getMap().home);
    const kind = zoneKindOf(role);
    if (zone !== null && kind !== null) {
      const land = zoneLand({ timber: state.timber, piles: state.piles, explored: state.explored, regions: state.regions }, kind, zone, openAt(w, hexOfMember(m)));
      if (land.shortfall) return refuse(land.shortfall);
    }
  }
  // Rules section 6: giving a role ends a direct order under way, also the role the member has.
  const errand = m.order !== null;
  if (m.role === role && sameZone(m.zone, zone) && !errand) return { ok: true, state };
  m.order = null;
  const sameTask = m.role === role;
  if (sameTask && m.load !== null) {
    // Rules section 6: a new zone for the same role is not another task. A member who carries keeps
    // the load, brings it in, and goes to the new zone after; a hauler's claim on a pile is dropped.
    m.zone = zone;
    m.job = { ...m.job, claim: null };
    if (m.where.kind === 'place') carryOut(w, m, nextStep(w, m), false, new Set());
    return { ok: true, state: stateOf(w) };
  }
  // Rules section 6: a load is never lost. Given another task, a member lays logs and raw tar on a
  // pile where they stand (on a way: at the end of the stretch they are nearer to); a farmer carries
  // the crop home first.
  if (!sameTask) layDown(w, m);
  m.role = role;
  m.zone = zone;
  m.job = { claim: null, walkTicks: 0, field: m.job.field };
  if (m.where.kind === 'way') {
    // They finish the stretch they are on and take the new role up from its end.
    m.route = [];
    m.doing = role === null ? 'walk_home' : 'walk_to_work';
    m.why = role === null ? 'no_role' : null;
  } else {
    // The next step is decided at once, so that the view shows it while the game is paused; no time passes.
    carryOut(w, m, nextStep(w, m), false, new Set());
  }
  return { ok: true, state: stateOf(w) };
}
