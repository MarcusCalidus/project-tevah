import { FOOD_PER_SEASON, LARDER_SPOILAGE, LARDER_SPOILAGE_KEPT, STORES_SPOILAGE, STORES_SPOILAGE_KEPT } from '../data/food.ts';
import { FOREST_REGROWTH, FOREST_REGROWTH_CAP } from '../data/forest.ts';
import { NAMED_EVENT_REGIONS, REGION_DEFS } from '../data/map.ts';
import { PREPARED_SPAN_SEASONS, THREAT_WINDOW_SEASONS } from '../data/rt.ts';
import { SEASONS_PER_YEAR } from '../data/time.ts';
import {
  COMFORT_GAIN,
  DISAGREEMENT_CHANCE,
  DISAGREEMENT_LOSS,
  LAMECH_DEATH_LOSS,
  NAMED_EVENT_LOSS,
  NEIGHBOUR_UNSAFE_LOSS,
  PREPARED_FACTOR,
  REST_GAIN,
  REST_NEGLECT,
  SETTLEMENT_RIDICULE_FACTOR,
  SETTLEMENT_RIDICULE_LOSS,
  TALK_GAIN,
  UNITY_LOST_AT,
  UNITY_MAX,
  WARN_RIDICULE_LOSS,
  WORSHIP_GAIN,
  WORSHIP_NEGLECT,
  WORSHIP_VARIETY_GAIN,
} from '../data/unity.ts';
import { WARN_REMINDER_SEASONS } from '../data/warning.ts';
import {
  NAMED_EVENT_LEVELS,
  NAMED_UNSAFE_MAX_SEASONS,
  NAMED_UNSAFE_MIN_SEASONS,
  THREAT_FACTOR,
  UNSAFE_MAX_SEASONS,
  UNSAFE_MIN_SEASONS,
  VIOLENCE_MAX,
  VIOLENCE_RISE,
  VIOLENCE_START,
} from '../data/violence.ts';
import { HUSBANDS, VARIANT_COUNT } from '../ids.ts';
import type { EventId, FailureId, HusbandId, PrepareTopic, RegionId } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { draw, drawInt } from '../random.ts';
import type { Params } from '../types.ts';
import { unityWordOf } from '../work.ts';
import { clone, deepFreeze, owned } from '../world.ts';
import type { Draft } from '../world.ts';
import { alertsNow, inDanger } from './danger.ts';
import { currentOf } from './stages.ts';
import { seasonIndexOf, seasonOfTick } from './time.ts';
import type { RtEvent, RtRegion, RtState, TickResult } from './types.ts';

/*
 * Rules section 14, "A season's end". The arithmetic is tier 1's and follows `resolve.ts` (steps 5
 * to 9 of `resolve`) line by line: the same values, the same draws with the same tags and indices,
 * the season's index as the draw's `turn`. What a season held is read from the state the ticks left:
 * the worship evening and rest as counted from the evenings held (rules section 7), whether a warning
 * met ridicule and whether a member worked near a settlement (yes or no for the season), whether a
 * disagreement was talked through, whether the family is together to comfort one another. Where a
 * part belongs to a later step, a comment says so.
 */

const r1 = (x: number): number => Math.round(x * 10) / 10;

function fail(id: FailureId, params: Params = {}): TickResult {
  return { ok: false, failure: { id, params } };
}

/** The six pairs of couples, named by the husbands (as in `resolve.ts`). */
const COUPLE_PAIRS: readonly (readonly [HusbandId, HusbandId])[] = HUSBANDS.flatMap((a, i) => HUSBANDS.slice(i + 1).map((b) => [a, b] as const));

/**
 * Ends the season that `state.tick` lies in (rules section 14). Pure: never changes `state`. Returns
 * the next state with the events of the season's end, or a failure and no state. The tick is not
 * advanced: `tick` does that. Throws if the campaign is complete.
 */
export function endSeason(input: RtState): TickResult {
  if (input.complete) throw new Error('campaign_complete');
  return deepFreeze(end(owned(input)));
}

function end(state: RtState): TickResult {
  const map = getMap();
  const seed = state.seed;
  const turn = seasonIndexOf(state.tick);
  const s: Draft<RtState> = clone(state);
  const events: RtEvent[] = [];
  let delta = 0;
  /** Tier 1 section 12: a drop from a topic the household is prepared for in this season is halved, rounded towards zero. */
  const drop = (loss: number, topic: PrepareTopic): number => (state.preparedUntil[topic] >= turn ? Math.trunc(loss * PREPARED_FACTOR) : loss);

  // Step 1: events. Unity changes are collected and applied in step 2.
  // Ridicule after the season's warnings weighs once (decision 60): each response was told when its
  // member arrived; the season keeps only whether one was ridicule.
  if (state.ridiculed) delta -= drop(WARN_RIDICULE_LOSS, 'ridicule');
  // Ridicule near a settlement: a member other than a warner worked within 40 m of one in this season.
  if (state.nearSettlement && draw(seed, turn, 'settlement_ridicule', 0) < (state.violence / 100) * SETTLEMENT_RIDICULE_FACTOR) {
    events.push({ id: 'settlement_ridicule', params: { variant: drawInt(seed, turn, 'settlement_ridicule_variant', 0, 0, VARIANT_COUNT - 1) } });
    delta -= drop(SETTLEMENT_RIDICULE_LOSS, 'ridicule');
  }
  // A new disagreement, drawn while none is open; not in a season in which one was talked through, as
  // tier 1 draws it only when none was open at the season's start.
  let newDisagreement = false;
  if (state.disagreement === null && !state.talked && draw(seed, turn, 'disagreement', 0) < DISAGREEMENT_CHANCE) {
    const pair = COUPLE_PAIRS[drawInt(seed, turn, 'disagreement_pair', 0, 0, COUPLE_PAIRS.length - 1)] ?? COUPLE_PAIRS[0];
    const variant = drawInt(seed, turn, 'disagreement_variant', 0, 0, VARIANT_COUNT - 1);
    if (pair) {
      s.disagreement = { a: pair[0], b: pair[1], variant };
      events.push({ id: 'disagreement', params: { variant, couple_a: pair[0], couple_b: pair[1] } });
      newDisagreement = true;
    }
  }

  let namedRegion: RegionId | null = null;
  const nextLevel = NAMED_EVENT_LEVELS[state.namedEvents];
  if (nextLevel !== undefined && state.violence >= nextLevel) {
    namedRegion = NAMED_EVENT_REGIONS[state.namedEvents] ?? 'eastern_plain';
    events.push({ id: `nephilim_event_${state.namedEvents + 1}` as EventId, params: { region: namedRegion } });
    s.namedEvents = state.namedEvents + 1;
    delta -= drop(NAMED_EVENT_LOSS, 'violence');
  }
  // Lamech's death, told at the end of the season in which the coating became the current stage; never halved.
  if (state.lamechDeathSeason < 0 && currentOf(state) === 'coating') {
    events.push({ id: 'lamech_death', params: {} });
    s.lamechDeathSeason = turn;
    delta -= LAMECH_DEATH_LOSS;
  }
  // The yearly reminder (tier 1 section 13): at the end of `fallow`, when nobody has arrived at a
  // settlement to warn for WARN_REMINDER_SEASONS or more. No effect; the season stays hidden.
  if ((turn + 1) % SEASONS_PER_YEAR === 0 && turn - state.lastWarnSeason >= WARN_REMINDER_SEASONS) {
    events.push({ id: 'warn_reminder', params: { ever_warned: state.lastWarnSeason >= 0 } });
  }

  // Step 2: unity.
  // The worship evening, as counted from the evenings held (rules section 7, decision 169).
  const r = state.routine;
  if (r.worshipKept) {
    delta += WORSHIP_GAIN + (r.different ? WORSHIP_VARIETY_GAIN : 0);
    s.worshipNeglect = 0;
  } else {
    delta -= WORSHIP_NEGLECT[Math.min(state.worshipNeglect, WORSHIP_NEGLECT.length - 1)] ?? 0;
    s.worshipNeglect = state.worshipNeglect + 1;
  }
  // Rest that is taken counts (the lead's decision of 2026-12-08, routine.ts): kept from a stay that had
  // its whole rest, neglected from one without it or cut short and from a coming home due with none;
  // at the start, until the first coming home, by the switch.
  if (r.restKept === null ? r.rest : r.restKept) {
    delta += REST_GAIN;
    s.restNeglect = 0;
  } else {
    delta -= REST_NEGLECT[Math.min(state.restNeglect, REST_NEGLECT.length - 1)] ?? 0;
    s.restNeglect = state.restNeglect + 1;
  }
  // A disagreement talked through in this season ends with a gain and costs nothing in it; an open one costs.
  if (state.talked) delta += TALK_GAIN;
  else if (state.disagreement) delta -= DISAGREEMENT_LOSS;
  if (newDisagreement) delta -= DISAGREEMENT_LOSS;
  // A season's end while the family is together to comfort one another (two in all).
  if (state.comfort?.stage === 'together') delta += COMFORT_GAIN;
  // An evening with `prepare` held in this season prepares for the seasons after it.
  if (r.lastSeason === turn && r.last?.format === 'prepare' && r.last.topic) s.preparedUntil[r.last.topic] = turn + PREPARED_SPAN_SEASONS;
  s.unity = Math.min(UNITY_MAX, Math.max(0, state.unity + delta));
  if (s.unity <= UNITY_LOST_AT) return fail('unity_lost');
  // The season's yes-or-no values start again.
  s.ridiculed = false;
  s.nearSettlement = false;
  s.talked = false;

  // Step 3: eating, spoilage, clearing the fields. Tier 1 reports the food eaten and spoiled and the
  // fields cleared (`food_eaten`, `food_spoiled`, `fields_cleared`); the engine in real time tells
  // none of them: the stocks and the fields are in the view.
  const available = s.stock.larder + s.stock.stores;
  if (available < FOOD_PER_SEASON - 1e-9) return fail('food_out', { needed: FOOD_PER_SEASON, available: r1(available) });
  const fromLarder = Math.min(FOOD_PER_SEASON, s.stock.larder);
  const fromStores = FOOD_PER_SEASON - fromLarder;
  s.stock.larder -= fromLarder;
  s.stock.stores = Math.max(0, s.stock.stores - fromStores);
  const kept = s.learned.includes('store_keeping');
  s.stock.larder -= s.stock.larder * (kept ? LARDER_SPOILAGE_KEPT : LARDER_SPOILAGE);
  s.stock.stores -= s.stock.stores * (kept ? STORES_SPOILAGE_KEPT : STORES_SPOILAGE);
  if (seasonOfTick(state.tick) === 'fallow') {
    // Rules section 8: the crop nobody reaped is lost with the fields; what was reaped and still lies
    // bundled is safe and stays at the field.
    for (const f of s.fields) {
      f.sown = 0;
      f.tended = 0;
      f.reaped = 0;
    }
  }

  // Step 4: regions change (rules section 11); the violence level rises.
  let neighbourLoss = 0;
  const homeNeighbours = map.regionNeighbours[map.hexes[map.home]?.region ?? 'home_valley'];
  s.regions = state.regions.map((r, k): RtRegion => {
    const def = REGION_DEFS[r.id];
    if (def.protected) return { id: r.id, status: 'safe', changeAt: -1, named: false };
    const named = namedRegion === r.id;
    if (r.status === 'safe') {
      const chance = (state.violence / 100) * def.weight * THREAT_FACTOR;
      const threatened = draw(seed, turn, 'region_threat', k) < chance;
      if (!named && !threatened) return { ...r };
      // Whether the alert concerns anybody is filled in below, once every region has changed.
      events.push({ id: 'region_threatened', params: { region: r.id } });
      return { id: r.id, status: 'threatened', changeAt: turn + THREAT_WINDOW_SEASONS, named };
    }
    if (r.status === 'threatened') {
      // The window is never shortened: a named event on a region that is already threatened only
      // makes its unsafe time the long one.
      if (turn < r.changeAt) return { ...r, named: r.named || named };
      const long = r.named || named;
      const seasons = long
        ? drawInt(seed, turn, 'named_unsafe', k, NAMED_UNSAFE_MIN_SEASONS, NAMED_UNSAFE_MAX_SEASONS)
        : drawInt(seed, turn, 'unsafe_duration', k, UNSAFE_MIN_SEASONS, UNSAFE_MAX_SEASONS);
      events.push({ id: 'region_unsafe', params: { region: r.id } });
      if (homeNeighbours.includes(r.id)) neighbourLoss += drop(NEIGHBOUR_UNSAFE_LOSS, 'violence');
      return { id: r.id, status: 'unsafe', changeAt: turn + seasons, named: false };
    }
    if (named) {
      const seasons = drawInt(seed, turn, 'named_unsafe', k, NAMED_UNSAFE_MIN_SEASONS, NAMED_UNSAFE_MAX_SEASONS);
      return { ...r, changeAt: turn + seasons };
    }
    if (turn >= r.changeAt) {
      events.push({ id: 'region_safe', params: { region: r.id } });
      return { id: r.id, status: 'safe', changeAt: -1, named: false };
    }
    return { ...r };
  });
  if (neighbourLoss > 0) {
    s.unity = Math.max(0, s.unity - neighbourLoss);
    if (s.unity <= UNITY_LOST_AT) return fail('unity_lost');
  }
  // The safety check (rules section 11): a member inside a region at the moment it becomes unsafe.
  // As tier 1: the first such member in the household's order, the region they are in, and how many.
  const danger = inDanger(state, state.regions, s.regions);
  const first = danger[0];
  if (first) return fail('member_in_danger', { member: first.member, region: first.region, count: danger.length });
  // A yes for a threatened region ends when it stops being threatened (rules section 5). A recall
  // from regions that are all safe again ends: the member takes the role up again (rules section 6).
  const threatened = new Set(s.regions.filter((r) => r.status === 'threatened').map((r) => r.id));
  const safe = new Set(s.regions.filter((r) => r.status === 'safe').map((r) => r.id));
  for (const m of s.members) {
    if (m.consent.some((r) => !threatened.has(r))) m.consent = m.consent.filter((r) => threatened.has(r));
    if (m.order && m.order.consent.some((r) => !threatened.has(r))) m.order = { ...m.order, consent: m.order.consent.filter((r) => threatened.has(r)) };
    if (m.recall && m.recall.from.length > 0 && m.recall.from.every((r) => safe.has(r))) m.recall = null;
  }
  s.violence = Math.round(Math.min(VIOLENCE_MAX, VIOLENCE_START + VIOLENCE_RISE * (turn + 1)) * 100) / 100;

  // Step 5: forests grow (tier 1 section 10, decision 54: up to half of the full amount; above it, none).
  // Tier 1 also lifts the fog round the members here; in real time land is explored as the members
  // walk (rules section 2, walk.ts).
  for (const h of map.forests) {
    const full = map.hexes[h]?.fullTimber ?? 0;
    const cap = FOREST_REGROWTH_CAP * full;
    const standing = s.timber[h] ?? 0;
    if (standing < cap) s.timber[h] = Math.min(cap, standing + FOREST_REGROWTH * full);
  }

  // What was built into stages in the season, kept for the last four seasons (as tier 1 does).
  s.recentBuilt = [...state.recentBuilt, state.seasonBuilt].slice(-SEASONS_PER_YEAR);
  s.seasonBuilt = 0;

  // A change of the unity word is told (tier 1 reports it as `unity_word`).
  if (unityWordOf(state.unity) !== unityWordOf(s.unity)) events.push({ id: 'unity_word', params: { word: unityWordOf(s.unity) } });

  // Step 21: the alerts (rules section 11): one open for each threatened region, in the order of the
  // regions, while it stays threatened. Each lists who is in danger from it (`inDangerFrom`, danger.ts)
  // as the state stands after the season's end, at the next tick, as every tick's end lists them
  // (tick.ts); the event of a new one says whether it concerns anybody (the game pauses on it only
  // then, rules section 15).
  s.alerts = s.regions.filter((r) => r.status === 'threatened').map((r) => ({ region: r.id, members: [] }));
  const listed = alertsNow({ ...(s as RtState), tick: state.tick + 1 }).alerts;
  s.alerts = listed.map((a) => ({ region: a.region, members: [...a.members] }));
  for (const [k, e] of events.entries()) {
    if (e.id !== 'region_threatened') continue;
    const alert = listed.find((a) => a.region === e.params.region);
    events[k] = { id: e.id, params: { region: e.params.region as RegionId, concerns: (alert?.members.length ?? 0) > 0 } };
  }

  // Step 6: the restore points are kept by the campaign around the tick (campaign.ts, step 21).
  // Completion is checked on every tick (rules section 10).
  const next: RtState = s;
  return { ok: true, state: next, events };
}
