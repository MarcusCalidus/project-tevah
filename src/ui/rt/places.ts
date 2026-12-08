/**
 * The places that fit, in words (docs/rtwp-plan.md section 6: every panel that asks for a place also lists the places that fit, so that
 * the keyboard and a finger need no map). This file only finds the places a list offers and names them: whether one can be given is the
 * controller's answer (`checkRole`, `checkOrder`), never worked out here.
 *
 * The lead's reading of what a list offers (no rule of the game rests on it): the explored land of the kind a role works (woods for a
 * feller, tar pits for a tar gatherer, the household's fields for a farmer, woods and tar pits where a hauler fetches from), the
 * unexplored land next to explored land for exploring, and the explored settlements (those with a smith for a visit to the smith). Land of
 * one kind in one region is one place where its pieces lie close together, and several where they lie apart; then each is named with its
 * direction from home.
 */
import { regionInKey } from '../../i18n/keys.ts';
import { getMap, neighbours, rt } from '../../sim/index.ts';
import type { RegionId, RtPoint, RtRoleId, RtView } from '../../sim/index.ts';
import { said } from './keys.ts';
import type { Said } from './keys.ts';

/** One place a list offers: what it is called, and the point an action names (null: the role's own default, such as the household's fields). */
export interface Place {
  /** Stable while the map does not change: the first piece of land of the place, or the default's name. */
  readonly id: string;
  readonly label: Said;
  readonly point: RtPoint | null;
}

/** What land a role's work zone takes in, for the list; null: the role works at the ark site or at home and has no zone. */
type ZoneLand = 'woods' | 'tarpit' | 'fields' | 'piles';
const ROLE_LAND: Readonly<Record<RtRoleId, ZoneLand | null>> = {
  feller: 'woods',
  hauler: 'piles',
  hewer: null,
  joiner: null,
  tar_gatherer: 'tarpit',
  pitch_worker: null,
  farmer: 'fields',
  storekeeper: null,
};

/** Whether the role works in a zone the player chooses (and so gets a list of places). */
export const roleHasZone = (role: RtRoleId): boolean => ROLE_LAND[role] !== null;

/** Whether the role may be given without a zone of its own (a farmer works the household's fields, a hauler fetches from any pile). */
export const zoneOptional = (role: RtRoleId): boolean => ROLE_LAND[role] === 'fields' || ROLE_LAND[role] === 'piles';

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

type Kind = 'woods' | 'tarpit' | 'edge';
const KIND_KEYS = {
  woods: { plain: 'ui.rt.place.woods', toward: 'ui.rt.place.woods_toward' },
  tarpit: { plain: 'ui.rt.place.tarpit', toward: 'ui.rt.place.tarpit_toward' },
  edge: { plain: 'ui.rt.place.edge', toward: 'ui.rt.place.edge_toward' },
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

/** The places a role's work zone can be chosen from. Empty for a role without a zone. */
export function zonePlaces(view: Pick<RtView, 'explored'>, role: RtRoleId): readonly Place[] {
  const map = getMap();
  const land = ROLE_LAND[role];
  const seen = (list: readonly number[]): number[] => list.filter((hex) => explored(view, hex));
  switch (land) {
    case null:
      return [];
    case 'woods':
      return named(grouped(seen(map.forests)), () => 'woods');
    case 'tarpit':
      return named(grouped(seen(map.tarpits)), () => 'tarpit');
    case 'fields':
      return [{ id: 'default', label: said('ui.rt.place.fields'), point: null }];
    case 'piles': {
      const kind = (hex: number): Kind => (map.tarpits.includes(hex) ? 'tarpit' : 'woods');
      return [{ id: 'default', label: said('ui.rt.place.any_pile'), point: null }, ...named(grouped(seen([...map.forests, ...map.tarpits])), kind)];
    }
  }
}

/** The places to explore: unexplored land that is no water, next to explored land. */
export function explorePlaces(view: Pick<RtView, 'explored'>): readonly Place[] {
  const map = getMap();
  const edge = new Set<number>();
  for (const hex of map.hexes) {
    if (!explored(view, hex.index)) continue;
    for (const next of neighbours(hex.index)) {
      const there = map.hexes[next];
      if (there && !explored(view, next) && there.terrain !== 'water') edge.add(next);
    }
  }
  return named(grouped([...edge]), () => 'edge');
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

/** Where a member works, in words: the zone's land, or the ark site or home for a role without a zone. */
export function workPlace(role: RtRoleId | null, zone: RtPoint | null): Said {
  if (role === null) return said('ui.rt.place.home');
  const land = ROLE_LAND[role];
  if (land === null) return said(role === 'storekeeper' ? 'ui.rt.place.home' : 'ui.rt.place.ark');
  if (zone === null) return said(land === 'fields' ? 'ui.rt.place.fields' : 'ui.rt.place.any_pile');
  const map = getMap();
  const hex = rt.hexAt(zone);
  const region = map.hexes[hex]?.region ?? 'home_valley';
  if (land === 'fields') return said('ui.rt.place.fields');
  const key = map.tarpits.includes(hex) ? 'ui.rt.place.tarpit' : 'ui.rt.place.woods';
  return said(key, { region_in: said(regionInKey(region)) });
}
