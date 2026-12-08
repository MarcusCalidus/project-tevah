import { FAILURES, MEMBERS, STAGES, UNITY_WORDS, rt } from '../../src/sim/index.ts';
import type { FailureId, StageId, UnityWord } from '../../src/sim/index.ts';
import { maxOf, median, minOf } from './stats.ts';
import { PRODUCT_KEYS, ROLE_KEYS, STOCK_KEYS, TIME_KEYS } from './types.ts';
import type { ProductKey, RoleKey, RunRecord, Stocks, TimeKey } from './types.ts';

/*
 * The report of the engine in ticks: what a balance pass needs to read from many runs. It is added to a strategy's
 * summary and to the Markdown report only when the runs carry the engine's own part, so the season engine's report
 * keeps every byte. Nothing here counts worship evenings or warning visits: the time at home together and the time on
 * errands are shares of time, never counts.
 */

/** The groups of time a reader looks at first. */
export const TIME_GROUPS = ['walking', 'working', 'errands', 'at_home', 'talk_comfort', 'idle'] as const;
export type TimeGroup = (typeof TIME_GROUPS)[number];

const WORK_KEYS: ReadonlySet<TimeKey> = new Set(['fell', 'hew', 'join', 'gather_tar', 'boil_tar', 'coat', 'sow', 'tend', 'reap', 'store']);

export function groupOf(key: TimeKey): TimeGroup {
  if (key === 'walk_out' || key === 'walk_home' || key === 'walk_loaded') return 'walking';
  if (WORK_KEYS.has(key)) return 'working';
  if (key === 'errand') return 'errands';
  if (key === 'at_home') return 'at_home';
  if (key === 'talk' || key === 'comfort') return 'talk_comfort';
  return 'idle';
}

/**
 * Idle reasons that say a line waits for the line before it: the material it waits for. The largest of them in a band
 * is the band's bottleneck as the harness names it.
 */
const WAITS_FOR: Partial<Record<TimeKey, string>> = {
  idle_no_timber: 'timber in the zone',
  idle_no_pile: 'logs or raw tar on piles (felling, gathering)',
  idle_no_logs: 'logs at the site (felling, hauling)',
  idle_no_beams: 'beams (hewing)',
  idle_no_raw_tar: 'raw tar at the site (gathering, hauling)',
  idle_no_pitch: 'pitch (boiling)',
  idle_skill_missing: 'a skill',
  idle_not_timber_stage: 'a timber stage',
  idle_not_coating_stage: 'the coating stage',
};

export interface TickBandSummary {
  readonly band: number;
  readonly firstYear: number;
  readonly runs: number;
  /** Share of member-ticks by what members were doing (sums to 1). */
  readonly timeShare: Record<TimeKey, number>;
  readonly groupShare: Record<TimeGroup, number>;
  /** What one member-season of each role produced, by product (member-ticks of the role ÷ the ticks of a season as the divisor). */
  readonly perMemberSeason: Record<RoleKey, Record<ProductKey, number>>;
  /** Member-seasons per season with each role (the mean crew). */
  readonly crew: Record<RoleKey, number>;
  /** The lowest each stock stood in the band, over all runs. */
  readonly low: Stocks;
  /** The median over runs of each run's lowest larder plus stores in the band. */
  readonly foodLowMedian: number;
  /** Seasons ending in each unity word, as a share. */
  readonly unityShare: Record<UnityWord, number>;
  /** Alerts (a region turning threatened) per season; regions threatened and unsafe per season. */
  readonly alertsPerSeason: number;
  /**
   * Alerts that listed somebody when they came (the game pauses on them: rules section 15), per game year and per
   * minute of play at 1× (rules section 19: "every few minutes").
   */
  readonly listingPerYear: number;
  readonly listingPerMinute: number;
  /** The share of member-ticks spent recalled (hurrying home, or home with the recall on). */
  readonly recalledShare: number;
  readonly threatenedPerSeason: number;
  readonly unsafePerSeason: number;
  /** The material most waited for, with its share of member-ticks, or null when no line waited. */
  readonly bottleneck: { readonly waitsFor: string; readonly key: TimeKey; readonly share: number } | null;
}

export interface TickSummary {
  /** Year each stage was finished: the lowest, median and highest over the runs that finished it, and how many did. */
  readonly stageYears: Record<StageId, { readonly finished: number; readonly min: number | null; readonly median: number | null; readonly max: number | null }>;
  readonly bands: readonly TickBandSummary[];
  /** Actions of the policy that the engine refused, over all runs. */
  readonly refusedActions: number;
  /** Member-ticks idle with no reason, over all runs. */
  readonly idleWithoutReasonTicks: number;
  /** Ticks played over all runs. */
  readonly ticks: number;
  /** Failures by kind over all runs: how many, how many unexpected (rules section 19: the careful player should never fail). */
  readonly failures: Record<FailureId, { readonly count: number; readonly unexpected: number }>;
}

const SEASON_TICKS = rt.SEASON_TICKS;
/** Ticks in a minute of play at 1×. */
const MINUTE_TICKS = 60 * rt.TICKS_PER_SECOND;
const round = (n: number, places = 3): number => Math.round(n * 10 ** places) / 10 ** places;
const zeros = <K extends string>(keys: readonly K[]): Record<K, number> => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;

/** The engine in ticks' summary of a strategy's runs, or null when none of them carries its part. */
export function summarizeTicks(runs: readonly RunRecord[]): TickSummary | null {
  const own = runs.filter((r) => r.rt !== undefined);
  if (own.length === 0) return null;
  const stageYears = Object.fromEntries(
    STAGES.map((stage) => {
      const years = own.map((r) => r.rt?.stageYears[stage] ?? null).filter((y): y is number => y !== null);
      return [stage, { finished: years.length, min: minOf(years), median: median(years), max: maxOf(years) }];
    }),
  ) as TickSummary['stageYears'];
  const count = Math.max(0, ...own.map((r) => r.bands.length));
  const bands: TickBandSummary[] = [];
  for (let i = 0; i < count; i++) {
    const time = zeros(TIME_KEYS);
    const roleTicks = zeros(ROLE_KEYS);
    const produced = Object.fromEntries(ROLE_KEYS.map((r) => [r, zeros(PRODUCT_KEYS)])) as Record<RoleKey, Record<ProductKey, number>>;
    const low = Object.fromEntries(STOCK_KEYS.map((k) => [k, Infinity])) as Stocks;
    const words = zeros(UNITY_WORDS);
    const foodLows: number[] = [];
    let seasons = 0;
    let alerts = 0;
    let listing = 0;
    let recalled = 0;
    let bandTicks = 0;
    let threatened = 0;
    let unsafe = 0;
    let reached = 0;
    for (const r of own) {
      const b = r.bands[i];
      if (!b?.rt) continue;
      reached += 1;
      seasons += b.seasons;
      alerts += b.rt.alerts;
      listing += b.rt.alertsListing;
      recalled += b.rt.recalled;
      bandTicks += b.rt.ticks;
      threatened += b.regionsThreatened;
      unsafe += b.regionsUnsafe;
      for (const k of TIME_KEYS) time[k] += b.rt.time[k];
      for (const k of ROLE_KEYS) {
        roleTicks[k] += b.rt.roleTicks[k];
        for (const p of PRODUCT_KEYS) produced[k][p] += b.rt.produced[k][p];
      }
      for (const k of STOCK_KEYS) low[k] = Math.min(low[k], b.rt.low[k]);
      for (const w of UNITY_WORDS) words[w] += b.unityWords[w];
      foodLows.push(b.rt.low.larder + b.rt.low.stores);
    }
    for (const k of STOCK_KEYS) if (low[k] === Infinity) low[k] = 0;
    const total = TIME_KEYS.reduce((sum, k) => sum + time[k], 0);
    const timeShare = Object.fromEntries(TIME_KEYS.map((k) => [k, total === 0 ? 0 : round(time[k] / total)])) as Record<TimeKey, number>;
    const groupShare = zeros(TIME_GROUPS);
    for (const k of TIME_KEYS) groupShare[groupOf(k)] += total === 0 ? 0 : time[k] / total;
    for (const g of TIME_GROUPS) groupShare[g] = round(groupShare[g]);
    const perMemberSeason = Object.fromEntries(
      ROLE_KEYS.map((r) => [r, Object.fromEntries(PRODUCT_KEYS.map((p) => [p, roleTicks[r] === 0 ? 0 : round((produced[r][p] * SEASON_TICKS) / roleTicks[r], 2)]))]),
    ) as Record<RoleKey, Record<ProductKey, number>>;
    const crew = Object.fromEntries(ROLE_KEYS.map((r) => [r, seasons === 0 ? 0 : round(roleTicks[r] / SEASON_TICKS / seasons, 2)])) as Record<RoleKey, number>;
    let bottleneck: TickBandSummary['bottleneck'] = null;
    for (const k of TIME_KEYS) {
      const waitsFor = WAITS_FOR[k];
      if (waitsFor === undefined || timeShare[k] <= 0) continue;
      if (bottleneck === null || timeShare[k] > bottleneck.share) bottleneck = { waitsFor, key: k, share: timeShare[k] };
    }
    bands.push({
      band: i,
      firstYear: i * 5 + 1,
      runs: reached,
      timeShare,
      groupShare,
      perMemberSeason,
      crew,
      low: Object.fromEntries(STOCK_KEYS.map((k) => [k, round(low[k], 1)])) as Stocks,
      foodLowMedian: round(median(foodLows) ?? 0, 1),
      unityShare: Object.fromEntries(UNITY_WORDS.map((w) => [w, seasons === 0 ? 0 : round(words[w] / seasons)])) as Record<UnityWord, number>,
      alertsPerSeason: seasons === 0 ? 0 : round(alerts / seasons),
      listingPerYear: seasons === 0 ? 0 : round((listing * 4) / seasons),
      listingPerMinute: bandTicks === 0 ? 0 : round((listing * MINUTE_TICKS) / bandTicks),
      recalledShare: bandTicks === 0 ? 0 : round(recalled / (bandTicks * MEMBERS.length), 4),
      threatenedPerSeason: seasons === 0 ? 0 : round(threatened / seasons),
      unsafePerSeason: seasons === 0 ? 0 : round(unsafe / seasons),
      bottleneck,
    });
  }
  return {
    stageYears,
    bands,
    refusedActions: own.reduce((sum, r) => sum + (r.rt?.refusedActions.length ?? 0), 0),
    idleWithoutReasonTicks: own.reduce((sum, r) => sum + (r.rt?.idleWithoutReasonTicks ?? 0), 0),
    ticks: own.reduce((sum, r) => sum + (r.rt?.ticks ?? 0), 0),
    failures: Object.fromEntries(
      FAILURES.map((kind) => {
        const of = own.flatMap((r) => r.failures.filter((f) => f.kind === kind));
        return [kind, { count: of.length, unexpected: of.filter((f) => f.unexpected === true).length }];
      }),
    ) as TickSummary['failures'],
  };
}

const pct = (share: number): string => String(Math.round(share * 100));
const dash = (n: number | null): string => (n === null ? '-' : String(n));

/** The roles a production table shows, with the products each makes (the rest are zero by the rules). */
const ROLE_PRODUCTS: readonly [RoleKey, readonly ProductKey[]][] = [
  ['feller', ['logs_felled', 'logs_hauled']],
  ['hauler', ['logs_hauled', 'raw_tar_hauled']],
  ['hewer', ['beams_hewn']],
  ['joiner', ['beams_joined', 'beams_hewn']],
  ['tar_gatherer', ['raw_tar_gathered']],
  ['pitch_worker', ['pitch_boiled', 'pitch_coated']],
  ['farmer', ['food_reaped', 'food_carried', 'food_stored', 'beams_hewn']],
  ['storekeeper', ['food_stored']],
];

/** The engine in ticks' sections of the Markdown report for one strategy. */
export function tickMarkdown(strategy: string, s: TickSummary, runs: readonly RunRecord[]): string[] {
  const out: string[] = [`### ${strategy}`, ''];
  out.push(
    `Ticks played: ${s.ticks}. Actions refused: ${s.refusedActions}. Member-ticks idle with no reason: ${s.idleWithoutReasonTicks}.`,
    '',
    '#### Stages: year finished',
    '',
    `| seed | ${STAGES.join(' | ')} | complete |`,
    `| ---: | ${STAGES.map(() => '---:').join(' | ')} | ---: |`,
  );
  for (const r of runs) {
    if (!r.rt) continue;
    const own = r.rt;
    out.push(`| ${r.seed} | ${STAGES.map((st) => dash(own.stageYears[st])).join(' | ')} | ${r.completed ? r.finishYear : '-'} |`);
  }
  out.push(`| median | ${STAGES.map((st) => dash(s.stageYears[st].median)).join(' | ')} | |`, '');
  out.push(
    '#### Time by band',
    '',
    'Shares of member-ticks in percent. Walking, working, errands (direct orders under way), at home (the evening and the rest, as time), talk and comfort, idle; then the material most waited for.',
    '',
    `| band | years | runs | ${TIME_GROUPS.join(' | ')} | most waited for |`,
    `| ---: | --- | ---: | ${TIME_GROUPS.map(() => '---:').join(' | ')} | --- |`,
  );
  for (const b of s.bands) {
    const wait = b.bottleneck === null ? '-' : `${b.bottleneck.waitsFor} (${pct(b.bottleneck.share)}%)`;
    out.push(`| ${b.band} | ${b.firstYear}-${b.firstYear + 4} | ${b.runs} | ${TIME_GROUPS.map((g) => pct(b.groupShare[g])).join(' | ')} | ${wait} |`);
  }
  out.push('', '#### Time in detail by band', '', 'Shares of member-ticks in percent; columns that are zero in every band are left out.', '');
  const keys = TIME_KEYS.filter((k) => s.bands.some((b) => b.timeShare[k] > 0));
  out.push(`| band | ${keys.join(' | ')} |`, `| ---: | ${keys.map(() => '---:').join(' | ')} |`);
  for (const b of s.bands) out.push(`| ${b.band} | ${keys.map((k) => pct(b.timeShare[k])).join(' | ')} |`);
  out.push('', '#### Crew and production by band', '', 'Crew: members with the role, per season. Production: units per member-season of the role.', '');
  const cols = ROLE_PRODUCTS.flatMap(([role, products]) => products.map((p) => [role, p] as const));
  out.push(
    `| band | ${ROLE_KEYS.map((r) => `${r} crew`).join(' | ')} | ${cols.map(([r, p]) => `${r}: ${p}`).join(' | ')} |`,
    `| ---: | ${ROLE_KEYS.map(() => '---:').join(' | ')} | ${cols.map(() => '---:').join(' | ')} |`,
  );
  for (const b of s.bands) {
    out.push(`| ${b.band} | ${ROLE_KEYS.map((r) => b.crew[r].toFixed(2)).join(' | ')} | ${cols.map(([r, p]) => b.perMemberSeason[r][p].toFixed(1)).join(' | ')} |`);
  }
  out.push(
    '',
    '#### Stocks, unity and alerts by band',
    '',
    'Lowest: the lowest the stock stood in any run. Food low: the median over runs of the lowest larder plus stores. Unity: share of seasons ending in each word.',
    '',
    `| band | lowest larder | lowest stores | food low (median) | ${UNITY_WORDS.map((w) => `${w} %`).join(' | ')} | alerts / season | listing somebody / year | listing somebody / minute at 1× | recalled % | threatened / season | unsafe / season |`,
    `| ---: | ---: | ---: | ---: | ${UNITY_WORDS.map(() => '---:').join(' | ')} | ---: | ---: | ---: | ---: | ---: | ---: |`,
  );
  for (const b of s.bands) {
    out.push(
      `| ${b.band} | ${b.low.larder} | ${b.low.stores} | ${b.foodLowMedian} | ${UNITY_WORDS.map((w) => pct(b.unityShare[w])).join(' | ')} | ${b.alertsPerSeason} | ${b.listingPerYear} | ${b.listingPerMinute} | ${(b.recalledShare * 100).toFixed(2)} | ${b.threatenedPerSeason} | ${b.unsafePerSeason} |`,
    );
  }
  out.push(
    '',
    '#### Failures and their restore points',
    '',
    'Unexpected: not the failure a careless policy is built to reach, nor the same failure met again at its tick, nor one on the way back from it within its year. Back to: the tick of the restore point the run went on from (year in brackets).',
    '',
    `| kind | failures | unexpected |`,
    `| --- | ---: | ---: |`,
    ...FAILURES.map((kind) => `| ${kind} | ${s.failures[kind].count} | ${s.failures[kind].unexpected} |`),
  );
  const listed = runs.flatMap((r) => r.failures.map((f) => ({ seed: r.seed, ...f })));
  if (listed.length > 0) {
    out.push('', '| seed | kind | tick (year) | back to | step | unexpected |', '| ---: | --- | --- | --- | --- | --- |');
    for (const f of listed) {
      const at = f.tick === undefined ? '-' : `${f.tick} (${rt.yearOfTick(f.tick)})`;
      const back = f.back === undefined ? 'stuck' : `${f.back} (${rt.yearOfTick(f.back)})`;
      out.push(`| ${f.seed} | ${f.kind} | ${at} | ${back} | ${f.step} | ${f.unexpected === true ? 'yes' : 'no'} |`);
    }
  }
  const refused = runs.flatMap((r) => (r.rt?.refusedActions ?? []).map((a) => ({ seed: r.seed, ...a })));
  if (refused.length > 0) {
    out.push('', '#### Refused actions (first 20)', '', '| seed | tick | action | reason |', '| ---: | ---: | --- | --- |');
    for (const a of refused.slice(0, 20)) out.push(`| ${a.seed} | ${a.tick} | ${a.action.type} | ${a.reason} |`);
  }
  out.push('');
  return out;
}

/** A few console lines for one strategy of the engine in ticks. */
export function tickConsole(strategy: string, s: TickSummary): string {
  const stages = STAGES.map((st) => `${st} ${dash(s.stageYears[st].median)}`).join(', ');
  const lines = [`${strategy} (engine in ticks): median year finished: ${stages}`];
  for (const b of s.bands) {
    const wait = b.bottleneck === null ? 'nothing' : `${b.bottleneck.waitsFor} ${pct(b.bottleneck.share)}%`;
    lines.push(
      `  years ${b.firstYear}-${b.firstYear + 4}: ${TIME_GROUPS.map((g) => `${g} ${pct(b.groupShare[g])}%`).join(', ')}; most waited for: ${wait}; food low ${b.foodLowMedian}; alerts listing somebody ${b.listingPerYear}/year, ${b.listingPerMinute}/minute at 1×; recalled ${(b.recalledShare * 100).toFixed(2)}%`,
    );
  }
  lines.push(`  refused actions ${s.refusedActions}, idle with no reason ${s.idleWithoutReasonTicks} member-ticks`);
  const failed = FAILURES.filter((k) => s.failures[k].count > 0).map((k) => `${k} ${s.failures[k].count} (${s.failures[k].unexpected} unexpected)`);
  lines.push(`  failures: ${failed.length === 0 ? 'none' : failed.join(', ')}`);
  return lines.join('\n');
}
