import { OFFERED_YEARS, RESTORE_SEASONS, THREAT_WINDOW_SEASONS } from '../data/rt.ts';
import { SEASONS_PER_YEAR } from '../data/time.ts';
import type { MemberId, RoleId } from '../ids.ts';
import type { Failure } from '../types.ts';
import { deepFreeze, owned } from '../world.ts';
import { act } from './act.ts';
import type { Point } from './geometry.ts';
import { newRtGame } from './newgame.ts';
import { tick } from './tick.ts';
import { seasonIndexOf, ticksIntoSeason, yearOfTick } from './time.ts';
import type { ActRefusal, RtAction, RtEvent, RtState } from './types.ts';

/*
 * Step 21, rules section 13: a campaign in real time with its restore points. Plain data; every
 * function here is pure and returns frozen data.
 */

/** The format of a saved campaign in real time (saves.ts). Format 5 is the season engine's last. */
export const RT_FORMAT_VERSION = 6;

/**
 * A role the game suggests for a member after a campaign of the season engine was carried over
 * (saves.ts): the role that fits the order the member had last, with its zone. Not set: the player
 * sets it, or not; the first action of the player clears every suggestion.
 */
export interface RtSuggestion {
  readonly member: MemberId;
  readonly role: RoleId;
  readonly zone: Point | null;
}

/**
 * A campaign in real time (rules section 13): the state the player works on, the state at the start of
 * each of the last RESTORE_SEASONS seasons (oldest first; the last is the start of the current season)
 * and at the start of every year kept (oldest first, for good), and the roles suggested after a
 * campaign was carried over from the season engine.
 */
export interface RtCampaign {
  readonly formatVersion: number;
  readonly current: RtState;
  readonly seasonStarts: readonly RtState[];
  readonly yearStarts: readonly RtState[];
  readonly suggested: readonly RtSuggestion[];
}

/** A restore point the player may return to: the start of this season, or the start of a year by its number (1 is the first). */
export type RtRestorePoint = { readonly kind: 'season' } | { readonly kind: 'year'; readonly year: number };

/**
 * The result of `tickCampaign`: the campaign one tick later with the events the tick told; or a
 * failure, with the campaign returned to the restore point the failure names (later points discarded)
 * and the other restore points the panel offers; or a refusal: a complete campaign has no next tick.
 */
export type RtCampaignTickResult =
  | { readonly ok: true; readonly campaign: RtCampaign; readonly events: readonly RtEvent[] }
  | { readonly ok: false; readonly failure: Failure; readonly campaign: RtCampaign; readonly offers: readonly RtRestorePoint[] }
  | { readonly ok: false; readonly refusal: 'campaign_complete'; readonly campaign: RtCampaign };

export type RtCampaignActResult = { readonly ok: true; readonly campaign: RtCampaign } | { readonly ok: false; readonly reason: ActRefusal };

/** A new campaign in real time: the state at tick 0, which is the start of the first season and of year 1. */
export function newRtCampaign(seed: number): RtCampaign {
  const state = newRtGame(seed);
  return deepFreeze({ formatVersion: RT_FORMAT_VERSION, current: state, seasonStarts: [state], yearStarts: [state], suggested: [] });
}

/** A campaign that starts from a given state (for tests and the tools): its only restore point is that state. */
export function rtCampaignFromState(input: RtState): RtCampaign {
  const state = owned(input);
  return deepFreeze({ formatVersion: RT_FORMAT_VERSION, current: state, seasonStarts: [state], yearStarts: [state], suggested: [] });
}

/**
 * A campaign handed in, as the core may keep it (`owned`), part by part: a caller that replaced only
 * the current state (`{ ...campaign, current }`) does not have every restore point copied on every tick.
 */
function ownedCampaign(input: RtCampaign): RtCampaign {
  return deepFreeze({
    formatVersion: input.formatVersion,
    current: owned(input.current),
    seasonStarts: owned(input.seasonStarts),
    yearStarts: owned(input.yearStarts),
    suggested: owned(input.suggested),
  });
}

/** Whether a state stands at the first tick of a season, and of a year. */
const seasonStart = (s: RtState): boolean => ticksIntoSeason(s.tick) === 0;
const yearStart = (s: RtState): boolean => seasonStart(s) && seasonIndexOf(s.tick) % SEASONS_PER_YEAR === 0;

/**
 * The campaign at a restore point: `state` is current, and every point after it is discarded
 * (rules section 13); the point itself stays, so that a later return to the start of this season
 * finds it. A return across a year's start (a member in danger whose alert came in the year before)
 * discards that year's point too: it lies ahead of the state returned to, and is kept anew when the
 * year begins again (`tickCampaign`). No earlier year's point is ever discarded by a failure.
 */
function backTo(campaign: RtCampaign, point: RtState, current: RtState = point): RtCampaign {
  const seasons = campaign.seasonStarts.filter((s) => s.tick < point.tick);
  const years = campaign.yearStarts.filter((s) => s.tick <= point.tick);
  return {
    formatVersion: campaign.formatVersion,
    current,
    seasonStarts: [...seasons, point].slice(-RESTORE_SEASONS),
    yearStarts: yearStart(point) && !years.some((s) => s.tick === point.tick) ? [...years, point] : years,
    suggested: [],
  };
}

/** The start of the current season (always kept). */
function thisSeason(campaign: RtCampaign): RtState {
  return campaign.seasonStarts[campaign.seasonStarts.length - 1] ?? campaign.current;
}

/**
 * Rules section 13: where a failure returns the game to, and what else the panel offers.
 * - `member_in_danger`: the moment the alert of its region appeared, the start of the season that
 *   began with it, with the alert up and the whole window ahead. Its region becomes unsafe at the end
 *   of season `changeAt`, so the alert came at the end of season `changeAt − THREAT_WINDOW_SEASONS`.
 *   Where that point is not kept (a campaign carried over from the season engine keeps one season's
 *   start), the earliest kept after it. The panel also offers the start of the year returned into
 *   and of the year before, where they are kept and are not that same point (the lead's decision of
 *   2026-12-08, the review of step 21: a player who let a member be sealed in can go back to before
 *   it). The start of the failure's own year is offered so whenever the alert came in that year; when
 *   it came in the year before, the return discards that point (`backTo`).
 * - `design_mismatch`: the start of the current season, with the design as the player has it now, so
 *   that it can be corrected.
 * - `food_out`, `unity_lost`: the start of that season; the panel also offers the start of this year
 *   and of the year before, where they are kept and are not that same point.
 */
function restored(campaign: RtCampaign, failure: Failure): { readonly campaign: RtCampaign; readonly offers: RtRestorePoint[] } {
  const current = campaign.current;
  const start = thisSeason(campaign);
  if (failure.id === 'member_in_danger') {
    const region = current.regions.find((r) => r.id === failure.params.region);
    const season = (region?.changeAt ?? seasonIndexOf(current.tick)) - THREAT_WINDOW_SEASONS + 1;
    const point = campaign.seasonStarts.find((s) => seasonIndexOf(s.tick) >= season) ?? start;
    const back = backTo(campaign, point);
    return { campaign: back, offers: yearsOffered(back, point) };
  }
  if (failure.id === 'design_mismatch') {
    return { campaign: backTo(campaign, start, { ...start, design: current.design }), offers: [] };
  }
  const back = backTo(campaign, start);
  return { campaign: back, offers: yearsOffered(back, start) };
}

/**
 * The years the failure panel offers besides the point returned to: the start of the year of `point`
 * and of the years before it (OFFERED_YEARS in all), where the campaign after the return keeps them
 * and they are not `point` itself; the latest first.
 */
function yearsOffered(back: RtCampaign, point: RtState): RtRestorePoint[] {
  const year = yearOfTick(point.tick);
  const offers: RtRestorePoint[] = [];
  for (let y = year; y > year - OFFERED_YEARS && y >= 1; y--) {
    const kept = back.yearStarts.find((s) => yearOfTick(s.tick) === y);
    if (kept && kept.tick !== point.tick) offers.push({ kind: 'year', year: y });
  }
  return offers;
}

/**
 * Rules sections 13 and 14: the campaign one tick later. At the first tick of a season the state is
 * kept as a restore point (the last RESTORE_SEASONS of them), and at the first tick of a year for
 * good. On a failure the campaign returns to the restore point the failure names (`restored`), with
 * the later points discarded; the same actions from there fail again at the same tick, so the player
 * has to change something. A complete campaign has no next tick (refused; a return to an earlier
 * year is still possible). Pure.
 */
export function tickCampaign(input: RtCampaign): RtCampaignTickResult {
  const campaign = ownedCampaign(input);
  if (campaign.current.complete) return deepFreeze({ ok: false, refusal: 'campaign_complete', campaign });
  const result = tick(campaign.current);
  if (!result.ok) {
    const back = restored(campaign, result.failure);
    return deepFreeze({ ok: false, failure: result.failure, campaign: back.campaign, offers: back.offers });
  }
  const next = result.state;
  const seasons = seasonStart(next) ? [...campaign.seasonStarts, next].slice(-RESTORE_SEASONS) : campaign.seasonStarts;
  const years = yearStart(next) ? [...campaign.yearStarts, next] : campaign.yearStarts;
  return deepFreeze({ ok: true, campaign: { ...campaign, current: next, seasonStarts: seasons, yearStarts: years }, events: result.events });
}

/** Rules section 4: an action of the player on the current state (`act`); the first that is taken clears the suggested roles. Pure. */
export function actCampaign(input: RtCampaign, action: RtAction): RtCampaignActResult {
  const campaign = ownedCampaign(input);
  const result = act(campaign.current, action);
  if (!result.ok) return deepFreeze({ ok: false, reason: result.reason });
  return deepFreeze({ ok: true, campaign: { ...campaign, current: result.state, suggested: [] } });
}

/** Rules section 13: the years whose start the player can return to, oldest first. */
export function returnYears(campaign: RtCampaign): number[] {
  return deepFreeze(campaign.yearStarts.map((s) => yearOfTick(s.tick)));
}

/**
 * Rules section 13: back to the start of this season, or of a year that is kept (this year or an
 * earlier one), at any time, also once the campaign is complete. Everything comes back as it stood
 * then, roles and routine included, and the later restore points are discarded. Null when there is
 * no such point. Pure.
 */
export function returnTo(input: RtCampaign, point: RtRestorePoint): RtCampaign | null {
  const campaign = ownedCampaign(input);
  if (point.kind === 'season') return deepFreeze(backTo(campaign, thisSeason(campaign)));
  if (point.kind !== 'year' || !Number.isInteger(point.year)) return null;
  const state = campaign.yearStarts.find((s) => yearOfTick(s.tick) === point.year);
  return state ? deepFreeze(backTo(campaign, state)) : null;
}
