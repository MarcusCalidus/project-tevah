import { describe, expect, it } from 'vitest';
import { FIXTURES } from '../../../src/sim/ids.ts';
import { draw } from '../../../src/sim/random.ts';
import { fixtureCampaign, fixtureState } from '../../../src/sim/fixtures.ts';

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


describe('section 18: randomness', () => {
  it('a draw is a pure function of (seed, turn, tag, index), not of the draws before it', () => {
    const a = [draw(1, 2, 'x', 3), draw(1, 2, 'y', 3), draw(1, 3, 'x', 3)];
    const b = [draw(1, 3, 'x', 3), draw(1, 2, 'y', 3), draw(1, 2, 'x', 3)].reverse();
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(3);
    for (let i = 0; i < 1000; i++) {
      const x = draw(i, i * 7, 'tag', i % 13);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
    let sum = 0;
    for (let i = 0; i < 10000; i++) sum += draw(42, i, 'mean', 0);
    expect(sum / 10000).toBeCloseTo(0.5, 1);
  });

});

/** The current state with the reference strategy's design changes applied (what the season resolves). */

describe('plain data: the state survives a JSON round trip unchanged', () => {
  for (const name of FIXTURES) {
    it(`fixture ${name}`, () => {
      const state = fixtureState(name);
      expect(isPlainJson(state)).toBe(true);
      expect(JSON.parse(JSON.stringify(state))).toEqual(state);
      const campaign = fixtureCampaign(name);
      expect(isPlainJson(campaign)).toBe(true);
    });
  }

});
