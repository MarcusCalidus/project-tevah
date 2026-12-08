import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { LONG_PLAY_MS } from './helpers.ts';
import { playRandom } from './random-play.ts';

/*
 * Decision 194 (2026-12-08): "Nobody is ever sealed in, and a recall always leads home." In play, over
 * many seeds: a household whose every alert that lists somebody is answered by a recall in its tick
 * loses nobody, never has a member in unsafe land, and no member it recalled waits cut off; and a
 * household that leaves alerts unanswered at random, or sends members in with the player's yes, loses
 * only members who were listed on an alert it left unanswered or who held the yes (the property the
 * reviewer checked on step 21), and has nobody cut off who was not. Played in files that run side by
 * side (sealed-in-a to -c.test.ts).
 */

/** One run of the table: a seed, how long, and how the household plays. */
export interface SealedRun {
  readonly seed: number;
  readonly years: number;
  readonly farEast?: boolean;
  readonly unanswered?: boolean;
  readonly reckless?: boolean;
  /**
   * With `unanswered` or `reckless`: how many times a member was in danger (`member_in_danger`), as
   * measured. Pinned per run since decision 192 (a season of 600 ticks) and decision 193 (straight across
   * the zone): seeds 1 and 2 of the unanswered share lose nobody any more in thirty years (each run lost
   * somebody with a season of 300 ticks, and the test asked for more than none), so each run's count is
   * pinned, none for those two, and seeds were added until each share again has as many runs that lose
   * somebody as it had (`LOSING`).
   */
  readonly lost?: number;
}

/**
 * The share whose player leaves alerts unanswered at random, thirty years each, half of the runs with
 * fellers kept deep in the far east (even seeds). Members in danger measured 2026-12-08 with a season
 * of 600 ticks and the lines of decision 193, and the same again with balance pass 4. Seeds 1 to 8 were the share before; seeds 1 and 2 lose
 * nobody since, so seeds were probed upwards from 9 (9 to 16: 4, 3, 6, 4, 4, 3, 2 and 5 members in
 * danger) and the first two, 9 and 10, were taken. Played in sealed-in-b and sealed-in-d.test.ts.
 */
const UNANSWERED_LOST: Readonly<Record<number, number>> = { 1: 0, 2: 0, 3: 2, 4: 1, 5: 3, 6: 3, 7: 4, 8: 6, 9: 4, 10: 3 };
export const UNANSWERED: readonly SealedRun[] = Object.keys(UNANSWERED_LOST)
  .map(Number)
  .map((seed) => ({ seed, years: 30, unanswered: true, farEast: seed % 2 === 0, lost: UNANSWERED_LOST[seed] as number }));

/** The share whose reckless player sends members in with the yes and leaves them there, thirty years each, measured as above (sealed-in-c.test.ts). */
const RECKLESS_LOST: Readonly<Record<number, number>> = { 1: 10, 2: 4, 3: 5, 5: 5, 6: 6, 12: 7 };
export const RECKLESS: readonly SealedRun[] = Object.keys(RECKLESS_LOST)
  .map(Number)
  .map((seed) => ({ seed, years: 30, reckless: true, lost: RECKLESS_LOST[seed] as number }));

/** How many runs of each careless share lose somebody, as many as each had before decision 192: so the property is not held by runs in which nothing happens. */
export const LOSING = { unanswered: 8, reckless: 6 } as const;

/** The share's runs that lose somebody, by the pinned counts (each checked against its play in `describeSealedIn`). */
export function describeShareCovers(name: string, runs: readonly SealedRun[], least: number): void {
  describe(`decision 194: nobody is ever sealed in, in play (${name}): what the share covers`, () => {
    it(`has at least ${least} runs that lose somebody`, () => {
      expect(runs.filter((r) => (r.lost ?? 0) > 0).length).toBeGreaterThanOrEqual(least);
    });
  });
}

/** The tests of some runs: every alert answered, or not. */
export function describeSealedIn(name: string, runs: readonly SealedRun[]): void {
  describe(`decision 194: nobody is ever sealed in, in play (${name})`, () => {
    it.each(runs)('seed $seed, $years years (far east: $farEast, unanswered: $unanswered, reckless: $reckless)', (run) => {
      const play = playRandom(run.seed, run.years, { farEast: run.farEast === true, unanswered: run.unanswered === true, reckless: run.reckless === true });
      expect(play.campaign.current.tick).toBe(run.years * 4 * SEASON_TICKS);
      expect(play.trespasses).toEqual([]);
      expect(play.inUnsafe).toBe(0);
      expect(play.lostUnwarned).toEqual([]);
      expect(play.cutOffUnwarned).toEqual([]);
      if (run.unanswered !== true && run.reckless !== true) {
        // Every alert answered in its tick: nobody lost, and nobody recalled waits cut off.
        expect(play.failures).toEqual([]);
        expect(play.recalledWaiting).toBe(0);
        expect(play.cutOffAway).toBe(0);
        // What the runs cover: alerts that list somebody, answered.
        expect(play.alerts.filter((a) => a.concerns).length).toBeGreaterThan(0);
        expect(play.recalledTicks).toBeGreaterThan(0);
      } else {
        // What the runs cover: members lost after an alert left unanswered, or with the yes (`lost`).
        expect(play.failures.filter((f) => f.failure.id === 'member_in_danger').length).toBe(run.lost);
      }
    }, LONG_PLAY_MS);
  });
}
