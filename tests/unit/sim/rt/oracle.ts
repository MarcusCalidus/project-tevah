import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { expect } from 'vitest';
import type { FailureId, MemberId, TaskId } from '../../../../src/sim/ids.ts';
import type { FieldState, GameEvent, GameState, RegionState, ReportEntry, SeasonPlan } from '../../../../src/sim/types.ts';
import { liveForecast, liveSeason, liveWarn, liveWork } from './oracle-live.ts';

/*
 * Step 32a: the oracle of the parity tests, frozen. Some tests of the engine in real time hold it to what the
 * season engine gives for the same question (tier1.ts with crafts.test.ts and loops.test.ts: a season of work;
 * season.test.ts: a season's end; orders.test.ts: a warning's response; food.test.ts: the food forecast). Those
 * answers are recorded in `oracle-record.json`, so that the tests keep their numbers once the season engine is
 * deleted (step 32d). A question is keyed by its kind and a fingerprint of its whole input (the state and the
 * plan), so a record never answers a question it was not made for: a changed input finds no answer and fails.
 *
 * Until step 32d, every answer is also worked out by the season engine (`oracle-live.ts`) and must equal the
 * record, in every run of every case: that is the test that the record equals what the season engine gives
 * today. STEP 32d deletes `oracle-live.ts`, the `live` arguments below and the comparison in `answer`; the
 * record then answers alone.
 *
 * To record anew (only for an intended change, named in the commit): delete oracle-record.json and run
 * `TEVAH_ORACLE_RECORD=1 npx vitest run --no-file-parallelism` on the five test files named above.
 */

const RECORD_URL = new URL('./oracle-record.json', import.meta.url);
const RECORDING = process.env['TEVAH_ORACLE_RECORD'] === '1';

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
type Kind = 'work' | 'season' | 'warn' | 'forecast';
type OracleRecord = Partial<Record<Kind, Record<string, Json>>>;

/** What each member's order gave in tier 1's work step: the order carried out (its task), the amount, the path cost, and the refusal if it was refused. */
export type WorkAnswer = readonly { readonly member: MemberId; readonly task: TaskId; readonly amount: number; readonly cost: number; readonly refused: ReportEntry | null }[];
/** What the parity test of a season's end reads of tier 1's next state (the regions as their statuses), or its failure. */
export type SeasonAnswer =
  | {
      readonly ok: true;
      readonly stock: GameState['stock'];
      readonly fields: readonly FieldState[];
      readonly violence: number;
      readonly timber: readonly number[];
      readonly disagreement: GameState['disagreement'];
      readonly namedEvents: number;
      readonly regions: readonly RegionState['status'][];
      readonly unity: number;
      readonly worshipNeglect: number;
      readonly restNeglect: number;
    }
  | { readonly ok: false; readonly failure: FailureId };
/** The events of tier 1's season, or its failure. */
export type WarnAnswer = { readonly ok: true; readonly events: readonly GameEvent[] } | { readonly ok: false; readonly failure: FailureId };
/** Tier 1's food forecast, the five numbers the parity test reads. */
export interface ForecastAnswer {
  readonly foodSeasons: number;
  readonly seasonsToHarvest: number;
  readonly foodLastsToHarvest: boolean;
  readonly expectedCrop: number;
  readonly foodSeasonsWithCrop: number;
}

let cache: OracleRecord | null = null;
const readRecord = (): OracleRecord => (existsSync(RECORD_URL) ? (JSON.parse(readFileSync(RECORD_URL, 'utf8')) as OracleRecord) : {});

/** The fingerprint of a question: its kind and its whole input, as JSON. */
export function fingerprint(kind: Kind, input: unknown): string {
  return createHash('sha256').update(JSON.stringify([kind, input]), 'utf8').digest('hex').slice(0, 24);
}

/** The recorded answer to a question; until step 32d also worked out live and held equal to the record. */
function answer<T>(kind: Kind, input: unknown, live: () => T): T {
  const key = fingerprint(kind, input);
  const now = JSON.parse(JSON.stringify(live())) as Json;
  if (RECORDING) {
    // One file at a time (--no-file-parallelism): read, add, write, so that the files' answers come together.
    const record = readRecord();
    const entries = { ...(record[kind] ?? {}), [key]: now };
    const sorted: OracleRecord = {};
    for (const k of ['work', 'season', 'warn', 'forecast'] as const) {
      const e = k === kind ? entries : record[k];
      if (e) sorted[k] = Object.fromEntries(Object.entries(e).sort(([a], [b]) => (a < b ? -1 : 1)));
    }
    writeFileSync(RECORD_URL, `${JSON.stringify(sorted, null, 1)}\n`);
    cache = null;
  }
  cache ??= readRecord();
  const recorded = cache[kind]?.[key];
  if (recorded === undefined) throw new Error(`oracle-record.json has no answer to this ${kind} question (${key}): its input changed, or it was never recorded`);
  // Until step 32d: the record equals what the season engine gives today.
  expect(now, `the season engine's answer to ${kind} ${key}`).toEqual(recorded);
  return recorded as T;
}

/** Tier 1's work step for these orders (the plan's other settings as given). */
export const frozenWork = (game: GameState, plan: SeasonPlan): WorkAnswer => answer('work', { game, plan }, () => liveWork(game, plan));
/** Tier 1's season end for this plan, as the parity test of rules section 14 reads it. */
export const frozenSeason = (game: GameState, plan: SeasonPlan): SeasonAnswer => answer('season', { game, plan }, () => liveSeason(game, plan));
/** The events of tier 1's season for this plan. */
export const frozenWarn = (game: GameState, plan: SeasonPlan): WarnAnswer => answer('warn', { game, plan }, () => liveWarn(game, plan));
/** Tier 1's food forecast for this plan. */
export const frozenForecast = (game: GameState, plan: SeasonPlan): ForecastAnswer => answer('forecast', { game, plan }, () => liveForecast(game, plan));
