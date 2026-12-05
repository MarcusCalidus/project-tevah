import { describe, expect, it } from 'vitest';
import { playRun } from '../../../tools/campaign/run.ts';
import { STRATEGIES, STRATEGY_NAMES, strategyByName } from '../../../tools/campaign/strategies.ts';

function strategy(name: string) {
  const s = strategyByName(name);
  if (!s) throw new Error(name);
  return s;
}

describe('campaign runs', () => {
  it('has the eighteen strategies, each with a name once', () => {
    expect(STRATEGIES).toHaveLength(18);
    expect(new Set(STRATEGY_NAMES).size).toBe(18);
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

  it('a household that never worships is corrected for a while, then ends stuck on unity_lost without looping', () => {
    const { record } = playRun(strategy('no_worship'), 2);
    expect(record).toMatchObject({ completed: false, stopReason: 'stuck', stuck: { kind: 'unity_lost' } });
    expect(record.failures.length).toBeGreaterThan(1);
    expect(record.failures.length).toBeLessThan(40);
    expect(record.failures.every((f) => f.kind === 'unity_lost')).toBe(true);
    // Earlier seasons were saved by the restart with the reference plan: a failed plan with no failed restart after it.
    const steps = record.failures.map((f) => f.step);
    expect(steps[0]).toBe('plan');
    expect(steps[1]).toBe('plan');
    // The end: the plan and the restart fail, the year is replayed once, and both fail again at the same turn.
    const last = record.failures.slice(-4);
    expect(last.map((f) => f.step)).toEqual(['plan', 'restart', 'plan', 'restart']);
    expect(new Set(last.map((f) => f.turn))).toEqual(new Set([record.stuck?.turn]));
  });

  it('records a run as stuck with its reason when the correction fails', () => {
    const { record } = playRun(strategy('no_worship'), 3);
    expect(record.completed).toBe(false);
    expect(record.stopReason).toBe('stuck');
    expect(record.stuck).toMatchObject({ kind: 'unity_lost' });
    expect(record.failures.map((f) => f.step).slice(-4)).toEqual(['plan', 'restart', 'plan', 'restart']);
    expect(record.failures[record.failures.length - 1]?.turn).toBe(record.stuck?.turn);
    expect(record.failureCounts.unity_lost).toBe(record.failures.length);
  });

  it('plays the rolled-back year once in the record', () => {
    const { record } = playRun(strategy('no_worship'), 2);
    expect(record.stopReason).toBe('stuck');
    expect(record.bands.reduce((sum, b) => sum + b.seasons, 0)).toBe(record.finishTurn);
  });

  it('ignore_threat meets danger and still completes', () => {
    const { record } = playRun(strategy('ignore_threat'), 1);
    expect(record.completed).toBe(true);
    expect(record.failureCounts.member_in_danger).toBeGreaterThan(0);
  });

  it('the options make a difference the harness can see', () => {
    expect(playRun(strategy('never_warn'), 1).record.finishTurn).not.toBe(playRun(strategy('reference'), 1).record.finishTurn);
    // Worship every second season is no longer enough: unity is lost (section 12) and the run ends stuck.
    expect(playRun(strategy('alternate_worship'), 1).record).toMatchObject({ completed: false, stopReason: 'stuck', stuck: { kind: 'unity_lost' } });
    expect(playRun(strategy('one_format'), 1, 20).record.bands[0]?.seasons).toBe(20);
  });

  it('the reference visits the smith and never_smith, which does not, finishes later', () => {
    const visits = (r: ReturnType<typeof playRun>['record']) => r.bands.reduce((sum, b) => sum + b.memberSeasons.visit_smith, 0);
    const reference = playRun(strategy('reference'), 1).record;
    const never = playRun(strategy('never_smith'), 1).record;
    expect(visits(reference)).toBeGreaterThan(0);
    expect(visits(never)).toBe(0);
    expect(never.completed).toBe(true);
    expect(never.finishTurn).toBeGreaterThan(reference.finishTurn);
  });

  it('the same seed gives byte-identical campaigns and records', () => {
    const a = playRun(strategy('careless_design'), 3);
    const b = playRun(strategy('careless_design'), 3);
    expect(a.serialized).toBe(b.serialized);
    expect(JSON.stringify(a.record)).toBe(JSON.stringify(b.record));
  });
});
