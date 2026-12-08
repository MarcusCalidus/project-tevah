import { TASKS, UNITY_WORDS, yearOf } from '../../src/sim/index.ts';
import type { TaskId, UnityWord } from '../../src/sim/index.ts';
import { PRODUCT_KEYS, ROLE_KEYS, STOCK_KEYS, TIME_KEYS } from './types.ts';
import type { AnyUnitRecord, BandRecord, ProductKey, RoleKey, StockKey, Stocks, TickBand, TickUnit } from './types.ts';

/** Years in one band of the report. */
export const BAND_YEARS = 5;

/** Median; the mean of the two middle values for an even count; null for no values. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const hi = sorted[mid] as number;
  return sorted.length % 2 === 1 ? hi : ((sorted[mid - 1] as number) + hi) / 2;
}

export const minOf = (values: readonly number[]): number | null => (values.length === 0 ? null : Math.min(...values));
export const maxOf = (values: readonly number[]): number | null => (values.length === 0 ? null : Math.max(...values));

/** The band (0 for years 1 to 5) a turn belongs to. */
export function bandOf(turn: number): number {
  return Math.floor((yearOf(turn) - 1) / BAND_YEARS);
}

export function zero<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
}

/** Stocks that count for "empty most often": not those that are only passed through (raw tar at the site is boiled at once). */
export const BOTTLENECK_STOCKS: readonly StockKey[] = STOCK_KEYS.filter((k) => k !== 'rawTarSite');

export const emptyStocks = (): Stocks => zero(STOCK_KEYS);
export const emptyTasks = (): Record<TaskId, number> => zero(TASKS);

/** Groups the played seasons (in turn order) into five-year bands. */
export function toBands(seasons: readonly AnyUnitRecord[]): BandRecord[] {
  const bands: BandRecord[] = [];
  let i = 0;
  while (i < seasons.length) {
    const first = seasons[i] as AnyUnitRecord;
    const band = bandOf(first.turn);
    const memberSeasons = emptyTasks();
    const empty = zero(STOCK_KEYS);
    const words = zero(UNITY_WORDS) as Record<UnityWord, number>;
    let threatened = 0;
    let unsafe = 0;
    let haul = 0;
    let short = 0;
    let count = 0;
    let last = first;
    const own: TickUnit[] = [];
    while (i < seasons.length && bandOf((seasons[i] as AnyUnitRecord).turn) === band) {
      const s = seasons[i] as AnyUnitRecord;
      for (const t of TASKS) memberSeasons[t] += s.tasks[t];
      for (const k of STOCK_KEYS) if (s.stocks[k] < 1) empty[k] += 1;
      words[s.unity] += 1;
      threatened += s.regionsThreatened;
      unsafe += s.regionsUnsafe;
      if ('maxHaulCost' in s) haul = Math.max(haul, s.maxHaulCost);
      if ('rt' in s) own.push(s.rt);
      if (s.larderShort) short += 1;
      count += 1;
      last = s;
      i += 1;
    }
    // The season engine's band keeps its keys in their order; the engine in ticks has no haul cost and adds its own part.
    const shared = { band, firstYear: band * BAND_YEARS + 1, seasons: count, memberSeasons, stocksEnd: last.stocks, emptySeasons: empty, unityWords: words, regionsThreatened: threatened, regionsUnsafe: unsafe };
    bands.push('rt' in first ? { ...shared, larderShortSeasons: short, rt: tickBand(own) } : { ...shared, maxHaulCost: haul, larderShortSeasons: short });
  }
  return bands;
}

export const emptyTime = (): Record<(typeof TIME_KEYS)[number], number> => zero(TIME_KEYS);
export const emptyRoles = (): Record<RoleKey, number> => zero(ROLE_KEYS);
export const emptyProduced = (): Record<RoleKey, Record<ProductKey, number>> =>
  Object.fromEntries(ROLE_KEYS.map((r) => [r, zero(PRODUCT_KEYS)])) as Record<RoleKey, Record<ProductKey, number>>;

/** The tick engine's parts of a band's seasons, summed; the stocks' low points are the lowest of the band. */
export function tickBand(units: readonly TickUnit[]): TickBand {
  const time = emptyTime();
  const roleTicks = emptyRoles();
  const produced = emptyProduced();
  const low = Object.fromEntries(STOCK_KEYS.map((k) => [k, Infinity])) as Stocks;
  let ticks = 0;
  let alerts = 0;
  let alertsListing = 0;
  let recalled = 0;
  for (const u of units) {
    ticks += u.ticks;
    alerts += u.alerts;
    alertsListing += u.alertsListing;
    recalled += u.recalled;
    for (const k of TIME_KEYS) time[k] += u.time[k];
    for (const r of ROLE_KEYS) {
      roleTicks[r] += u.roleTicks[r];
      for (const p of PRODUCT_KEYS) produced[r][p] += u.produced[r][p];
    }
    for (const k of STOCK_KEYS) low[k] = Math.min(low[k], u.low[k]);
  }
  for (const k of STOCK_KEYS) if (low[k] === Infinity) low[k] = 0;
  return { ticks, time, roleTicks, produced, low, alerts, alertsListing, recalled };
}

/** Which third (0, 1 or 2) of a campaign of `count` bands a band falls into. */
export function thirdOf(index: number, count: number): number {
  return Math.min(2, Math.floor((index * 3) / Math.max(1, count)));
}

export interface ThirdSummary {
  readonly third: number;
  /** The task with the most member-seasons (stay excluded), or null without any. */
  readonly topTask: TaskId | null;
  readonly topTaskShare: number;
  /** The stock that was empty at the end of most seasons, or null if none ever was. */
  readonly emptiestStock: StockKey | null;
  readonly emptiestShare: number;
  /** Share of member-seasons spent on `stay`. */
  readonly idleShare: number;
}

/** Summarizes one third over many runs: runs are given as their bands. */
export function summarizeThird(runs: readonly (readonly BandRecord[])[], third: number): ThirdSummary {
  const tasks = emptyTasks();
  const empty = zero(STOCK_KEYS);
  let seasons = 0;
  for (const bands of runs) {
    bands.forEach((b, index) => {
      if (thirdOf(index, bands.length) !== third) return;
      for (const t of TASKS) tasks[t] += b.memberSeasons[t];
      for (const k of STOCK_KEYS) empty[k] += b.emptySeasons[k];
      seasons += b.seasons;
    });
  }
  const total = TASKS.reduce((sum, t) => sum + tasks[t], 0);
  let topTask: TaskId | null = null;
  for (const t of TASKS) if (t !== 'stay' && tasks[t] > 0 && (topTask === null || tasks[t] > tasks[topTask])) topTask = t;
  let emptiest: StockKey | null = null;
  for (const k of BOTTLENECK_STOCKS) if (empty[k] > 0 && (emptiest === null || empty[k] > empty[emptiest])) emptiest = k;
  const share = (n: number, d: number) => (d === 0 ? 0 : Math.round((n / d) * 1000) / 1000);
  return {
    third,
    topTask,
    topTaskShare: topTask === null ? 0 : share(tasks[topTask], total),
    emptiestStock: emptiest,
    emptiestShare: emptiest === null ? 0 : share(empty[emptiest], seasons),
    idleShare: share(tasks.stay, total),
  };
}

export interface BandSummary {
  readonly band: number;
  readonly firstYear: number;
  /** Runs that reached this band. */
  readonly runs: number;
  /** Share of member-seasons per task (sums to 1). */
  readonly taskShare: Record<TaskId, number>;
  /** Share of seasons per unity word at the end of the season (sums to 1). */
  readonly unityShare: Record<UnityWord, number>;
  /** Mean number of regions per season that are threatened or unsafe. */
  readonly threatenedPerSeason: number;
  readonly unsafePerSeason: number;
}

/** Per five-year band over many runs; the runs are given as their bands. */
export function summarizeBands(runs: readonly (readonly BandRecord[])[]): BandSummary[] {
  const count = Math.max(0, ...runs.map((r) => r.length));
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const out: BandSummary[] = [];
  for (let i = 0; i < count; i++) {
    const tasks = emptyTasks();
    const words = zero(UNITY_WORDS) as Record<UnityWord, number>;
    let seasons = 0;
    let threatened = 0;
    let unsafe = 0;
    let reached = 0;
    for (const bands of runs) {
      const b = bands[i];
      if (!b) continue;
      reached += 1;
      seasons += b.seasons;
      threatened += b.regionsThreatened;
      unsafe += b.regionsUnsafe;
      for (const t of TASKS) tasks[t] += b.memberSeasons[t];
      for (const w of UNITY_WORDS) words[w] += b.unityWords[w];
    }
    const total = TASKS.reduce((sum, t) => sum + tasks[t], 0);
    out.push({
      band: i,
      firstYear: i * BAND_YEARS + 1,
      runs: reached,
      taskShare: Object.fromEntries(TASKS.map((t) => [t, total === 0 ? 0 : round(tasks[t] / total)])) as Record<TaskId, number>,
      unityShare: Object.fromEntries(UNITY_WORDS.map((w) => [w, seasons === 0 ? 0 : round(words[w] / seasons)])) as Record<UnityWord, number>,
      threatenedPerSeason: seasons === 0 ? 0 : round(threatened / seasons),
      unsafePerSeason: seasons === 0 ? 0 : round(unsafe / seasons),
    });
  }
  return out;
}
