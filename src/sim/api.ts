import type { Campaign } from './campaign.ts';
import { currentStage as stageOf, stageAmount as amountOf, stageList as listOf } from './design.ts';
import type { MemberId, SectionId, StageId, UnityWord } from './ids.ts';
import { checkOrder as check, ordersAt as ordersOn } from './orders.ts';
import { orderOutlook as outlookOf } from './outlook.ts';
import type { OutlookResult } from './outlook.ts';
import { forecast as forecastOf, isThreatened as threatened, skillStatus as skillsOf, stageStatus as stagesOf, unityWord as wordOf } from './queries.ts';
import type { Forecast, SkillInfo, StageInfo } from './queries.ts';
import type { DesignValues, GameState, Order, OrderCheck, SeasonPlan } from './types.ts';
import { designMissing as missingOf, designNeeded as neededOf, playerView as viewOf, talkPossible as talkOf } from './view.ts';
import type { PlayerView } from './view.ts';
import { comfortPossible as comfortOf, emptyPlan as empty, seasonPlan as seasonPlanOf } from './work.ts';
import { deepFreeze, owned, pathTo as pathOf } from './world.ts';

/*
 * The questions the interface asks, as the public surface exposes them: each takes a state or a
 * campaign (its current state), never needs a hidden field from the caller, and returns frozen data.
 * Values handed in are never changed; one that is not frozen is copied first.
 */

/** A state, or a campaign whose current state is meant. */
export type Source = GameState | Campaign;

function stateOf(source: Source): GameState {
  return owned('current' in source ? source.current : source);
}

/** Section 5: whether a member can be given an order now (with path cost d), or the refusal reason. */
export function checkOrder(source: Source, member: MemberId, order: Order): OrderCheck {
  return deepFreeze(check(stateOf(source), member, order));
}

/** The orders that fit a hex, each with its check. */
export function ordersAt(source: Source, member: MemberId, hex: number): readonly { readonly order: Order; readonly check: OrderCheck }[] {
  return deepFreeze(ordersOn(stateOf(source), member, hex));
}

/** Section 11: whether a hex lies in a threatened region. */
export function isThreatened(source: Source, hex: number): boolean {
  return threatened(stateOf(source), hex);
}

/** Section 2: the cheapest path from the site to a hex and its cost d, or null. */
export function pathTo(source: Source, hex: number): { readonly cost: number; readonly path: readonly number[] } | null {
  return deepFreeze(pathOf(stateOf(source), hex));
}

/**
 * Section 20 (decision 104): what one order of a member is expected to give and take this season,
 * with the rest of the plan as it stands; or the refusal reason, as `checkOrder` gives it.
 */
export function orderOutlook(source: Source, plan: SeasonPlan, member: MemberId, order: Order): OutlookResult {
  return deepFreeze(outlookOf(stateOf(source), plan, member, order));
}

/** A forecast for a plan without resolving it. */
export function forecast(source: Source, plan: SeasonPlan): Forecast {
  return deepFreeze(forecastOf(stateOf(source), plan));
}

/** Section 12: the word for family unity. */
export function unityWord(source: Source): UnityWord {
  return wordOf(stateOf(source));
}

/** Section 6: every skill with its progress and whether it can be the focus. */
export function skillStatus(source: Source): readonly SkillInfo[] {
  return deepFreeze(skillsOf(stateOf(source)));
}

/** Section 7: the stages of the current design with their progress. */
export function stageStatus(source: Source): readonly StageInfo[] {
  return deepFreeze(stagesOf(stateOf(source)));
}

/** Section 7: the stage being built, or null when all are finished. */
export function currentStage(source: Source): StageId | null {
  return stageOf(stateOf(source));
}

/** Section 8: the section that must be set before the current stage can be worked on, or null. */
export function designNeeded(source: Source): SectionId | null {
  return neededOf(stateOf(source));
}

/**
 * Section 8: every section that must still be set before the current stage can be worked on, the
 * hull first; empty when it can be. While the frame waits: the hull, the entrance, or both (decision 91).
 */
export function designMissing(source: Source): readonly SectionId[] {
  return deepFreeze(missingOf(stateOf(source)));
}

/** Section 4: whether `comfort` can be chosen this season. */
export function comfortPossible(source: Source): boolean {
  return comfortOf(stateOf(source));
}

/** Section 4: whether `talk` can be chosen this season. */
export function talkPossible(source: Source): boolean {
  return talkOf(stateOf(source));
}

/** Section 21: the player's view of a state or of a campaign's current state. */
export function playerView(source: Source): PlayerView {
  return deepFreeze(viewOf(stateOf(source)));
}

/** Sections 7 and 8: the amount a stage needs in a design, or null while its section or the hull is not set. */
export function stageAmount(design: DesignValues, stage: StageId): number | null {
  return amountOf(design, stage);
}

/** Section 7: the stages of a design, in build order. */
export function stageList(design: DesignValues): readonly StageId[] {
  return deepFreeze(listOf(design));
}

/** Section 4: a plan with only rest days kept (decision 89): no worship evening, no focus, everybody stays. */
export function emptyPlan(): SeasonPlan {
  return deepFreeze(empty());
}

/**
 * Section 4: the plan a new season starts with, after `previous` (decision 123): rest days kept, no
 * worship evening, everybody stays, and the skill in focus kept from `previous` until it is learned
 * or the player changes it. With `previous` null (a new campaign), no focus.
 */
export function seasonPlan(source: Source, previous: SeasonPlan | null): SeasonPlan {
  return deepFreeze(seasonPlanOf(stateOf(source), previous));
}
