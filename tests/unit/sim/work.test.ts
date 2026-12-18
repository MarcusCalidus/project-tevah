import { describe, expect, it } from 'vitest';
import { MEMBERS, PRACTICE_GROUPS } from '../../../src/sim/ids.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { practiceLevel, practiceMultiplier, travelFactor } from '../../../src/sim/work.ts';
import { map } from './helpers.ts';


describe('section 3: the household', () => {
  it('has eight adult members with these ids, all at home at the start', () => {
    const state = newGame(1);
    expect(state.members.map((m) => m.id)).toEqual([...MEMBERS]);
    for (const m of state.members) {
      expect(m.position).toBe(map.home);
      expect(Object.keys(m.practice)).toEqual([...PRACTICE_GROUPS]);
    }
  });

  it('gives practice levels at 4, 12 and 28 points with multipliers 1.15, 1.30, 1.45', () => {
    expect([0, 3, 4, 11, 12, 27, 28, 100].map(practiceLevel)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect([0, 4, 12, 28].map(practiceMultiplier)).toEqual([1, 1.15, 1.3, 1.45]);
  });

});

describe('section 5: work and the tasks', () => {

  it('travel: 1 − 0.02 × d, at least 0.5', () => {
    expect(travelFactor(0)).toBe(1);
    expect(travelFactor(10)).toBeCloseTo(0.8, 12);
    expect(travelFactor(25)).toBe(0.5);
    expect(travelFactor(40)).toBe(0.5);
  });

});
