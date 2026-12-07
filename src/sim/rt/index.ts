/**
 * The engine in real time (docs/rtwp-rules.md, docs/rtwp-plan.md section 4), beside the season
 * engine until it carries a whole campaign. Other layers reach its functions and values as the
 * frozen object `rt` of `src/sim/index.ts`, and its types there with the prefix `Rt`. Everything
 * here is pure: no DOM, no clock, no Math.random, and in this folder no Math function whose last
 * digit may differ between machines. States are plain JSON data.
 */

// The state and what advances it.
/** The state, its members and regions, the events, the player's actions and the results. */
export type { RtState, RtMember, RtRegion, RtEvent, RtAction, ActRefusal, ActResult, TickResult } from './types.ts';
/** newRtGame(seed): the state at tick 0, everybody at home; the commission is in `lastEvents`. */
export { newRtGame } from './newgame.ts';
/** tick(state): pure; the state one tick later with the events it tells, or a failure and no state. */
export { tick } from './tick.ts';
/** act(state, action): pure; carries out one action of the player at once, without advancing time. */
export { act } from './act.ts';
/** endSeason(state): pure; the season's end alone (rules section 14), without advancing the tick. */
export { endSeason } from './season.ts';

// The calendar (rules section 1).
/** The ticks of a second of game time and of a season. */
export { TICKS_PER_SECOND, SEASON_TICKS } from '../data/rt.ts';
/** seasonIndexOf, seasonOfTick, yearOfTick, ticksIntoSeason, endsSeason: the calendar of a tick. */
export { seasonIndexOf, seasonOfTick, yearOfTick, ticksIntoSeason, endsSeason } from './time.ts';

// The ground and the ways (rules sections 2 and 3).
/** centreOf(hex), hexAt(point), distanceMm(a, b): points in whole millimetres from the map's north-west corner. */
export { centreOf, hexAt, distanceMm } from './geometry.ts';
export type { Point } from './geometry.ts';
/** buildNetwork(explored, regions, open?), wayHome, wayBetween, wayTicks: the network of ways from home. */
export { buildNetwork, wayHome, wayBetween, wayTicks } from './network.ts';
export type { Network, RegionLike } from './network.ts';

/** The events this engine tells that the season engine has as report entries. */
export { RT_EVENT_IDS } from '../ids.ts';
export type { RtEventId } from '../ids.ts';
