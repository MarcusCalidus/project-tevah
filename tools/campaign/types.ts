import { MEMBERS, rt } from '../../src/sim/index.ts';
import type { FailureId, MemberId, RtAction, RtActRefusal, RtRoleId, SkillId, StageId, TaskId, UnityWord } from '../../src/sim/index.ts';

/** Stocks the harness watches. Each is empty when below one unit. */
export const STOCK_KEYS = ['logsPiles', 'logsSite', 'beams', 'rawTarPiles', 'rawTarSite', 'pitch', 'larder', 'stores'] as const;
export type StockKey = (typeof STOCK_KEYS)[number];
export type Stocks = Record<StockKey, number>;

/** A failure that happened while playing, and which attempt it ended. */
export interface FailureRecord {
  readonly turn: number;
  readonly kind: FailureId;
  /**
   * `plan`: the strategy's own plan; `restart`: the reference plan after a restart of the season. The engine in ticks:
   * `plan` for a failure the policy met in its own play, `restart` for one met again at the same tick after the
   * campaign was returned to a restore point for it.
   */
  readonly step: 'plan' | 'restart';
  /** The engine in ticks only (absent in the season engine's records): the tick of the failure. */
  readonly tick?: number;
  /** The engine in ticks only: the tick of the restore point the run went on from. */
  readonly back?: number;
  /**
   * The engine in ticks only: the failure is not the one a careless policy is built to reach (rules section 19), nor
   * the same failure met again at its tick after it: under the careful player every failure is unexpected.
   */
  readonly unexpected?: boolean;
}

/**
 * What one played unit contributed (shared by the engines; rolled back when the run returns to an earlier point).
 * `turn` is the season engine's turn number: it stays the calendar position of the unit; the year follows from it.
 */
export interface UnitRecord {
  readonly turn: number;
  readonly tasks: Record<TaskId, number>;
  /** Stocks at the end of the season. */
  readonly stocks: Stocks;
  readonly unity: UnityWord;
  readonly regionsThreatened: number;
  readonly regionsUnsafe: number;
  /** The larder would have lasted less than two seasons (the forecast before the season). */
  readonly larderShort: boolean;
  readonly started: readonly StageId[];
  readonly finished: readonly StageId[];
  readonly learned: readonly SkillId[];
}

/** Fields of the season engine alone (orders on hexes); the tick engine's driver gets a part of its own. */
export interface SeasonOwnRecord {
  /** Largest path cost of a haul order this season (0 without one). */
  readonly maxHaulCost: number;
}

/** One played season: the shared unit record and the season engine's own part. */
export type SeasonRecord = UnitRecord & SeasonOwnRecord;

/*
 * The engine in ticks: what a season of real time has that the season engine has not. Its own part sits under the key
 * `rt` of a unit, a band, a run and a summary, so that the season engine's records keep every byte they had.
 */

/**
 * Where the household's time goes, as member-ticks: every member counts once in every tick, so the values of a unit
 * add up to eight times its ticks.
 * - `walk_out`: walking without a load to work or to a pile; `walk_home`: walking home without a load (for the
 *   family, or with no work); `walk_loaded`: any walk with a load (logs, raw tar, the crop).
 * - The work at a place, by what the member was doing: `fell` … `store`.
 * - `errand`: a direct order under way (walking to it, at it, walking home from it), whatever its kind.
 * - `at_home`: the family at home together for its evening and its rest, as one share of time (never a count).
 * - `talk`, `comfort`: talking a disagreement through, comforting one another.
 * - `idle_<reason>`: idle or waiting, by the reason the roster shows; `idle_none` is idle with no reason.
 */
export const TIME_KEYS = [
  'walk_out',
  'walk_home',
  'walk_loaded',
  'fell',
  'hew',
  'join',
  'gather_tar',
  'boil_tar',
  'coat',
  'sow',
  'tend',
  'reap',
  'store',
  'errand',
  'at_home',
  'talk',
  'comfort',
  ...rt.IDLE_REASONS.map((why) => `idle_${why}` as const),
  'idle_none',
] as const;
export type TimeKey = (typeof TIME_KEYS)[number];

/** A member's standing role, or `none`. */
export const ROLE_KEYS = [...rt.ROLES, 'none'] as const;
export type RoleKey = RtRoleId | 'none';

/**
 * What the household produced, in units of the material: logs felled, loads brought to the site, beams hewn and built
 * in, raw tar gathered, pitch boiled and coated, food reaped, carried home and stored.
 */
export const PRODUCT_KEYS = [
  'logs_felled',
  'logs_hauled',
  'raw_tar_hauled',
  'beams_hewn',
  'beams_joined',
  'raw_tar_gathered',
  'pitch_boiled',
  'pitch_coated',
  'food_reaped',
  'food_carried',
  'food_stored',
] as const;
export type ProductKey = (typeof PRODUCT_KEYS)[number];

/** An action of the policy that the engine refused: a failure of the policy, never of the player. */
export interface ActionRefusalRecord {
  readonly tick: number;
  readonly action: RtAction;
  readonly reason: RtActRefusal;
}

/** The tick engine's own part of a played season. */
export interface TickUnit {
  /** Ticks played in the season: a season's ticks (rt.SEASON_TICKS), or fewer for the season in which the run ended. */
  readonly ticks: number;
  readonly time: Record<TimeKey, number>;
  /** Member-ticks with each standing role. */
  readonly roleTicks: Record<RoleKey, number>;
  /** What each role produced (by the role of the member who did the work). */
  readonly produced: Record<RoleKey, Record<ProductKey, number>>;
  /** The lowest each stock stood at the end of any tick of the season. */
  readonly low: Stocks;
  /** Regions that became threatened in the season (alerts, concerning a member or not). */
  readonly alerts: number;
  /** Of those, the alerts that listed somebody when they came (the game pauses on them). */
  readonly alertsListing: number;
  /** Member-ticks a member spent recalled (hurrying home, or home and waiting with the recall on). */
  readonly recalled: number;
}

export interface TickOwnRecord {
  readonly rt: TickUnit;
}

/** One played season of the engine in ticks: the shared unit record and its own part. */
export type TickRecord = UnitRecord & TickOwnRecord;

/** A played unit of either engine. */
export type AnyUnitRecord = SeasonRecord | TickRecord;

export const MEMBER_COUNT = MEMBERS.length;

export interface BandRecord {
  /** 0 for years 1 to 5. */
  readonly band: number;
  readonly firstYear: number;
  readonly seasons: number;
  readonly memberSeasons: Record<TaskId, number>;
  /** Stocks at the end of the band. */
  readonly stocksEnd: Stocks;
  /** Seasons in the band whose end left the stock empty. */
  readonly emptySeasons: Record<StockKey, number>;
  readonly unityWords: Record<UnityWord, number>;
  /** Region-seasons: the number of regions threatened (unsafe), summed over the seasons of the band. */
  readonly regionsThreatened: number;
  readonly regionsUnsafe: number;
  /** Season engine's own (path cost of a haul): see `SeasonOwnRecord`. Absent in a band of the engine in ticks. */
  readonly maxHaulCost?: number;
  readonly larderShortSeasons: number;
  /** The engine in ticks: its own part, summed over the band (absent in a band of the season engine). */
  readonly rt?: TickBand;
}

/** The tick engine's own part of a five-year band: the units' parts summed, and the stocks' low points. */
export interface TickBand {
  readonly ticks: number;
  readonly time: Record<TimeKey, number>;
  readonly roleTicks: Record<RoleKey, number>;
  readonly produced: Record<RoleKey, Record<ProductKey, number>>;
  readonly low: Stocks;
  readonly alerts: number;
  readonly alertsListing: number;
  readonly recalled: number;
}

/** A refusal of the simulation that is not a failure; today only `campaign_complete`. */
export interface RefusalRecord {
  readonly turn: number;
  readonly reason: 'campaign_complete';
}

/** `refused`: the simulation refused a season with a reason that is not a failure (it ends the run). */
export type StopReason = 'complete' | 'turn_limit' | 'stuck' | 'refused';

export interface RunRecord {
  readonly strategy: string;
  readonly seed: number;
  readonly completed: boolean;
  readonly stopReason: StopReason;
  /** When stuck: the failure that could not be corrected and its turn. */
  readonly stuck: { readonly kind: FailureId; readonly turn: number } | null;
  /** Turn at the end of the run (the finishing turn when completed); the season engine's turn number. */
  readonly finishTurn: number;
  /** Year of the last season played (the finishing year when completed). */
  readonly finishYear: number;
  readonly failures: readonly FailureRecord[];
  /** Seasons the simulation refused without a failure. Never a failure of the strategy: it is not counted in `failureCounts`. */
  readonly refusals: readonly RefusalRecord[];
  readonly failureCounts: Record<FailureId, number>;
  /** Turn of the season in which each stage first got material and in which it was finished. */
  readonly stages: Record<string, { readonly started: number | null; readonly finished: number | null }>;
  readonly skills: readonly { readonly skill: SkillId; readonly turn: number }[];
  readonly larderShortTurns: readonly number[];
  readonly bands: readonly BandRecord[];
  /** The engine in ticks: its own part of the run (absent in a run of the season engine). */
  readonly rt?: TickRunRecord;
}

/** The tick engine's own part of a run. */
export interface TickRunRecord {
  /** Ticks played: the state's tick at the end of the run. */
  readonly ticks: number;
  /** Ticks played in all, those played again after a return to a restore point included. */
  readonly ticksPlayed: number;
  /** The year in which each stage was finished, by the stage's finishing tick; null when it was not. */
  readonly stageYears: Record<StageId, number | null>;
  /** Actions the policy sent that the engine refused. A careful player's run has none. */
  readonly refusedActions: readonly ActionRefusalRecord[];
  /** Ticks in which a member stood idle with no reason (at most the first 20), and how many there were. */
  readonly idleWithoutReason: readonly { readonly tick: number; readonly member: MemberId }[];
  readonly idleWithoutReasonTicks: number;
}
