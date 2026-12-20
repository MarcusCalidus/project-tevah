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
import {
  FOCUS_REFUSALS,
  GATHERING_STAGES,
  IDLE_REASONS,
  LOAD_CARGOS,
  MEMBER_DOINGS,
  ORDER_KINDS,
  ORDER_NOTES,
  ORDER_REFUSALS,
  ORDER_STAGES,
  ORDER_WAITS,
  ROLE_NOTES,
  ROLE_REFUSALS,
  ROLES,
  RECALL_REFUSALS,
  ROUTINE_REFUSALS,
  RT_EVENT_IDS,
  STAY_STAGES,
} from '../ids.ts';
import { act, checkRole } from './act.ts';
import { actCampaign, newRtCampaign, returnTo, returnYears, tickCampaign } from './campaign.ts';
import { checkOrder } from './errands.ts';
import { centreOf, distanceMm, hexAt } from './geometry.ts';
import { buildNetwork, wayBetween, wayHome, wayTicks } from './network.ts';
import { newRtGame } from './newgame.ts';
import { outlook } from './outlook.ts';
import { comfortCost, eveningCost, restCost } from './staycost.ts';
import { tick } from './tick.ts';
import { endsSeason, seasonIndexOf, seasonOfTick, ticksIntoSeason, yearOfTick } from './time.ts';
import { view } from './view.ts';
import { workPlaceOf, zoneKindOf, zoneReachOf, zoneRuleOf } from './zones.ts';

/** The state, its members and regions, the routine, the events, the player's actions and the results. */
export type {
  RtState,
  RtMember,
  RtWhere,
  RtLoad,
  RtClaim,
  RtJob,
  RtField,
  RtRegion,
  RtEvent,
  RtAction,
  RtOrder,
  RtErrand,
  RtWorship,
  RtRoutine,
  RtGathering,
  RtAlert,
  ActRefusal,
  ActResult,
  TickResult,
  OrderCheck,
  RoleCheck,
} from './types.ts';
export type { RtView, RtViewAlert, RtViewMember, RtViewOrder, RtViewRoutine } from './view.ts';
export type { RtFoodForecast } from './food.ts';
export type { RtOutlookAmount, RtOutlookResult, RtRoleOutlook } from './outlook.ts';
export type { RtStayCost, RtStayLoss } from './staycost.ts';
export type { RtCampaign, RtCampaignActResult, RtCampaignTickResult, RtRestorePoint, RtSuggestion } from './campaign.ts';
export type { Point } from './geometry.ts';
export type { Network, RegionLike } from './network.ts';
export type { ZoneKind, ZoneRule } from './zones.ts';
export type {
  RtEventId,
  RoleId,
  DoingId,
  WhyId,
  LoadCargo,
  RoleRefusal,
  FocusRefusal,
  OrderKind,
  OrderStage,
  OrderWait,
  OrderRefusal,
  OrderNote,
  RoleNote,
  RecallRefusal,
  StayStage,
  GatheringStage,
  RoutineRefusal,
} from '../ids.ts';

/**
 * What every layer may use: nothing in it holds or advances a state.
 * - The calendar (rules section 1): TICKS_PER_SECOND, SEASON_TICKS; seasonIndexOf, seasonOfTick,
 *   yearOfTick, ticksIntoSeason, endsSeason.
 * - The ground (rules section 2): centreOf(hex), hexAt(point), distanceMm(a, b), points in whole
 *   millimetres from the map's north-west corner.
 * - The ways (rules section 3): buildNetwork(explored, regions, open?), wayHome, wayBetween, wayTicks.
 * - The id lists of this engine: RT_EVENT_IDS (the events it tells that the season engine has as
 *   report entries), ROLES, MEMBER_DOINGS (what a member is doing), IDLE_REASONS (why a member is
 *   idle or waiting), LOAD_CARGOS, ROLE_REFUSALS (why a role or a zone is refused),
 *   FOCUS_REFUSALS (why a skill cannot be the focus); step 20: ORDER_KINDS, ORDER_STAGES (how far an
 *   order has come), ORDER_WAITS (why it waits), ORDER_REFUSALS, ORDER_NOTES (what is said before an
 *   order is taken), STAY_STAGES (where the coming home stands), GATHERING_STAGES (talking,
 *   comforting) and ROUTINE_REFUSALS; step 21: ROLE_NOTES (what is said before a role or zone is
 *   taken) and RECALL_REFUSALS.
 * - Step 22c, what a role takes (rules sections 4 and 5): zoneRuleOf(role) (whether it works in a zone:
 *   `needed`, `optional`, `fields` or `none`), zoneKindOf(role) (the land its zone takes in: `wood`,
 *   `tar`, `fields`, `piles`, or null), workPlaceOf(role) (the hex a role without a zone works at: the
 *   `ark` hex, or `home` for the storekeeper; null for a role with a zone).
 * - Step 29b, read only: zoneReachOf(role) (the reach of the role's zone in millimetres, or null), for
 *   the map's outline of a zone.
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
  ROLES,
  MEMBER_DOINGS,
  IDLE_REASONS,
  LOAD_CARGOS,
  ROLE_REFUSALS,
  FOCUS_REFUSALS,
  ORDER_KINDS,
  ORDER_STAGES,
  ORDER_WAITS,
  ORDER_REFUSALS,
  ORDER_NOTES,
  STAY_STAGES,
  GATHERING_STAGES,
  ROUTINE_REFUSALS,
  ROLE_NOTES,
  RECALL_REFUSALS,
  zoneRuleOf,
  zoneKindOf,
  workPlaceOf,
  zoneReachOf,
});

/**
 * What makes and advances the whole state, hidden values included; only `src/app` and the tools hold it.
 * - newRtGame(seed): the state at tick 0, everybody at home and gathered for the first coming home;
 *   the commission is in `lastEvents`.
 * - tick(state): pure; the state one tick later with the events it tells, or a failure and no state.
 * - act(state, action): pure; carries out one action of the player at once, without advancing time:
 *   a design change, a member's role and zone, the skill in focus, a direct order, the routine
 *   (the worship evening's rotation, rest days, talking a disagreement through, comforting).
 * - checkOrder(state, member, order): pure; whether a direct order can be given (or its refusal) and
 *   the notes to say before it is taken (decision 64; step 21: `region_threatened`, when it is taken
 *   only with the player's yes, `confirmed`). The controller asks it for the interface.
 * - checkRole(state, member, role, zone): pure; step 21: the same for a role and its zone.
 * - outlook(state, member, role, zone): pure; step 22c: what the role with that zone would bring the
 *   member in a season at the present pace (RtRoleOutlook), the answer the view's `brings` gives once
 *   the role is given; refused as `checkRole` refuses. It reads only what the view shows.
 * - view(state): what the player may see of a state (RtView), without the hidden values. Frozen. Step
 *   22c: with the food forecast (`food`) and each member's `brings`.
 * - eveningCost(state, rotation), comfortCost(state): pure; decision 204: what the stay that arranging
 *   the worship evening with that rotation (the action `set_worship`), or taking comfort (`comfort`),
 *   would bring about now costs of a harvest, a sowing and tending (RtStayCost, RtStayLoss), or null
 *   where it costs none of them or the action is refused. Played from what the view shows; some tenths of a second
 *   at most: the controller asks once when the choice is shown and keeps the answer for that tick.
 * - restCost(state): pure; decision 234 (step 22i): the same answer (RtStayCost) for switching the rest
 *   days on (the action `set_rest` with `on`), where that calls the family home for a rest alone (rest
 *   neglected); null where it calls nobody home now or costs none of the three.
 * Step 21, the campaign with its restore points (rules section 13) and its saves (section 18):
 * - newRtCampaign(seed): a campaign at tick 0 (RtCampaign); the controller holds it.
 * - tickCampaign(campaign): pure; one tick later, a season's and a year's start kept as restore
 *   points; on a failure the campaign at the restore point the failure names, with the other points
 *   the panel offers; a complete campaign is refused.
 * - actCampaign(campaign, action): pure; `act` on the current state; the first action clears the
 *   roles suggested after a carry-over.
 * - returnTo(campaign, point): pure; back to the start of this season or of a kept year, later points
 *   discarded; null if there is no such point. returnYears(campaign): the years that can be returned to.
 * The saves of a campaign are not here but in `rtSaves` (saves.ts): reading a save of the season engine
 * runs through its loader, which the files a tick runs through may not import (closure.test.ts).
 */
export const rtEngine = Object.freeze({
  newRtGame,
  tick,
  act,
  checkOrder,
  checkRole,
  outlook,
  view,
  eveningCost,
  comfortCost,
  restCost,
  newRtCampaign,
  tickCampaign,
  actCampaign,
  returnTo,
  returnYears,
});
