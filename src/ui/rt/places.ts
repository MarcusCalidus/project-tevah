/**
 * The places that fit, in words (docs/rtwp-plan.md section 6: every panel that asks for a place also lists the places that fit, so that
 * the keyboard and a finger need no map). This file only finds the places a list offers and names them: whether one can be given is the
 * controller's answer (`checkRole`, `checkOrder`), never worked out here.
 *
 * The lead's reading of what a list offers (no rule of the game rests on it): the explored land of the kind a role works (woods for a
 * feller, tar pits for a tar gatherer, the household's fields for a farmer, woods and tar pits where a hauler fetches from), the
 * unexplored land next to explored land for exploring, and the explored settlements (those with a smith for a visit to the smith). Land of
 * one kind in one region is one place where its pieces lie close together, and several where they lie apart; then each is named with its
 * direction from home. For exploring, a list offers one place in each of eight directions from home: the unexplored hex next to explored
 * land that lies nearest home in that direction. Its label is "unexplored land" with the direction only (as on the turn-based screen,
 * tier 1 section 21), and what the hex is (water or land, its region) neither enters the label nor decides whether it is offered. The
 * order names that hex, so it lies in a region: whether it can be given there (an unsafe region refuses it, land under threat asks) is
 * the controller's answer, shown under the row like any other.
 */
import { regionInKey } from '../../i18n/keys.ts';
import { getMap, neighbours, rt } from '../../sim/index.ts';
import type { RegionId, RtPoint, RtRoleId, RtView, RtZoneKind } from '../../sim/index.ts';
import { said } from './keys.ts';
import type { Said } from './keys.ts';

/** One place a list offers: what it is called, and the point an action names (null: the role's own default, such as the household's fields). */
export interface Place {
  /** Stable while the map does not change: the first piece of land of the place, or the default's name. */
  readonly id: string;
  readonly label: Said;
  readonly point: RtPoint | null;
}

/**
 * What a role takes is the simulation's to say (step 22c, rules sections 4 and 5): whether it works in a zone (`zoneRuleOf`), what land
 * the zone takes in (`zoneKindOf`) and where a role without a zone works (`workPlaceOf`). The interface keeps no table of its own; the
 * three questions are a parameter so that a test can answer them differently.
 */
export type ZoneQueries = Pick<typeof rt, 'zoneRuleOf' | 'zoneKindOf' | 'workPlaceOf'>;

/** Whether the role works in a zone the player chooses (and so gets a list of places). */
export const roleHasZone = (role: RtRoleId, q: ZoneQueries = rt): boolean => q.zoneRuleOf(role) !== 'none';

/** Whether the role may be given without a zone of its own (a farmer works the household's fields, a hauler fetches from any pile). */
export const zoneOptional = (role: RtRoleId, q: ZoneQueries = rt): boolean => q.zoneRuleOf(role) === 'fields' || q.zoneRuleOf(role) === 'optional';

/** The place a role works at with no zone given: the household's fields, or any pile. */
const defaultPlace = (role: RtRoleId, q: ZoneQueries): Said => said(q.zoneKindOf(role) === 'fields' ? 'ui.rt.place.fields' : 'ui.rt.place.any_pile');

/** Pieces of land of one kind that lie within this of the first piece of a place belong to that place: twice a zone's reach in a wood (50 m). */
const CLUSTER_MM = 100_000;

const DIRECTIONS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
type Direction = (typeof DIRECTIONS)[number];
const DIRECTION_KEYS = {
  n: 'ui.rt.direction.n',
  ne: 'ui.rt.direction.ne',
  e: 'ui.rt.direction.e',
  se: 'ui.rt.direction.se',
  s: 'ui.rt.direction.s',
  sw: 'ui.rt.direction.sw',
  w: 'ui.rt.direction.w',
  nw: 'ui.rt.direction.nw',
} as const satisfies Record<Direction, Said['key']>;

/** Which way a point lies from home, in eight directions (the map's y grows to the south). */
function directionFromHome(point: RtPoint): Direction {
  const home = rt.centreOf(getMap().home);
  const angle = Math.atan2(point.x - home.x, home.y - point.y);
  const sector = Math.round(angle / (Math.PI / 4));
  return DIRECTIONS[(sector + 8) % 8] ?? 'n';
}

interface Group {
  readonly region: RegionId;
  readonly first: number;
}

/** The pieces of land, made into places: by region, nearest home first, each place taking the pieces close to its first. */
function grouped(hexes: readonly number[]): readonly Group[] {
  const map = getMap();
  const home = rt.centreOf(map.home);
  const sorted = [...hexes].sort((a, b) => rt.distanceMm(rt.centreOf(a), home) - rt.distanceMm(rt.centreOf(b), home) || a - b);
  const groups: Group[] = [];
  for (const hex of sorted) {
    const region = map.hexes[hex]?.region;
    if (!region) continue;
    const near = groups.some((g) => g.region === region && rt.distanceMm(rt.centreOf(g.first), rt.centreOf(hex)) <= CLUSTER_MM);
    if (!near) groups.push({ region, first: hex });
  }
  return groups;
}

type Kind = 'woods' | 'tarpit';
const KIND_KEYS = {
  woods: { plain: 'ui.rt.place.woods', toward: 'ui.rt.place.woods_toward' },
  tarpit: { plain: 'ui.rt.place.tarpit', toward: 'ui.rt.place.tarpit_toward' },
} as const satisfies Record<Kind, { plain: Said['key']; toward: Said['key'] }>;

/** Places named by kind and region; where a region has more than one place of the kind, each also says which way it lies from home. */
function named(groups: readonly Group[], kind: (hex: number) => Kind): Place[] {
  return groups.map((group) => {
    const point = rt.centreOf(group.first);
    const keys = KIND_KEYS[kind(group.first)];
    const region_in = said(regionInKey(group.region));
    const shared = groups.filter((other) => other.region === group.region && kind(other.first) === kind(group.first)).length > 1;
    const label = shared ? said(keys.toward, { region_in, direction: said(DIRECTION_KEYS[directionFromHome(point)]) }) : said(keys.plain, { region_in });
    return { id: `hex:${group.first}`, label, point };
  });
}

const explored = (view: Pick<RtView, 'explored'>, hex: number): boolean => view.explored[hex] === 1;

/** The places a role's work zone can be chosen from: its default first where it may go without one. Empty for a role without a zone. */
export function zonePlaces(view: Pick<RtView, 'explored'>, role: RtRoleId, q: ZoneQueries = rt): readonly Place[] {
  if (!roleHasZone(role, q)) return [];
  const map = getMap();
  const seen = (list: readonly number[]): number[] => list.filter((hex) => explored(view, hex));
  const first: Place[] = zoneOptional(role, q) ? [{ id: 'default', label: defaultPlace(role, q), point: null }] : [];
  switch (q.zoneKindOf(role)) {
    case 'wood':
      return [...first, ...named(grouped(seen(map.forests)), () => 'woods')];
    case 'tar':
      return [...first, ...named(grouped(seen(map.tarpits)), () => 'tarpit')];
    case 'piles': {
      const kind = (hex: number): Kind => (map.tarpits.includes(hex) ? 'tarpit' : 'woods');
      return [...first, ...named(grouped(seen([...map.forests, ...map.tarpits])), kind)];
    }
    default:
      return first;
  }
}

/**
 * The places to explore: for each direction from home, the piece of unexplored land next to explored land that lies nearest home. Only
 * what is explored decides which: whether the order can be given there is the controller's answer.
 */
export function explorePlaces(view: Pick<RtView, 'explored'>): readonly Place[] {
  const map = getMap();
  const home = rt.centreOf(map.home);
  const nearest = new Map<Direction, number>();
  for (const hex of map.hexes) {
    if (!explored(view, hex.index)) continue;
    for (const next of neighbours(hex.index)) {
      if (explored(view, next) || !map.hexes[next]) continue;
      const direction = directionFromHome(rt.centreOf(next));
      const best = nearest.get(direction);
      const far = (hex: number): number => rt.distanceMm(rt.centreOf(hex), home);
      if (best === undefined || far(next) < far(best) || (far(next) === far(best) && next < best)) nearest.set(direction, next);
    }
  }
  return DIRECTIONS.flatMap((direction) => {
    const hex = nearest.get(direction);
    return hex === undefined ? [] : [{ id: `edge:${direction}`, label: said('ui.rt.place.edge_dir', { direction: said(DIRECTION_KEYS[direction]) }), point: rt.centreOf(hex) }];
  });
}

/** The explored settlements, for a warning; only those with a smith for a visit to the smith. */
export function settlementPlaces(view: Pick<RtView, 'explored'>, smithsOnly: boolean): readonly (Place & { readonly settlement: number })[] {
  const map = getMap();
  const list = map.settlements.filter((hex) => explored(view, hex) && (!smithsOnly || map.smiths.includes(hex)));
  return list.map((hex) => {
    const region = map.hexes[hex]?.region ?? 'home_valley';
    const key = map.smiths.includes(hex) ? 'ui.rt.place.smith' : 'ui.rt.place.settlement';
    return { id: `hex:${hex}`, label: said(key, { region_in: said(regionInKey(region)) }), point: rt.centreOf(hex), settlement: hex };
  });
}

/**
 * Where a member works, as a place standing by itself (the overview's list): the zone's land, its default, or the ark site; a role whose work
 * begins at home carries it to the ark (the storekeeper since step 22g, rules section 5), so it is said to work between the two.
 */
export function workPlace(role: RtRoleId | null, zone: RtPoint | null, q: ZoneQueries = rt): Said {
  if (role === null) return said('ui.rt.place.home');
  if (!roleHasZone(role, q)) return said(q.workPlaceOf(role) === getMap().home ? 'ui.rt.place.home_and_ark' : 'ui.rt.place.ark');
  if (zone === null || q.zoneKindOf(role) === 'fields') return defaultPlace(role, q);
  return zoneLabel(zone);
}

/** Where a member works, as a sentence of its own (the member's panel). */
export function workLine(role: RtRoleId, zone: RtPoint | null, q: ZoneQueries = rt): Said {
  if (!roleHasZone(role, q)) return said(q.workPlaceOf(role) === getMap().home ? 'ui.rt.member.works_home_and_ark' : 'ui.rt.member.works_ark');
  if (q.zoneKindOf(role) === 'fields') return said('ui.rt.member.works_fields');
  if (zone === null) return said('ui.rt.member.works_any_pile');
  return said('ui.rt.member.works_at', { place: zoneLabel(zone) });
}

/** A work zone's land by name: the woods or the tar pit and its region. */
function zoneLabel(zone: RtPoint): Said {
  const map = getMap();
  const hex = rt.hexAt(zone);
  const region = map.hexes[hex]?.region ?? 'home_valley';
  return said(map.tarpits.includes(hex) ? 'ui.rt.place.tarpit' : 'ui.rt.place.woods', { region_in: said(regionInKey(region)) });
}

/** The heading of a list of places: one line for each kind of list (the land a role's zone takes in, or the order). */
export function listHeading(
  list: { readonly kind: 'role'; readonly role: RtRoleId } | { readonly kind: 'order'; readonly order: 'explore' | 'warn' | 'visit_smith' },
  q: ZoneQueries = rt,
): Said {
  if (list.kind === 'order') return said(LIST_ORDER_KEYS[list.order]);
  const kind = q.zoneKindOf(list.role);
  return said(kind === null ? 'ui.rt.member.list_hauler' : LIST_KIND_KEYS[kind]);
}

const LIST_ORDER_KEYS = { explore: 'ui.rt.member.list_explore', warn: 'ui.rt.member.list_warn', visit_smith: 'ui.rt.member.list_visit_smith' } as const satisfies Record<string, Said['key']>;
const LIST_KIND_KEYS = {
  wood: 'ui.rt.member.list_feller',
  tar: 'ui.rt.member.list_tar_gatherer',
  fields: 'ui.rt.member.list_farmer',
  piles: 'ui.rt.member.list_hauler',
} as const satisfies Record<RtZoneKind, Said['key']>;
