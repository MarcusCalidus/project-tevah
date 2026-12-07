import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';

/** A copy of a state with some fields replaced (not frozen: the core makes its own sealed copy). */
export function patchRt(state: RtState, changes: Partial<RtState>): RtState {
  return { ...state, ...changes };
}

/**
 * A new game whose larder holds enough for many seasons. Nobody farms before step 19, so a new game
 * eats its 60 food in six seasons and fails with `food_out`.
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
