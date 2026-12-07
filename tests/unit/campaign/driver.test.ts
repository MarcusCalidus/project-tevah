import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FAILURES, STAGES, TASKS, UNITY_WORDS } from '../../../src/sim/index.ts';
import { playRun } from '../../../tools/campaign/run.ts';
import { SEASON_DRIVER } from '../../../tools/campaign/season-driver.ts';
import { STRATEGY_NAMES } from '../../../tools/campaign/strategies.ts';
import { STOCK_KEYS } from '../../../tools/campaign/types.ts';
import type { RunDriver } from '../../../tools/campaign/driver.ts';

function driver(name: string): RunDriver {
  const d = SEASON_DRIVER.byName(name);
  if (!d) throw new Error(name);
  return d;
}

const sha = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');

describe('the season driver behind the driver interface', () => {
  it('offers the strategies in their fixed order, and the one the quick checks add by name only', () => {
    expect(SEASON_DRIVER.strategies.map((s) => s.name)).toEqual(STRATEGY_NAMES);
    expect(SEASON_DRIVER.byName('too_few_farmers')).toBeDefined();
    expect(STRATEGY_NAMES).not.toContain('too_few_farmers');
    expect(SEASON_DRIVER.byName('nope')).toBeUndefined();
  });

  it('fills every field of the shared record', () => {
    const { record, serialized } = playRun(driver('reference'), 1);
    expect(Object.keys(record).sort()).toEqual(
      ['bands', 'completed', 'failureCounts', 'failures', 'finishTurn', 'finishYear', 'larderShortTurns', 'refusals', 'seed', 'skills', 'stages', 'stopReason', 'strategy', 'stuck'].sort(),
    );
    expect(record).toMatchObject({ strategy: 'reference', seed: 1, completed: true, stopReason: 'complete', stuck: null });
    expect(Object.keys(record.failureCounts)).toEqual([...FAILURES]);
    expect(Object.keys(record.stages)).toEqual(STAGES.filter((s) => record.stages[s] !== undefined));
    expect(record.skills.length).toBeGreaterThan(0);
    expect(serialized.length).toBeGreaterThan(0);
    for (const band of record.bands) {
      expect(Object.keys(band.memberSeasons)).toEqual([...TASKS]);
      expect(Object.keys(band.stocksEnd)).toEqual([...STOCK_KEYS]);
      expect(Object.keys(band.emptySeasons)).toEqual([...STOCK_KEYS]);
      expect(Object.keys(band.unityWords)).toEqual([...UNITY_WORDS]);
      expect(Object.keys(band).sort()).toEqual(
        ['band', 'emptySeasons', 'firstYear', 'larderShortSeasons', 'maxHaulCost', 'memberSeasons', 'regionsThreatened', 'regionsUnsafe', 'seasons', 'stocksEnd', 'unityWords'].sort(),
      );
    }
  });

  it('serialises two runs of one seed to the same text, and another seed to another', () => {
    const a = playRun(driver('careless_design'), 3);
    const b = playRun(driver('careless_design'), 3);
    expect(a.serialized).toBe(b.serialized);
    expect(JSON.stringify(a.record)).toBe(JSON.stringify(b.record));
    expect(playRun(driver('careless_design'), 4).serialized).not.toBe(a.serialized);
  });

  it('steps one unit at a time and ends with a status other than playing', () => {
    const session = driver('reference').open(1, 6);
    const statuses: string[] = [];
    let units = 0;
    for (;;) {
      const step = session.advance();
      if (step.unit) units += 1;
      statuses.push(step.status);
      if (step.status !== 'playing') break;
    }
    expect(units).toBe(6);
    expect(statuses.at(-1)).toBe('limit');
    expect(session.completed()).toBe(false);
    expect(session.position().turn).toBe(6);
  });

  // The records of the run before the harness went through the driver (hashes of the JSON of each record, taken
  // from the report of `--seeds 6` on the commit before this seam). A change here changes the harness's output.
  it.each([
    ['reference', 1, '1a95ebdaec5d675b68e22137cd4bc58fd49991275afb55970cca4f70e0993136'],
    ['no_worship', 2, '3f56e8d98bc66819567f8d095c31dd4059aa68eca2713ebdc70cef4e1e05e58f'],
    ['careless_design', 3, '56395cd2bbc03e92b9013f9f2db2d452b0e8ad9e8f98c346f89b2da12b29c54d'],
    ['no_skill_focus', 1, '7dfb1a964ce88ae019d1ce24fd884137bd4d966b51143eb66c8d9089cf95f9cd'],
  ])('plays %s on seed %i to the record it gave before the seam', (name, seed, hash) => {
    expect(sha(playRun(driver(name), seed).record)).toBe(hash);
  });

  it('the serialised campaign of the reference on seed 1 is as long as before the seam', () => {
    expect(playRun(driver('reference'), 1).serialized.length).toBe(257517);
  });
});
