import { SOWN_MAX, STORES_TARGET } from '../data/food.ts';
import { PRODUCED_MIN } from '../data/household.ts';
import { CROP_LOAD, FELL_MIN_LOGS, LOADED_PACE, SEASON_TICKS, STORE_RESERVE, STORE_SLACK_TICKS, TAR_ZONE_REACH_MM, WOOD_ZONE_REACH_MM } from '../data/rt.ts';
import { FIELD_CARE_FACTOR } from '../data/skills.ts';
import { STAGE_DEFS } from '../data/stages.ts';
import type { Cargo, DoingId, MaterialId, StageId, WhyId } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { fieldAt, pileAmount } from './draft.ts';
import type { Working, WorkingMember } from './draft.ts';
import type { Point } from './geometry.ts';
import { loadSize, workPerTick, yieldOf } from './labour.ts';
import { lineHexes } from './line.ts';
import { entryCost, wayBetween, wayTicks } from './network.ts';
import { seasonOfTick, ticksIntoSeason } from './time.ts';
import type { RtClaim, RtField, RtMember, RtState } from './types.ts';
import { closedFor, lineWalk, networkFor, openFor, targetOf, ticksAlong, ticksTo } from './walk.ts';
import { currentOf, factsOf, isFinished } from './stages.ts';
import { fittingLand, hexOfMember, tarGroups, withinReach, workPlaceOf, zoneKindOf, zoneLand } from './zones.ts';

/*
 * Rules section 5: what a member does without being told. A member at a place decides the next step
 * from their role's loop: the first line that is possible is done. A decision is a step, which
 * members.ts carries out.
 */

/** The work done at a place in a tick. */
export type WorkDoing = 'fell' | 'hew' | 'join' | 'gather_tar' | 'boil_tar' | 'coat' | 'sow' | 'tend' | 'reap' | 'store';
/** What a member walks for (step 21: `hurry_home`, recalled). */
export type WalkDoing = 'walk_home' | 'walk_to_work' | 'walk_to_pile' | 'carry' | 'walk_to_errand' | 'hurry_home';
/** What a member does at a place that is no work (step 20): warning at a settlement, the family's time together at home. */
export type StayDoing = 'warn' | 'worship' | 'rest' | 'talk' | 'comfort';

/**
 * A member's next step:
 * - `work`: work at the place where they stand, this tick;
 * - `go`: walk to `target` (with `claim`, the load a hauler speaks for on setting out);
 * - `idle`: wait where they stand, or with `home` at home (walking there first);
 * - `stay`: be at the place where they stand for something that is no work (step 20).
 * `why` is the reason for an idle step, or for a later line of the loop than the first.
 */
export type Step =
  | { readonly kind: 'work'; readonly doing: WorkDoing; readonly why: WhyId | null }
  | { readonly kind: 'go'; readonly target: number; readonly doing: WalkDoing; readonly why: WhyId | null; readonly claim: RtClaim | null }
  | { readonly kind: 'idle'; readonly why: WhyId; readonly home: boolean }
  | { readonly kind: 'stay'; readonly doing: StayDoing; readonly why: null };

export const go = (target: number, doing: WalkDoing, why: WhyId | null = null, claim: RtClaim | null = null): Step => ({ kind: 'go', target, doing, why, claim });
export const idle = (why: WhyId, home = false): Step => ({ kind: 'idle', why, home });
const work = (doing: WorkDoing, why: WhyId | null = null): Step => ({ kind: 'work', doing, why });
export const stay = (doing: StayDoing): Step => ({ kind: 'stay', doing, why: null });

/** The state that the zones read, from the working copy. */
function zoneState(w: Working) {
  return { timber: w.timber, piles: w.piles, explored: w.explored, regions: w.base.regions };
}

/**
 * Whether a member's own hex is land of the zone, without working the whole zone out: within the
 * reach, explored, and in a region that is neither `unsafe` nor `threatened` unless it is opened for
 * them (theirs, or one they were sent into). A quick test for the member who goes on working where
 * they stand.
 */
function standsInZone(w: Working, m: WorkingMember, hex: number, kind: 'wood' | 'tar', point: Point): boolean {
  const map = getMap();
  const h = map.hexes[hex];
  if (!h || w.explored[hex] !== 1) return false;
  const status = w.status[h.region];
  if (status === 'unsafe' || (status === 'threatened' && !openFor(w, m).includes(h.region))) return false;
  if (kind === 'wood') return h.terrain === 'forest' && withinReach(hex, point, WOOD_ZONE_REACH_MM);
  const group = tarGroups().find((g) => g.includes(hex));
  return group !== undefined && group.some((p) => withinReach(p, point, TAR_ZONE_REACH_MM));
}

/**
 * The pieces of a member's work zone between which its role walks straight across (decision 193): a
 * feller's wood within the zone's reach (also a piece felled bare: the feller stands there), a tar
 * gatherer's pits, a farmer's fields; null for a role without a zone, a zone not given, and a hauler's,
 * whose trips to a pile and to the site stay on the ways. Whether a piece is explored and open to the
 * member is the line's own test (`straightTicks`).
 */
export function straightLand(w: Working, m: WorkingMember): readonly number[] | null {
  if (m.role === null || m.zone === null) return null;
  const kind = zoneKindOf(m.role);
  if (kind === null || kind === 'piles') return null;
  const point = m.zone;
  return kind === 'wood' ? getMap().forests.filter((h) => withinReach(h, point, WOOD_ZONE_REACH_MM)) : fittingLand(zoneState(w), kind, point);
}

/**
 * Decision 193 (rules sections 3 and 5): the ticks of the straight line from `here` to `target`, or
 * null where the member walks the ways. A member at a piece of their zone's land (`land`) whom their
 * role sends to another piece of it walks straight across where every hex the line touches is land
 * they could walk now (explored, not water: the river is crossed only at fords and on the ways; not
 * `unsafe`, and not `threatened` unless it is opened for them), where the ways lead there too, and
 * where the line is quicker than the way (both counted as walked, at their pace). Never home or the
 * building ground, never on an errand or after a recall.
 */
export function straightTicks(w: Working, m: WorkingMember, here: number, target: number, land: readonly number[] | null): number | null {
  if (land === null || here === target || m.recall !== null || (m.order !== null && m.order.stage !== 'waiting')) return null;
  const kind = m.role === null ? null : zoneKindOf(m.role);
  if (kind === null || kind === 'piles') return null;
  const map = getMap();
  if (here === map.home || here === map.ark || target === map.home || target === map.ark) return null;
  if (!land.includes(here) || !land.includes(target)) return null;
  for (const h of lineHexes(here, target)) if (w.explored[h] !== 1 || entryCost(h) === null || closedFor(w, m, h)) return null;
  const way = wayBetween(networkFor(w, m), here, target);
  if (!way) return null;
  const loaded = m.load !== null;
  const line = lineWalk(here, target, 0, loaded).ticks;
  return line < ticksAlong(way, 0, loaded) ? line : null;
}

/** Decision 193: whether a member walks straight from `here` to `target` (`straightTicks`). */
export function straightTo(w: Working, m: WorkingMember, here: number, target: number): boolean {
  return straightTicks(w, m, here, target, straightLand(w, m)) !== null;
}

/**
 * Among `candidates`, the one nearest to `here` by the ticks of the way in the member's network, or of
 * the straight line across the zone where the member would walk it (decision 193); on equal ticks the
 * lower hex. `null` when no way leads to any.
 */
function nearestByWay(w: Working, m: WorkingMember, here: number, candidates: readonly number[]): number | null {
  return nearestWithTicks(w, m, here, candidates)?.hex ?? null;
}

/** `nearestByWay` with the ticks it counts (the way's, or the line's); also the outlook's choice of the next piece of a zone (outlook.ts). */
export function nearestWithTicks(w: Working, m: WorkingMember, here: number, candidates: readonly number[]): { readonly hex: number; readonly ticks: number } | null {
  const net = networkFor(w, m);
  const land = straightLand(w, m);
  let best: { hex: number; ticks: number } | null = null;
  for (const h of [...candidates].sort((a, b) => a - b)) {
    const way = wayBetween(net, here, h);
    if (!way) continue;
    const ticks = Math.min(wayTicks(way), straightTicks(w, m, here, h, land) ?? Infinity);
    if (!best || ticks < best.ticks) best = { hex: h, ticks };
  }
  return best;
}

/** The ticks of the way between two hexes in a member's network (or of the line across the zone, decision 193), or null where none leads. */
function ticksBetween(w: Working, m: WorkingMember, a: number, b: number): number | null {
  const way = wayBetween(networkFor(w, m), a, b);
  return way ? Math.min(wayTicks(way), straightTicks(w, m, a, b, straightLand(w, m)) ?? Infinity) : null;
}

/** What the current stage and the next one still need of a material (rules section 5, the hauler's rule). A stage whose amount is not yet set needs nothing. */
function stillNeeded(w: Working, material: MaterialId): number {
  const state = w.base;
  const facts = factsOf(state.design);
  const current = currentOf(state);
  if (current === null) return 0;
  const k = facts.list.indexOf(current);
  let need = 0;
  for (const stage of facts.list.slice(k, k + 2)) {
    if (STAGE_DEFS[stage].material !== material) continue;
    need += Math.max(0, (facts.amount[stage] ?? 0) - state.built[stage]);
  }
  return need;
}

/**
 * Rules section 5, the hauler's rule: which cargo to fetch first. Raw tar only once `tar_boiling` is
 * learned. The site lacks a material while it holds less of it (logs and beams for timber, raw tar and
 * pitch for tar) than the current stage and the next one still need; of two that are lacking, the one
 * covered less comes first; logs when nothing is lacking. The other cargo follows, for when no pile of
 * the first can be reached (the lead's reading: a hauler does not idle while a pile of the other can).
 */
export function cargoOrder(w: Working): Cargo[] {
  const tar = w.base.learned.includes('tar_boiling');
  if (!tar) return ['logs'];
  const s = w.stock;
  const needTimber = stillNeeded(w, 'beams');
  const needTar = stillNeeded(w, 'pitch');
  const heldTimber = s.logs + s.beams;
  const heldTar = s.rawTar + s.pitch;
  const timberLacks = heldTimber < needTimber - PRODUCED_MIN;
  const tarLacks = heldTar < needTar - PRODUCED_MIN;
  // Covered less: heldTar ÷ needTar < heldTimber ÷ needTimber, multiplied out (both needs are above 0 here).
  const tarFirst = tarLacks && (!timberLacks || heldTar * needTimber < heldTimber * needTar);
  return tarFirst ? ['raw_tar', 'logs'] : ['logs', 'raw_tar'];
}

/** What other members have spoken for of a pile's cargo. */
export function claimedByOthers(w: Working, self: WorkingMember, hex: number, cargo: Cargo): number {
  let sum = 0;
  for (const o of w.members) {
    if (o === self) continue;
    const c = o.job.claim;
    if (c && c.hex === hex && c.cargo === cargo) sum += c.amount;
  }
  return sum;
}

/**
 * Whether somebody is adding to the pile on a hex: a member at work on that piece of land (felling,
 * gathering tar), or on the way to work there.
 */
function beingAdded(w: Working, self: WorkingMember, hex: number): boolean {
  return w.members.some((o) => {
    if (o === self) return false;
    if ((o.doing === 'fell' || o.doing === 'gather_tar') && o.where.kind === 'place' && o.where.hex === hex) return true;
    return o.doing === 'walk_to_work' && (o.role === 'feller' || o.role === 'tar_gatherer') && targetOf(o) === hex;
  });
}

/**
 * Rules section 5, the hauler's rule: among the piles that can be reached (in `within` when it is
 * given: a hauler's own zone, or a feller's), the one that gives the most for the walk: what it holds
 * and is not yet spoken for, up to one load, divided by the time there and back (from where the
 * member stands to the pile, and loaded from the pile to the site). On equal value the lower hex. A
 * pile from which no way leads to the site is not one that can be reached. The step speaks for the
 * load.
 *
 * A hauler sets out only for a pile that holds a full load for it not yet spoken for, or for the last
 * part of a load: what a pile holds when nobody is adding to it any more (the lead's reading of
 * 2026-12-07), so that nobody walks for the first log of a feller who has just begun.
 *
 * Near a due moment of the coming home (`w.backBy`, step 20), only a pile is taken from which the
 * load can be brought to the site and the member be home by then.
 */
export function haulStep(w: Working, m: WorkingMember, here: number, within: readonly number[] | null, why: WhyId | null): Step | null {
  const map = getMap();
  const site = map.ark;
  const net = networkFor(w, m);
  const load = loadSize(w.base, m.practice);
  const siteHome = w.backBy === null ? 0 : wayTicks(wayBetween(net, site, map.home) ?? [site]);
  const left = w.backBy === null ? Infinity : w.backBy - w.base.tick - siteHome;
  for (const cargo of cargoOrder(w)) {
    let best: { hex: number; amount: number; time: number } | null = null;
    for (const p of w.piles) {
      if (within && !within.includes(p.hex)) continue;
      const free = pileAmount(w.piles, p.hex, cargo) - claimedByOthers(w, m, p.hex, cargo);
      if (free <= PRODUCED_MIN) continue;
      if (free < load - PRODUCED_MIN && beingAdded(w, m, p.hex)) continue;
      const there = wayBetween(net, here, p.hex);
      const back = there ? wayBetween(net, p.hex, site) : null;
      if (!there || !back) continue;
      // Decision 193: a feller who hauls from the zone's piles walks straight to one where it is quicker.
      const straight = within === null ? null : straightTicks(w, m, here, p.hex, within);
      const time = Math.min(wayTicks(there), straight ?? Infinity) + wayTicks(back, LOADED_PACE);
      if (time > left) continue;
      const amount = Math.min(free, load);
      // amount ÷ time > best.amount ÷ best.time, multiplied out (a time may be 0).
      if (!best || amount * best.time > best.amount * time) best = { hex: p.hex, amount, time };
    }
    if (best) return go(best.hex, 'walk_to_pile', why, { hex: best.hex, cargo, amount: best.amount });
  }
  return null;
}

/** The step of a member whose zone took in nothing: wait at home where its land is closed by a region, otherwise where they stand. */
function shortfallStep(shortfall: string | null, otherwise: WhyId): Step {
  if (shortfall === 'region_unsafe') return idle('zone_unsafe', true);
  if (shortfall === 'region_threatened') return idle('zone_threatened', true);
  return idle(otherwise);
}

/**
 * The last line of a loop, idle (rules section 5): the member waits at the building ground if the
 * role's work is there (`workPlaceOf`), and otherwise at home, wherever they stand when the loop comes to it.
 */
function lastLine(m: WorkingMember, why: WhyId): Step {
  return idle(why, m.role === null || workPlaceOf(m.role) !== getMap().ark);
}

/**
 * Rules section 5: the next step of a member's role, for a member who stands at a place: a load is
 * brought in first, then the role's loop. What comes before the role (comforting, talking, an errand,
 * coming home) is `nextStep`'s (priority.ts).
 */
export function decide(w: Working, m: WorkingMember): Step {
  const map = getMap();
  const here = hexOfMember(m);
  // A load is brought in first: logs and raw tar to the site, the crop home, food from the larder into
  // the ark's stores (decision 203). A feller who carries does so because no timber is left in the zone
  // (the third line of its loop).
  if (m.load) {
    if (m.load.cargo !== 'food') return go(map.ark, 'carry', m.role === 'feller' ? 'no_timber' : null);
    return storesLoad(m) ? storeLoadStep(w, m, here) : go(map.home, 'carry');
  }
  switch (m.role) {
    case null:
      return idle('no_role', true);
    case 'feller':
      return feller(w, m, here);
    case 'hauler':
      return hauler(w, m, here);
    case 'hewer':
      if (here !== map.ark) return go(map.ark, 'walk_to_work');
      return w.stock.logs > PRODUCED_MIN ? work('hew') : idle('no_logs');
    case 'joiner':
      return joiner(w, here);
    case 'tar_gatherer':
      return tarGatherer(w, m, here);
    case 'pitch_worker':
      return pitchWorker(w, here);
    case 'farmer':
      return farmer(w, m, here);
    case 'storekeeper': {
      // Decision 203: a load from the larder at home, carried to the ark and laid into the stores there.
      // The role is given only where storing is allowed (act.ts); a state that holds it otherwise takes
      // no load, so that none is taken up and put back tick after tick.
      if (!storeAllowed(w)) return lastLine(m, 'skill_missing');
      const step = storeStep(w, m, here, null, null);
      if (step) return step;
      // Nothing to store (the stores hold their target, counting what is on its way to them, or the
      // larder holds no more than its reserve), or near a coming home no load that could be laid in and
      // the member be home by then (`w.backBy`): idle at home, where the next load is made up.
      return lastLine(m, storeBlocked(w) ?? 'called_home');
    }
  }
}

/**
 * `feller`: walk to the zone; fell standing timber and lay the logs on a pile there; when the zone has
 * none left, haul from its piles; then idle. The lead's reading of 2026-12-07: a feller goes to the
 * nearest piece of the zone that holds at least FELL_MIN_LOGS and stays there until it is felled
 * bare; when no piece holds that much, to the nearest with any timber.
 */
function feller(w: Working, m: WorkingMember, here: number): Step {
  const point = m.zone;
  if (!point) return idle('no_timber');
  if (standsInZone(w, m, here, 'wood', point) && (w.timber[here] ?? 0) > PRODUCED_MIN) return work('fell');
  const zone = zoneLand(zoneState(w), 'wood', point, openFor(w, m));
  if (zone.shortfall === 'region_unsafe' || zone.shortfall === 'region_threatened') return shortfallStep(zone.shortfall, 'no_timber');
  if (zone.shortfall) return lastLine(m, 'no_timber');
  const timber = zone.land.filter((h) => (w.timber[h] ?? 0) > PRODUCED_MIN);
  if (timber.length > 0) {
    const full = timber.filter((h) => (w.timber[h] ?? 0) >= FELL_MIN_LOGS - PRODUCED_MIN);
    const nearest = (full.length > 0 ? nearestByWay(w, m, here, full) : null) ?? nearestByWay(w, m, here, timber);
    return nearest === null ? idle('no_way') : go(nearest, 'walk_to_work');
  }
  return haulStep(w, m, here, zone.land, 'no_timber') ?? lastLine(m, 'no_timber');
}

/** `hauler`: fetch one load from a pile and bring it to the site, by the hauler's rule; with no pile to fetch from, idle at home. */
function hauler(w: Working, m: WorkingMember, here: number): Step {
  let within: readonly number[] | null = null;
  if (m.zone) {
    const zone = zoneLand(zoneState(w), 'piles', m.zone, openFor(w, m));
    if (zone.shortfall === 'region_unsafe' || zone.shortfall === 'region_threatened') return shortfallStep(zone.shortfall, 'no_pile');
    within = zone.land;
  }
  return haulStep(w, m, here, within, null) ?? idle('no_pile', true);
}

/** `tar_gatherer`: gather at the nearest pit of the zone's group and lay the raw tar on a pile there. */
function tarGatherer(w: Working, m: WorkingMember, here: number): Step {
  const point = m.zone;
  if (!point) return idle('no_way');
  if (standsInZone(w, m, here, 'tar', point)) return work('gather_tar');
  const zone = zoneLand(zoneState(w), 'tar', point, openFor(w, m));
  if (zone.shortfall) return shortfallStep(zone.shortfall, 'no_way');
  const nearest = nearestByWay(w, m, here, zone.land);
  return nearest === null ? idle('no_way') : go(nearest, 'walk_to_work');
}

/**
 * Why beams cannot be built into the current stage now, or null when they can (tier 1 sections 5 and
 * 8): it is a timber stage, every design section it waits for is set, its skill is learned, and beams
 * are at hand. In that order.
 */
export function joinBlocked(w: Working): WhyId | null {
  const stage = currentOf(w.base);
  if (stage === null || STAGE_DEFS[stage].material !== 'beams') return 'not_timber_stage';
  if (!factsOf(w.base.design).ready[stage]) return 'design_not_set';
  if (!w.base.learned.includes(STAGE_DEFS[stage].skill)) return 'skill_missing';
  return w.stock.beams > PRODUCED_MIN ? null : 'no_beams';
}

/** Why pitch cannot be applied to the coating now, or null when it can: the coating is the current stage, its design is set, `hull_coating` is learned, pitch is at hand. */
export function coatBlocked(w: Working): WhyId | null {
  const stage = currentOf(w.base);
  if (stage === null || STAGE_DEFS[stage].material !== 'pitch') return 'not_coating_stage';
  if (!factsOf(w.base.design).ready[stage]) return 'design_not_set';
  if (!w.base.learned.includes(STAGE_DEFS[stage].skill)) return 'skill_missing';
  return w.stock.pitch > PRODUCED_MIN ? null : 'no_pitch';
}

/**
 * Decision 203: whether a member carries food from the larder for the ark's stores. A load of food is
 * either the crop, which names the field it came from (`job.field`, rules section 8) and goes home, or
 * food taken from the larder at home (`job.field` −1), which goes to the ark.
 */
export function storesLoad(m: Pick<RtMember, 'load' | 'job'>): boolean {
  return m.load !== null && m.load.cargo === 'food' && m.job.field < 0;
}

/** Decision 203: the food taken from the larder that is on its way into the ark's stores, in every member's hands. */
export function foodOnTheWay(members: readonly Pick<RtMember, 'load' | 'job'>[]): number {
  let sum = 0;
  for (const m of members) if (storesLoad(m)) sum += m.load?.amount ?? 0;
  return sum;
}

/**
 * Why food cannot be stored now (tier 1 sections 5 and 9, rules section 5), or null: the stores hold
 * their target (with tier 1's tolerance), counting the food on its way to them (decision 203), or the
 * larder holds no more than STORE_RESERVE. Whether storing is allowed at all (food_drying, the
 * compartments) is the role's or `storeAllowed`'s test.
 */
export function storeBlocked(w: Pick<Working, 'stock' | 'members'>): WhyId | null {
  if (w.stock.stores + foodOnTheWay(w.members) >= STORES_TARGET - PRODUCED_MIN) return 'stores_full';
  return w.stock.larder > STORE_RESERVE + PRODUCED_MIN ? null : 'larder_low';
}

/**
 * Decision 203: the food a member takes from the larder for the stores on one trip: up to `cap` (at
 * most CROP_LOAD), never below the reserve the larder keeps for the household's meal and the smith
 * (STORE_RESERVE), and never more than the stores lack of their target once the food already on its way
 * to them is in (so that two never carry for the same room). 0 when there is nothing to take.
 */
export function storeTake(w: Pick<Working, 'stock' | 'members'>, cap: number): number {
  const room = STORES_TARGET - w.stock.stores - foodOnTheWay(w.members);
  return Math.max(0, Math.min(CROP_LOAD, cap, w.stock.larder - STORE_RESERVE, room));
}

/** Decision 203: what a member lays into the stores in a tick working alone (a team only adds to it; rules section 9). The rate a load is sized by. */
export function storeAlone(w: Pick<Working, 'base'>, m: Pick<WorkingMember, 'practice'>): number {
  return yieldOf('store', workPerTick({ learned: w.base.learned, tools: w.base.tools, unity: w.base.unity }, m.practice, 'store', 1));
}

/** Decision 203: the ticks of the walk from home to the ark with a load, in the member's network; null where none leads (home and the ark are neighbours in the protected home valley). */
export function carryTicks(w: Working, m: WorkingMember): number | null {
  const map = getMap();
  const way = wayBetween(networkFor(w, m), map.home, map.ark);
  return way ? ticksAlong(way, 0, true) : null;
}

/**
 * Decision 203 (rules section 5, the storekeeper; the farmer's second line): the step of a member with
 * nothing in hand whose loop stores now. At home they take a load from the larder (`walk_to_pile` to
 * where they stand, speaking for it as a hauler speaks for a pile's load: members.ts `arrive` takes it
 * up), which they then carry to the ark (`storeLoadStep`); elsewhere they walk home for it. Null when
 * nothing can be stored (`storeBlocked`), or when no load could be laid in before a moment the member
 * must be elsewhere: `limit`, the farmer's (by tick `by`, with `back` ticks from the ark to the fields
 * after it), and `w.backBy`, a coming home's (home by then, at the loaded pace as `comingHome` counts
 * it). Near such a moment the load is the food the member can lay in by then working alone, so that
 * a load once taken is always laid in in time.
 */
export function storeStep(w: Working, m: WorkingMember, here: number, limit: { readonly by: number; readonly back: number } | null, why: WhyId | null): Step | null {
  const map = getMap();
  if (storeBlocked(w) !== null) return null;
  const atHome = m.where.kind === 'place' && here === map.home;
  const toHome = atHome ? 0 : ticksBetween(w, m, here, map.home);
  const carry = carryTicks(w, m);
  if (toHome === null || carry === null) return null;
  const limits: { by: number; back: number }[] = limit ? [{ ...limit }] : [];
  if (w.backBy !== null) {
    const way = wayBetween(networkFor(w, m), map.ark, map.home);
    limits.push({ by: w.backBy, back: way ? ticksAlong(way, 0, true) : Infinity });
  }
  let cap = CROP_LOAD;
  const alone = storeAlone(w, m);
  for (const l of limits) cap = Math.min(cap, alone * (l.by - w.base.tick - toHome - carry - l.back - STORE_SLACK_TICKS));
  const amount = storeTake(w, cap);
  if (amount <= PRODUCED_MIN) return null;
  return atHome ? go(map.home, 'walk_to_pile', why, { hex: map.home, cargo: 'food', amount: cap }) : go(map.home, 'walk_to_work', why);
}

/**
 * Decision 203: the step of a member who carries food from the larder: to the ark, and there the work
 * of storing lays it into the stores, while their loop stores and the stores have room; otherwise it
 * goes back home into the larder (a new role, the stores filled up, storing not allowed). A load is
 * never lost (rules section 6). A storekeeper's loop stores. A farmer's stores only as a load the
 * farmer takes himself is taken (`farmerKeeps`): while the fields need nothing, and only as much as can
 * be laid in before they need him; otherwise the load goes home first, and then the farmer farms.
 */
function storeLoadStep(w: Working, m: WorkingMember, here: number): Step {
  const map = getMap();
  const loop = m.role === 'storekeeper' || (m.role === 'farmer' && farmerKeeps(w, m, here));
  const storing = loop && storeAllowed(w) && w.stock.stores < STORES_TARGET - PRODUCED_MIN;
  if (!storing) return go(map.home, 'carry');
  const fields = m.role === 'farmer' ? farmFields(w, m) : null;
  const why = fields === null ? null : isFields(fields) ? farmerWhy(w, fields) : 'fields_need_nothing';
  return m.where.kind === 'place' && here === map.ark ? work('store', why) : go(map.ark, 'carry', why);
}

/**
 * Rules section 5, the farmer's row (the review of step 22g): whether a farmer keeps the storing load
 * in hand. The fields need nothing now (`fieldWork`), and the load can still be laid in by the
 * farmer's deadline (`farmerStoreLimit`) by the sizing rule of `storeStep`: from where the farmer is,
 * the loaded walk to the ark, the work of storing alone, STORE_SLACK_TICKS (at the ark less the tick
 * of arriving, which is past), and the walk to the fields after it. A load the farmer took himself is
 * sized so that it passes at every tick until it is laid in; one taken as a storekeeper, before the
 * role was changed, may not.
 */
function farmerKeeps(w: Working, m: WorkingMember, here: number): boolean {
  const fields = farmFields(w, m);
  if (!isFields(fields) || fieldWork(w, m, here, fields) !== null) return false;
  const toArk = ticksTo(w, m, getMap().ark, true);
  if (toArk === null) return false;
  const limit = farmerStoreLimit(w, m, fields);
  // At the ark the tick of arriving, one of the slack's two, is past: the farmer stores from this tick.
  const slack = toArk === 0 ? STORE_SLACK_TICKS - 1 : STORE_SLACK_TICKS;
  const can = storeAlone(w, m) * (limit.by - w.base.tick - toArk - limit.back - slack);
  return (m.load?.amount ?? 0) <= can + PRODUCED_MIN;
}

/**
 * Step 22c (N3): the caps of the tick's work (members.ts), one place for the tick and the outlook of a
 * role (outlook.ts). Storing moves no more than the larder holds beyond its reserve (`larder`) nor than
 * the stores lack of their target (`stores`).
 */
export function storeRoom(stock: { readonly larder: number; readonly stores: number }): { readonly larder: number; readonly stores: number } {
  return { larder: stock.larder - STORE_RESERVE, stores: STORES_TARGET - stock.stores };
}

/** Sowing fills a field up to SOWN_MAX; tending up to what is sown. */
export function fieldRoom(f: Pick<RtField, 'sown' | 'tended'>, doing: 'sow' | 'tend'): number {
  return doing === 'sow' ? SOWN_MAX - f.sown : f.sown - f.tended;
}

/** What is left to build of a stage whose design is set, its amount less what is built; 0 for none. */
export function stageRoom(w: Pick<Working, 'base' | 'built'>, stage: StageId | null, facts = factsOf(w.base.design)): number {
  const amount = stage && facts.ready[stage] ? (facts.amount[stage] ?? null) : null;
  return stage && amount !== null ? Math.max(0, amount - w.built[stage]) : 0;
}

/** Tier 1 section 9 (decision 51): food can go into the ark once `food_drying` is learned and the compartments are finished and checked. */
export function storeAllowed(w: Working): boolean {
  const s = w.base;
  return s.learned.includes('food_drying') && s.passed.includes('compartments') && isFinished(s, 'compartments');
}

/** `joiner`: build beams into the current stage when that is possible; otherwise hew; then wait at the site with the reason. */
function joiner(w: Working, here: number): Step {
  if (here !== getMap().ark) return go(getMap().ark, 'walk_to_work');
  const blocked = joinBlocked(w);
  if (blocked === null) return work('join');
  return w.stock.logs > PRODUCED_MIN ? work('hew', blocked) : idle('no_logs');
}

/** `pitch_worker`: coat when that is possible; otherwise boil raw tar into pitch; with no raw tar, wait at the site. */
function pitchWorker(w: Working, here: number): Step {
  if (here !== getMap().ark) return go(getMap().ark, 'walk_to_work');
  const blocked = coatBlocked(w);
  if (blocked === null) return work('coat');
  return w.stock.rawTar > PRODUCED_MIN ? work('boil_tar', blocked) : idle('no_raw_tar');
}

/** Tier 1 section 9: the crop of a field, less what was reaped of it this harvest. */
export function cropLeft(w: { readonly base: Pick<RtState, 'learned'> }, f: RtField): number {
  if (f.sown <= 0) return 0;
  const fertility = getMap().hexes[f.hex]?.fertility ?? 0;
  const care = w.base.learned.includes('field_care') ? FIELD_CARE_FACTOR : 1;
  return Math.max(0, f.sown * (1 + f.tended / f.sown) * fertility * care - f.reaped);
}

/**
 * `farmer` (rules sections 5 and 8). Among the fields of the zone the farmer works the nearest one
 * that still needs the season's work: `sowing` sow (up to SOWN_MAX), `growing` tend (up to what is
 * sown), `harvest` reap. What is reaped lies bundled at the field; in `harvest` the farmer carries a
 * crop load home whenever one lies bundled, and when nothing is left to reap carries in what is left.
 * In `fallow`, or when the fields need nothing: carry in what is bundled, then store if that is
 * possible, otherwise hew at the building ground, otherwise wait (at home in `harvest` and `fallow`, at
 * the fields in `sowing` and `growing`).
 * Step 21: the season's work belongs to its season. A farmer sets out only for a field whose work can
 * begin before the season ends (the walk there takes fewer ticks than are left of it); when no field of
 * the zone can be reached in time, the fields need nothing in this season. A farmer on the way decides
 * anew at a season's first tick (members.ts).
 * Step 22 (the lead's decision of 2026-12-08), in every season but `harvest`: no walk is begun that
 * could not be back at the fields when the next season begins, and the farmer goes to them in time
 * (until step 22 this held in `fallow` only). A crop that lies bundled is safe, so the field's own work
 * comes first: outside `harvest` it is fetched only when the walk to it, home with it at the loaded
 * pace and back to the fields fits before the next season begins.
 */
function farmer(w: Working, m: WorkingMember, here: number): Step {
  const map = getMap();
  const fields = farmFields(w, m);
  if (!isFields(fields)) return fields;
  const field = fieldWork(w, m, here, fields);
  if (field) return field;
  const season = seasonOfTick(w.base.tick);
  const fetchCrop = (list: readonly RtField[]): Step | null => cropFetch(w, m, here, list);
  // Fallow, or the fields need nothing that can be reached before the season ends. Step 22h (the review
  // of step 22g): where the season's work is still left on them, out of reach, what the farmer does
  // meanwhile (a walk to the fields, fetching crop, storing, hewing) tells no reason, since the fields
  // do need work. Step 22i (decision 235): a farmer who waits in that case (at a done field, or at home)
  // tells `fields_out_of_reach`; `fields_need_nothing` only where it is true.
  const why = farmerWhy(w, fields);
  const waits = farmerWaitWhy(w, fields);
  // Waiting at home: the walk there tells no reason while work is left out of reach (a walk, step 22h).
  const waitAtHome = (): Step => (here === map.home || waits !== 'fields_out_of_reach' ? idle(waits, true) : withWhy(idle(waits, true), null));
  const bundledFields = fields.filter((f) => f.bundled > PRODUCED_MIN);
  if (season === 'harvest') {
    // Harvest is followed by fallow, which has no work at the fields: nothing to be back for.
    const bundled = fetchCrop(bundledFields);
    if (bundled) return withWhy(bundled, why);
    // Decision 203: a load the farmer can lay into the stores before the harvest ends.
    const store = storeAllowed(w) ? storeStep(w, m, here, farmerStoreLimit(w, m, fields), why) : null;
    if (store) return store;
    if (w.stock.logs > PRODUCED_MIN) return here === map.ark ? work('hew', why) : go(map.ark, 'walk_to_work', why);
    return waitAtHome();
  }
  // Step 22, in every season but harvest: back at the fields when the next season begins. The walk
  // there, and any walk begun, must fit in what is left of the season.
  const fieldHexes = fields.map((f) => f.hex);
  const left = SEASON_TICKS - ticksIntoSeason(w.base.tick);
  const toFields = nearestWithTicks(w, m, here, fieldHexes);
  const backTo = (place: number): number => nearestWithTicks(w, m, place, fieldHexes)?.ticks ?? Infinity;
  const fits = (place: number) => (ticksBetween(w, m, here, place) ?? Infinity) + backTo(place) < left;
  const toTheFields = (): Step => (toFields === null ? waitAtHome() : toFields.hex === here ? idle(waits) : go(toFields.hex, 'walk_to_work', why));
  if (toFields && toFields.ticks + 1 >= left) return toTheFields();
  // Step 22: a crop that lies bundled is safe, so it is fetched only when the walk to it, home with it
  // at the loaded pace, and back to the fields fits in what is left of the season.
  const loadedHome = (hex: number): number => {
    const way = wayBetween(networkFor(w, m), hex, map.home);
    return way ? wayTicks(way, LOADED_PACE) : Infinity;
  };
  const crop = fetchCrop(bundledFields.filter((f) => (ticksBetween(w, m, here, f.hex) ?? Infinity) + loadedHome(f.hex) + backTo(map.home) < left));
  if (crop) return withWhy(crop, why);
  // Decision 203: a load the farmer can lay into the stores and still be back at the fields in time.
  const store = storeAllowed(w) ? storeStep(w, m, here, farmerStoreLimit(w, m, fields), why) : null;
  if (store) return store;
  if (w.stock.logs > PRODUCED_MIN && fits(map.ark)) return here === map.ark ? work('hew', why) : go(map.ark, 'walk_to_work', why);
  // In fallow the farmer waits at home while the walk there and back fits; in sowing and growing at the fields.
  if (season === 'fallow' && fits(map.home)) return idle('fields_need_nothing', true);
  return toTheFields();
}

/** The fields of a farmer's zone (rules section 8), or the step of a farmer who has none to work: no zone given, or its land closed. */
function farmFields(w: Working, m: WorkingMember): readonly RtField[] | Step {
  const point = m.zone;
  if (!point) return idle('fields_need_nothing');
  const zone = zoneLand(zoneState(w), 'fields', point, openFor(w, m));
  if (zone.shortfall) return shortfallStep(zone.shortfall, 'fields_need_nothing');
  return zone.land.map((h) => fieldAt(w, h)).filter((f): f is RtField => f !== undefined);
}

function isFields(x: readonly RtField[] | Step): x is readonly RtField[] {
  return Array.isArray(x);
}

/** The walk for a crop load that lies bundled at one of `list`: at the field where the farmer stands, or the nearest. */
function cropFetch(w: Working, m: WorkingMember, here: number, list: readonly RtField[]): Step | null {
  if (list.some((f) => f.hex === here)) return go(here, 'walk_to_pile', 'fields_need_nothing');
  const target = nearestByWay(w, m, here, list.map((f) => f.hex));
  return target === null ? null : go(target, 'walk_to_pile');
}

/**
 * The first lines of the farmer's loop (rules sections 5 and 8): the step the season's work at the
 * fields asks for, or null when the fields need nothing. `sowing` sow, `growing` tend, `harvest` fetch a
 * full crop load that lies bundled, then reap; at the field where the farmer stands, or a walk to the
 * nearest that can be reached before the season ends (step 21).
 */
function fieldWork(w: Working, m: WorkingMember, here: number, fields: readonly RtField[]): Step | null {
  const workAt = (list: readonly RtField[], doing: 'sow' | 'tend' | 'reap'): Step | null => {
    if (list.some((f) => f.hex === here)) return work(doing);
    const left = SEASON_TICKS - ticksIntoSeason(w.base.tick);
    const inTime = list.filter((f) => (ticksBetween(w, m, here, f.hex) ?? Infinity) < left);
    const target = nearestByWay(w, m, here, inTime.map((f) => f.hex));
    return target === null ? null : go(target, 'walk_to_work');
  };
  const season = seasonOfTick(w.base.tick);
  if (season === 'sowing') return workAt(seasonWorkLeft(w, fields), 'sow');
  if (season === 'growing') return workAt(seasonWorkLeft(w, fields), 'tend');
  if (season === 'harvest') {
    const full = cropFetch(w, m, here, fields.filter((f) => f.bundled >= CROP_LOAD - PRODUCED_MIN));
    if (full) return withWhy(full, null);
    return workAt(fields.filter((f) => cropLeft(w, f) > PRODUCED_MIN), 'reap');
  }
  return null;
}

/**
 * The fields of `fields` that still need the season's work, wherever the farmer is: the sowing in
 * `sowing`, the tending in `growing`, in `harvest` the reaping or a full crop load to fetch (as
 * `fieldWork` asks); none in `fallow`.
 */
function seasonWorkLeft(w: Working, fields: readonly RtField[]): readonly RtField[] {
  const season = seasonOfTick(w.base.tick);
  if (season === 'sowing') return fields.filter((f) => f.sown < SOWN_MAX - PRODUCED_MIN);
  if (season === 'growing') return fields.filter((f) => f.tended < f.sown - PRODUCED_MIN);
  if (season === 'harvest') return fields.filter((f) => f.bundled >= CROP_LOAD - PRODUCED_MIN || cropLeft(w, f) > PRODUCED_MIN);
  return [];
}

/**
 * Step 22h (the review of step 22g): the reason a farmer whose fields need nothing that can be reached
 * in this season tells while at other work: `fields_need_nothing` only where the season's work is done
 * on every field of the zone; none where some is left, out of reach before the season ends.
 */
function farmerWhy(w: Working, fields: readonly RtField[]): WhyId | null {
  return seasonWorkLeft(w, fields).length > 0 ? null : 'fields_need_nothing';
}

/**
 * Step 22i (decision 235): the reason a farmer tells who waits (at a done field or at home) because
 * the fields need nothing that can be reached and begun before the season ends: `fields_out_of_reach`
 * where the season's work is still left on a field of the zone (`seasonWorkLeft`), `fields_need_nothing`
 * where it is done on all of them. It reads what the view holds: the zone's fields (explored land only,
 * zones.ts `zoneLand`), what stands on them, the season's end and the ways there (the farmer's own test
 * of reach, `fieldWork`). A reason only: no step differs for it. The walk home to wait there tells no
 * reason while work is left (`farmer`, a walk: step 22h).
 */
function farmerWaitWhy(w: Working, fields: readonly RtField[]): WhyId {
  return seasonWorkLeft(w, fields).length > 0 ? 'fields_out_of_reach' : 'fields_need_nothing';
}

/**
 * Step 22i (decision 235): for the view at a season's first tick, the reason a farmer who waits tells
 * now (`farmerWaitWhy`), or null for a member who is not a farmer with fields to work.
 */
export function waitingFarmerWhy(w: Working, m: WorkingMember): WhyId | null {
  if (m.role !== 'farmer') return null;
  const fields = farmFields(w, m);
  return isFields(fields) ? farmerWaitWhy(w, fields) : null;
}

/**
 * Step 22i (decision 235): the reason of a farmer whose sowing, tending or reaping produced nothing in
 * this tick (the others of the team did the last of it: members.ts `workAll`), as the fields stand after
 * it: as a farmer who waits tells it (`waitingFarmerWhy`) where no field work can be reached from here
 * now; `fields_need_nothing`, as before, where some can, and the farmer walks to it at the next step.
 */
export function farmerNothingWhy(w: Working, m: WorkingMember, here: number): WhyId {
  if (fieldsNeed(w, m, here)) return 'fields_need_nothing';
  return waitingFarmerWhy(w, m) ?? 'fields_need_nothing';
}

/**
 * Rules section 5, the farmer's row: whether the farmer's own loop would have them at the fields now
 * (sow, tend, reap, or fetch a full crop load in harvest), from `here`. A farmer whose fields are closed
 * or who has no zone is not needed there. The test of a storing load a farmer holds (`storeLoadStep`).
 */
export function fieldsNeed(w: Working, m: WorkingMember, here: number): boolean {
  if (m.role !== 'farmer') return false;
  const fields = farmFields(w, m);
  return isFields(fields) && fieldWork(w, m, here, fields) !== null;
}

/**
 * Decision 203: the moment by which a farmer's storing must be done (`storeStep`'s limit): the end of
 * the season, with the walk from the ark to the nearest field after it outside `harvest` (step 22:
 * back at the fields when the next season begins).
 */
function farmerStoreLimit(w: Working, m: WorkingMember, fields: readonly RtField[]): { readonly by: number; readonly back: number } {
  const by = w.base.tick + SEASON_TICKS - ticksIntoSeason(w.base.tick);
  if (seasonOfTick(w.base.tick) === 'harvest') return { by, back: 0 };
  return { by, back: nearestWithTicks(w, m, getMap().ark, fields.map((f) => f.hex))?.ticks ?? Infinity };
}

function withWhy(step: Step, why: WhyId | null): Step {
  return { ...step, why } as Step;
}

/** The work doings, for the work part of a tick. */
export const WORK_DOINGS: readonly DoingId[] = ['fell', 'hew', 'join', 'gather_tar', 'boil_tar', 'coat', 'sow', 'tend', 'reap', 'store'];
