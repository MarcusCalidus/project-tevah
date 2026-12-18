import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import type { FailureId, MemberId, TaskId } from '../../../../src/sim/ids.ts';
import type { FieldState, GameEvent, GameState, RegionState, ReportEntry, SeasonPlan } from '../../../../src/sim/types.ts';

/*
 * The oracle of the parity tests, frozen (step 32a; the season engine that gave the answers was deleted in step 32d). Some tests
 * of the engine in real time hold it to what the season engine gave for the same question (tier1.ts with crafts.test.ts and
 * loops.test.ts: a season of work; season.test.ts: a season's end; orders.test.ts: a warning's response; food.test.ts: the food
 * forecast). Those answers are recorded in `oracle-record.json`. A question is keyed by its kind and a fingerprint of its whole
 * input (the state and the plan), so a record never answers a question it was not made for: a changed input finds no answer and
 * fails. The record cannot be made again: the engine that made it is gone.
 */

const RECORD_URL = new URL('./oracle-record.json', import.meta.url);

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

/** The recorded answer to a question. */
function answer<T>(kind: Kind, input: unknown): T {
  const key = fingerprint(kind, input);
  cache ??= readRecord();
  const recorded = cache[kind]?.[key];
  if (recorded === undefined) throw new Error(`oracle-record.json has no answer to this ${kind} question (${key}): its input changed, or it was never recorded`);
  return recorded as T;
}

/** Tier 1's work step for these orders (the plan's other settings as given). */
export const frozenWork = (game: GameState, plan: SeasonPlan): WorkAnswer => answer('work', { game, plan });
/** Tier 1's season end for this plan, as the parity test of rules section 14 reads it. */
export const frozenSeason = (game: GameState, plan: SeasonPlan): SeasonAnswer => answer('season', { game, plan });
/** The events of tier 1's season for this plan. */
export const frozenWarn = (game: GameState, plan: SeasonPlan): WarnAnswer => answer('warn', { game, plan });
/** Tier 1's food forecast for this plan. */
export const frozenForecast = (game: GameState, plan: SeasonPlan): ForecastAnswer => answer('forecast', { game, plan });
