import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { consoleText, jsonText, markdownText, playBatch } from '../../../tools/campaign/batch.ts';
import type { Batch } from '../../../tools/campaign/batch.ts';
import { playRun } from '../../../tools/campaign/run.ts';
import { summarize } from '../../../tools/campaign/report.ts';
import type { RunRecord } from '../../../tools/campaign/types.ts';
import { TICK_DRIVER } from '../../../tools/campaign/tick-driver.ts';

/*
 * Step 32d: the season driver and its strategies are gone. The report tests that played them (per-band table, per-strategy summary, the
 * same bytes every time) play the tick driver instead (step 32d's review, item 4.8), with the same options and numbers: the careful player
 * is the strategy named `reference`, and `no_worship` is its careless counterpart. A batch of two seeds to the finished ark takes about 32
 * seconds on a quiet machine (measured, 2026-12-18), one to 60 seasons about 11; the timeouts leave room for a loaded one.
 */

const small = { seeds: 2, firstSeed: 4, strategies: ['reference', 'no_worship'], turnLimit: 60 };

/** The batch of `small` played to the finished ark, once for the tests that read it. */
let whole: Batch | null = null;
const wholeBatch = (): Batch => (whole ??= playBatch({ ...small, turnLimit: 400 }));

describe('campaign report', () => {
  it('has a per-band table whose shares add up', { timeout: 180_000 }, () => {
    const batch = wholeBatch();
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

  it('summarizes runs per strategy', { timeout: 180_000 }, () => {
    const batch = wholeBatch();
    expect(batch.summaries.map((s) => s.strategy)).toEqual(['reference', 'no_worship']);
    const reference = batch.summaries[0];
    expect(reference).toMatchObject({ runs: 2, completed: 2, stuck: 0, turnLimit: 0 });
    expect(reference?.yearMin).toBeLessThanOrEqual(reference?.yearMedian ?? 0);
    expect(reference?.yearMedian).toBeLessThanOrEqual(reference?.yearMax ?? 0);
    expect(batch.summaries[1]?.failures.unity_lost).toBeGreaterThan(0);
    expect(reference?.smithVisits).toBeGreaterThan(0);
    expect(consoleText(batch)).toContain('smith visits');
  });

  it('writes the same bytes every time', { timeout: 180_000 }, () => {
    const a = playBatch(small);
    const b = playBatch(small);
    expect(jsonText(small, a)).toBe(jsonText(small, b));
    expect(markdownText(small, a)).toBe(markdownText(small, b));
    expect(consoleText(a)).toBe(consoleText(b));
    expect(markdownText(small, a)).toContain('| strategy |');
    expect(consoleText(a)).toContain('first third');
  });

  it('the finishing years count completed runs only', () => {
    const base = playRun(TICK_DRIVER.byName('reference')!, 1, 5).record;
    const runs: RunRecord[] = [base, { ...base, completed: true, stopReason: 'complete', finishYear: 30 }, { ...base, completed: true, stopReason: 'complete', finishYear: 40 }];
    expect(summarize('x', runs)).toMatchObject({ runs: 3, completed: 2, turnLimit: 1, yearMin: 30, yearMedian: 35, yearMax: 40 });
  });

  it('the command writes identical files twice', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tevah-campaign-'));
    try {
      const run = (suffix: string) => {
        execFileSync(
          process.execPath,
          ['tools/campaign/index.ts', '--seeds', '1', '--turn-limit', '12', '--strategy', 'reference', '--json', join(dir, `${suffix}.json`), '--markdown', join(dir, `${suffix}.md`)],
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
  // The gate's own command, both engines. Since decision 192 a season of the engine in ticks is 600 ticks, so its quick
  // checks play twice as many ticks as when this was written: about 85 seconds on a loaded machine (2026-12-08), past
  // vitest's default of 60. The time follows LONG_PLAY_MS of tests/unit/sim/rt/helpers.ts; every check stays.
  it('the command exits with zero when every check passes', () => {
    const out = execFileSync(process.execPath, ['tools/campaign/index.ts', '--quick'], { stdio: 'pipe' }).toString();
    expect(out).toContain('quick ok');
  }, 180_000);
});
