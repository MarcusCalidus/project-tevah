import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FAILURES, STAGES, TASKS, UNITY_WORDS } from '../../../src/sim/index.ts';
import { playRun } from '../../../tools/campaign/run.ts';
import { SEASON_DRIVER } from '../../../tools/campaign/season-driver.ts';
import { STRATEGY_NAMES } from '../../../tools/campaign/strategies.ts';
import { STOCK_KEYS } from '../../../tools/campaign/types.ts';
import type * as Sim from '../../../src/sim/index.ts';
import type { RunDriver, RunSession, StepOutcome } from '../../../tools/campaign/driver.ts';

// Stubs for the paths no seed takes: the simulation's `endSeason` and `returnToYear` can be replaced for one test.
const stub = vi.hoisted(() => ({
  endSeason: null as null | ((...args: unknown[]) => unknown),
  returnToYear: null as null | ((...args: unknown[]) => unknown),
}));
vi.mock('../../../src/sim/index.ts', async (original) => {
  const actual = await original<typeof Sim>();
  return {
    ...actual,
    endSeason: (...args: Parameters<typeof actual.endSeason>) => (stub.endSeason ? stub.endSeason(...args) : actual.endSeason(...args)),
    returnToYear: (...args: Parameters<typeof actual.returnToYear>) => (stub.returnToYear ? stub.returnToYear(...args) : actual.returnToYear(...args)),
  };
});
afterEach(() => {
  stub.endSeason = null;
  stub.returnToYear = null;
});

function driver(name: string): RunDriver {
  const d = SEASON_DRIVER.byName(name);
  if (!d) throw new Error(name);
  return d;
}

const SERIALIZED_HASH = '7f1739507912d7d29a3812eb82e19db7c30499db246fdfd623cefc634690ea93';
const sha = (value: unknown): string => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');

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

  it('the serialised campaign of the reference on seed 1 is the text it was before the seam', () => {
    const { serialized } = playRun(driver('reference'), 1);
    expect(serialized.length).toBe(257517);
    expect(sha(serialized)).toBe(SERIALIZED_HASH);
  });
});

const failing = (campaign: unknown) => ({ ok: false, failure: { id: 'food_out', params: {} }, campaign });
const reference = (): RunDriver => driver('reference');

describe('paths no seed takes', () => {
  it('a return to a year that gives nothing back ends the run stuck on the failure of the restart', () => {
    stub.endSeason = (campaign) => failing(campaign);
    stub.returnToYear = () => null;
    const { record } = playRun(reference(), 1, 50);
    expect(record).toMatchObject({ completed: false, stopReason: 'stuck', stuck: { kind: 'food_out', turn: 0 }, finishTurn: 0 });
    expect(record.failures.map((f) => f.step)).toEqual(['plan', 'restart']);
  });

  it('a run that keeps failing and being sent back without getting on ends stuck through the attempt guard, on its last failure', () => {
    stub.endSeason = (campaign) => failing(campaign);
    // Alternates between turn 1 and turn 2, so that the season of the last return is never the one that fails again.
    stub.returnToYear = (campaign) => {
      const c = campaign as { current: { turn: number } };
      return { ...c, current: { ...c.current, turn: c.current.turn === 1 ? 2 : 1 } };
    };
    const limit = 5;
    const { record } = playRun(reference(), 1, limit);
    expect(record.stopReason).toBe('stuck');
    expect(record.stuck?.kind).toBe('food_out');
    // The guard allows limit * 8 + 100 attempts; the call that exceeds it records no failure of its own.
    expect(record.failures).toHaveLength((limit * 8 + 100) * 2);
    expect(record.failureCounts.food_out).toBe(record.failures.length);
  });

  it('a refusal inside a run is recorded as what it is, ends the run, and is no failure', () => {
    const step = (over: Partial<StepOutcome>): StepOutcome => ({ status: 'playing', failures: [], unit: null, rollbackTo: null, refusal: null, stuck: null, ...over });
    const outcomes = [
      step({ failures: [{ turn: 3, kind: 'food_out', step: 'plan' }] }),
      step({ status: 'refused', refusal: { turn: 3, reason: 'campaign_complete' } }),
    ];
    const session: RunSession = {
      advance: () => outcomes.shift() as StepOutcome,
      completed: () => false,
      position: () => ({ turn: 3, year: 1 }),
      serialize: () => 'stub',
    };
    const stubDriver: RunDriver = { name: 'stub', description: '', open: () => session };
    const { record, serialized } = playRun(stubDriver, 7, 10);
    expect(record).toMatchObject({ strategy: 'stub', seed: 7, completed: false, stopReason: 'refused', stuck: null, finishTurn: 3 });
    expect(record.refusals).toEqual([{ turn: 3, reason: 'campaign_complete' }]);
    expect(record.failures).toHaveLength(1);
    expect(serialized).toBe('stub');
  });
});
