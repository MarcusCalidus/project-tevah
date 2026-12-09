import { FAILURES } from '../../src/sim/index.ts';
import type { FailureId } from '../../src/sim/index.ts';
import { TASKS, UNITY_WORDS, rt } from '../../src/sim/index.ts';
import { maxOf, median, minOf, summarizeBands, summarizeThird } from './stats.ts';
import type { BandSummary, ThirdSummary } from './stats.ts';
import type { RunRecord } from './types.ts';
import { summarizeTicks, tickConsole, tickMarkdown } from './rt-report.ts';
import type { TickSummary } from './rt-report.ts';

export interface StrategySummary {
  readonly strategy: string;
  readonly runs: number;
  readonly completed: number;
  readonly stuck: number;
  readonly turnLimit: number;
  /** Finishing year of the completed runs. */
  readonly yearMin: number | null;
  readonly yearMedian: number | null;
  readonly yearMax: number | null;
  /** Visits to a smith over all runs (member-seasons with the task visit_smith; section 22). */
  readonly smithVisits: number;
  /** Failures over all runs, every attempt counted. */
  readonly failures: Record<FailureId, number>;
  readonly thirds: readonly ThirdSummary[];
  /** Per five-year band over all runs (Markdown and JSON only). */
  readonly bands: readonly BandSummary[];
  /** The engine in ticks: its own summary (absent for the season engine, so that its report keeps its bytes). */
  readonly rt?: TickSummary;
}

/** Summarizes the runs of one strategy. */
export function summarize(strategy: string, runs: readonly RunRecord[]): StrategySummary {
  const years = runs.filter((r) => r.completed).map((r) => r.finishYear);
  const failures = Object.fromEntries(FAILURES.map((f) => [f, runs.reduce((sum, r) => sum + r.failureCounts[f], 0)])) as Record<FailureId, number>;
  const bands = runs.map((r) => r.bands);
  const ticks = summarizeTicks(runs);
  return {
    strategy,
    runs: runs.length,
    completed: runs.filter((r) => r.completed).length,
    stuck: runs.filter((r) => r.stopReason === 'stuck').length,
    turnLimit: runs.filter((r) => r.stopReason === 'turn_limit').length,
    yearMin: minOf(years),
    yearMedian: median(years),
    yearMax: maxOf(years),
    // Whole for the season engine; for the engine in ticks member-seasons are member-ticks ÷ rt.SEASON_TICKS, so round to two places.
    smithVisits: Math.round(runs.reduce((sum, r) => sum + r.bands.reduce((n, b) => n + b.memberSeasons.visit_smith, 0), 0) * 100) / 100,
    failures,
    thirds: [0, 1, 2].map((t) => summarizeThird(bands, t)),
    bands: summarizeBands(bands),
    ...(ticks === null ? {} : { rt: ticks }),
  };
}

const dash = (n: number | null): string => (n === null ? '-' : String(n));
const percent = (share: number): string => `${Math.round(share * 100)}%`;
const THIRD_NAMES = ['first third', 'second third', 'last third'];

const HEADER = ['strategy', 'runs', 'completed', 'stuck', 'turn limit', 'year min', 'year median', 'year max', 'smith visits', ...FAILURES];

function rowOf(s: StrategySummary): string[] {
  return [
    s.strategy,
    String(s.runs),
    String(s.completed),
    String(s.stuck),
    String(s.turnLimit),
    dash(s.yearMin),
    dash(s.yearMedian),
    dash(s.yearMax),
    String(s.smithVisits),
    ...FAILURES.map((f) => String(s.failures[f])),
  ];
}

/** One line naming the bottleneck of a third. */
export function thirdLine(t: ThirdSummary): string {
  const task = t.topTask === null ? 'no work' : `${t.topTask} (${percent(t.topTaskShare)} of member-seasons)`;
  const stock = t.emptiestStock === null ? 'none was ever empty' : `${t.emptiestStock} (empty at the end of ${percent(t.emptiestShare)} of seasons; raw tar at the site left out)`;
  return `${THIRD_NAMES[t.third]}: most work ${task}; most often empty ${stock}; idle ${percent(t.idleShare)}`;
}

const BAND_HEADER = ['band', 'years', 'runs', ...TASKS.map((t) => `${t} %`), ...UNITY_WORDS.map((w) => `${w} %`), 'threatened', 'unsafe'];

function bandRow(b: BandSummary): string[] {
  return [
    String(b.band),
    `${b.firstYear}-${b.firstYear + 4}`,
    String(b.runs),
    ...TASKS.map((t) => String(Math.round(b.taskShare[t] * 100))),
    ...UNITY_WORDS.map((w) => String(Math.round(b.unityShare[w] * 100))),
    b.threatenedPerSeason.toFixed(2),
    b.unsafePerSeason.toFixed(2),
  ];
}

/** The per-band table of one strategy as Markdown. */
export function bandTable(s: StrategySummary): string[] {
  return [
    `| ${BAND_HEADER.join(' | ')} |`,
    `| ${BAND_HEADER.map((_, i) => (i === 0 ? '---' : '---:')).join(' | ')} |`,
    ...s.bands.map((b) => `| ${bandRow(b).join(' | ')} |`),
  ];
}

/** The console table, as plain text with aligned columns. */
export function consoleTable(summaries: readonly StrategySummary[]): string {
  const rows = [HEADER, ...summaries.map(rowOf)];
  const widths = HEADER.map((_, i) => Math.max(...rows.map((r) => (r[i] as string).length)));
  const line = (r: readonly string[]): string => r.map((c, i) => (i === 0 ? c.padEnd(widths[i] as number) : c.padStart(widths[i] as number))).join('  ');
  return [line(HEADER), widths.map((w) => '-'.repeat(w)).join('  '), ...rows.slice(1).map(line)].join('\n');
}

export function consoleReport(summaries: readonly StrategySummary[]): string {
  const sections = summaries.map((s) => [s.strategy, ...s.thirds.map((t) => `  ${thirdLine(t)}`)].join('\n'));
  const ticks = summaries.flatMap((s) => (s.rt ? [tickConsole(s.strategy, s.rt)] : []));
  const rt = ticks.length === 0 ? '' : `\nEngine in ticks\n\n${ticks.join('\n\n')}\n`;
  return `${consoleTable(summaries)}\n\nBottlenecks\n\n${sections.join('\n\n')}\n${rt}`;
}

/** The same tables as Markdown, for a balance report. */
export function markdownReport(summaries: readonly StrategySummary[], runs: readonly RunRecord[], title: string): string {
  const table = [`| ${HEADER.join(' | ')} |`, `| ${HEADER.map((_, i) => (i === 0 ? '---' : '---:')).join(' | ')} |`, ...summaries.map((s) => `| ${rowOf(s).join(' | ')} |`)];
  const out = [`# ${title}`, '', ...table, '', '## Bottlenecks', ''];
  for (const s of summaries) out.push(`### ${s.strategy}`, '', ...s.thirds.map((t) => `- ${thirdLine(t)}`), '');
  out.push(
    '## Per five-year band',
    '',
    'Task columns: share of member-seasons. Unity columns: share of seasons ending in that word. Threatened and unsafe: mean number of regions per season. Over all runs of the strategy that reached the band.',
    '',
  );
  for (const s of summaries) out.push(`### ${s.strategy}`, '', ...bandTable(s), '');
  if (summaries.some((s) => s.rt)) {
    out.push(
      '## Engine in ticks',
      '',
      `One unit is a season of ${rt.SEASON_TICKS} ticks. Time is counted in member-ticks: each of the eight members once in every tick. No count of worship evenings or warning visits is kept: the time at home together and the time on errands are shares of time.`,
      '',
    );
    for (const s of summaries) if (s.rt) out.push(...tickMarkdown(s.strategy, s.rt, runs.filter((r) => r.strategy === s.strategy)));
  }
  const stuck = runs.filter((r) => r.stopReason === 'stuck');
  if (stuck.length > 0) {
    out.push('## Stuck runs', '', '| strategy | seed | failure | turn |', '| --- | ---: | --- | ---: |');
    for (const r of stuck) out.push(`| ${r.strategy} | ${r.seed} | ${r.stuck?.kind ?? '-'} | ${r.stuck?.turn ?? '-'} |`);
    out.push('');
  }
  return out.join('\n');
}
