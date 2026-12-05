import { describe, expect, it } from 'vitest';
import { fixtureCampaign, referenceTurn } from '../../../src/sim/index.ts';
import { QUICK_DEFAULTS, TOO_FEW_FARMERS, quickChecks } from '../../../tools/campaign/quick.ts';
import { playAction, playRun } from '../../../tools/campaign/run.ts';

describe('quick mode: running out of food must stay a failure', () => {
  const name = 'too few farmers produce a food_out';

  // No clock in this test: a slow CI machine must not turn a correct result red. The harness prints its own run time.
  it('passes on the fixed seeds', () => {
    const checks = quickChecks();
    expect(checks.find((c) => c.name === name)?.ok).toBe(true);
    expect(checks.every((c) => c.ok)).toBe(true);
  }, 30_000);

  it('plays the reference options one farmer fewer', () => {
    expect(TOO_FEW_FARMERS.farmers).toBe(-1);
  });

  it('fails when no run of that strategy ends in a food_out (as if food_out stopped being a failure)', () => {
    const play: typeof playRun = (s, seed, limit) => {
      const r = playRun(s, seed, limit);
      if (s.name !== 'too_few_farmers') return r;
      return { ...r, record: { ...r.record, failureCounts: { ...r.record.failureCounts, food_out: 0 } } };
    };
    const check = quickChecks({ play }).find((c) => c.name === name);
    expect(check?.ok).toBe(false);
    expect(check?.detail).toContain('0 food_out');
  });

  it('uses the fixed seeds of the quick mode', () => {
    expect(QUICK_DEFAULTS.seeds.length).toBeGreaterThan(0);
  });
});

describe('the refusal campaign_complete is recorded as what it is', () => {
  it('is not a unity_lost', () => {
    const campaign = fixtureCampaign('complete');
    expect(campaign.current.complete).toBe(true);
    const result = playAction(campaign, referenceTurn(campaign.current));
    expect(result.ok).toBe(false);
    expect(result).toEqual({ ok: false, refusal: 'campaign_complete' });
    expect('kind' in result).toBe(false);
  });

  it('a normal run has no refusal and ends complete', () => {
    const run = playRun({ name: 'reference', description: '', options: {}, act: (c) => referenceTurn(c.current) }, 1, 400);
    expect(run.record.refusals).toEqual([]);
    expect(run.record.stopReason).toBe('complete');
  });
});
