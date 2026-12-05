import { describe, expect, it } from 'vitest';
import { playRun } from '../../../tools/campaign/run.ts';
import { STRATEGIES, STRATEGY_NAMES, strategyByName } from '../../../tools/campaign/strategies.ts';

function strategy(name: string) {
  const s = strategyByName(name);
  if (!s) throw new Error(name);
  return s;
}

describe('campaign runs', () => {
  it('has the seventeen strategies, each with a name once', () => {
    expect(STRATEGIES).toHaveLength(17);
    expect(new Set(STRATEGY_NAMES).size).toBe(17);
  });

  it('plays the reference to the end with a full record', () => {
    const { record } = playRun(strategy('reference'), 1);
    expect(record).toMatchObject({ completed: true, stopReason: 'complete', stuck: null, failures: [] });
    expect(record.finishYear).toBeGreaterThan(20);
    expect(Object.keys(record.stages)).toContain('coating');
    expect(record.stages.frame?.started).toBeLessThan(record.stages.frame?.finished ?? -1);
    expect(record.skills.length).toBeGreaterThan(5);
    expect(record.bands.length).toBeGreaterThan(5);
    expect(record.bands.reduce((sum, b) => sum + b.seasons, 0)).toBe(record.finishTurn);
  });

  it('stops cleanly at the turn limit', () => {
    const { record } = playRun(strategy('reference'), 1, 10);
    expect(record).toMatchObject({ completed: false, stopReason: 'turn_limit', finishTurn: 10, stuck: null });
    expect(record.bands.reduce((sum, b) => sum + b.seasons, 0)).toBe(10);
  });

  it('a run that cannot build ends at the turn limit, not in a loop', () => {
    const { record } = playRun(strategy('no_skill_focus'), 1, 40);
    expect(record.stopReason).toBe('turn_limit');
  });

  it('restarts a failed season and plays it as the reference would', () => {
    const { record } = playRun(strategy('careless_design'), 1);
    expect(record.completed).toBe(true);
    expect(record.failureCounts.design_mismatch).toBeGreaterThan(0);
    expect(record.failures.every((f) => f.kind === 'design_mismatch' && f.step === 'plan')).toBe(true);
  });

  it('returns to the start of the year when the restart fails too, and goes on', () => {
    const { record } = playRun(strategy('no_worship'), 2);
    expect(record.completed).toBe(true);
    const steps = record.failures.map((f) => f.step);
    const at = steps.indexOf('restart');
    expect(at).toBeGreaterThan(0);
    expect(steps[at - 1]).toBe('plan');
    expect(record.failures[at]?.kind).toBe('unity_lost');
  });

  it('records a run as stuck with its reason when the correction fails', () => {
    const { record } = playRun(strategy('no_worship'), 3);
    expect(record.completed).toBe(false);
    expect(record.stopReason).toBe('stuck');
    expect(record.stuck).toMatchObject({ kind: 'unity_lost' });
    expect(record.failures.map((f) => f.step).slice(-4)).toEqual(['plan', 'restart', 'plan', 'restart']);
    expect(record.failures[record.failures.length - 1]?.turn).toBe(record.stuck?.turn);
  });

  it('plays the rolled-back year once in the record', () => {
    const { record } = playRun(strategy('no_worship'), 2);
    expect(record.bands.reduce((sum, b) => sum + b.seasons, 0)).toBe(record.finishTurn);
  });

  it('ignore_threat meets danger and still completes', () => {
    const { record } = playRun(strategy('ignore_threat'), 1);
    expect(record.completed).toBe(true);
    expect(record.failureCounts.member_in_danger).toBeGreaterThan(0);
  });

  it('the options make a difference the harness can see', () => {
    expect(playRun(strategy('never_warn'), 1).record.finishTurn).not.toBe(playRun(strategy('reference'), 1).record.finishTurn);
    expect(playRun(strategy('alternate_worship'), 1).record.completed).toBe(true);
    expect(playRun(strategy('one_format'), 1, 20).record.bands[0]?.seasons).toBe(20);
  });

  it('the same seed gives byte-identical campaigns and records', () => {
    const a = playRun(strategy('careless_design'), 3);
    const b = playRun(strategy('careless_design'), 3);
    expect(a.serialized).toBe(b.serialized);
    expect(JSON.stringify(a.record)).toBe(JSON.stringify(b.record));
  });
});
