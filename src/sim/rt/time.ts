import { SEASON_TICKS } from '../data/rt.ts';
import type { SeasonId } from '../ids.ts';
import { seasonOf, yearOf } from '../world.ts';

/*
 * Rules section 1: the calendar in ticks. Tick 0 is the first tick of the `sowing` season of year 1.
 * A season is SEASON_TICKS ticks; its index counts the seasons from 0, as the turn did in tier 1, and
 * is the `turn` of every seeded draw (rules section 16, tier 1 section 18).
 */

/** The index of the season a tick lies in: 0 for ticks 0 to 599, 1 for 600 to 1199, and so on (SEASON_TICKS 600). */
export function seasonIndexOf(tick: number): number {
  return Math.floor(tick / SEASON_TICKS);
}

/** The season (its id) a tick lies in. */
export function seasonOfTick(tick: number): SeasonId {
  return seasonOf(seasonIndexOf(tick));
}

/** The year a tick lies in (year 1 = ticks 0 to 2399). */
export function yearOfTick(tick: number): number {
  return yearOf(seasonIndexOf(tick));
}

/** How many ticks of its season have passed before this tick: 0 to SEASON_TICKS − 1. */
export function ticksIntoSeason(tick: number): number {
  return tick - seasonIndexOf(tick) * SEASON_TICKS;
}

/** True when advancing from this tick completes a season: the tick is the last of its season. */
export function endsSeason(tick: number): boolean {
  return ticksIntoSeason(tick) === SEASON_TICKS - 1;
}
