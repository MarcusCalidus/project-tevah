import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { playRun } from '../../../tools/campaign/run.ts';
import { summarize } from '../../../tools/campaign/report.ts';
import type { RunRecord } from '../../../tools/campaign/types.ts';
import { TICK_DRIVER } from '../../../tools/campaign/tick-driver.ts';

/*
 * Step 32d: the season driver and its strategies are gone, and with them the report tests that played them (per-band table, per-strategy
 * summary, the byte-identical files of two batches, the seven season checks). The batch and the summary of the engine in ticks are held by
 * tick-driver.test.ts; what stays here is the finishing-year count and the command itself.
 */

describe('campaign report', () => {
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
