import { describe, expect, it } from 'vitest';
import { CAREFUL, CARELESS } from '../../../tools/campaign/rt-policy.ts';
import { playRun } from '../../../tools/campaign/run.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';

/*
 * Rules section 19: the careful player completes the ark, and a careless campaign can still be completed after its
 * failure. One whole campaign of each, to the finished ark (about four seconds each on a quiet core, 2026-12-08; the
 * timeout leaves room for a loaded machine). Seed 4 completes in year 40 and few_farmers on seed 5 in year 40 with
 * the values of candidate A; with the storekeeper's walks of decision 203 (step 22g) in years 40 and 41. What is held
 * is only that they complete, and the careful player inside years 37 to 45 (the 60 seeds of
 * docs/balance/2026-12-08-fifth-pass.md: 37 to 43; of step 22g: 37 to 44).
 */

const TURN_LIMIT = 280;

describe('whole campaigns of the engine in ticks reach the finished ark', () => {
  it('the careful player completes, with no failure and no refused action, inside years 37 to 45', { timeout: 180_000 }, () => {
    const run = playRun(tickRunDriver(CAREFUL), 4, TURN_LIMIT).record;
    expect(run.completed).toBe(true);
    expect(run.stopReason).toBe('complete');
    expect(run.failures).toEqual([]);
    expect(run.rt?.refusedActions).toEqual([]);
    expect(run.finishYear).toBeGreaterThanOrEqual(37);
    expect(run.finishYear).toBeLessThanOrEqual(45);
  });

  it('few_farmers reaches its failure, returns, and completes', { timeout: 180_000 }, () => {
    const policy = CARELESS.find((p) => p.name === 'few_farmers');
    if (!policy) throw new Error('few_farmers');
    const run = playRun(tickRunDriver(policy), 5, TURN_LIMIT).record;
    expect(run.failures[0]).toMatchObject({ kind: 'food_out', step: 'plan', unexpected: false });
    expect(run.failures.some((f) => f.unexpected)).toBe(false);
    expect(run.stuck).toBeNull();
    expect(run.completed).toBe(true);
    expect(run.stopReason).toBe('complete');
  });
});
