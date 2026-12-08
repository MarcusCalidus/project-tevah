import { ROLE_SKILL, ROLE_ZONE } from '../data/rt.ts';
import { setDesign, stageFinished } from '../design.ts';
import { MEMBERS, REGIONS, ROLES, SKILLS } from '../ids.ts';
import type { FocusRefusal, MemberId, OrderRefusal, RecallRefusal, RegionId, RoleId, RoleRefusal, RoutineRefusal, SkillId } from '../ids.ts';
import { canFocus } from '../work.ts';
import { getMap } from '../mapgen.ts';
import { deepFreeze, owned } from '../world.ts';
import { alertsNow, inDangerFrom } from './danger.ts';
import { changeField, fieldAt, layDown, stateOf, working } from './draft.ts';
import type { Working, WorkingMember } from './draft.ts';
import { checkOrderIn, errandOf, orderOf, orderThreat } from './errands.ts';
import { centreOf } from './geometry.ts';
import type { Point } from './geometry.ts';
import { carryOut, decideAgain } from './members.ts';
import { headHome, hurryHome, nextStep } from './priority.ts';
import { setRest, setWorship, takeComfort, takeTalk } from './routine.ts';
import type { ActResult, RoleCheck, RtAction, RtState } from './types.ts';
import { consentOf, openFor, withoutYes } from './walk.ts';
import { factsOf, isFinished } from './stages.ts';
import { hexOfMember, isZonePoint, knownZoneLand, zoneKindOf } from './zones.ts';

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
 * - `recall` (step 21): members, or everybody in danger from a region with an open alert, put everything down and hurry home.
 * After a change to the routine, to talking or comforting, everybody's next step is decided at once,
 * so that the view shows who sets off home while the game is paused; no time passes.
 */
export function act(input: RtState, action: RtAction): ActResult {
  const result = actOn(input, action);
  if (!result.ok) return result;
  // Step 21: the alerts' lists follow the action at once (a member given the yes joins, danger.ts).
  const next = alertsNow(result.state);
  return next === result.state ? result : deepFreeze({ ok: true, state: next });
}

function actOn(input: RtState, action: RtAction): ActResult {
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
      return deepFreeze(setRole(state, action.member, action.role, action.zone ?? null, action.confirmed === true));
    case 'set_zone': {
      const member = state.members.find((m) => m.id === action.member);
      if (!member) return deepFreeze(refuse('invalid_value'));
      if (member.role === null) return deepFreeze(refuse('no_role'));
      return deepFreeze(setRole(state, action.member, member.role, action.zone, action.confirmed === true));
    }
    case 'set_focus':
      return deepFreeze(setFocus(state, action.skill));
    case 'order':
      return deepFreeze(giveOrder(state, action.member, action.order, action.confirmed === true));
    case 'set_worship':
      return deepFreeze(settled(state, setWorship(state, action.rotation)));
    case 'set_rest':
      return deepFreeze(settled(state, setRest(state, action.on)));
    case 'talk':
      return deepFreeze(settled(state, takeTalk(state)));
    case 'comfort':
      return deepFreeze(settled(state, takeComfort(state)));
    case 'recall':
      return deepFreeze(recall(state, action.members, action.region));
  }
  // An action of a kind the core does not know is a programming error, never a refusal.
  throw new Error('unknown_action');
}

function refuse(reason: RoleRefusal | FocusRefusal | OrderRefusal | RoutineRefusal | RecallRefusal): ActResult {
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
    if ((m.where.kind === 'way' || m.where.kind === 'line') && m.where.mm === 0) {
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
 * Step 21: an order whose place lies in a `threatened` region not opened for the member (the note
 * `region_threatened`) is taken only with the player's yes (`confirmed`), which opens that region for
 * the member while the order is under way and the region stays threatened. The yes is the order's
 * (its `consent`) and ends with it: done, taken back or replaced (the lead's decision of 2026-12-08).
 */
function giveOrder(state: RtState, id: MemberId, given: unknown, confirmed: boolean): ActResult {
  const index = MEMBERS.includes(id) ? state.members.findIndex((m) => m.id === id) : -1;
  if (index < 0) return refuse('invalid_value');
  if (given !== null) {
    const check = checkOrderIn(working(state), id, given);
    if (!check.ok) return refuse(check.reason);
    if (check.notes.includes('region_threatened') && !confirmed) return refuse('region_threatened');
  }
  const order = given === null ? null : orderOf(given);
  const w = working(state);
  const m = w.members[index];
  if (!m) return refuse('invalid_value');
  if (order === null && m.order === null) return { ok: true, state };
  // Step 21: an order ends a recall (rules section 6).
  if (order !== null) m.recall = null;
  // Step 21: the yes belongs to the order and ends with it (the lead's decision of 2026-12-08).
  const threat = order === null ? null : orderThreat(w, m, order);
  m.order = order === null ? null : errandOf(order, threat === null ? [] : [threat]);
  if (m.where.kind !== 'place') m.route = [];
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

const sameRegions = (a: readonly RegionId[], b: readonly RegionId[]): boolean => a.length === b.length && a.every((r, k) => r === b[k]);

/**
 * What a role and its zone come to for a member (rules section 4, step 21): refused, or the zone as it
 * is set (a farmer without one gets the household's fields: a zone at home's centre) and the
 * `threatened` regions not opened for the member in which all the zone's land lies, for which the
 * player's yes is asked (empty when the zone has land elsewhere, or none is threatened).
 */
export type RoleFinding = { readonly ok: false; readonly reason: RoleRefusal } | { readonly ok: true; readonly zone: Point | null; readonly threat: readonly RegionId[] };

function findRole(w: Working, m: WorkingMember, role: RoleId | null, given: Point | null): RoleFinding {
  const state = w.base;
  if (role !== null && !ROLES.includes(role)) return { ok: false, reason: 'invalid_value' };
  if (given !== null && !isZonePoint(given)) return { ok: false, reason: 'invalid_value' };
  let zone: Point | null = given === null ? null : { x: given.x, y: given.y };
  if (role === null) return zone === null ? { ok: true, zone, threat: [] } : { ok: false, reason: 'zone_not_used' };
  const skill = ROLE_SKILL[role];
  if (skill !== null && !state.learned.includes(skill)) return { ok: false, reason: 'skill_missing' };
  if (role === 'storekeeper' && !(state.passed.includes('compartments') && stageFinished(state, 'compartments'))) return { ok: false, reason: 'compartments_not_built' };
  const rule = ROLE_ZONE[role];
  if (rule === 'none' && zone !== null) return { ok: false, reason: 'zone_not_used' };
  if (rule === 'needed' && zone === null) return { ok: false, reason: 'zone_needed' };
  if (rule === 'fields' && zone === null) zone = centreOf(getMap().home);
  const kind = zoneKindOf(role);
  if (zone === null || kind === null) return { ok: true, zone, threat: [] };
  const land = { timber: state.timber, piles: state.piles, explored: state.explored, regions: state.regions };
  // Step 22c (rules section 17): the zone's land as the player can know it, from explored land alone,
  // so that the answer never tells what lies on land not explored (zones.ts `knownZoneLand`).
  // Without the member's yes and order: a new role or zone replaces both, so its land needs a yes of its own.
  const found = knownZoneLand(land, kind, zone, openFor(w, withoutYes(m)));
  if (found.shortfall === null) return { ok: true, zone, threat: [] };
  if (found.shortfall !== 'region_threatened') return { ok: false, reason: found.shortfall };
  // All that is left lies in threatened regions not opened for the member: those are what the yes is for.
  const threatened = state.regions.filter((r) => r.status === 'threatened').map((r) => r.id);
  const opened = knownZoneLand(land, kind, zone, threatened).land;
  const regions = getMap().hexes;
  const threat = threatened.filter((r) => opened.some((h) => regions[h]?.region === r)).sort();
  return { ok: true, zone, threat };
}

/**
 * Step 21 (rules section 4): whether a role and zone can be given to a member, and what the game says
 * before it is taken: the refusal of `set_role`, or the note `region_threatened` when the zone's land
 * lies only in a `threatened` region the member is not in (`act` takes it only with `confirmed`),
 * and the regions that yes would be given for (`consentFor`, step 22c). Pure, and cheap enough for
 * the interface to ask before it sends the role. For `set_zone`, ask with the member's role.
 */
export function checkRole(input: RtState, id: MemberId, role: RoleId | null, zone: Point | null): RoleCheck {
  const found = roleFinding(input, id, role, zone);
  if (!found.ok) return deepFreeze({ ok: false, reason: found.reason });
  // Step 22c: the regions the yes would be given for, in the regions' fixed order.
  const consentFor = REGIONS.filter((r) => found.threat.includes(r));
  return deepFreeze({ ok: true, notes: found.threat.length > 0 ? ['region_threatened'] : [], consentFor });
}

/**
 * Step 22c: what a role and zone come to for a member as `set_role` takes them (`findRole`): refused,
 * or the zone as it is set and the threatened regions the player's yes opens. `checkRole` and the
 * outlook of a role (outlook.ts) ask it. Pure.
 */
export function roleFinding(input: RtState, id: MemberId, role: RoleId | null, zone: Point | null): RoleFinding {
  const state = owned(input);
  const w = working(state);
  const m = MEMBERS.includes(id) ? w.members.find((x) => x.id === id) : undefined;
  if (!m) return { ok: false, reason: 'invalid_value' };
  return findRole(w, m, role, zone);
}

/**
 * Rules section 4: gives a member a role, with its zone, or none (`role: null`, home). Refused when
 * the role's skill is missing (the storekeeper also needs the compartments finished and checked, as
 * tier 1's `store` does), when a role that works in a zone has none (a farmer without one gets the
 * household's fields: a zone at home's centre), when a role that works at the building ground or at
 * home is given one, and when the zone takes in no land of the fitting kind that is explored and not
 * in an `unsafe` region. Step 21: a zone whose land lies only in a `threatened` region the member is
 * not in is taken only with the player's yes (`confirmed`); otherwise it is refused as
 * `region_threatened`, and the interface asks first (`checkRole`). The yes opens those regions for
 * the member (`consent`) while they stay threatened. A new role or zone replaces the yes the member
 * had: it covered the role or zone it was given for.
 */
function setRole(state: RtState, id: MemberId, role: RoleId | null, given: Point | null, confirmed: boolean): ActResult {
  const index = MEMBERS.includes(id) ? state.members.findIndex((m) => m.id === id) : -1;
  if (index < 0) return refuse('invalid_value');
  const w = working(state);
  const m = w.members[index];
  if (!m) return refuse('invalid_value');
  const found = findRole(w, m, role, given);
  if (!found.ok) return refuse(found.reason);
  if (found.threat.length > 0 && !confirmed) return refuse('region_threatened');
  const zone = found.zone;
  // Rules section 6: giving a role ends a direct order under way, also the role the member has.
  const errand = m.order !== null;
  if (m.role === role && sameZone(m.zone, zone) && !errand && sameRegions(m.consent, found.threat) && m.recall === null) return { ok: true, state };
  m.consent = [...found.threat];
  m.order = null;
  // Step 21: a role or a zone given ends a recall at once (rules section 6).
  m.recall = null;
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
  // The next step is decided at once, so that the view shows it while the game is paused; no time
  // passes. A member on a way walks towards the new work from the next tick (step 21: on along the
  // stretch, or back along it where that is shorter).
  decideAgain(w, m, false, new Set());
  return { ok: true, state: stateOf(w) };
}

/**
 * Step 21, rules sections 6 and 11: the threatened or unsafe regions a member is recalled from: the
 * regions of the open alerts that concern them, the regions they may enter by the player's yes, and
 * the region they are in when it is not safe. Empty when none: then only a role or an order ends it.
 */
function recalledFrom(state: RtState, m: RtState['members'][number]): RegionId[] {
  const region = getMap().hexes[hexOfMember(m)]?.region;
  const status = state.regions.find((r) => r.id === region)?.status;
  const out = new Set<RegionId>(state.alerts.filter((a) => a.members.includes(m.id)).map((a) => a.region));
  for (const r of consentOf(m)) out.add(r);
  if (region !== undefined && status !== undefined && status !== 'safe') out.add(region);
  return [...out].sort();
}

/**
 * Step 21, rules sections 6 and 11: the recall. Either the members named (`members`, each once), or
 * everybody in danger from `region` while it has an open alert (`inDangerFrom`, the lead's decisions
 * of 2026-12-08: the alert's list, who would be in danger if nothing were done, also a member sent in
 * with the yes after it came).
 * Each recalled member puts everything down: logs and raw tar on a pile where they stand (on a way:
 * at the end of the stretch they are nearer to), the crop back at the field it came from; ends an
 * errand under way (sets paid for at the smith's stay with them until they are home) and every yes
 * for a threatened region; and hurries home, where they stay. On a way they finish the stretch they
 * are on first. A member who has no way home waits where they are (cut off) and hurries home
 * unasked when a way is open. The recall ends when every region it was from is `safe` again
 * (season.ts), or at once when the player gives a role, a zone or an order. Refused: a member or
 * region that does not exist (`invalid_value`), a region with no open alert or with nobody in
 * danger from it (`no_alert`), and when everybody named is at home already with no yes for a
 * threatened region (`at_home`): recalling them would change nothing. Members of the list that are
 * so are left as they are.
 */
function recall(state: RtState, members: unknown, region: unknown): ActResult {
  let ids: MemberId[];
  let fromRegion: RegionId | null = null;
  if ((members === undefined) === (region === undefined)) return refuse('invalid_value');
  if (members !== undefined) {
    if (!Array.isArray(members) || members.length === 0) return refuse('invalid_value');
    if (!members.every((x): x is MemberId => typeof x === 'string' && (MEMBERS as readonly string[]).includes(x))) return refuse('invalid_value');
    if (new Set(members).size !== members.length) return refuse('invalid_value');
    ids = [...members];
  } else {
    const known = state.regions.find((r) => r.id === region);
    if (!known) return refuse('invalid_value');
    // The lead's decision of 2026-12-08: everybody in danger from the region, also a member sent in
    // with the player's yes after the alert came (danger.ts).
    if (!state.alerts.some((a) => a.region === known.id)) return refuse('no_alert');
    ids = inDangerFrom(state, known.id);
    if (ids.length === 0) return refuse('no_alert');
    fromRegion = known.id;
  }
  const home = getMap().home;
  const w = working(state);
  let any = false;
  for (const m of w.members) {
    if (!ids.includes(m.id)) continue;
    const atHome = m.where.kind === 'place' && m.where.hex === home;
    if (atHome && m.consent.length === 0 && m.order === null) continue;
    any = true;
    const from = new Set(recalledFrom(state, m));
    if (fromRegion !== null) from.add(fromRegion);
    for (const r of m.recall?.from ?? []) from.add(r);
    m.recall = { from: [...from].sort() };
    m.consent = [];
    m.order = null;
    // Rules section 6: a load is never lost.
    const load = m.load;
    if (load?.cargo === 'food') {
      const field = fieldAt(w, m.job.field);
      if (field) {
        changeField(w, field.hex, { bundled: field.bundled + load.amount });
        m.load = null;
      }
    } else {
      layDown(w, m);
    }
    m.job = { claim: null, walkTicks: 0, field: m.load ? m.job.field : -1 };
    if (m.where.kind !== 'place') hurryHome(w, m);
    else carryOut(w, m, nextStep(w, m), false, new Set());
  }
  if (!any) return refuse('at_home');
  return { ok: true, state: stateOf(w) };
}
