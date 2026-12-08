import { deserializeCampaign } from '../campaign.ts';
import type { Campaign } from '../campaign.ts';
import { COMING_HOME_SEASONS, RESTORE_SEASONS, SEASON_TICKS } from '../data/rt.ts';
import { SEASONS_PER_YEAR } from '../data/time.ts';
import { MEMBERS, PREPARE_TOPICS, ROLES } from '../ids.ts';
import type { LoadRefusal, MemberId, PrepareTopic, RoleId } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import type { GameState } from '../types.ts';
import { deepFreeze } from '../world.ts';
import { checkRole } from './act.ts';
import { RT_FORMAT_VERSION } from './campaign.ts';
import type { RtCampaign, RtSuggestion } from './campaign.ts';
import { centreOf } from './geometry.ts';
import { firstRoutine, regionOf } from './newgame.ts';
import { nextDue } from './routine.ts';
import type { RtState, RtWorship } from './types.ts';
import { invalidRtStateField } from './validate.ts';
import { isZonePoint } from './zones.ts';

/*
 * Step 21, rules section 18: saved campaigns in real time (format 6), and the campaigns of the season
 * engine carried over (decision 175). The season engine's formats and migrations are left as they
 * are: a save of format 1 to 5 is read by `deserializeCampaign`, which brings it to format 5, and is
 * carried over from there.
 */

/** A campaign in real time as versioned JSON text. The same campaign gives the same text, byte for byte. */
export function serializeRtCampaign(campaign: RtCampaign): string {
  return JSON.stringify(campaign);
}

/**
 * The result of `loadRtCampaign`: the campaign, and whether it was carried over from the season
 * engine (the interface then says once that the game now runs in real time); or why it is refused,
 * with the path of the first wrong field.
 */
export type RtLoadResult =
  | { readonly ok: true; readonly campaign: RtCampaign; readonly carriedOver: boolean }
  | { readonly ok: false; readonly reason: LoadRefusal; readonly field: string | null };

/** The fields of a saved campaign in real time. */
const CAMPAIGN_KEYS: readonly string[] = ['formatVersion', 'current', 'seasonStarts', 'yearStarts', 'suggested'];

const isRec = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Reads a saved campaign. Format 6 is checked strictly: text that is not JSON or not a campaign
 * (`invalid`, with the campaign's field that is wrong or that it does not have), a format it does not
 * know (`unknown_version`), and states of the wrong shape (`invalid_state`, with the path of the first
 * wrong field, a field a state does not have included); the restore points must stand at the starts
 * of seasons and years, in order, and belong to the same campaign. Formats 1 to 5 are read by the
 * season engine (`deserializeCampaign`, with its refusals) and carried over (`carryOver`). Frozen.
 */
export function loadRtCampaign(text: string): RtLoadResult {
  const refuse = (reason: LoadRefusal, field: string | null = null): RtLoadResult => deepFreeze({ ok: false, reason, field });
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return refuse('invalid');
  }
  if (!isRec(data)) return refuse('invalid');
  const version = data.formatVersion;
  if (typeof version !== 'number' || !Number.isInteger(version)) return refuse('invalid', 'formatVersion');
  if (version > RT_FORMAT_VERSION || version < 1) return refuse('unknown_version');
  if (version < RT_FORMAT_VERSION) {
    const old = deserializeCampaign(text);
    if (!old.ok) return refuse(old.reason, old.field);
    return deepFreeze({ ok: true, campaign: carryOver(old.campaign), carriedOver: true });
  }
  const extra = Object.keys(data).find((k) => !CAMPAIGN_KEYS.includes(k));
  if (extra !== undefined) return refuse('invalid', extra);
  const { current, seasonStarts, yearStarts, suggested } = data;
  if (!Array.isArray(seasonStarts) || seasonStarts.length === 0 || seasonStarts.length > RESTORE_SEASONS) return refuse('invalid', 'seasonStarts');
  if (!Array.isArray(yearStarts) || yearStarts.length === 0) return refuse('invalid', 'yearStarts');
  const bad =
    invalidRtStateField(current, 'current') ??
    seasonStarts.map((s: unknown, i: number) => invalidRtStateField(s, `seasonStarts[${i}]`)).find((x) => x !== null) ??
    yearStarts.map((s: unknown, i: number) => invalidRtStateField(s, `yearStarts[${i}]`)).find((x) => x !== null) ??
    null;
  if (bad) return refuse('invalid_state', bad);
  const now = current as RtState;
  const seasons = seasonStarts as RtState[];
  const years = yearStarts as RtState[];
  // The restore points: at the first tick of a season (of a year), in order, none after the state played, all of one campaign.
  const order = (list: RtState[], name: string, ok: (s: RtState) => boolean): string | null => {
    const i = list.findIndex((s, k) => !ok(s) || s.seed !== now.seed || s.tick > now.tick || (k > 0 && s.tick <= (list[k - 1] as RtState).tick));
    return i < 0 ? null : `${name}[${i}].tick`;
  };
  const wrong =
    order(seasons, 'seasonStarts', (s) => s.tick % SEASON_TICKS === 0) ??
    order(years, 'yearStarts', (s) => s.tick % (SEASON_TICKS * SEASONS_PER_YEAR) === 0) ??
    (now.tick - (seasons[seasons.length - 1] as RtState).tick < SEASON_TICKS ? null : 'current.tick');
  if (wrong) return refuse('invalid_state', wrong);
  if (!Array.isArray(suggested)) return refuse('invalid', 'suggested');
  const i = suggested.findIndex(
    (x: unknown, k: number) =>
      !isRec(x) ||
      Object.keys(x).some((key) => !['member', 'role', 'zone'].includes(key)) ||
      !MEMBERS.includes(x.member as MemberId) ||
      !ROLES.includes(x.role as RoleId) ||
      !(x.zone === null || isZonePoint(x.zone)) ||
      suggested.findIndex((y: unknown) => isRec(y) && y.member === x.member) !== k,
  );
  if (i >= 0) return refuse('invalid', `suggested[${i}]`);
  const campaign: RtCampaign = { formatVersion: version, current: now, seasonStarts: seasons, yearStarts: years, suggested: suggested as RtSuggestion[] };
  return deepFreeze({ ok: true, campaign, carriedOver: false });
}

/**
 * Decision 175, rules section 18: a state of the season engine at the start of its turn, as a state in
 * real time at the first tick of that season (tick = turn × SEASON_TICKS).
 * - Carried as they are: the seed, completion, stocks, tools, piles, standing timber, explored land,
 *   the violence level and the named events, unity, the runs of neglected seasons, the disagreement,
 *   the smith's offer, practice, skills and their points, the design, the checked sections, the
 *   stages built and the material built in the last seasons; the fields with nothing reaped or
 *   bundled; Lamech's death and the last warning visit by their seasons (a turn is a season's index),
 *   so that comfort that could be taken can still be taken.
 * - Regions as `newRtGame` reads them: an `unsafe` one keeps its end; a `threatened` one gets its whole
 *   window anew, as if its alert had come at the end of the season before, and its alert is open,
 *   concerning nobody (everybody is at home in no role).
 * - Being prepared: what is left carries over in the same share, the seasons left times
 *   COMING_HOME_SEASONS (one season of four left becomes twelve of forty-eight).
 * - Every member at home, in no role and with no zone, carrying nothing, with no order; who warned last
 *   is not kept by the season engine, and nobody has warned in this season yet.
 * - The routine as at the start of a campaign: rest days on, the evening not arranged, the coming home
 *   of this moment due at once (with no evening arranged nobody is kept at home, and arranging one
 *   calls the family at once), the next on the calendar after it; where the cycle of topics stands
 *   carries over. The last evening's format carries over, so that the next evening counts as
 *   different or not as it would have; the topic of a last `prepare` is the topic it was held for (the
 *   one prepared until later); the season it was held in is not kept, and is read in that season only.
 * - No skill in focus (the season engine chose it with each season's plan); nothing told yet this
 *   season beyond the events the season engine told at its start (`lastEvents`, carried as they are).
 */
export function carryState(g: GameState): RtState {
  const season = g.turn;
  const tick = season * SEASON_TICKS;
  const home = getMap().home;
  const prepared = (until: number): number => (until >= season ? season + (until - season + 1) * COMING_HOME_SEASONS - 1 : until);
  const topic: PrepareTopic = PREPARE_TOPICS.reduce((a, b) => (g.preparedUntil[b] > g.preparedUntil[a] ? b : a));
  const last: RtWorship | null = g.lastWorship === 'none' ? null : { format: g.lastWorship, topic: g.lastWorship === 'prepare' ? topic : null };
  const regions = g.regions.map((r) => regionOf(r, season));
  return {
    seed: g.seed,
    tick,
    complete: g.complete,
    members: g.members.map((m) => ({
      id: m.id,
      practice: { ...m.practice },
      where: { kind: 'place', hex: home },
      route: [],
      role: null,
      zone: null,
      doing: 'idle',
      why: 'no_role',
      load: null,
      job: { claim: null, walkTicks: 0, field: -1 },
      order: null,
      repairs: [],
      lastWarnSeason: -1,
      consent: [],
      recall: null,
    })),
    stock: { ...g.stock },
    tools: { ...g.tools },
    piles: g.piles.map((p) => ({ ...p })),
    timber: [...g.timber],
    fields: g.fields.map((f) => ({ hex: f.hex, sown: f.sown, tended: f.tended, reaped: 0, bundled: 0 })),
    explored: [...g.explored],
    regions,
    alerts: regions.filter((r) => r.status === 'threatened').map((r) => ({ region: r.id, members: [] })),
    violence: g.violence,
    namedEvents: g.namedEvents,
    unity: g.unity,
    routine: { ...firstRoutine(g.nextTopic), dueSeason: nextDue(tick + 1, false), last, different: false },
    worshipNeglect: g.worshipNeglect,
    restNeglect: g.restNeglect,
    preparedUntil: { ridicule: prepared(g.preparedUntil.ridicule), violence: prepared(g.preparedUntil.violence) },
    ridiculed: false,
    nearSettlement: false,
    disagreement: g.disagreement ? { ...g.disagreement } : null,
    talk: null,
    talked: false,
    comfort: null,
    lamechDeathSeason: g.lamechDeathTurn,
    smithOfferTold: g.smithOfferTold,
    lastWarnSeason: g.lastWarnTurn,
    skillPoints: { ...g.skillPoints },
    learned: [...g.learned],
    focus: null,
    design: { ...g.design },
    passed: [...g.passed],
    built: { ...g.built },
    recentBuilt: [...g.recentBuilt],
    seasonBuilt: 0,
    finishedUntold: [],
    lastEvents: g.lastEvents.map((e) => ({ id: e.id, params: { ...e.params } })),
  };
}

/** The role that fits each kind of work the season engine reports, and whether its zone is the place reported. */
const FITTING: Readonly<Record<string, { readonly role: RoleId; readonly zoned: boolean }>> = {
  felled: { role: 'feller', zoned: true },
  gathered_tar: { role: 'tar_gatherer', zoned: true },
  hauled: { role: 'hauler', zoned: false },
  hewn: { role: 'hewer', zoned: false },
  joined: { role: 'joiner', zoned: false },
  boiled_tar: { role: 'pitch_worker', zoned: false },
  coated: { role: 'pitch_worker', zoned: false },
  sown: { role: 'farmer', zoned: false },
  tended: { role: 'farmer', zoned: false },
  harvested: { role: 'farmer', zoned: false },
  stored: { role: 'storekeeper', zoned: false },
};

/**
 * Rules section 18: for each member, the role that fits the order they had last (the first work the
 * season engine's last report tells of them), with its zone where the work had a place: a wood or a
 * tar pit, as the zone's point; a farmer gets the household's fields. Suggested only where it could
 * be given as it is, without the player's yes for a threatened region. A warning, an exploration or
 * a stay suggests nothing.
 */
function suggestionsFor(g: GameState, state: RtState): RtSuggestion[] {
  const out: RtSuggestion[] = [];
  for (const entry of g.lastReport) {
    const fit = FITTING[entry.id];
    const member = entry.params.member as MemberId;
    if (!fit || !MEMBERS.includes(member) || out.some((x) => x.member === member)) continue;
    const hex = entry.params.hex;
    const zone = fit.zoned && typeof hex === 'number' ? centreOf(hex) : null;
    if (fit.zoned && zone === null) continue;
    const check = checkRole(state, member, fit.role, zone);
    if (check.ok && check.notes.length === 0) out.push({ member, role: fit.role, zone });
  }
  return MEMBERS.flatMap((id) => out.filter((x) => x.member === id));
}

/**
 * Decision 175, rules section 18: a campaign of the season engine (format 5) carried over into real
 * time (format 6). The game opens at the start of the season it was saved in: the state the player
 * worked on (with the design as they had set it) is current, the start of that season its one season's
 * start, and every yearly restore point a year's start. Each state as `carryState` says; the roles
 * suggested as `suggestionsFor` says. Not frozen (the caller freezes).
 */
export function carryOver(c: Campaign): RtCampaign {
  const current = carryState(c.current);
  return {
    formatVersion: RT_FORMAT_VERSION,
    current,
    seasonStarts: [carryState(c.seasonStart)],
    yearStarts: c.restorePoints.map(carryState),
    suggested: suggestionsFor(c.current, deepFreeze(current)),
  };
}

/**
 * The saves of a campaign in real time, exported from src/sim/index.ts beside `rtEngine` and kept out
 * of src/sim/rt/index.ts: the carry-over of an old save runs through the season engine's loader, and
 * the files a tick runs through do not import the season's resolution (rules section 16,
 * closure.test.ts). A holder: what it returns holds the whole state (tools/eslint-rules/hidden.ts).
 * - serializeRtCampaign(campaign): versioned JSON text (format 6).
 * - loadRtCampaign(text): reads it, strictly; a save of the season engine (format 1 to 5) is carried
 *   over (`carriedOver`).
 */
export const rtSaves = Object.freeze({ serializeRtCampaign, loadRtCampaign });
