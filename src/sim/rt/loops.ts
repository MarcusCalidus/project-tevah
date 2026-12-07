import { PRODUCED_MIN } from '../data/household.ts';
import { LOADED_PACE, TAR_ZONE_REACH_MM, WOOD_ZONE_REACH_MM } from '../data/rt.ts';
import { STAGE_DEFS } from '../data/stages.ts';
import { currentStage, stageAmount, stageList } from '../design.ts';
import type { Cargo, DoingId, MaterialId, WhyId } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { pileAmount } from './draft.ts';
import type { Working, WorkingMember } from './draft.ts';
import type { Point } from './geometry.ts';
import { loadSize } from './labour.ts';
import { wayBetween, wayTicks } from './network.ts';
import type { RtClaim } from './types.ts';
import { networkFor, openAt } from './walk.ts';
import { hexOfMember, tarGroups, withinReach, zoneLand } from './zones.ts';

/*
 * Rules section 5: what a member does without being told. A member at a place decides the next step
 * from their role's loop: the first line that is possible is done. A decision is a step, which
 * members.ts carries out.
 */

/** The work done at a place in a tick. */
export type WorkDoing = 'fell' | 'hew' | 'gather_tar';
/** What a member walks for. */
export type WalkDoing = 'walk_home' | 'walk_to_work' | 'walk_to_pile' | 'carry';

/**
 * A member's next step:
 * - `work`: work at the place where they stand, this tick;
 * - `go`: walk to `target` (with `claim`, the load a hauler speaks for on setting out);
 * - `idle`: wait where they stand, or with `home` at home (walking there first).
 * `why` is the reason for an idle step, or for a later line of the loop than the first.
 */
export type Step =
  | { readonly kind: 'work'; readonly doing: WorkDoing; readonly why: WhyId | null }
  | { readonly kind: 'go'; readonly target: number; readonly doing: WalkDoing; readonly why: WhyId | null; readonly claim: RtClaim | null }
  | { readonly kind: 'idle'; readonly why: WhyId; readonly home: boolean };

const go = (target: number, doing: WalkDoing, why: WhyId | null = null, claim: RtClaim | null = null): Step => ({ kind: 'go', target, doing, why, claim });
const idle = (why: WhyId, home = false): Step => ({ kind: 'idle', why, home });
const work = (doing: WorkDoing, why: WhyId | null = null): Step => ({ kind: 'work', doing, why });

/** The state that the zones read, from the working copy. */
function zoneState(w: Working) {
  return { timber: w.timber, piles: w.piles, explored: w.explored, regions: w.base.regions };
}

/**
 * Whether a member's own hex is land of the zone, without working the whole zone out: within the
 * reach, explored, and in a region that is neither `unsafe` nor `threatened` unless it is theirs. A
 * quick test for the member who goes on working where they stand.
 */
function standsInZone(w: Working, hex: number, kind: 'wood' | 'tar', point: Point): boolean {
  const map = getMap();
  const h = map.hexes[hex];
  if (!h || w.explored[hex] !== 1) return false;
  const status = w.status[h.region];
  if (status === 'unsafe' || (status === 'threatened' && !openAt(w, hex).includes(h.region))) return false;
  if (kind === 'wood') return h.terrain === 'forest' && withinReach(hex, point, WOOD_ZONE_REACH_MM);
  const group = tarGroups().find((g) => g.includes(hex));
  return group !== undefined && group.some((p) => withinReach(p, point, TAR_ZONE_REACH_MM));
}

/**
 * Among `candidates`, the one nearest to `here` by the ticks of the way in the member's network; on
 * equal ticks the lower hex. `null` when no way leads to any.
 */
function nearestByWay(w: Working, m: WorkingMember, here: number, candidates: readonly number[]): number | null {
  const net = networkFor(w, m);
  let best: number | null = null;
  let bestTicks = Infinity;
  for (const h of [...candidates].sort((a, b) => a - b)) {
    const way = wayBetween(net, here, h);
    if (!way) continue;
    const ticks = wayTicks(way);
    if (ticks < bestTicks) {
      best = h;
      bestTicks = ticks;
    }
  }
  return best;
}

/** What the current stage and the next one still need of a material (rules section 5, the hauler's rule). A stage whose amount is not yet set needs nothing. */
function stillNeeded(w: Working, material: MaterialId): number {
  const state = w.base;
  const list = stageList(state.design);
  const current = currentStage(state);
  if (current === null) return 0;
  const k = list.indexOf(current);
  let need = 0;
  for (const stage of list.slice(k, k + 2)) {
    if (STAGE_DEFS[stage].material !== material) continue;
    need += Math.max(0, (stageAmount(state.design, stage) ?? 0) - state.built[stage]);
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
 * Rules section 5, the hauler's rule: among the piles that can be reached (in `within` when it is
 * given: a hauler's own zone, or a feller's), the one that gives the most for the walk: what it holds
 * and is not yet spoken for, up to one load, divided by the time there and back (from where the
 * member stands to the pile, and loaded from the pile to the site). On equal value the lower hex. A
 * pile from which no way leads to the site is not one that can be reached. The step speaks for the
 * load; a last part of a load is fetched too.
 */
export function haulStep(w: Working, m: WorkingMember, here: number, within: readonly number[] | null, why: WhyId | null): Step | null {
  const site = getMap().ark;
  const net = networkFor(w, m);
  const load = loadSize(w.base, m.practice);
  for (const cargo of cargoOrder(w)) {
    let best: { hex: number; amount: number; time: number } | null = null;
    for (const p of w.piles) {
      if (within && !within.includes(p.hex)) continue;
      const free = pileAmount(w.piles, p.hex, cargo) - claimedByOthers(w, m, p.hex, cargo);
      if (free <= PRODUCED_MIN) continue;
      const there = wayBetween(net, here, p.hex);
      const back = there ? wayBetween(net, p.hex, site) : null;
      if (!there || !back) continue;
      const time = wayTicks(there) + wayTicks(back, LOADED_PACE);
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

/** Rules section 5: the next step of a member who stands at a place. */
export function decide(w: Working, m: WorkingMember): Step {
  const map = getMap();
  const here = hexOfMember(m);
  // A load is brought in first: logs and raw tar to the site, the crop home. A feller who carries
  // does so because no timber is left in the zone (the third line of its loop).
  if (m.load) return m.load.cargo === 'food' ? go(map.home, 'carry') : go(map.ark, 'carry', m.role === 'feller' ? 'no_timber' : null);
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
    case 'tar_gatherer':
      return tarGatherer(w, m, here);
    case 'joiner':
    case 'pitch_worker':
    case 'farmer':
    case 'storekeeper':
      // Round 2 of step 19 builds these four loops (rules section 5); until then they wait at home.
      return idle('role_pending', true);
  }
}

/** `feller`: walk to the zone; fell the nearest standing timber; when the zone has none left, haul from its piles; then idle. */
function feller(w: Working, m: WorkingMember, here: number): Step {
  const point = m.zone;
  if (!point) return idle('no_timber');
  if (standsInZone(w, here, 'wood', point) && (w.timber[here] ?? 0) > PRODUCED_MIN) return work('fell');
  const zone = zoneLand(zoneState(w), 'wood', point, openAt(w, here));
  if (zone.shortfall) return shortfallStep(zone.shortfall, 'no_timber');
  const timber = zone.land.filter((h) => (w.timber[h] ?? 0) > PRODUCED_MIN);
  if (timber.length > 0) {
    const nearest = nearestByWay(w, m, here, timber);
    return nearest === null ? idle('no_way') : go(nearest, 'walk_to_work');
  }
  return haulStep(w, m, here, zone.land, 'no_timber') ?? idle('no_timber');
}

/** `hauler`: fetch one load from a pile and bring it to the site, by the hauler's rule; with no pile to fetch from, idle at home. */
function hauler(w: Working, m: WorkingMember, here: number): Step {
  let within: readonly number[] | null = null;
  if (m.zone) {
    const zone = zoneLand(zoneState(w), 'piles', m.zone, openAt(w, here));
    if (zone.shortfall === 'region_unsafe' || zone.shortfall === 'region_threatened') return shortfallStep(zone.shortfall, 'no_pile');
    within = zone.land;
  }
  return haulStep(w, m, here, within, null) ?? idle('no_pile', true);
}

/** `tar_gatherer`: gather at the nearest pit of the zone's group and lay the raw tar on a pile there. */
function tarGatherer(w: Working, m: WorkingMember, here: number): Step {
  const point = m.zone;
  if (!point) return idle('no_way');
  if (standsInZone(w, here, 'tar', point)) return work('gather_tar');
  const zone = zoneLand(zoneState(w), 'tar', point, openAt(w, here));
  if (zone.shortfall) return shortfallStep(zone.shortfall, 'no_way');
  const nearest = nearestByWay(w, m, here, zone.land);
  return nearest === null ? idle('no_way') : go(nearest, 'walk_to_work');
}

/** The work doings, for the work part of a tick. */
export const WORK_DOINGS: readonly DoingId[] = ['fell', 'hew', 'join', 'gather_tar', 'boil_tar', 'coat', 'sow', 'tend', 'reap', 'store'];
