import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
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
        // What the runs cover: members lost after an alert left unanswered, or with the yes.
        expect(play.failures.filter((f) => f.failure.id === 'member_in_danger').length).toBeGreaterThan(0);
      }
    });
  });
}
