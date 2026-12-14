import { FIELD_ZONE_REACH_MM, HAUL_ZONE_REACH_MM, ROLE_ZONE, TAR_ZONE_REACH_MM, WOOD_ZONE_REACH_MM } from '../data/rt.ts';
import { PRODUCED_MIN } from '../data/household.ts';
import { HEX_COUNT, neighbours } from '../hex.ts';
import type { RegionId, RegionStatus, RoleId } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import type { Pile } from '../types.ts';
import { isSealed } from '../world.ts';
import { centreOf, distanceMm, hexAt } from './geometry.ts';
import { lineHexAt } from './line.ts';
import type { Point } from './geometry.ts';
import type { RtMember, RtState } from './types.ts';

/*
 * Rules sections 2, 4 and 5: where a member is, and what a work zone takes in. A zone is a point and
 * a reach that comes from the role; what it takes in is worked out from the state whenever it is
 * needed and never stored, so that it follows the map as land is explored and regions change.
 */

/**
 * The hex a member is in (rules section 2): the hex of a place, or on a way the end of the stretch the
 * point is nearer to; at the very middle the lower index, as `hexAt` gives it. On a line (decision 193)
 * the hex the point lies in (line.ts); leaving a line (step 22e), the hex of the point they left from,
 * throughout the walk to its middle.
 */
export function hexOfMember(m: Pick<RtMember, 'where'>): number {
  const w = m.where;
  if (w.kind === 'place') return w.hex;
  if (w.kind === 'line') return lineHexAt(w.from, w.to, w.mm);
  if (w.kind === 'off_line') return lineHexAt(w.lineFrom, w.lineTo, w.at);
  const twice = 2 * w.mm;
  const length = stretchLength(w.from, w.to);
  if (twice < length) return w.from;
  if (twice > length) return w.to;
  return Math.min(w.from, w.to);
}

/** The length of the stretch between the centres of two neighbouring hexes, in whole millimetres. */
export function stretchLength(a: number, b: number): number {
  return distanceMm(centreOf(a), centreOf(b));
}

/** Whether a hex's centre lies within `reach` millimetres of a point: whole squared millimetres, so exact. */
export function withinReach(hex: number, point: Point, reach: number): boolean {
  const c = centreOf(hex);
  const dx = c.x - point.x;
  const dy = c.y - point.y;
  return dx * dx + dy * dy <= reach * reach;
}

/** The kind of land a role's zone takes in, or null for a role without a zone. */
export type ZoneKind = 'wood' | 'tar' | 'fields' | 'piles';

export function zoneKindOf(role: RoleId): ZoneKind | null {
  switch (role) {
    case 'feller':
      return 'wood';
    case 'tar_gatherer':
      return 'tar';
    case 'farmer':
      return 'fields';
    case 'hauler':
      return 'piles';
    default:
      return null;
  }
}

/**
 * Rules section 4: whether a role works in a zone: `needed` (the feller, the tar gatherer), `optional`
 * (the hauler), `fields` (the farmer: the household's fields when none is given), or `none` (the roles
 * with a place of work of their own, `workPlaceOf`). Step 22c: on the `rt` object for the interface.
 */
export type ZoneRule = (typeof ROLE_ZONE)[RoleId];

export function zoneRuleOf(role: RoleId): ZoneRule {
  return ROLE_ZONE[role];
}

/**
 * Rules section 5: the place a role without a zone works at (`zoneRuleOf` gives `none`): the building
 * ground (the `ark` hex) for the hewer, the joiner and the pitch worker, home for the storekeeper; null
 * for a role that works in a zone. Decision 203: the storekeeper's loop begins at home, where each load
 * is taken from the larder and where the storekeeper waits while nothing can be stored; the storing
 * itself is done at the ark, with the load carried there. Step 22c: on the `rt` object for the interface; the loops' own
 * waiting place (loops.ts) is read from it.
 */
export function workPlaceOf(role: RoleId): number | null {
  switch (role) {
    case 'hewer':
    case 'joiner':
    case 'pitch_worker':
      return getMap().ark;
    case 'storekeeper':
      return getMap().home;
    default:
      return null;
  }
}

/** The tar pit groups of the map: tar pits joined through neighbouring tar pits, each sorted by hex. Computed once. */
let groups: readonly (readonly number[])[] | null = null;
export function tarGroups(): readonly (readonly number[])[] {
  if (groups) return groups;
  const pits = new Set(getMap().tarpits);
  const seen = new Set<number>();
  const out: number[][] = [];
  for (const start of [...pits].sort((a, b) => a - b)) {
    if (seen.has(start)) continue;
    const group: number[] = [];
    const queue = [start];
    seen.add(start);
    for (let k = 0; k < queue.length; k++) {
      const h = queue[k] as number;
      group.push(h);
      for (const n of neighbours(h)) {
        if (pits.has(n) && !seen.has(n)) {
          seen.add(n);
          queue.push(n);
        }
      }
    }
    out.push(group.sort((a, b) => a - b));
  }
  groups = Object.freeze(out.map((g) => Object.freeze(g)));
  return groups;
}

function pileHolds(piles: readonly Pile[], hex: number): boolean {
  return piles.some((p) => p.hex === hex && (p.logs > PRODUCED_MIN || p.rawTar > PRODUCED_MIN));
}

/**
 * Rules section 4: the land of a zone's kind within its reach, explored or not and in any region,
 * sorted by hex. A wood: forest with standing timber or with a pile, within 50 m. A tar pit: every
 * pit of each group that has a pit within its reach. Fields: the household's fields within 60 m,
 * never a settlement's. A hauler's zone: forest, tar pits and any land with a pile, within its reach.
 */
export function fittingLand(state: Pick<RtState, 'timber' | 'piles'>, kind: ZoneKind, point: Point): number[] {
  const map = getMap();
  switch (kind) {
    case 'wood':
      return map.forests.filter((h) => withinReach(h, point, WOOD_ZONE_REACH_MM) && ((state.timber[h] ?? 0) > PRODUCED_MIN || pileHolds(state.piles, h))).sort((a, b) => a - b);
    case 'tar':
      return tarGroups()
        .filter((g) => g.some((h) => withinReach(h, point, TAR_ZONE_REACH_MM)))
        .flat()
        .sort((a, b) => a - b);
    case 'fields':
      return map.householdFields.filter((h) => withinReach(h, point, FIELD_ZONE_REACH_MM)).sort((a, b) => a - b);
    case 'piles': {
      const out: number[] = [];
      for (let h = 0; h < HEX_COUNT; h++) {
        const t = map.hexes[h]?.terrain;
        if (t === undefined || t === 'water' || !withinReach(h, point, HAUL_ZONE_REACH_MM)) continue;
        if (t === 'forest' || t === 'tarpit' || pileHolds(state.piles, h)) out.push(h);
      }
      return out;
    }
  }
}

const statusCache = new WeakMap<RtState['regions'], Readonly<Record<RegionId, RegionStatus>>>();

/** The state of every region, by id; cached for regions the core sealed. */
export function regionStatuses(regions: RtState['regions']): Readonly<Record<RegionId, RegionStatus>> {
  const known = statusCache.get(regions);
  if (known) return known;
  const statuses = Object.fromEntries(regions.map((r) => [r.id, r.status])) as Record<RegionId, RegionStatus>;
  if (isSealed(regions)) statusCache.set(regions, statuses);
  return statuses;
}

/** Why a zone takes in nothing (rules section 4): the first of these that leaves no land, in this order. */
export type ZoneShortfall = 'zone_empty' | 'unexplored' | 'region_unsafe' | 'region_threatened';

/**
 * Rules sections 4 and 5: what a zone takes in for a member: the fitting land that is explored and
 * lies neither in an `unsafe` region nor in a `threatened` one that is not opened for the member
 * (`open`: the member's own region while it is threatened; step 21 adds a region the player sent the
 * member into). When it takes in nothing, `shortfall` says which step left nothing.
 */
export function zoneLand(
  state: Pick<RtState, 'timber' | 'piles' | 'explored' | 'regions'>,
  kind: ZoneKind,
  point: Point,
  open: readonly RegionId[],
): { readonly land: readonly number[]; readonly shortfall: ZoneShortfall | null } {
  const map = getMap();
  const status = regionStatuses(state.regions);
  const regionOf = (h: number): RegionId => map.hexes[h]?.region ?? 'home_valley';
  const fitting = fittingLand(state, kind, point);
  if (fitting.length === 0) return { land: [], shortfall: 'zone_empty' };
  const explored = fitting.filter((h) => state.explored[h] === 1);
  if (explored.length === 0) return { land: [], shortfall: 'unexplored' };
  const notUnsafe = explored.filter((h) => status[regionOf(h)] !== 'unsafe');
  if (notUnsafe.length === 0) return { land: [], shortfall: 'region_unsafe' };
  const land = notUnsafe.filter((h) => status[regionOf(h)] !== 'threatened' || open.includes(regionOf(h)));
  if (land.length === 0) return { land: [], shortfall: 'region_threatened' };
  return { land, shortfall: null };
}

/** The reach of a zone of each kind, in millimetres (rules section 4). */
const REACH: Readonly<Record<ZoneKind, number>> = { wood: WOOD_ZONE_REACH_MM, tar: TAR_ZONE_REACH_MM, fields: FIELD_ZONE_REACH_MM, piles: HAUL_ZONE_REACH_MM };

/**
 * Step 29b (read only): the reach of a role's zone in millimetres, as the zones of this file take land in, or null for a role without a
 * zone; on the `rt` object, so that the map's outline of a zone is drawn with the simulation's own reach and nobody keeps a table of it.
 */
export function zoneReachOf(role: RoleId): number | null {
  const kind = zoneKindOf(role);
  return kind === null ? null : REACH[kind];
}

/**
 * Step 22c (rules section 17, the review's F1): the fitting land of a zone as the player can know it,
 * from explored land alone: `fittingLand` on explored land, except that a group of tar pits is joined
 * only through explored pits and counts when one of its explored pits lies within reach. It is never
 * more than the explored part of `fittingLand`; it is less only where tar pits join through land not
 * explored.
 */
function knownLand(state: Pick<RtState, 'timber' | 'piles' | 'explored'>, kind: ZoneKind, point: Point): number[] {
  const seen = (h: number): boolean => state.explored[h] === 1;
  if (kind !== 'tar') return fittingLand(state, kind, point).filter(seen);
  const out: number[] = [];
  for (const group of tarGroups()) {
    const known = group.filter(seen);
    // The explored pits of a group, in parts joined through explored pits.
    const left = new Set(known);
    for (const start of known) {
      if (!left.has(start)) continue;
      const part = [start];
      left.delete(start);
      for (let k = 0; k < part.length; k++) {
        for (const n of neighbours(part[k] as number)) {
          if (left.has(n)) {
            left.delete(n);
            part.push(n);
          }
        }
      }
      if (part.some((h) => withinReach(h, point, TAR_ZONE_REACH_MM))) out.push(...part);
    }
  }
  return out.sort((a, b) => a - b);
}

/**
 * Step 22c (rules section 17, the review's F1): `zoneLand` as the player can know it, for the answers
 * the game gives before a role or zone is taken (`checkRole`, `set_role`, the outlook of a role). The
 * land is `knownLand`. When it is none, the zone is `unexplored` if any land within its reach is not
 * explored, whatever lies there, and `zone_empty` otherwise; the regions are then looked at as in
 * `zoneLand`, on explored land only. So the answer never depends on what lies on land not explored.
 * Where `zoneLand` finds land, this finds the same land (tar pits joined through land not explored
 * aside), so a zone the player may give is one the engine works.
 */
export function knownZoneLand(
  state: Pick<RtState, 'timber' | 'piles' | 'explored' | 'regions'>,
  kind: ZoneKind,
  point: Point,
  open: readonly RegionId[],
): { readonly land: readonly number[]; readonly shortfall: ZoneShortfall | null } {
  const map = getMap();
  const known = knownLand(state, kind, point);
  if (known.length === 0) {
    let hidden = false;
    for (let h = 0; h < HEX_COUNT && !hidden; h++) hidden = state.explored[h] !== 1 && withinReach(h, point, REACH[kind]);
    return { land: [], shortfall: hidden ? 'unexplored' : 'zone_empty' };
  }
  const status = regionStatuses(state.regions);
  const regionOf = (h: number): RegionId => map.hexes[h]?.region ?? 'home_valley';
  const notUnsafe = known.filter((h) => status[regionOf(h)] !== 'unsafe');
  if (notUnsafe.length === 0) return { land: [], shortfall: 'region_unsafe' };
  const land = notUnsafe.filter((h) => status[regionOf(h)] !== 'threatened' || open.includes(regionOf(h)));
  if (land.length === 0) return { land: [], shortfall: 'region_threatened' };
  return { land, shortfall: null };
}

/** Whether a point is one a zone may have: whole millimetres on the map. */
export function isZonePoint(point: unknown): point is Point {
  if (point === null || typeof point !== 'object') return false;
  const p = point as { x?: unknown; y?: unknown };
  if (typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isInteger(p.x) || !Number.isInteger(p.y)) return false;
  return hexAt({ x: p.x, y: p.y }) !== -1;
}
