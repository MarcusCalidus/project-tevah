import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { comfortCost, eveningCost } from '../../../../src/sim/rt/staycost.ts';
import { deepFreeze } from '../../../../src/sim/world.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { LONG_PLAY_MS } from './helpers.ts';
import { pinnedCases, ROTATIONS } from './stay-cases.ts';
import type { PinnedAnswer } from './stay-cases.ts';

/*
 * Step 22h: the answer to "what would this stay keep the family from" (decision 204, staycost.ts) is
 * worked out with less work and stays exactly what it was. What is pinned: for 92 real states (every
 * prepared start with farmers and every state in the window for comfort, stay-cases.ts `pinnedCases`),
 * the evening's answer with three rotations (the same for each) and comfort's, deep-equal, null
 * included, amounts to the last digit; a refused rotation gives null.
 *
 * stay-pinned.json was recorded on the code before step 22h (62e97cab, from a spread of 524 states,
 * cut down to these 92 without recording anew). Record it again only for an intended change of the
 * answer, and name that change in the commit.
 *
 * Each state is asked on two fresh sealed copies (as the engine's own states are, where the play without
 * the stay is kept and played on as far as each answer needs): comfort first, then the evening; and the
 * evening first, then comfort; so the order in which the kept play is played on is held both ways. Every
 * eighth state is also asked as a plain copy, for which nothing is kept.
 */

const pinned = JSON.parse(readFileSync(new URL('./stay-pinned.json', import.meta.url), 'utf8')) as PinnedAnswer[];
const TAKEN = ROTATIONS.slice(0, 3);
const REFUSED = ROTATIONS[3] as RtState['routine']['rotation'];

describe('step 22h: every answer as before', () => {
  it('the evening with each rotation and comfort, for 92 states, on sealed copies in both orders and on plain ones', { timeout: LONG_PLAY_MS }, () => {
    const cases = pinnedCases();
    expect(cases.map((c) => c.name)).toEqual(pinned.map((p) => p.name));
    let told = 0;
    cases.forEach((c, i) => {
      const want = pinned[i] as PinnedAnswer;
      const text = JSON.stringify(c.state);
      const fresh = (): RtState => deepFreeze(JSON.parse(text) as RtState);
      // Comfort first, then the evening.
      const a = fresh();
      expect(comfortCost(a), `${c.name}: comfort first`).toEqual(want.comfort);
      for (const rotation of TAKEN) expect(eveningCost(a, rotation), `${c.name}: evening ${JSON.stringify(rotation)} after comfort`).toEqual(want.evening);
      expect(eveningCost(a, REFUSED), `${c.name}: refused`).toBeNull();
      // The evening first, then comfort.
      const b = fresh();
      for (const rotation of TAKEN) expect(eveningCost(b, rotation), `${c.name}: evening ${JSON.stringify(rotation)} first`).toEqual(want.evening);
      expect(comfortCost(b), `${c.name}: comfort after the evening`).toEqual(want.comfort);
      if (i % 8 === 0) {
        expect(eveningCost(JSON.parse(text) as RtState, TAKEN[1] as RtState['routine']['rotation']), `${c.name}: evening, plain`).toEqual(want.evening);
        expect(comfortCost(JSON.parse(text) as RtState), `${c.name}: comfort, plain`).toEqual(want.comfort);
      }
      expect(JSON.stringify(c.state)).toBe(text);
      if (want.evening || want.comfort) told++;
    });
    expect(cases).toHaveLength(92);
    expect(told).toBeGreaterThan(40);
  });
});
