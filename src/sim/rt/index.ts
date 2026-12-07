/**
 * The engine in real time (docs/rtwp-rules.md, docs/rtwp-plan.md section 4), beside the season
 * engine until it carries a whole campaign. Its surface is two frozen objects, which
 * `src/sim/index.ts` exports, and its types, which it exports with the prefix `Rt`. Everything here
 * is pure: no DOM, no clock, no Math.random, and in this folder no Math function whose last digit
 * may differ between machines. States are plain JSON data.
 *
 * `endSeason` (season.ts) is not part of the surface: a caller that used it beside `tick` would end
 * a season twice. Tests import it from its file.
 */

import { SEASON_TICKS, TICKS_PER_SECOND } from '../data/rt.ts';
import { RT_EVENT_IDS } from '../ids.ts';
import { act } from './act.ts';
import { centreOf, distanceMm, hexAt } from './geometry.ts';
import { buildNetwork, wayBetween, wayHome, wayTicks } from './network.ts';
import { newRtGame } from './newgame.ts';
import { tick } from './tick.ts';
import { endsSeason, seasonIndexOf, seasonOfTick, ticksIntoSeason, yearOfTick } from './time.ts';

/** The state, its members and regions, the events, the player's actions and the results. */
export type { RtState, RtMember, RtRegion, RtEvent, RtAction, ActRefusal, ActResult, TickResult } from './types.ts';
export type { Point } from './geometry.ts';
export type { Network, RegionLike } from './network.ts';
export type { RtEventId } from '../ids.ts';

/**
 * What every layer may use: nothing in it holds or advances a state.
 * - The calendar (rules section 1): TICKS_PER_SECOND, SEASON_TICKS; seasonIndexOf, seasonOfTick,
 *   yearOfTick, ticksIntoSeason, endsSeason.
 * - The ground (rules section 2): centreOf(hex), hexAt(point), distanceMm(a, b), points in whole
 *   millimetres from the map's north-west corner.
 * - The ways (rules section 3): buildNetwork(explored, regions, open?), wayHome, wayBetween, wayTicks.
 * - RT_EVENT_IDS: the events this engine tells that the season engine has as report entries.
 */
export const rt = Object.freeze({
  TICKS_PER_SECOND,
  SEASON_TICKS,
  seasonIndexOf,
  seasonOfTick,
  yearOfTick,
  ticksIntoSeason,
  endsSeason,
  centreOf,
  hexAt,
  distanceMm,
  buildNetwork,
  wayHome,
  wayBetween,
  wayTicks,
  RT_EVENT_IDS,
});

/**
 * What makes and advances the whole state, hidden values included; only `src/app` and the tools hold it.
 * - newRtGame(seed): the state at tick 0, everybody at home; the commission is in `lastEvents`.
 * - tick(state): pure; the state one tick later with the events it tells, or a failure and no state.
 * - act(state, action): pure; carries out one action of the player at once, without advancing time.
 */
export const rtEngine = Object.freeze({ newRtGame, tick, act });
