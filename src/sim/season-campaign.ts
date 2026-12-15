import { SEASONS_PER_YEAR } from './data/time.ts';
import { setDesign } from './design.ts';
import type { SectionValues } from './design.ts';
import type { DesignRefusal, SeasonRefusal, SectionId } from './ids.ts';
import { FORMAT_VERSION } from './campaign.ts';
import type { Campaign } from './campaign.ts';
import { deepFreeze, owned, yearOf } from './world.ts';
import { newGame } from './newgame.ts';
import { resolveSeason } from './resolve.ts';
import type { Failure, GameEvent, ReportEntry, SeasonPlan } from './types.ts';

/*
 * The season half of the campaign (step 32a): what plays a campaign of the season engine on. Split from
 * campaign.ts, which keeps what a stored game needs to load (the format, the migrations, reading and
 * writing), so that loading an old save no longer imports the season's resolution. Step 32d deletes this
 * file with the season engine.
 */

/** A new campaign from a seed, at turn 0, with the restore point of year 1. */
export function newCampaign(seed: number): Campaign {
  const state = newGame(seed);
  return deepFreeze({ formatVersion: FORMAT_VERSION, current: state, seasonStart: state, restorePoints: [state] });
}

export type EndSeasonResult =
  | {
      readonly ok: true;
      readonly campaign: Campaign;
      readonly report: readonly ReportEntry[];
      readonly events: readonly GameEvent[];
    }
  | { readonly ok: false; readonly failure: Failure; readonly campaign: Campaign }
  | { readonly ok: false; readonly refusal: SeasonRefusal; readonly campaign: Campaign };

/**
 * Ends the season with a plan. On a failure the campaign is returned unchanged with the failure.
 * A campaign that is complete is returned unchanged with the refusal `campaign_complete`.
 */
export function endSeason(input: Campaign, plan: SeasonPlan): EndSeasonResult {
  const campaign = owned(input);
  if (campaign.current.complete) return deepFreeze({ ok: false, refusal: 'campaign_complete', campaign });
  const result = resolveSeason(campaign.current, plan);
  if (!result.ok) return deepFreeze({ ok: false, failure: result.failure, campaign });
  const next = result.state;
  let restorePoints = campaign.restorePoints;
  if (next.turn % SEASONS_PER_YEAR === 0) {
    restorePoints = [...campaign.restorePoints.slice(0, yearOf(next.turn) - 1), next];
  }
  return deepFreeze({
    ok: true,
    campaign: { formatVersion: campaign.formatVersion, current: next, seasonStart: next, restorePoints },
    report: result.report,
    events: result.events,
  });
}

/** Section 8: a design change on the current state. */
export function changeDesign(
  campaign: Campaign,
  section: SectionId,
  values: SectionValues,
): { readonly ok: true; readonly campaign: Campaign } | { readonly ok: false; readonly reason: DesignRefusal } {
  const own = owned(campaign);
  const result = setDesign(own.current, section, values);
  if (!result.ok) return result;
  return deepFreeze({ ok: true, campaign: { ...own, current: result.state } });
}

/** Back to the state at the start of the current season (drops design changes made since). */
export function restartSeason(campaign: Campaign): Campaign {
  const own = owned(campaign);
  return deepFreeze({ ...own, current: own.seasonStart });
}

/** The years the player can return to (each has a restore point). */
export function restoreYears(campaign: Campaign): number[] {
  return deepFreeze(campaign.restorePoints.map((_, i) => i + 1));
}

/** Section 15: back to the start of an earlier year. Later restore points are discarded. `null` if there is none. */
export function returnToYear(input: Campaign, year: number): Campaign | null {
  const campaign = owned(input);
  const state = campaign.restorePoints[year - 1];
  if (!Number.isInteger(year) || !state) return null;
  return deepFreeze({
    formatVersion: campaign.formatVersion,
    current: state,
    seasonStart: state,
    restorePoints: campaign.restorePoints.slice(0, year),
  });
}
