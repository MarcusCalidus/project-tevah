import type { FailureId } from '../../src/sim/index.ts';
import type { AnyUnitRecord, FailureRecord, RefusalRecord, RunRecord, TickRunRecord } from './types.ts';

/**
 * The seam between the harness (command line, batches, reports, statistics, failure accounting) and an engine.
 * Everything in `tools/campaign` outside a `*-driver.ts` file and `strategies.ts` plays through these types
 * and names no function of an engine. One implementation: `tick-driver.ts` (the season engine's `season-driver.ts` was deleted in step 32d).
 */

/**
 * What one `advance` call did. One call is one recording unit: for the season engine, one attempt at a
 * season (the plan, and when it fails, the restart and perhaps the return to the start of the year); for the
 * engine in ticks, one season (rt.SEASON_TICKS ticks, or the part of it that was played when the run ended); a failure
 * returns the run to a restore point and plays no unit (`rollbackTo` takes out the units from its season on).
 *
 * - `playing`: the run goes on. `unit` is the played unit, if one was played.
 * - `complete`: the campaign is finished.
 * - `limit`: the turn limit was reached.
 * - `stuck`: a failure could not be corrected; `stuck` says which and when.
 * - `refused`: the engine refused a unit without a failure; `refusal` says why (it ends the run).
 */
export interface StepOutcome {
  readonly status: 'playing' | 'complete' | 'limit' | 'stuck' | 'refused';
  /** Failures that happened in this call, in order. */
  readonly failures: readonly FailureRecord[];
  /** The unit played in this call, null when none was. */
  readonly unit: AnyUnitRecord | null;
  /** The run went back to an earlier point: units from this turn on are taken out of the record. Null when it did not. */
  readonly rollbackTo: number | null;
  readonly refusal: RefusalRecord | null;
  readonly stuck: { readonly kind: FailureId; readonly turn: number } | null;
}

/** One campaign being played under one strategy. */
export interface RunSession {
  /** Plays one recording unit and says what happened. After a status other than `playing`, no more calls. */
  advance(): StepOutcome;
  /** The campaign is finished (a refusal because it is finished does not count: the loop stops first). */
  completed(): boolean;
  /** The calendar position now: the turn number and the year of the last unit played (the finishing year when completed). */
  position(): { readonly turn: number; readonly year: number };
  /** The campaign as text, for the determinism check (two runs of one seed are compared byte for byte). */
  serialize(): string;
  /** The engine's own part of the run record, for an engine that has one (the engine in ticks). */
  own?(): TickRunRecord;
}

/** An engine under one named strategy (or policy): what the harness needs to play one campaign with it. */
export interface RunDriver {
  readonly name: string;
  readonly description: string;
  /** Starts a campaign from a seed. `turnLimit` is the unit count after which the run stops. */
  open(seed: number, turnLimit: number): RunSession;
}

/** An engine with the strategies it offers. */
export interface CampaignDriver {
  /** Names the engine, for reports. */
  readonly engine: string;
  /** The strategies the batches and reports play, in their fixed order. */
  readonly strategies: readonly RunDriver[];
  /** A strategy by name: those listed above and those the quick checks add (`quickOnly`). */
  byName(name: string): RunDriver | undefined;
}

/** What a played run hands back: its record and the campaign as text. */
export interface RunResult {
  readonly record: RunRecord;
  readonly serialized: string;
}
