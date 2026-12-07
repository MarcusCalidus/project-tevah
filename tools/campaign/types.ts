import type { FailureId, SkillId, StageId, TaskId, UnityWord } from '../../src/sim/index.ts';

/** Stocks the harness watches. Each is empty when below one unit. */
export const STOCK_KEYS = ['logsPiles', 'logsSite', 'beams', 'rawTarPiles', 'rawTarSite', 'pitch', 'larder', 'stores'] as const;
export type StockKey = (typeof STOCK_KEYS)[number];
export type Stocks = Record<StockKey, number>;

/** A failure that happened while playing, and which attempt it ended. */
export interface FailureRecord {
  readonly turn: number;
  readonly kind: FailureId;
  /** `plan`: the strategy's own plan; `restart`: the reference plan after a restart of the season. */
  readonly step: 'plan' | 'restart';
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
  /** Season engine's own (path cost of a haul): see `SeasonOwnRecord`. */
  readonly maxHaulCost: number;
  readonly larderShortSeasons: number;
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
  /** Turn at the end of the run (the finishing turn when completed). */
  /** (The season engine's turn number.) */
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
}
