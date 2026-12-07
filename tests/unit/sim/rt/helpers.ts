import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import type { MemberId, RegionId, RegionStatus } from '../../../../src/sim/ids.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtAction, RtMember, RtState, RtWhere } from '../../../../src/sim/rt/types.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';

/** A copy of a state with some fields replaced (not frozen: the core makes its own sealed copy). */
export function patchRt(state: RtState, changes: Partial<RtState>): RtState {
  return { ...state, ...changes };
}

/**
 * A new game whose larder holds enough for many seasons. Nobody farms before round 2 of step 19, so a
 * new game eats its 60 food in six seasons and fails with `food_out`.
 */
export function fedGame(seed: number, larder = 200): RtState {
  const state = newRtGame(seed);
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
