import type { TerrainId } from '../ids.ts';

/*
 * Rule values of the engine in real time (step 18). Section numbers refer to docs/rtwp-rules.md.
 * Every number is provisional and is tuned by the balance pass (rules section 19).
 */

/** Section 1: the simulation advances in ticks of one tenth of a second of game time. */
export const TICKS_PER_SECOND = 10;
/** Section 1 (decision 168): a season lasts 30 seconds at 1×. */
export const SEASON_SECONDS = 30;
/** Section 1: the ticks of one season (300), from the two values above. */
export const SEASON_TICKS = TICKS_PER_SECOND * SEASON_SECONDS;

/** Section 2: a hex is 20 m across (flat side to flat side), in millimetres. */
export const HEX_MM = 20000;
/** Section 2: the distance between the centres of two rows of hexes, 20 m × √3 ÷ 2, as a whole number of millimetres. */
export const ROW_MM = 17321;
/** Section 2: a hex's radius (centre to corner), 20 m ÷ √3, as a whole number of millimetres. The map's north edge lies this far above the first row's centres. */
export const HEX_RADIUS_MM = 11547;

/** Section 3: a member walks 4 m a second on open ground: 400 mm a tick. */
export const WALK_MM_PER_TICK = 400;
/**
 * Section 3: the walking pace on each terrain, as a share of WALK_MM_PER_TICK: 0.85 in a wood, 0.75
 * on a hill and at a ford, 1 on open ground; `null` where nobody walks (water).
 */
export const PACE: Readonly<Record<TerrainId, number | null>> = {
  plain: 1,
  field: 1,
  forest: 0.85,
  hill: 0.75,
  water: null,
  ford: 0.75,
  tarpit: 1,
  settlement: 1,
  home: 1,
  ark: 1,
};
/** Section 3: the pace with a load, as a factor on the terrain's pace. */
export const LOADED_PACE = 0.9;
/** Section 3: the pace of a member hurrying home after a recall, as a factor on the terrain's pace. */
export const HURRY_PACE = 1.5;

/** Section 2: land within 40 m of a member is explored as the member walks. */
export const SIGHT_MM = 40000;
/** Sections 2 and 6: an `explore` order explores everything within 80 m of its target. */
export const EXPLORE_REACH_MM = 80000;

/** Section 11: a `threatened` region becomes `unsafe` at the end of the second season after the alert. */
export const THREAT_WINDOW_SEASONS = 2;
