import { TOOL_FULL } from './data/tools.ts';
import { STAGE_EPSILON } from './data/stages.ts';
import { FORMAT4_STAGE_AMOUNTS } from './data/stages-format4.ts';
import { amountFrom, stageAmount } from './design.ts';
import { STAGES, TOOL_SETS } from './ids.ts';
import type { LoadRefusal } from './ids.ts';
import { invalidStateField } from './validate.ts';
import { clone, deepFreeze, owned } from './world.ts';
import { reseat } from './reseat.ts';
import type { DesignValues, GameState } from './types.ts';

/*
 * What a stored campaign needs to load (step 32a): the format, the migrations, reading and writing. The
 * season half (a new campaign, ending a season, design changes, restarts and returns) is in
 * season-campaign.ts, so that loading an old save does not import the season's resolution.
 */

/** Version of the saved-game format. Raised, with a migration, whenever the format changes. */
export const FORMAT_VERSION = 5;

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

/** A campaign that starts from a given state (for fixtures and tests). */
export function campaignFromState(input: GameState): Campaign {
  const state = owned(input);
  return deepFreeze({ formatVersion: FORMAT_VERSION, current: state, seasonStart: state, restorePoints: [state] });
}

/**
 * Format 1 to 2 for one state: section 22 adds the tools, which start in full condition, and the
 * flag of the smith's offer, not yet told (format 1 had no smith). Anything that is not a state is
 * left for the checks.
 */
function addTools(state: unknown): unknown {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return state;
  const record = state as Record<string, unknown>;
  return {
    ...record,
    tools: 'tools' in record ? record.tools : Object.fromEntries(TOOL_SETS.map((set) => [set, TOOL_FULL])),
    smithOfferTold: 'smithOfferTold' in record ? record.smithOfferTold : false,
  };
}

/**
 * Migrations of saved campaigns: `MIGRATIONS[v]` turns format v into format v + 1. Every format
 * that was ever published must keep loading (CONTRIBUTING section 5). A migration never changes
 * the data it is given.
 * - 1 to 2: every state gets the tools of section 22 in full condition and `smithOfferTold`
 *   false. `lastWorship` now holds the last evening that was held; in format 1 it held last
 *   season's setting, so it is `none` after a season without worship. That value is kept as it is:
 *   the next evening then counts as a different format (section 12) and gains one point too many,
 *   once, if the last evening held had the same format. The migration does not guess a format
 *   instead: which format the last evening had cannot be read from a format-1 state, and a wrong
 *   guess would withhold a point that is due.
 * - 2 to 3: decision 48 lets any member warn, so the event `warn_response` names the member who
 *   warned. In format 2 only Noah could warn: each `warn_response` in `lastEvents` gets
 *   `member: 'noah'`. `lastWarnTurn` (now the last visit by anyone) keeps its value: in format 2
 *   every visit was Noah's.
 * - 3 to 4: decision 79 gave the ark a footprint of 24 hexes, and the map round the home was
 *   rearranged. Every state, the restore points included, is re-seated on today's map (`reseat`
 *   in reseat.ts says how). What a migrated campaign loses: the standing timber on hexes that are
 *   no longer forest (new forest hexes start full instead); the crops of old fields that are gone,
 *   beyond the number of new household fields that take them over; and the place where members
 *   stood if that is now water or building ground (they stand at home). Piles that no longer lie on
 *   fitting terrain are moved, not lost. Reports and events of the last season keep the hex indices
 *   they named.
 * - 4 to 5: decision 90 multiplied every stage amount by 1.2, and decision 91 moved the entrance
 *   (`door`) from the last stage to the second, right after the frame, and lets the frame start only
 *   once the hull and the entrance are set. Every state, the restore points included, keeps each
 *   stage's built share (`rescaleBuilt`): a frame built to 300 of 600 is built to 360 of 720, and a
 *   finished stage stays finished; checked sections stay checked. Nothing else changes, so the
 *   stage order alone places an old campaign: one that built past the frame without an entrance has
 *   the entrance as its current stage (to be set, if it is not, and built), and its later stages wait
 *   with what they hold. Such a campaign holds what the new rules never make: material in stages
 *   after the current one, and sections checked (decks, compartments, coating, window) while the
 *   entrance is not. Both go once the entrance is built.
 */
export const MIGRATIONS: Readonly<Record<number, (data: Record<string, unknown>) => Record<string, unknown>>> = deepFreeze({
  1: (data: Record<string, unknown>) => eachState(clone(data), addTools),
  2: (data: Record<string, unknown>) => eachState(clone(data), nameWarner),
  3: (data: Record<string, unknown>) => eachState(clone(data), reseat),
  4: (data: Record<string, unknown>) => eachState(clone(data), rescaleBuilt),
});

/**
 * Format 4 to 5 for one state (decision 90): each stage's built material becomes the same share of
 * its new amount, for the design as it is set. A finished stage is built to its new amount exactly.
 * A stage whose amount is not known (its section or the hull not set) keeps what it holds, which is
 * nothing in a state the game wrote. Anything that does not have a state's shape is left for the checks.
 */
function rescaleBuilt(state: unknown): unknown {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return state;
  const record = state as Record<string, unknown>;
  const built = record.built;
  const design = record.design;
  if (!built || typeof built !== 'object' || Array.isArray(built) || !design || typeof design !== 'object' || Array.isArray(design)) return state;
  const old = built as Record<string, unknown>;
  const values = design as DesignValues;
  const next: Record<string, unknown> = { ...old };
  for (const stage of STAGES) {
    const amount = old[stage];
    if (typeof amount !== 'number' || !Number.isFinite(amount)) continue;
    const before = amountFrom(values, stage, FORMAT4_STAGE_AMOUNTS[stage]);
    const after = stageAmount(values, stage);
    if (before === null || after === null || before <= 0) continue;
    next[stage] = amount >= before - STAGE_EPSILON ? after : (amount * after) / before;
  }
  return { ...record, built: next };
}

/** A campaign record with `change` applied to each of its states (anything that is not a list of states is left for the checks). */
function eachState(copy: Record<string, unknown>, change: (state: unknown) => unknown): Record<string, unknown> {
  return {
    ...copy,
    current: change(copy.current),
    seasonStart: change(copy.seasonStart),
    restorePoints: Array.isArray(copy.restorePoints) ? copy.restorePoints.map(change) : copy.restorePoints,
  };
}

/** Format 2 to 3 for one state: every `warn_response` event in `lastEvents` names Noah, who alone could warn in format 2. */
function nameWarner(state: unknown): unknown {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return state;
  const record = state as Record<string, unknown>;
  if (!Array.isArray(record.lastEvents)) return state;
  const lastEvents = record.lastEvents.map((e: unknown) => {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return e;
    const event = e as Record<string, unknown>;
    if (event.id !== 'warn_response' || !event.params || typeof event.params !== 'object' || Array.isArray(event.params)) return e;
    const params = event.params as Record<string, unknown>;
    return 'member' in params ? e : { ...event, params: { ...params, member: 'noah' } };
  });
  return { ...record, lastEvents };
}

/** A campaign as versioned JSON text. */
export function serializeCampaign(campaign: Campaign): string {
  return JSON.stringify(campaign);
}

export type LoadResult =
  | { readonly ok: true; readonly campaign: Campaign }
  | { readonly ok: false; readonly reason: LoadRefusal; readonly field: string | null };

/** The fields of a saved campaign. */
const CAMPAIGN_KEYS: readonly string[] = ['formatVersion', 'current', 'seasonStart', 'restorePoints'];

/**
 * Reads a campaign written by `serializeCampaign`, migrating older formats. Refuses text that is
 * not JSON or not a campaign (`invalid`; with the name of a field a campaign does not have),
 * formats it does not know (`unknown_version`), and states of the wrong shape (`invalid_state`,
 * with the path of the first wrong field, a field a state does not have included). Unknown fields
 * are checked after the migrations, so a migration may drop a field that an older format had.
 * The result is frozen.
 */
export function deserializeCampaign(text: string): LoadResult {
  const refuse = (reason: LoadRefusal, field: string | null = null): LoadResult => ({ ok: false, reason, field });
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return refuse('invalid');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return refuse('invalid');
  let record = data as Record<string, unknown>;
  let version = record.formatVersion;
  if (typeof version !== 'number' || !Number.isInteger(version)) return refuse('invalid', 'formatVersion');
  if (version > FORMAT_VERSION || version < 1) return refuse('unknown_version');
  while (version < FORMAT_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) return refuse('unknown_version');
    record = migrate(record);
    version += 1;
    record = { ...record, formatVersion: version };
  }
  const extra = Object.keys(record).find((k) => !CAMPAIGN_KEYS.includes(k));
  if (extra !== undefined) return refuse('invalid', extra);
  if (!Array.isArray(record.restorePoints) || record.restorePoints.length === 0) return refuse('invalid_state', 'restorePoints');
  const bad =
    invalidStateField(record.current, 'current') ??
    invalidStateField(record.seasonStart, 'seasonStart') ??
    record.restorePoints.map((r: unknown, i: number) => invalidStateField(r, `restorePoints[${i}]`)).find((x) => x !== null) ??
    null;
  if (bad) return refuse('invalid_state', bad);
  const campaign: Campaign = {
    formatVersion: version,
    current: record.current as GameState,
    seasonStart: record.seasonStart as GameState,
    restorePoints: record.restorePoints as GameState[],
  };
  return deepFreeze({ ok: true, campaign });
}
