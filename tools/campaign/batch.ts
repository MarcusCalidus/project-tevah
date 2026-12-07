import { markdownReport, consoleReport, summarize } from './report.ts';
import type { StrategySummary } from './report.ts';
import { playRun } from './run.ts';
import type { CampaignDriver, RunDriver } from './driver.ts';
import { SEASON_DRIVER } from './season-driver.ts';
import type { Options } from './options.ts';
import type { RunRecord } from './types.ts';

export interface Batch {
  readonly runs: readonly RunRecord[];
  readonly summaries: readonly StrategySummary[];
}

/** Plays every chosen strategy on every seed. Order is fixed: strategies as listed, seeds ascending. */
export function playBatch(options: Pick<Options, 'seeds' | 'firstSeed' | 'strategies' | 'turnLimit'>, play: typeof playRun = playRun, driver: CampaignDriver = SEASON_DRIVER): Batch {
  const strategies: readonly RunDriver[] =
    options.strategies.length === 0 ? driver.strategies : options.strategies.flatMap((n) => driver.byName(n) ?? []);
  const runs: RunRecord[] = [];
  const summaries: StrategySummary[] = [];
  for (const strategy of strategies) {
    const own: RunRecord[] = [];
    for (let i = 0; i < options.seeds; i++) own.push(play(strategy, options.firstSeed + i, options.turnLimit).record);
    runs.push(...own);
    summaries.push(summarize(strategy.name, own));
  }
  return { runs, summaries };
}

/** Everything recorded, as JSON text (two spaces, a final newline). Same input, same bytes. */
export function jsonText(options: Pick<Options, 'seeds' | 'firstSeed' | 'turnLimit'>, batch: Batch): string {
  const header = { seeds: options.seeds, firstSeed: options.firstSeed, turnLimit: options.turnLimit };
  return `${JSON.stringify({ options: header, summaries: batch.summaries, runs: batch.runs }, null, 2)}\n`;
}

export function markdownText(options: Pick<Options, 'seeds' | 'firstSeed' | 'turnLimit'>, batch: Batch): string {
  const title = `Campaign harness: ${options.seeds} seeds from ${options.firstSeed}, turn limit ${options.turnLimit}`;
  return `${markdownReport(batch.summaries, batch.runs, title)}\n`;
}

export function consoleText(batch: Batch): string {
  return consoleReport(batch.summaries);
}
