import { REGION_DEFS } from '../../../../src/sim/data/map.ts';
import { COMING_HOME_SEASONS, SEASON_TICKS, THREAT_WINDOW_SEASONS } from '../../../../src/sim/data/rt.ts';
import { NAMED_UNSAFE_MAX_SEASONS } from '../../../../src/sim/data/violence.ts';
import { TOOL_SETS } from '../../../../src/sim/ids.ts';
import type { MemberId, RegionId, RegionStatus } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { checkOrder, setsAway } from '../../../../src/sim/rt/errands.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtAction, RtEvent, RtMember, RtState, RtWhere, RtWorship } from '../../../../src/sim/rt/types.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { toolWordOf } from '../../../../src/sim/work.ts';

/**
 * The time a test that plays a campaign of many years may take (vitest's default is 60 seconds). Since
 * decision 192 a season is 600 ticks, so these plays take about twice as long as when they were written:
 * 15 to 35 seconds each when run alone, and past 60 seconds when the machine is loaded by other work
 * (two of fareast-*.test.ts timed out so on 2026-12-08). Every seed, year and case stays.
 */
export const LONG_PLAY_MS = 180_000;

/** A copy of a state with some fields replaced (not frozen: the core makes its own sealed copy). */
export function patchRt(state: RtState, changes: Partial<RtState>): RtState {
  return { ...state, ...changes };
}

/**
 * The standing routine set aside (step 20), for the tests of what lies below it in a member's order of
 * what comes first (the roles' loops, walking, work): nothing is arranged, nobody is called, no coming
 * home falls due in any test's run, rest days are on (rest is counted by its switch) and the evening
 * counts as kept (+1 a season, since no format differs), so that unity stays `close`. The routine has
 * tests of its own (routine.test.ts).
 */
export function withoutRoutine(state: RtState): RtState {
  return patchRt(state, {
    routine: { ...state.routine, rotation: [], rest: true, stay: 'none', callDue: -1, ends: -1, evening: null, withRest: false, dueSeason: 1_000_000, worshipKept: true },
  });
}

/**
 * A new game whose larder holds enough for many seasons, with the standing routine set aside
 * (`withoutRoutine`). Without farmers a new game eats its 60 food in six seasons and fails with
 * `food_out`.
 */
export function fedGame(seed: number, larder = 200): RtState {
  const state = withoutRoutine(newRtGame(seed));
  return patchRt(state, { stock: { ...state.stock, larder } });
}

/** Runs `count` ticks; throws on a failure. */
export function run(state: RtState, count: number): RtState {
  let s = state;
  for (let i = 0; i < count; i++) {
    const result = tick(s);
    if (!result.ok) throw new Error(`failed at tick ${s.tick}: ${JSON.stringify(result.failure)}`);
    s = result.state;
  }
  return s;
}

/** The last tick of a season, from which the next tick ends it. */
export function lastTickOf(season: number): number {
  return season * SEASON_TICKS + SEASON_TICKS - 1;
}

/** FNV-1a (32 bits) of a text, as eight hexadecimal digits. */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** A state with some members' fields replaced. */
export function withMembers(state: RtState, changes: Partial<Record<MemberId, Partial<RtMember>>>): RtState {
  return patchRt(state, { members: state.members.map((m) => ({ ...m, ...(changes[m.id] ?? {}) })) });
}

/** A member's state. */
export function member(state: RtState, id: MemberId): RtMember {
  const m = state.members.find((x) => x.id === id);
  if (!m) throw new Error(`no member ${id}`);
  return m;
}

/** A place on the map, as `where`. */
export const at = (hex: number): RtWhere => ({ kind: 'place', hex });

/** Every hex explored. */
export function allExplored(state: RtState): RtState {
  return patchRt(state, { explored: state.explored.map(() => 1) });
}

/**
 * A test's state with its far dates brought as near as play has them, so that a save of it loads
 * (validate.ts refuses a state that cannot come about in play, since the review of step 21): the
 * coming home of `withoutRoutine` two cycles of the calendar ahead, a threatened region's window
 * whole, an unsafe region's time the longest.
 */
export function asInPlay(state: RtState): RtState {
  const season = Math.floor(state.tick / SEASON_TICKS);
  const longest = (status: RegionStatus): number => (status === 'threatened' ? THREAT_WINDOW_SEASONS : NAMED_UNSAFE_MAX_SEASONS);
  return patchRt(state, {
    routine: { ...state.routine, dueSeason: Math.min(state.routine.dueSeason, season + 2 * COMING_HOME_SEASONS) },
    regions: state.regions.map((r) => (r.status === 'safe' ? r : { ...r, changeAt: Math.min(r.changeAt, season - 1 + longest(r.status)) })),
  });
}

/** Regions set to the given states (the others as they are). */
export function withRegions(state: RtState, set: Partial<Record<RegionId, RegionStatus>>): RtState {
  return patchRt(state, { regions: state.regions.map((r) => (set[r.id] ? { ...r, status: set[r.id] as RegionStatus, changeAt: 1000 } : r)) });
}

/** Carries out actions in turn; throws on a refusal. */
export function acting(state: RtState, ...actions: RtAction[]): RtState {
  let s = state;
  for (const a of actions) {
    const result = act(s, a);
    if (!result.ok) throw new Error(`${a.type} refused: ${result.reason}`);
    s = result.state;
  }
  return s;
}

/** Ticks until `until` holds for the state (checked before each tick), at most `limit` ticks; throws if it never does. */
export function runUntil(state: RtState, until: (s: RtState) => boolean, limit = 20000): RtState {
  let s = state;
  for (let i = 0; i <= limit; i++) {
    if (until(s)) return s;
    const result = tick(s);
    if (!result.ok) throw new Error(`failed at tick ${s.tick}: ${JSON.stringify(result.failure)}`);
    s = result.state;
  }
  throw new Error(`not reached in ${limit} ticks`);
}

/** The hex the member is in. */
export function hexOf(state: RtState, id: MemberId): number {
  return hexOfMember(member(state, id));
}

/** Whether a member stands at home. */
export function isHome(state: RtState, id: MemberId): boolean {
  const w = member(state, id).where;
  return w.kind === 'place' && w.hex === getMap().home;
}

/** Whether all eight stand at home. */
export function allHome(state: RtState): boolean {
  return state.members.every((m) => isHome(state, m.id));
}

/**
 * Every region that is not protected already `unsafe` until season 1000: no region becomes threatened
 * or unsafe in a test's run, so that unity changes only by what the test is about (the named events
 * still come, on a region already unsafe; a test may open a region again).
 */
export function stillRegions(state: RtState, open: readonly RegionId[] = []): RtState {
  return patchRt(state, { regions: state.regions.map((r) => (REGION_DEFS[r.id].protected || open.includes(r.id) ? r : { ...r, status: 'unsafe', changeAt: 1000, named: false })) });
}

/** One step of the rotation. */
export const ACCOUNT: RtWorship = { format: 'account', topic: null };
export const RETELL: RtWorship = { format: 'retell', topic: null };
export const PRAYER: RtWorship = { format: 'prayer', topic: null };
export const PREPARE_RIDICULE: RtWorship = { format: 'prepare', topic: 'ridicule' };
export const PREPARE_VIOLENCE: RtWorship = { format: 'prepare', topic: 'violence' };

/** Plays from `start` until tick `until`, carrying out the actions given for a tick before it; every event with its tick, and `each` after every tick. */
export function play(
  start: RtState,
  until: number,
  actions: Readonly<Record<number, readonly RtAction[]>> = {},
  each?: (before: RtState, after: RtState, events: readonly RtEvent[]) => void,
): { state: RtState; events: { tick: number; event: RtEvent }[] } {
  let s = start;
  const events: { tick: number; event: RtEvent }[] = [];
  while (s.tick < until) {
    for (const action of actions[s.tick] ?? []) {
      const done = act(s, action);
      if (!done.ok) throw new Error(`${action.type} at ${s.tick}: ${done.reason}`);
      s = done.state;
    }
    const result = tick(s);
    if (!result.ok) throw new Error(`failed at tick ${s.tick}: ${JSON.stringify(result.failure)}`);
    for (const event of result.events) events.push({ tick: s.tick, event });
    each?.(s, result.state, result.events);
    s = result.state;
  }
  return { state: s, events };
}

/**
 * A careful player's visit to the smith: a set of tools that is `worn` or `blunt` and not on its way is
 * taken by a hauler without an order to the first smith (by hex) the order may be given to without
 * the player's yes for a threatened region (step 21); null when none is due or none can go.
 */
export function toSmith(s: RtState): RtAction | null {
  const sets = TOOL_SETS.filter((set) => toolWordOf(s.tools[set]) !== 'sharp' && !s.members.some((m) => setsAway(m).includes(set)));
  if (sets.length === 0) return null;
  for (const m of s.members.filter((x) => x.role === 'hauler' && x.order === null)) {
    for (const settlement of getMap().smiths) {
      const order = { kind: 'visit_smith', settlement, sets } as const;
      const check = checkOrder(s, m.id, order);
      if (check.ok && !check.notes.includes('region_threatened')) return { type: 'order', member: m.id, order };
    }
  }
  return null;
}

/**
 * Step 21: a careful player's answer to the alerts (rules section 11). Every open alert that concerns
 * a member who is not recalled is answered at once with a recall of everybody it concerns (one tap on
 * the notice); and at a season's start (`regive`), a recalled member who is home gets the role and
 * zone they had again where that needs no yes (their work then lies outside the threatened land, or
 * they wait at home), so that the household works on. Refusals are passed over.
 */
export function careful(state: RtState, regive = state.tick % SEASON_TICKS === 0): RtState {
  let s = state;
  for (const a of s.alerts) {
    if (!a.members.some((id) => member(s, id).recall === null)) continue;
    const done = act(s, { type: 'recall', region: a.region });
    if (done.ok) s = done.state;
  }
  if (!regive) return s;
  for (const m of s.members) {
    if (m.recall === null || m.role === null || !isHome(s, m.id)) continue;
    const done = act(s, { type: 'set_role', member: m.id, role: m.role, zone: m.zone });
    if (done.ok) s = done.state;
  }
  return s;
}

/** `play` with the alerts answered before every tick as a careful player does (`careful`). */
export function playCareful(
  start: RtState,
  until: number,
  each?: (before: RtState, after: RtState, events: readonly RtEvent[]) => void,
): { state: RtState; events: { tick: number; event: RtEvent }[] } {
  let s = start;
  const events: { tick: number; event: RtEvent }[] = [];
  while (s.tick < until) {
    s = careful(s);
    const result = tick(s);
    if (!result.ok) throw new Error(`failed at tick ${s.tick}: ${JSON.stringify(result.failure)}`);
    for (const event of result.events) events.push({ tick: s.tick, event });
    each?.(s, result.state, result.events);
    s = result.state;
  }
  return { state: s, events };
}
