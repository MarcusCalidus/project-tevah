import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { consoleText, jsonText, markdownText, playBatch } from '../../../tools/campaign/batch.ts';
import { playRun } from '../../../tools/campaign/run.ts';
import { formatChecks, quickChecks } from '../../../tools/campaign/quick.ts';
import { summarize } from '../../../tools/campaign/report.ts';
import type { RunRecord } from '../../../tools/campaign/types.ts';
import { strategyByName } from '../../../tools/campaign/strategies.ts';

const small = { seeds: 2, firstSeed: 4, strategies: ['reference', 'no_worship'], turnLimit: 60 };

describe('campaign report', () => {
  it('has a per-band table whose shares add up', () => {
    const batch = playBatch({ ...small, turnLimit: 60 });
    const bands = batch.summaries[0]?.bands ?? [];
    expect(bands.length).toBeGreaterThan(2);
    for (const b of bands) {
      expect(Object.values(b.taskShare).reduce((a, c) => a + c, 0)).toBeCloseTo(1, 1);
      expect(Object.values(b.unityShare).reduce((a, c) => a + c, 0)).toBeCloseTo(1, 1);
    }
    expect(markdownText(small, batch)).toContain('## Per five-year band');
    expect(jsonText(small, batch)).toContain('"unityShare"');
    expect(consoleText(batch)).not.toContain('unityShare');
  });

  it('summarizes runs per strategy', () => {
    const batch = playBatch({ ...small, turnLimit: 400 });
    expect(batch.summaries.map((s) => s.strategy)).toEqual(['reference', 'no_worship']);
    const reference = batch.summaries[0];
    expect(reference).toMatchObject({ runs: 2, completed: 2, stuck: 0, turnLimit: 0 });
    expect(reference?.yearMin).toBeLessThanOrEqual(reference?.yearMedian ?? 0);
    expect(reference?.yearMedian).toBeLessThanOrEqual(reference?.yearMax ?? 0);
    expect(batch.summaries[1]?.failures.unity_lost).toBeGreaterThan(0);
    expect(reference?.smithVisits).toBeGreaterThan(0);
    expect(consoleText(batch)).toContain('smith visits');
  });

  it('the finishing years count completed runs only', () => {
    const base = playRun(strategyByName('reference')!, 1, 5).record;
    const runs: RunRecord[] = [base, { ...base, completed: true, stopReason: 'complete', finishYear: 30 }, { ...base, completed: true, stopReason: 'complete', finishYear: 40 }];
    expect(summarize('x', runs)).toMatchObject({ runs: 3, completed: 2, turnLimit: 1, yearMin: 30, yearMedian: 35, yearMax: 40 });
  });

  it('writes the same bytes every time', () => {
    const a = playBatch(small);
    const b = playBatch(small);
    expect(jsonText(small, a)).toBe(jsonText(small, b));
    expect(markdownText(small, a)).toBe(markdownText(small, b));
    expect(consoleText(a)).toBe(consoleText(b));
    expect(markdownText(small, a)).toContain('| strategy |');
    expect(consoleText(a)).toContain('first third');
  });

  it('the command writes identical files twice', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tevah-campaign-'));
    try {
      const run = (suffix: string) => {
        execFileSync(
          process.execPath,
          ['tools/campaign/index.ts', '--seeds', '2', '--turn-limit', '30', '--strategy', 'reference', '--strategy', 'no_rest', '--json', join(dir, `${suffix}.json`), '--markdown', join(dir, `${suffix}.md`)],
          { stdio: 'pipe' },
        );
      };
      run('a');
      run('b');
      expect(readFileSync(join(dir, 'a.json'), 'utf8')).toBe(readFileSync(join(dir, 'b.json'), 'utf8'));
      expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(readFileSync(join(dir, 'b.md'), 'utf8'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a mistake in the options exits with a message and writes nothing', () => {
    try {
      execFileSync(process.execPath, ['tools/campaign/index.ts', '--seeds', 'x'], { stdio: 'pipe' });
      expect.unreachable();
    } catch (error) {
      expect((error as { status?: number }).status).toBe(2);
      expect(String((error as { stderr?: Buffer }).stderr)).toContain('--seeds needs a whole number');
    }
  });
});

describe('quick checks', () => {
  it('all pass on the real simulation', () => {
    const checks = quickChecks();
    expect(checks).toHaveLength(8);
    expect(checks.filter((c) => !c.ok)).toEqual([]);
    expect(formatChecks(checks).split('\n')).toHaveLength(8);
  });

  it('fail when the reference fails or runs too long', () => {
    expect(quickChecks({ maxYear: 10 }).find((c) => c.name.startsWith('reference'))?.ok).toBe(false);
  });

  it('fail when a run is stuck or reaches the limit', () => {
    const checks = quickChecks({ turnLimit: 20 });
    expect(checks.find((c) => c.name.startsWith('no run'))?.ok).toBe(false);
    expect(checks.find((c) => c.name.startsWith('reference'))?.ok).toBe(false);
  });

  it('fail when the same seed gives different campaigns', () => {
    let calls = 0;
    const play: typeof playRun = (s, seed, limit) => {
      const r = playRun(s, seed, limit);
      return ++calls > 12 ? { ...r, serialized: `${r.serialized} ` } : r;
    };
    const check = quickChecks({ play }).find((c) => c.name.includes('byte-identical'));
    expect(check?.ok).toBe(false);
  });

  it('fail when careless_design has no mismatch or ignore_threat no danger', () => {
    const play: typeof playRun = (s, seed, limit) => {
      const r = playRun(s, seed, limit);
      return { ...r, record: { ...r.record, failureCounts: { ...r.record.failureCounts, design_mismatch: 0, member_in_danger: 0 } } };
    };
    const checks = quickChecks({ play });
    expect(checks.find((c) => c.name.startsWith('careless'))?.ok).toBe(false);
    expect(checks.find((c) => c.name.startsWith('ignore'))?.ok).toBe(false);
  });

  // The gate's own command, both engines. Since decision 192 a season of the engine in ticks is 600 ticks, so its quick
  // checks play twice as many ticks as when this was written: about 85 seconds on a loaded machine (2026-12-08), past
  // vitest's default of 60. The time follows LONG_PLAY_MS of tests/unit/sim/rt/helpers.ts; every check stays.
  it('the command exits with zero when every check passes', () => {
    const out = execFileSync(process.execPath, ['tools/campaign/index.ts', '--quick'], { stdio: 'pipe' }).toString();
    expect(out).toContain('quick ok');
  }, 180_000);
});
