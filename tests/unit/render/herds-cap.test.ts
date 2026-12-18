import { describe, expect, it } from 'vitest';
import { allHerdsOf } from '../../../src/art/cattle.ts';
import { advancingHerd, movingHerd, shownHerds } from '../../../src/render/herds.ts';
import { QUALITIES } from '../../../src/render/quality.ts';
import { getMap, playerView, FIXTURES } from '../../../src/sim/index.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

const map = getMap();

describe('how many animals move at once (render/herds.ts)', () => {
  it('moves only animals in view, the nearest first, never more than the level’s cap', () => {
    const keys = Array.from({ length: 20 }, (_, i) => `a${i}`);
    const inView = (k: string): boolean => Number(k.slice(1)) % 2 === 0;
    const distance = (k: string): number => 20 - Number(k.slice(1));
    for (const q of Object.values(QUALITIES)) {
      const moving = movingHerd(keys, inView, distance, q.herdAnimate);
      expect(moving.size).toBe(Math.min(q.herdAnimate, 10));
      for (const k of moving) expect(inView(k)).toBe(true);
      // The nearest in view: the highest numbers here.
      const nearest = keys.filter(inView).sort((a, b) => distance(a) - distance(b)).slice(0, q.herdAnimate);
      expect([...moving].sort()).toEqual(nearest.sort());
    }
    expect(movingHerd(keys, () => false, distance, 12).size).toBe(0);
  });

  it('caps the low level lowest, and every herd on the map can move at the high level', () => {
    expect(QUALITIES.low.herdAnimate).toBeLessThan(QUALITIES.medium.herdAnimate);
    expect(QUALITIES.medium.herdAnimate).toBeLessThanOrEqual(QUALITIES.high.herdAnimate);
    expect(QUALITIES.high.herdAnimate).toBeGreaterThanOrEqual(allHerdsOf(map).length);
  });

  it('shows a herd only on explored land, clear of the mist, in every fixture', () => {
    for (const f of FIXTURES) {
      const view = playerView(fixtureState(f));
      for (const a of shownHerds(map, view)) expect(view.explored[a.hex] ?? 0).toBeGreaterThan(0);
    }
    expect(shownHerds(map, playerView(fixtureState('midgame'))).length).toBeGreaterThan(0);
  });

  it('stops an animal only at rest: one beyond the cap or out of view finishes its step or turn first', () => {
    const keys = ['a', 'b', 'c', 'd', 'e', 'f'];
    const distance = (k: string): number => keys.indexOf(k);
    // A cap of two below six animals: the two nearest move; of the others, only those mid-step go on.
    const atRest = (k: string): boolean => k !== 'e';
    const going = advancingHerd(keys, () => true, distance, 2, atRest);
    expect([...going].sort()).toEqual(['a', 'b', 'e']);
    // Out of view and mid-step, it still finishes.
    expect([...advancingHerd(keys, () => false, distance, 2, atRest)]).toEqual(['e']);
    // All at rest and out of view: nothing advances.
    expect(advancingHerd(keys, () => false, distance, 2, () => true).size).toBe(0);
  });
});

