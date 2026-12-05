import { SEASONS_PER_YEAR } from './data/time.ts';
import { setDesign } from './design.ts';
import type { SectionValues } from './design.ts';
import type { DesignRefusal, SeasonRefusal, SectionId } from './ids.ts';
import { newGame } from './newgame.ts';
import { resolveSeason } from './resolve.ts';
import type { Failure, GameEvent, GameState, ReportEntry, SeasonPlan } from './types.ts';
import { yearOf } from './world.ts';

/** Version of the saved-game format. Raised, with a migration, whenever the format changes. */
export const FORMAT_VERSION = 1;

/**
 * A campaign: plain data. `current` is the state the player works on (design changes go here),
 * `seasonStart` the state at the start of the current season, and `restorePoints[y − 1]` the
 * state at the start of year y (section 15).
 */
export interface Campaign {
  readonly formatVersion: number;
  readonly current: GameState;
  readonly seasonStart: GameState;
  readonly restorePoints: readonly GameState[];
}

/** A new campaign from a seed, at turn 0, with the restore point of year 1. */
export function newCampaign(seed: number): Campaign {
  const state = newGame(seed);
  return { formatVersion: FORMAT_VERSION, current: state, seasonStart: state, restorePoints: [state] };
}

/** A campaign that starts from a given state (for fixtures and tests). */
export function campaignFromState(state: GameState): Campaign {
  return { formatVersion: FORMAT_VERSION, current: state, seasonStart: state, restorePoints: [state] };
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
export function endSeason(campaign: Campaign, plan: SeasonPlan): EndSeasonResult {
  if (campaign.current.complete) return { ok: false, refusal: 'campaign_complete', campaign };
  const result = resolveSeason(campaign.current, plan);
  if (!result.ok) return { ok: false, failure: result.failure, campaign };
  const next = result.state;
  let restorePoints = campaign.restorePoints;
  if (next.turn % SEASONS_PER_YEAR === 0) {
    restorePoints = [...campaign.restorePoints.slice(0, yearOf(next.turn) - 1), next];
  }
  return {
    ok: true,
    campaign: { formatVersion: campaign.formatVersion, current: next, seasonStart: next, restorePoints },
    report: result.report,
    events: result.events,
  };
}

/** Section 8: a design change on the current state. */
export function changeDesign(
  campaign: Campaign,
  section: SectionId,
  values: SectionValues,
): { readonly ok: true; readonly campaign: Campaign } | { readonly ok: false; readonly reason: DesignRefusal } {
  const result = setDesign(campaign.current, section, values);
  if (!result.ok) return result;
  return { ok: true, campaign: { ...campaign, current: result.state } };
}

/** Back to the state at the start of the current season (drops design changes made since). */
export function restartSeason(campaign: Campaign): Campaign {
  return { ...campaign, current: campaign.seasonStart };
}

/** The years the player can return to (each has a restore point). */
export function restoreYears(campaign: Campaign): number[] {
  return campaign.restorePoints.map((_, i) => i + 1);
}

/** Section 15: back to the start of an earlier year. Later restore points are discarded. `null` if there is none. */
export function returnToYear(campaign: Campaign, year: number): Campaign | null {
  const state = campaign.restorePoints[year - 1];
  if (!Number.isInteger(year) || !state) return null;
  return {
    formatVersion: campaign.formatVersion,
    current: state,
    seasonStart: state,
    restorePoints: campaign.restorePoints.slice(0, year),
  };
}

/**
 * Migrations of saved campaigns: `MIGRATIONS[v]` turns format v into format v + 1. Every format
 * that was ever published must keep loading (CONTRIBUTING section 5). Empty while there is one format.
 */
export const MIGRATIONS: Readonly<Record<number, (data: Record<string, unknown>) => Record<string, unknown>>> = {};

/** A campaign as versioned JSON text. */
export function serializeCampaign(campaign: Campaign): string {
  return JSON.stringify(campaign);
}

export type LoadResult =
  | { readonly ok: true; readonly campaign: Campaign }
  | { readonly ok: false; readonly reason: 'invalid' | 'unknown_version' };

/** Reads a campaign written by `serializeCampaign`, migrating older formats. */
export function deserializeCampaign(text: string): LoadResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (!data || typeof data !== 'object') return { ok: false, reason: 'invalid' };
  let record = data as Record<string, unknown>;
  let version = record.formatVersion;
  if (typeof version !== 'number' || !Number.isInteger(version)) return { ok: false, reason: 'invalid' };
  if (version > FORMAT_VERSION) return { ok: false, reason: 'unknown_version' };
  while (version < FORMAT_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) return { ok: false, reason: 'unknown_version' };
    record = migrate(record);
    version += 1;
    record = { ...record, formatVersion: version };
  }
  const ok =
    isState(record.current) && isState(record.seasonStart) && Array.isArray(record.restorePoints) && record.restorePoints.every(isState);
  if (!ok) return { ok: false, reason: 'invalid' };
  return { ok: true, campaign: record as unknown as Campaign };
}

function isState(value: unknown): value is GameState {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.seed === 'number' &&
    typeof s.turn === 'number' &&
    Array.isArray(s.members) &&
    Array.isArray(s.regions) &&
    Array.isArray(s.explored) &&
    typeof s.stock === 'object' &&
    typeof s.design === 'object'
  );
}
