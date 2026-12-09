import { commandedDesign } from '../../../../src/sim/design.ts';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { DESIGN_SECTIONS, MEMBERS, ROLES, TOOL_SETS } from '../../../../src/sim/ids.ts';
import type { MemberId, RegionId, RoleId } from '../../../../src/sim/ids.ts';
import { DESIGN_PARAMETERS } from '../../../../src/sim/data/design.ts';
import { neighbours } from '../../../../src/sim/hex.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { drawInt } from '../../../../src/sim/random.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { actCampaign, newRtCampaign, returnTo, tickCampaign } from '../../../../src/sim/rt/campaign.ts';
import type { RtCampaign, RtRestorePoint } from '../../../../src/sim/rt/campaign.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { buildNetwork } from '../../../../src/sim/rt/network.ts';
import { comfortPossible } from '../../../../src/sim/rt/routine.ts';
import { consentOf } from '../../../../src/sim/rt/walk.ts';
import type { RtAction, RtEvent, RtState } from '../../../../src/sim/rt/types.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import type { Failure } from '../../../../src/sim/types.ts';
import { careful, patchRt } from './helpers.ts';

/*
 * Step 21: a player who plays at random and answers every alert as a careful player does, for the
 * long campaigns of longplay.test.ts and the balance measures. Deterministic: every choice is drawn
 * from the campaign's seed with the core's own draw (src/sim/random.ts), by tick, by a tag and by how
 * often the campaign has been returned to a restore point (`retry`), so that a player who failed plays
 * on differently from there.
 *
 * Two players: the careful one never says yes to a threatened region; the reckless one (`reckless`)
 * sends members into threatened regions with the player's yes. Since the lead's decision of 2026-12-08
 * a member sent in with the yes is on the alert's list, and a recall of the region brings them home
 * too: the reckless player who answers every alert with that recall (`atOnce`) is never in danger.
 * Without `atOnce` the reckless player leaves the members it sent in where they are (it recalls only
 * the others on the list), until a member is in danger; from the restore point of that failure it
 * recalls everybody who has a yes at once and says no further yes until it is past the tick it failed at.
 *
 * With `unanswered` (decision 194, the property the reviewer checked on step 21), the careful player
 * leaves alerts unanswered at random: for each alert (a region and its window) a draw decides once
 * whether it recalls the members it lists, at every tick of the alert, or never. The run keeps who was
 * listed on an alert that was left unanswered, and who held the player's yes, so that every member lost
 * or cut off can be checked against them.
 *
 * With `farEast` (the review of step 21, point 1d), the whole map is explored from the start, every
 * feller's zone is drawn among the far woods of eastern_plain and far_uplands (`DEEP_EAST`), and at
 * every season's start Japheth and Ham are sent there as fellers again where that needs no yes and
 * they are not recalled: members kept deep in the land that three closed regions can cut off.
 */

const map = getMap();

/** What a random campaign saw, for the assertions and the measures. */
export interface RandomPlay {
  /** The campaign at its end. */
  readonly campaign: RtCampaign;
  /** Every failure, with the tick it came at and the tick the campaign was returned to. */
  readonly failures: { readonly failure: Failure; readonly at: number; readonly back: number; readonly offers: readonly RtRestorePoint[] }[];
  /** Every step into a region that was not open to the member at that tick: should stay empty. */
  readonly trespasses: { readonly tick: number; readonly member: MemberId; readonly region: RegionId; readonly status: string }[];
  /** Every alert told, with the tick and whether it concerned anybody. */
  readonly alerts: { readonly tick: number; readonly region: RegionId; readonly concerns: boolean }[];
  /** The ticks in which a member was recalled (summed over members), and the ticks a member was cut off. */
  readonly recalledTicks: number;
  readonly cutOffTicks: number;
  /** For each region, the seasons it was unsafe (summed), and how often it turned unsafe and safe again. */
  readonly unsafeSeasons: Partial<Record<RegionId, number>>;
  readonly turnedUnsafe: number;
  readonly turnedSafe: number;
  /** The ticks in which a member had the player's yes for a threatened region (summed over members). */
  readonly consentTicks: number;
  /** Members standing next to a region (outside it, in a neighbouring hex) at the tick it turned unsafe, summed. */
  readonly nearAtUnsafe: number;
  /** Ticks played in all (with the ones replayed after a failure). */
  readonly ticksPlayed: number;
  /** Member-ticks away from home with no way home over `safe` land (every threatened and unsafe region closed): sealed in, or behind a threat. */
  readonly sealedTicks: number;
  /** Steps of a recalled member into a hex of a `threatened` region from another region (their way out crossing threatened land). */
  readonly recalledIntoThreat: number;
  /** Member-ticks of a recalled member waiting away from home (cut off: in safe land, or where they are). */
  readonly recalledWaiting: number;
  /** Member-ticks in a region that is `unsafe` (decision 194: never). */
  readonly inUnsafe: number;
  /** Member-ticks of a member waiting cut off away from home (`why` is `cut_off`). */
  readonly cutOffAway: number;
  /**
   * Members lost (`member_in_danger`), and member-ticks of members waiting cut off away from home, who
   * were not, in the play that led there since they were last at home, listed on an alert the player
   * left unanswered at a tick, nor held the player's yes (decision 194: none).
   */
  readonly lostUnwarned: { readonly tick: number; readonly member: MemberId }[];
  readonly cutOffUnwarned: { readonly tick: number; readonly member: MemberId }[];
}

const draw = (s: RtState, tag: string, k: number, retry: number, min: number, max: number): number => drawInt(s.seed, s.tick, `${tag}:${retry}`, k, min, max);

const pick = <T>(list: readonly T[], s: RtState, tag: string, k: number, retry: number): T | undefined => (list.length === 0 ? undefined : list[draw(s, tag, k, retry, 0, list.length - 1)]);

/** The woods of eastern_plain and far_uplands farther from home than half of them, by the way over a map with every region safe. */
const DEEP_EAST: readonly number[] = (() => {
  const start = newRtCampaign(1).current;
  const net = buildNetwork(start.explored.map(() => 1), start.regions.map((r) => ({ ...r, status: 'safe' as const })));
  const east = map.forests.filter((h) => map.hexes[h]?.region === 'eastern_plain' || map.hexes[h]?.region === 'far_uplands');
  const sorted = [...east].sort((a, b) => (net.cost[a] as number) - (net.cost[b] as number) || a - b);
  return sorted.slice(Math.floor(sorted.length / 2));
})();

/** A zone for a role, drawn among the places of its kind that are explored (with `farEast`, a feller's among `DEEP_EAST`); null for a role with no zone. */
function zoneFor(s: RtState, role: RoleId, k: number, retry: number, farEast = false) {
  const explored = (list: readonly number[]) => list.filter((h) => s.explored[h] === 1);
  const woods = farEast ? DEEP_EAST : map.forests;
  const list = role === 'feller' ? explored(woods) : role === 'tar_gatherer' ? explored(map.tarpits) : role === 'farmer' ? explored(map.fields) : null;
  if (list === null) return null;
  const hex = pick(list, s, 'zone', k, retry);
  return hex === undefined ? null : centreOf(hex);
}

/** A role and zone, or an order, that sends a member into a threatened region with the player's yes; null if none is threatened. */
function intoThreat(s: RtState, retry: number): RtAction | null {
  const threatened = s.regions.filter((r) => r.status === 'threatened').map((r) => r.id);
  const region = pick(threatened, s, 'threat', 0, retry);
  if (region === undefined) return null;
  const m = pick(MEMBERS, s, 'sent', 0, retry) as MemberId;
  const wood = pick(map.forests.filter((h) => s.explored[h] === 1 && map.hexes[h]?.region === region), s, 'wood', 0, retry);
  if (wood !== undefined) return { type: 'set_role', member: m, role: 'feller', zone: centreOf(wood), confirmed: true };
  const hex = pick(map.hexes.filter((h) => h.region === region).map((h) => h.index), s, 'into', 0, retry) as number;
  return { type: 'order', member: m, order: { kind: 'explore', ...centreOf(hex) }, confirmed: true };
}

/** The random player's actions before a tick; with `yes`, now and then the player says yes to a threatened region. */
function randomActions(s: RtState, retry: number, withYes: boolean, farEast = false): RtAction[] {
  const out: RtAction[] = [];
  if (s.disagreement && s.talk === null) out.push({ type: 'talk' });
  if (comfortPossible(s)) out.push({ type: 'comfort' });
  if (s.tick % (SEASON_TICKS / 3) !== 0) return out;
  // Three times a season (every 100 ticks until decision 192 made a season 600 ticks): one member is given a role (and zone) drawn at random; the reckless player now and then sends one into a threatened region.
  const m = pick(MEMBERS, s, 'member', 0, retry) as MemberId;
  const role = pick(ROLES, s, 'role', 0, retry) as RoleId;
  const yes = withYes && draw(s, 'yes', 0, retry, 0, 1) === 0;
  const sent = yes ? intoThreat(s, retry) : null;
  out.push(sent ?? { type: 'set_role', member: m, role, zone: zoneFor(s, role, 0, retry, farEast), confirmed: yes });
  // Once a season, an order: to explore, to warn or to visit the smith.
  if (s.tick % SEASON_TICKS === 0) {
    const who = pick(MEMBERS, s, 'orderer', 0, retry) as MemberId;
    const kind = draw(s, 'order', 0, retry, 0, 3);
    const hex = draw(s, 'hex', 0, retry, 0, map.hexes.length - 1);
    const settlement = pick(map.settlements, s, 'settlement', 0, retry) as number;
    const smith = pick(map.smiths, s, 'smith', 0, retry) as number;
    if (kind === 0) out.push({ type: 'order', member: who, order: { kind: 'explore', ...centreOf(hex) }, confirmed: yes });
    if (kind === 1) out.push({ type: 'order', member: who, order: { kind: 'warn', settlement }, confirmed: yes });
    if (kind === 2) out.push({ type: 'order', member: who, order: { kind: 'visit_smith', settlement: smith, sets: [...TOOL_SETS] }, confirmed: yes });
  }
  return out;
}

/**
 * `careful` for the reckless player who leaves the members it sent in: every alert whose list holds a
 * member who has no yes for its region and is not recalled is answered with a recall of those members
 * only; at a season's start a recalled member at home gets the role again, as `careful` does.
 */
function carefulButTheSent(state: RtState): RtState {
  let s = state;
  for (const a of s.alerts) {
    const others = a.members.filter((id) => {
      const m = s.members.find((x) => x.id === id);
      return m !== undefined && m.recall === null && !m.consent.includes(a.region);
    });
    if (others.length === 0) continue;
    const done = act(s, { type: 'recall', members: others });
    if (done.ok) s = done.state;
  }
  return regiven(s);
}

/** With `farEast`: Japheth and Ham sent to fell in `DEEP_EAST` again, where they are not recalled and it needs no yes. */
function deepEast(state: RtState, retry: number): RtState {
  let s = state;
  for (const [k, id] of (['japheth', 'ham'] as const).entries()) {
    const m = s.members.find((x) => x.id === id);
    if (!m || m.recall !== null || (m.role === 'feller' && m.zone !== null && DEEP_EAST.some((h) => centreOf(h).x === m.zone?.x && centreOf(h).y === m.zone.y))) continue;
    const wood = pick(DEEP_EAST, s, 'deep', k, retry) as number;
    const done = act(s, { type: 'set_role', member: id, role: 'feller', zone: centreOf(wood) });
    if (done.ok) s = done.state;
  }
  return s;
}

/**
 * `careful` for the player who leaves alerts unanswered at random (`unanswered`): an alert is answered,
 * by a recall of its region, only where the draw for it (its region and the season its window ends, and
 * the retry) says so; at a season's start a recalled member at home gets the role again, as `careful` does.
 */
function carefulAtRandom(state: RtState, retry: number): RtState {
  let s = state;
  for (const a of s.alerts) {
    if (!a.members.some((id) => s.members.find((m) => m.id === id)?.recall === null)) continue;
    const k = s.regions.findIndex((r) => r.id === a.region);
    const changeAt = s.regions[k]?.changeAt ?? 0;
    if (drawInt(s.seed, changeAt, `answer:${retry}`, k, 0, 1) === 0) continue;
    const done = act(s, { type: 'recall', region: a.region });
    if (done.ok) s = done.state;
  }
  return regiven(s);
}

/** `careful`'s second half alone: at a season's start, a recalled member at home gets the role and zone again where that needs no yes. */
function regiven(state: RtState): RtState {
  if (state.tick % SEASON_TICKS !== 0) return state;
  let s = state;
  for (const m of s.members) {
    const atHome = m.where.kind === 'place' && m.where.hex === map.home;
    if (m.recall === null || m.role === null || !atHome) continue;
    const done = act(s, { type: 'set_role', member: m.id, role: m.role, zone: m.zone });
    if (done.ok) s = done.state;
  }
  return s;
}

/**
 * The household's start: the commanded design set, the worship evening arranged, rest days on, and a
 * full larder, which `playRandom` fills again at every season's start: whether a household feeds
 * itself is step 22's balance, and these campaigns are about danger.
 */
function start(seed: number, farEast = false): RtCampaign {
  let c = newRtCampaign(seed);
  if (farEast) c = { ...c, current: patchRt(c.current, { explored: c.current.explored.map(() => 1) }) };
  const design = commandedDesign();
  for (const section of DESIGN_SECTIONS) {
    const values = Object.fromEntries(DESIGN_PARAMETERS.filter((p) => p.section === section).map((p) => [p.id, design[p.id]]));
    const r = actCampaign(c, { type: 'set_design', section, values } as RtAction);
    if (r.ok) c = r.campaign;
  }
  const w = actCampaign(c, { type: 'set_worship', rotation: [{ format: 'account', topic: null }, { format: 'prayer', topic: null }, { format: 'prepare', topic: 'ridicule' }] });
  if (w.ok) c = w.campaign;
  const current = patchRt(c.current, { stock: { ...c.current.stock, larder: 1e6 } });
  return { ...c, current, seasonStarts: [current], yearStarts: [current] };
}

/**
 * Plays a campaign of `years` at random (`randomActions`), answering every alert as a careful player
 * does (`careful`). On a failure the campaign is where the failure returned it to, and the player plays
 * on from there with the next `retry`; after `maxRetries` failures in a row at the same tick, the
 * player takes the earliest restore point the panel offers, and where it offers none, it throws (a
 * dead end).
 */
export function playRandom(
  seed: number,
  years: number,
  options: {
    readonly reckless?: boolean;
    readonly atOnce?: boolean;
    readonly farEast?: boolean;
    readonly unanswered?: boolean;
    readonly maxRetries?: number;
    readonly each?: (campaign: RtCampaign, events: readonly RtEvent[]) => void;
  } = {},
): RandomPlay {
  const reckless = options.reckless ?? false;
  const farEast = options.farEast ?? false;
  let retry = 0;
  const answer = options.unanswered === true ? (x: RtState) => carefulAtRandom(x, retry) : reckless && options.atOnce !== true ? carefulButTheSent : (x: RtState) => careful(x);
  // After a member was in danger: until this tick, no yes, and everybody with a yes recalled.
  let wary = -1;
  const maxRetries = options.maxRetries ?? 6;
  let c = start(seed, farEast);
  const end = years * 4 * SEASON_TICKS;
  const failures: RandomPlay['failures'][number][] = [];
  const trespasses: RandomPlay['trespasses'][number][] = [];
  const alerts: RandomPlay['alerts'][number][] = [];
  const unsafeSeasons: Partial<Record<RegionId, number>> = {};
  let recalledTicks = 0;
  let cutOffTicks = 0;
  let consentTicks = 0;
  let turnedUnsafe = 0;
  let turnedSafe = 0;
  let nearAtUnsafe = 0;
  let sealedTicks = 0;
  let recalledIntoThreat = 0;
  let recalledWaiting = 0;
  let ticksPlayed = 0;
  let inUnsafe = 0;
  let cutOffAway = 0;
  const lostUnwarned: RandomPlay['lostUnwarned'][number][] = [];
  const cutOffUnwarned: RandomPlay['cutOffUnwarned'][number][] = [];
  // The first tick at which each member was listed on an alert left unanswered, or held the player's yes,
  // in the play that led to the current state since they were last at home (forgotten where a failure
  // returns to an earlier tick, and when the member is home: what led them into danger before is over).
  const warned = new Map<MemberId, number>();
  const forgetFrom = (tick: number): void => {
    for (const [id, at] of [...warned]) if (at >= tick) warned.delete(id);
  };
  let lastFailureAt = -1;
  let inARow = 0;
  while (c.current.tick < end && !c.current.complete) {
    let s = c.current;
    if (s.tick % SEASON_TICKS === 0 && s.stock.larder < 1e5) s = patchRt(s, { stock: { ...s.stock, larder: 1e6 } });
    s = answer(s);
    if (farEast && s.tick % SEASON_TICKS === 0) s = deepEast(s, retry);
    for (const a of randomActions(s, retry, reckless && s.tick > wary, farEast)) {
      const r = act(s, a);
      if (r.ok) s = r.state;
    }
    s = answer(s);
    if (s.tick <= wary) {
      const withYes = s.members.filter((m) => m.consent.length > 0).map((m) => m.id);
      const r = withYes.length > 0 ? act(s, { type: 'recall', members: withYes }) : null;
      if (r?.ok) s = r.state;
    }
    for (const a of s.alerts) {
      for (const id of a.members) if (s.members.find((m) => m.id === id)?.recall === null && !warned.has(id)) warned.set(id, s.tick);
    }
    for (const m of s.members) if (consentOf(m).length > 0 && !warned.has(m.id)) warned.set(m.id, s.tick);
    const before = s;
    const r = tickCampaign({ ...c, current: s });
    ticksPlayed++;
    if (!r.ok) {
      if (!('failure' in r)) break;
      failures.push({ failure: r.failure, at: before.tick, back: r.campaign.current.tick, offers: r.offers });
      if (r.failure.id === 'member_in_danger' && !warned.has(r.failure.params.member as MemberId)) lostUnwarned.push({ tick: before.tick, member: r.failure.params.member as MemberId });
      forgetFrom(r.campaign.current.tick);
      if (r.failure.id === 'member_in_danger') wary = before.tick;
      inARow = before.tick === lastFailureAt ? inARow + 1 : 1;
      lastFailureAt = before.tick;
      retry++;
      c = r.campaign;
      if (inARow > maxRetries) {
        const earliest = r.offers[r.offers.length - 1];
        const back = earliest ? returnTo(r.campaign, earliest) : null;
        if (!back) throw new Error(`dead end at ${before.tick}: ${JSON.stringify(r.failure)}`);
        c = back;
        forgetFrom(c.current.tick);
        inARow = 0;
      }
      continue;
    }
    const after = r.campaign.current;
    options.each?.(r.campaign, r.events as readonly RtEvent[]);
    trespasses.push(...trespassesOf(before, after));
    for (const e of r.events as readonly RtEvent[]) {
      if (e.id === 'region_threatened') alerts.push({ tick: before.tick, region: e.params.region as RegionId, concerns: e.params.concerns === true });
    }
    const safeNet = buildNetwork(after.explored, after.regions);
    for (const m of after.members) {
      if (m.recall !== null) recalledTicks++;
      if (m.why === 'cut_off') cutOffTicks++;
      if (m.consent.length > 0) consentTicks++;
      const h = hexOfMember(m);
      if (h !== map.home && (safeNet.cost[h] as number) < 0) sealedTicks++;
      const was = before.members.find((x) => x.id === m.id);
      const from = was ? map.hexes[hexOfMember(was)]?.region : undefined;
      const to = map.hexes[h]?.region;
      if (was?.recall && from !== to && after.regions.find((x) => x.id === to)?.status === 'threatened') recalledIntoThreat++;
      if (m.recall !== null && m.where.kind === 'place' && m.where.hex !== map.home && m.why === 'cut_off') recalledWaiting++;
      if (after.regions.find((x) => x.id === to)?.status === 'unsafe') inUnsafe++;
      if (m.why === 'cut_off' && h !== map.home) {
        cutOffAway++;
        if (!warned.has(m.id)) cutOffUnwarned.push({ tick: after.tick, member: m.id });
      }
      if (m.where.kind === 'place' && m.where.hex === map.home) warned.delete(m.id);
    }
    for (const reg of after.regions) {
      const was = before.regions.find((x) => x.id === reg.id)?.status;
      if (was !== 'unsafe' && reg.status === 'unsafe') {
        turnedUnsafe++;
        nearAtUnsafe += after.members.filter((m) => {
          const h = hexOfMember(m);
          return map.hexes[h]?.region !== reg.id && neighbours(h).some((k) => map.hexes[k]?.region === reg.id);
        }).length;
      }
      if (was === 'unsafe' && reg.status === 'safe') turnedSafe++;
    }
    if (after.tick % SEASON_TICKS === 0) for (const reg of after.regions) if (reg.status === 'unsafe') unsafeSeasons[reg.id] = (unsafeSeasons[reg.id] ?? 0) + 1;
    c = r.campaign;
  }
  return {
    campaign: c,
    failures,
    trespasses,
    alerts,
    recalledTicks,
    cutOffTicks,
    unsafeSeasons,
    turnedUnsafe,
    turnedSafe,
    consentTicks,
    nearAtUnsafe,
    ticksPlayed,
    sealedTicks,
    recalledIntoThreat,
    recalledWaiting,
    inUnsafe,
    cutOffAway,
    lostUnwarned,
    cutOffUnwarned,
  };
}

/**
 * Members who stepped, in this tick, into a region that was not open to them at its start: an `unsafe`
 * one, or a `threatened` one they had no yes for (rules sections 4 to 6 and 11), with the role or zone
 * or with the order, and were not recalled: a recalled member's way out may cross threatened land in
 * time (the lead's decision of 2026-12-08, escape.ts); whether it is out in time, the safety check says.
 */
function trespassesOf(before: RtState, after: RtState): RandomPlay['trespasses'] {
  const out: RandomPlay['trespasses'][number][] = [];
  for (const m of after.members) {
    const was = before.members.find((x) => x.id === m.id);
    if (!was) continue;
    const from = map.hexes[hexOfMember(was)]?.region;
    const to = map.hexes[hexOfMember(m)]?.region;
    if (!from || !to || from === to) continue;
    const status = before.regions.find((x) => x.id === to)?.status ?? 'safe';
    const yes = [...was.consent, ...(was.order?.consent ?? [])].includes(to) || was.recall !== null;
    if (status === 'unsafe' || (status === 'threatened' && !yes)) out.push({ tick: before.tick, member: m.id, region: to, status });
  }
  return out;
}
