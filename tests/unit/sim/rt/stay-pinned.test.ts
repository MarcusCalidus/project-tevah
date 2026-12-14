import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { comfortCost, eveningCost } from '../../../../src/sim/rt/staycost.ts';
import { deepFreeze } from '../../../../src/sim/world.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { LONG_PLAY_MS } from './helpers.ts';
import { ROTATIONS, stayCases } from './stay-cases.ts';
import type { PinnedAnswer } from './stay-cases.ts';

/*
 * Step 22h: the answer to "what would this stay keep the family from" (decision 204, staycost.ts) is
 * worked out faster and stays exactly what it was. stay-pinned.json holds the answers of the code before
 * step 22h (written by `pinnedAnswers` in stay-cases.ts) for a spread of 524 real states: the evening
 * with three rotations (the same answer for each) and a refused one, and comfort; every answer is held
 * deep-equal, null included, amounts to the last digit. Asked of a sealed state (as the engine's own
 * states are, where the play without the stay is kept) and of a plain copy (where nothing is kept), in
 * either order, and asked again, the answers are the same.
 */

const pinned = JSON.parse(readFileSync(new URL('./stay-pinned.json', import.meta.url), 'utf8')) as PinnedAnswer[];

describe('step 22h: every answer as before', () => {
  it('the evening with each rotation and comfort, for 524 states, sealed and plain, in both orders, and again', { timeout: 2 * LONG_PLAY_MS }, () => {
    const cases = stayCases();
    expect(cases.map((c) => c.name)).toEqual(pinned.map((p) => p.name));
    let told = 0;
    cases.forEach((c, i) => {
      const want = pinned[i] as PinnedAnswer;
      const text = JSON.stringify(c.state);
      const sealed = deepFreeze(JSON.parse(text) as RtState);
      // Comfort first, then the evening with each rotation, on the sealed state; asked again, the same.
      expect(comfortCost(sealed), `${c.name}: comfort`).toEqual(want.comfort);
      for (const rotation of ROTATIONS.slice(0, 3)) expect(eveningCost(sealed, rotation), `${c.name}: evening ${JSON.stringify(rotation)}`).toEqual(want.evening);
      expect(eveningCost(sealed, ROTATIONS[3] as RtState['routine']['rotation']), `${c.name}: refused`).toBeNull();
      expect(comfortCost(sealed), `${c.name}: comfort again`).toEqual(want.comfort);
      // Every eighth state also as a plain copy, the evening first (nothing is kept for it); the input is not changed.
      if (i % 8 === 0) {
        expect(eveningCost(JSON.parse(text) as RtState, ROTATIONS[1] as RtState['routine']['rotation']), `${c.name}: evening, plain`).toEqual(want.evening);
        expect(comfortCost(JSON.parse(text) as RtState), `${c.name}: comfort, plain`).toEqual(want.comfort);
      }
      expect(JSON.stringify(c.state)).toBe(text);
      if (want.evening || want.comfort) told++;
    });
    expect(told).toBeGreaterThan(250);
  });
});
