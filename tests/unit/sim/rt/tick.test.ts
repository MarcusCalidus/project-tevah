import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { map } from '../helpers.ts';
import { fedGame, fnv1a, lastTickOf, patchRt, run } from './helpers.ts';

/** True if a value is plain JSON data: no undefined, functions, classes, Map, Set, Date, NaN or Infinity. */
function isPlainJson(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((v, i) => i in value && isPlainJson(v));
  if (typeof value === 'object') {
    if (Object.getPrototypeOf(value) !== Object.prototype) return false;
    return Object.values(value as object).every(isPlainJson);
  }
  return false;
}

function isDeepFrozen(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return true;
  return Object.isFrozen(value) && Object.values(value as object).every(isDeepFrozen);
}

describe('a new campaign in real time', () => {
  it('starts at tick 0 with the values of newGame, everybody at home, the commission told', () => {
    const rt = newRtGame(5);
    const g = newGame(5);
    expect(rt.tick).toBe(0);
    expect(rt.members.map((m) => m.place)).toEqual(g.members.map(() => map.home));
    expect(rt.members.map((m) => m.id)).toEqual(g.members.map((m) => m.id));
    for (const key of ['seed', 'complete', 'smithOfferTold', 'recentBuilt', 'stock', 'tools', 'piles', 'timber', 'fields', 'explored', 'violence', 'namedEvents', 'unity', 'disagreement', 'skillPoints', 'learned', 'design', 'passed', 'built', 'lastEvents'] as const) {
      expect(rt[key], key).toEqual(g[key]);
    }
    expect(rt.regions).toEqual(g.regions.map((r) => ({ id: r.id, status: r.status, changeAt: -1, named: r.named })));
    expect(rt.lamechDeathSeason).toBe(g.lamechDeathTurn);
    expect(rt.lastWarnSeason).toBe(g.lastWarnTurn);
    expect(rt.lastEvents).toEqual([{ id: 'commission', params: {} }]);
    expect(isPlainJson(rt)).toBe(true);
    expect(isDeepFrozen(rt)).toBe(true);
  });
});

describe('rules section 14: one tick', () => {
  it('ends exactly one season in 300 ticks from a new game', () => {
    const start = newRtGame(3);
    const before = run(start, SEASON_TICKS - 1);
    expect(before.tick).toBe(299);
    expect(before.stock.larder).toBe(60);
    expect(before.violence).toBe(10);
    const result = tick(before);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.tick).toBe(300);
    // The household ate 8 and the larder lost a tenth: (60 − 8) × 0.9.
    expect(result.state.stock.larder).toBeCloseTo(46.8, 10);
    expect(result.state.violence).toBe(10.35);
    expect(result.state.lastEvents).toBe(result.events);
    const after = run(result.state, SEASON_TICKS - 1);
    expect(after.stock.larder).toBe(result.state.stock.larder);
    expect(after.violence).toBe(10.35);
  });

  it('tells nothing on a tick inside a season, and clears the events of the tick before', () => {
    const result = tick(newRtGame(1));
    expect(result.ok && result.events).toEqual([]);
    expect(result.ok && result.state.lastEvents).toEqual([]);
  });

  it('never changes its input, and freezes its result', () => {
    const input: RtState = JSON.parse(JSON.stringify(patchRt(newRtGame(2), { tick: lastTickOf(0) }))) as RtState;
    const before = JSON.stringify(input);
    const result = tick(input);
    expect(JSON.stringify(input)).toBe(before);
    expect(Object.isFrozen(input)).toBe(false);
    expect(Object.isFrozen(input.stock)).toBe(false);
    expect(result.ok).toBe(true);
    expect(isDeepFrozen(result)).toBe(true);
  });

  it('returns a failure and no state when the season’s end fails', () => {
    const base = newRtGame(1);
    const input = patchRt(base, { stock: { ...base.stock, larder: 7 }, tick: lastTickOf(2) });
    const result = tick(input);
    expect(result).toEqual({ ok: false, failure: { id: 'food_out', params: { needed: 8, available: 7 } } });
    // Without farming (step 19) a new game eats its larder in six seasons.
    expect(() => run(newRtGame(1), 6 * SEASON_TICKS)).toThrow(/food_out/);
  });

  it('refuses to advance a complete campaign', () => {
    expect(() => tick(patchRt(newRtGame(1), { complete: true }))).toThrow('campaign_complete');
  });
});

describe('rules section 16: the same seed and the same actions give the same game, on every machine', () => {
  const after = (seed: number) => run(fedGame(seed), 8 * SEASON_TICKS);

  it('keeps a state of 2,400 ticks plain data that survives a JSON round trip', () => {
    const state = after(7);
    expect(state.tick).toBe(2400);
    expect(isPlainJson(state)).toBe(true);
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    // A state read back from text goes on exactly as the one it was written from.
    const parsed = JSON.parse(JSON.stringify(state)) as RtState;
    expect(JSON.stringify(run(parsed, 600))).toBe(JSON.stringify(run(state, 600)));
  });

  it('gives the same text for the same seed twice, and another for another seed', () => {
    const a = JSON.stringify(after(7));
    expect(JSON.stringify(after(7))).toBe(a);
    const b = after(8);
    // The two differ in more than the seed: in the regions and in unity.
    expect(JSON.stringify({ ...b, seed: 7 })).not.toBe(a);
  });

  it('holds a fixed fingerprint for seed 7 after 2,400 ticks', () => {
    // This guards the engine across machines (CI runs it on another processor). Change the constant
    // only together with a rule or a rule value, and say so in the commit.
    expect(fnv1a(JSON.stringify(after(7)))).toBe('e841c42a');
  });
});
