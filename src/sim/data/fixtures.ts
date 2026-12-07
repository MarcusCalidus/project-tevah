import type { StageId, TaskId } from '../ids.ts';

/*
 * Tuning of the prepared states (fixtures) for tests and measurements. These are not rules of the
 * game; they live here so that every number has one place.
 */

/** Fixtures: the campaign seed from which the prepared states are played with the reference strategy. */
export const FIXTURE_SEED = 7;
/** Fixtures: the turn of the `early` state (growing season of year 3). */
export const FIXTURE_EARLY_TURN = 9;
/** Fixtures: the reference strategy stops after this many turns if the campaign has not ended. */
export const REFERENCE_TURN_LIMIT = 400;
/**
 * Fixtures: the stage that the `stage_end` fixture's season finishes. The hull's frame: an early
 * stage that is neither the campaign's last nor the compartments (whose season brings Lamech's death).
 */
export const FIXTURE_STAGE_END: StageId = 'frame';
/**
 * Fixtures: orders that the plans of `stage_end` and `lamech` leave out of the reference strategy's
 * plan (the member stays instead), so that no warning's response and no smith's offer or repair
 * falls into that season. Their worship evening is left out too.
 */
export const FIXTURE_QUIET_TASKS: readonly TaskId[] = ['warn', 'visit_smith'];
