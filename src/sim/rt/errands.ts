import { FOOD_PER_SEASON } from '../data/food.ts';
import { PRODUCED_MIN } from '../data/household.ts';
import { EXPLORE_REACH_MM, SEASON_TICKS, WARN_TICKS } from '../data/rt.ts';
import { SMITH_PRICE, TOOL_FULL } from '../data/tools.ts';
import { WARN_RIDICULE_CHANCE } from '../data/warning.ts';
import { HEX_COUNT, neighbours } from '../hex.ts';
import { MEMBERS, ORDER_KINDS, TOOL_SETS, VARIANT_COUNT } from '../ids.ts';
import type { MemberId, OrderNote, OrderRefusal, OrderWait, RegionId, ToolSet } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { draw, drawInt } from '../random.ts';
import { orderedSets } from '../work.ts';
import { deepFreeze, owned } from '../world.ts';
import { layDown, markExplored, networkOf, working } from './draft.ts';
import type { Working, WorkingMember } from './draft.ts';
import { centreOf, hexAt } from './geometry.ts';
import type { Point } from './geometry.ts';
import { go, stay } from './loops.ts';
import type { Step } from './loops.ts';
import { gatheringUnderWay } from './routine.ts';
import { seasonIndexOf } from './time.ts';
import type { OrderCheck, RtErrand, RtMember, RtOrder, RtState } from './types.ts';
import { asBegun, networkFor, openFor, ticksTo, withoutOrder } from './walk.ts';
import { wayBetween } from './network.ts';
import { hexOfMember, withinReach } from './zones.ts';

/*
 * Rules section 6: direct orders. An order is one errand for one member: it sets the role aside, and
 * when it is done the member walks home and takes the role up again. It is checked when it is given
 * (`checkOrder`), may wait (rules sections 5 and 7), begins with a load laid down, is carried out on
 * arrival, and ends when the member is home again.
 */

/** A copy of an order as plain data, or null when it is not an order. */
export function orderOf(value: unknown): RtOrder | null {
  if (value === null || typeof value !== 'object') return null;
  const o = value as { kind?: unknown; settlement?: unknown; sets?: unknown; x?: unknown; y?: unknown };
  if (!ORDER_KINDS.includes(o.kind as never)) return null;
  const hex = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < HEX_COUNT;
  switch (o.kind) {
    case 'warn':
      return hex(o.settlement) ? { kind: 'warn', settlement: o.settlement } : null;
    case 'visit_smith': {
      if (!hex(o.settlement) || !Array.isArray(o.sets) || o.sets.length === 0) return null;
      if (!o.sets.every((s) => TOOL_SETS.includes(s as never))) return null;
      return { kind: 'visit_smith', settlement: o.settlement, sets: orderedSets(o.sets) };
    }
    case 'explore': {
      if (typeof o.x !== 'number' || typeof o.y !== 'number' || !Number.isInteger(o.x) || !Number.isInteger(o.y)) return null;
      return hexAt({ x: o.x, y: o.y }) === -1 ? null : { kind: 'explore', x: o.x, y: o.y };
    }
    default:
      return null;
  }
}

/** The sets of tools on their way to a smith with a member: named in an order of theirs that is not done, or paid for and brought home (rules section 6). */
export function setsAway(m: Pick<RtMember, 'order' | 'repairs'>): ToolSet[] {
  const named = m.order && m.order.order.kind === 'visit_smith' ? m.order.order.sets : [];
  return TOOL_SETS.filter((set) => named.includes(set) || m.repairs.includes(set));
}

/** Whether the household is prepared for ridicule in the season of a tick (rules section 7: through the season `preparedUntil` names). */
function preparedForRidicule(state: Pick<RtState, 'preparedUntil' | 'tick'>): boolean {
  return state.preparedUntil.ridicule >= seasonIndexOf(state.tick);
}

/**
 * Rules section 6: the place an `explore` order walks to: the explored land nearest the point that the
 * member's network reaches, by the squared distance of its centre; on equal distances the lower hex.
 * Null where the network reaches none. `open`: the regions opened for the member, when it is asked
 * with the region of the point opened too (step 21, before the player's yes is given).
 */
function exploreTarget(w: Working, m: WorkingMember, point: Point, open: readonly RegionId[] | null = null): number | null {
  const net = open === null ? networkFor(w, m) : networkOf(w, open);
  let best = -1;
  let bestD2 = Infinity;
  for (let h = 0; h < HEX_COUNT; h++) {
    if ((net.cost[h] as number) < 0) continue;
    const c = centreOf(h);
    const dx = c.x - point.x;
    const dy = c.y - point.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      best = h;
      bestD2 = d2;
    }
  }
  return best === -1 ? null : best;
}

/** The hex an order walks to, or null where it has none now (an `explore` order whose land no way reaches). */
export function targetFor(w: Working, m: WorkingMember, order: RtOrder): number | null {
  return order.kind === 'explore' ? exploreTarget(w, m, { x: order.x, y: order.y }) : order.settlement;
}

/**
 * Why a place cannot be gone to by a member now: unexplored, in an `unsafe` region, or no way leads
 * there from where they are; null when it can. A place in a `threatened` region that is not opened
 * for the member is asked about first (step 21): its way is looked for with that region opened, and
 * `threatened` names the region, for the note.
 */
function placeRefusal(w: Working, m: WorkingMember, hex: number): { readonly refusal: OrderRefusal | null; readonly threatened: RegionId | null } {
  const map = getMap();
  if (w.explored[hex] !== 1) return { refusal: 'unexplored', threatened: null };
  const region = map.hexes[hex]?.region;
  if (region === undefined) return { refusal: 'invalid_value', threatened: null };
  if (w.status[region] === 'unsafe') return { refusal: 'region_unsafe', threatened: null };
  const open = openFor(w, m);
  const threatened = w.status[region] === 'threatened' && !open.includes(region) ? region : null;
  const net = threatened === null ? networkFor(w, m) : networkOf(w, [...open, threatened]);
  return { refusal: wayBetween(net, hexOfMember(m), hex) ? null : 'no_way', threatened };
}

/**
 * Step 21 (rules sections 5 and 6): the `threatened` region the place of an order lies in that is not
 * opened for the member, which the player's yes (`confirmed`) opens for them; null when there is none.
 * For an order `checkOrderIn` takes.
 */
export function orderThreat(w: Working, m: WorkingMember, order: RtOrder): RegionId | null {
  const map = getMap();
  const hex = order.kind === 'explore' ? hexAt({ x: order.x, y: order.y }) : order.settlement;
  const region = map.hexes[hex]?.region;
  if (region === undefined || w.status[region] !== 'threatened') return null;
  // The yes of the order the member has goes with it when this one replaces it.
  return openFor(w, withoutOrder(m)).includes(region) ? null : region;
}

/**
 * Rules section 6 (decision 64): whether a direct order can be given to a member, and what the game
 * says before it is taken. Pure, and cheap enough for the interface to ask before it sends an order.
 * - `warn`: to an explored settlement, not in an `unsafe` region, that a way reaches.
 * - `visit_smith`: as `warn`, to a settlement with a smith, naming a set below full condition and none
 *   that is on its way to a smith with another member.
 * - `explore`: a point with explored land within one hex of it (its own hex or a neighbour), not
 *   in water the player sees (step 22c: only an explored hex is refused as `water`; for land that is
 *   not explored the answer never depends on its terrain), not in an `unsafe` region, whose nearest
 *   explored land a way reaches. The member walks to that land, never into water, and on arrival
 *   everything within the reach of the point is explored, water too.
 * The note `several_warners`: a `warn` while another member is on that errand or has warned in this
 * season, and the household is not prepared for ridicule. Step 21, the note `region_threatened`: the
 * place lies in a `threatened` region that is not opened for the member (the way is looked for with
 * it opened); `act` takes such an order only with the player's yes (`confirmed`). Step 22c: that region
 * is named in `consentFor` (the region `orderThreat` gives the yes for).
 */
export function checkOrderIn(w: Working, id: MemberId, given: unknown): OrderCheck {
  const map = getMap();
  const state = w.base;
  const held = MEMBERS.includes(id) ? w.members.find((x) => x.id === id) : undefined;
  const order = orderOf(given);
  if (!held || !order) return { ok: false, reason: 'invalid_value' };
  // Step 21: a new order replaces the one the member has, and the yes given with it (the lead's
  // decision of 2026-12-08): it is checked as for a member with no order.
  const m = withoutOrder(held);
  if (order.kind === 'explore') {
    const hex = hexAt({ x: order.x, y: order.y });
    const h = map.hexes[hex];
    if (!h) return { ok: false, reason: 'invalid_value' };
    // Step 22c (the lead's reading): the answer for land that is not explored never depends on its
    // terrain. `deep_unexplored` comes first; `water` only where the player sees the water (explored).
    const explored = w.explored[hex] === 1;
    if (!explored && !neighbours(hex).some((n) => w.explored[n] === 1)) return { ok: false, reason: 'deep_unexplored' };
    if (explored && h.terrain === 'water') return { ok: false, reason: 'water' };
    if (w.status[h.region] === 'unsafe') return { ok: false, reason: 'region_unsafe' };
    const open = openFor(w, m);
    const threatened = w.status[h.region] === 'threatened' && !open.includes(h.region);
    if (exploreTarget(w, m, order, threatened ? [...open, h.region] : null) === null) return { ok: false, reason: 'no_way' };
    return { ok: true, notes: threatened ? ['region_threatened'] : [], consentFor: threatened ? [h.region] : [] };
  }
  if (!map.settlements.includes(order.settlement)) return { ok: false, reason: 'not_a_settlement' };
  if (order.kind === 'visit_smith') {
    if (!map.smiths.includes(order.settlement)) return { ok: false, reason: 'no_smith' };
    // A set the member has paid for and brings home is repaired already: it counts as full here, and as on its way.
    if (!order.sets.some((set) => w.tools[set] < TOOL_FULL && !m.repairs.includes(set))) return { ok: false, reason: 'nothing_to_repair' };
    const away = (set: ToolSet) => m.repairs.includes(set) || w.members.some((o) => o.id !== m.id && setsAway(o).includes(set));
    if (order.sets.some(away)) return { ok: false, reason: 'set_on_its_way' };
  }
  const place = placeRefusal(w, m, order.settlement);
  if (place.refusal) return { ok: false, reason: place.refusal };
  const notes: OrderNote[] = [];
  if (order.kind === 'warn' && !preparedForRidicule(state)) {
    const season = seasonIndexOf(state.tick);
    const another = w.members.some((o) => o.id !== m.id && ((o.order !== null && o.order.order.kind === 'warn') || o.lastWarnSeason === season));
    if (another) notes.push('several_warners');
  }
  if (place.threatened !== null) notes.push('region_threatened');
  return { ok: true, notes, consentFor: place.threatened === null ? [] : [place.threatened] };
}

/**
 * Rules sections 5 and 7: why an order that waits cannot begin now, or null when it can: the family is
 * called home or together (the evening, rest, or a talk or comfort under way), no way
 * leads to its place, or the walk there, the time there and the walk home could not be done before
 * the next date on the calendar of comings home. The calendar is always there (the lead's decision of
 * 2026-12-08, third review of step 20): the check holds whether or not an evening is arranged or rest
 * days are on at that moment, so that switching both off for a pause lets no errand overrun a date.
 * A coming home put off, or a call at once waiting for an errand, is due already.
 */
function waitsFor(w: Working, waiting: WorkingMember, order: RtOrder): OrderWait | null {
  const s = w.base;
  // The ways of the order as they are once it is under way, with its yes (walk.ts).
  const m = asBegun(waiting);
  const r = s.routine;
  // No errand begins or resumes while the family is called, at home together, at its evening or its
  // rest, or while a talk or comfort is under way (the lead's decision of 2026-12-08). That holds for
  // every member, also those a talk does not call: their new errands wait. An errand already under way
  // of a member the talk does not call goes on during the talk (priority.ts breaks off only those it
  // calls): that is intended.
  if ((r.stay !== 'none' && r.stay !== 'put_off') || gatheringUnderWay(s)) return 'family_home';
  const target = targetFor(w, m, order);
  if (target === null) return 'no_way';
  const there = ticksTo(w, m, target, false);
  const back = there === null ? null : ticksTo(w, { ...m, where: { kind: 'place', hex: target } }, getMap().home, false);
  if (there === null || back === null) return 'no_way';
  // A coming home put off, or a call at once waiting for an errand, is due already: an errand begun
  // now could not be back before it.
  if (r.atOnce) return 'back_too_late';
  const due = r.stay === 'put_off' ? r.callDue : r.dueSeason * SEASON_TICKS;
  const time = there + (order.kind === 'warn' ? WARN_TICKS : 0) + back;
  return s.tick + time > due ? 'back_too_late' : null;
}

/**
 * Rules section 6: the step of a member's direct order, or null when it waits (the member goes on
 * below it: coming home, the role). An order that can begin lays the load down first (a farmer carries
 * the crop home first), then walks to its place; there, a warning lasts its time; then home. An order
 * whose place no way reaches any more waits again.
 */
export function errandStep(w: Working, m: WorkingMember, here: number): Step | null {
  const e = m.order;
  if (!e) return null;
  const home = getMap().home;
  switch (e.stage) {
    case 'waiting': {
      const waits = waitsFor(w, m, e.order);
      if (waits !== null) {
        if (e.waits !== waits) m.order = { ...e, waits };
        return null;
      }
      if (m.load?.cargo === 'food') return go(home, 'carry');
      layDown(w, m);
      const target = targetFor(w, asBegun(m), e.order) as number;
      m.order = { ...e, stage: 'going', waits: null, target };
      return go(target, 'walk_to_errand');
    }
    case 'going':
      if (here !== e.target && !wayBetween(networkFor(w, m), here, e.target)) {
        m.order = { ...e, stage: 'waiting', waits: 'no_way', target: -1 };
        return null;
      }
      return go(e.target, 'walk_to_errand');
    case 'there':
      if (w.base.tick < e.until) return stay('warn');
      m.order = { ...e, stage: 'returning', until: -1 };
      return go(home, 'walk_home');
    case 'returning':
      return go(home, 'walk_home');
  }
}

/**
 * Rules section 6: an errand arrives at its place, in a tick (an action of the player tells nothing,
 * so the next tick carries it out).
 * - `warn`: the response is drawn as the season engine drew it (the season of arrival as the draw's turn,
 *   the member's index in MEMBERS) and told as `warn_response`; ridicule is kept as the season's yes
 *   or no; the season becomes the season of the last warning, the household's and the member's; the
 *   warning lasts WARN_TICKS.
 * - `visit_smith`: for each named set below full condition, the worse first and the felling tools on
 *   a tie, the price is paid from the larder only if it holds the price beyond the season's meal
 *   (`tools_repaired`, and the member brings the set home), otherwise nothing is paid
 *   (`tools_unpaid`); the member counts as having worked near a settlement in this season; the
 *   smith's offer is told on the first visit (`smith_offer`).
 * - `explore`: everything within EXPLORE_REACH_MM of the point is explored (`explored`).
 */
export function errandArrive(w: Working, m: WorkingMember): void {
  const e = m.order;
  if (!w.ticking || !e || e.stage !== 'going' || m.doing !== 'walk_to_errand' || m.where.kind !== 'place' || m.where.hex !== e.target) return;
  const t = w.base.tick;
  const season = seasonIndexOf(t);
  const order = e.order;
  switch (order.kind) {
    case 'warn': {
      const seed = w.base.seed;
      const index = MEMBERS.indexOf(m.id);
      const kind = draw(seed, season, 'warn_kind', index) < WARN_RIDICULE_CHANCE ? 'ridicule' : 'indifference';
      const variant = drawInt(seed, season, 'warn_variant', index, 0, VARIANT_COUNT - 1);
      w.events.push({ id: 'warn_response', params: { kind, variant, hex: e.target, member: m.id } });
      if (kind === 'ridicule') w.ridiculed = true;
      w.lastWarnSeason = season;
      m.lastWarnSeason = season;
      m.order = { ...e, stage: 'there', until: t + WARN_TICKS };
      return;
    }
    case 'visit_smith': {
      // A set already paid for and on its way home (with this member or another) is not paid for again.
      const paid = (set: ToolSet) => w.members.some((o) => o.repairs.includes(set));
      const due = order.sets.filter((set) => w.tools[set] < TOOL_FULL && !paid(set)).sort((a, b) => w.tools[a] - w.tools[b] || TOOL_SETS.indexOf(a) - TOOL_SETS.indexOf(b));
      for (const set of due) {
        if (w.stock.larder - FOOD_PER_SEASON < SMITH_PRICE - PRODUCED_MIN) {
          w.events.push({ id: 'tools_unpaid', params: { member: m.id, set, price: SMITH_PRICE } });
          continue;
        }
        w.stock.larder -= SMITH_PRICE;
        m.repairs = [...m.repairs, set];
        w.events.push({ id: 'tools_repaired', params: { member: m.id, set, food: SMITH_PRICE } });
      }
      w.nearSettlement = true;
      if (!w.smithOfferTold) {
        w.events.push({ id: 'smith_offer', params: {} });
        w.smithOfferTold = true;
      }
      m.order = { ...e, stage: 'returning' };
      return;
    }
    case 'explore': {
      let count = 0;
      for (let h = 0; h < HEX_COUNT; h++) {
        if (withinReach(h, { x: order.x, y: order.y }, EXPLORE_REACH_MM) && markExplored(w, h)) count++;
      }
      w.events.push({ id: 'explored', params: { member: m.id, hexes: count } });
      m.order = { ...e, stage: 'returning' };
      return;
    }
  }
}

/**
 * A member who arrives home: the sets they bring from the smith are in full condition again, and an
 * errand on its way home is done (rules section 6). The role is taken up again at once.
 */
export function arriveHome(w: Working, m: WorkingMember): void {
  if (m.repairs.length > 0) {
    for (const set of m.repairs) w.tools[set] = TOOL_FULL;
    m.repairs = [];
  }
  if (m.order?.stage === 'returning') m.order = null;
}

/** A new order as the member holds it: waiting until `nextStep` begins it; `consent`, the regions the player's yes opened for it (step 21). */
export function errandOf(order: RtOrder, consent: readonly RegionId[] = []): RtErrand {
  return { order, stage: 'waiting', waits: null, target: -1, until: -1, consent: [...consent] };
}

/**
 * Rules section 6 (decision 64): `checkOrderIn` for a state. Pure, never changes its input; the result
 * is frozen. The interface asks it before it sends an `order` action, which refuses what it refuses.
 */
export function checkOrder(input: RtState, id: MemberId, order: RtOrder): OrderCheck {
  return deepFreeze(checkOrderIn(working(owned(input)), id, order));
}
