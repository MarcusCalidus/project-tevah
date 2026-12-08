import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { LONG_PLAY_MS } from './helpers.ts';
import { playRandom } from './random-play.ts';

/*
 * Step 21, the lead's decision of 2026-12-08 after the review of step 21 (1d ii): in play, with fellers
 * kept deep in eastern_plain and far_uplands (the land three closed regions can cut off) and every alert
 * that concerns somebody answered by a recall in its tick, over 45 years: no member is ever in danger.
 * This file: the other seeds of the long runs (3, 5, 6, 7 and 8); the reviewer's are in fareast-a.test.ts.
 */

const YEARS = 45;
const END = YEARS * 4 * SEASON_TICKS;

describe('a recall is the way out, in play (review of step 21, 1d ii): the other seeds of the long runs (3, 5, 6, 7 and 8), fellers kept in the far east, 45 years', () => {
  it.each([3, 5, 6, 7, 8])('seed %i: no member is ever in danger, nobody steps into a region not open to them, members stand behind closed land and recalled ones cross threatened land', (seed) => {
    const play = playRandom(seed, YEARS, { farEast: true });
    expect(play.failures).toEqual([]);
    expect(play.trespasses).toEqual([]);
    expect(play.campaign.current.tick).toBe(END);
    // Decision 194: nobody in unsafe land, nobody recalled waiting cut off, nobody cut off unasked.
    expect(play.inUnsafe).toBe(0);
    expect(play.recalledWaiting).toBe(0);
    expect(play.cutOffAway).toBe(0);
    // What the runs cover: members away with no way home over safe land, and alerts that concern them
    // (24 to 42 a run since the alert's list is who is in danger now: the second review of step 21).
    expect(play.sealedTicks).toBeGreaterThan(1000);
    expect(play.alerts.filter((a) => a.concerns).length).toBeGreaterThan(20);
  }, LONG_PLAY_MS);
});
