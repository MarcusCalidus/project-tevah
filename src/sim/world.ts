import { REGION_DEFS, TERRAIN_COST } from './data/map.ts';
import { SEASONS_PER_YEAR } from './data/time.ts';
import { HEX_COUNT, neighbours } from './hex.ts';
import { SEASONS } from './ids.ts';
import type { RegionId, RegionStatus, SeasonId, SkillId } from './ids.ts';
import { getMap } from './mapgen.ts';
import { costField, pathFrom } from './paths.ts';
import type { CostField } from './paths.ts';
import type { GameState } from './types.ts';

/** Deep mutable copy type, used while a season is resolved. */
export type Draft<T> = T extends readonly (infer U)[]
  ? Draft<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: Draft<T[K]> }
    : T;

/** A deep copy of plain data. */
export function clone<T>(value: T): Draft<T> {
  return JSON.parse(JSON.stringify(value)) as Draft<T>;
}

/** Section 1: the season of a turn. */
export function seasonOf(turn: number): SeasonId {
  return SEASONS[turn % SEASONS_PER_YEAR] as SeasonId;
}

/** Section 1: the in-game year of a turn (year 1 = turns 0 to 3). */
export function yearOf(turn: number): number {
  return Math.floor(turn / SEASONS_PER_YEAR) + 1;
}

export function regionStatus(state: GameState, region: RegionId): RegionStatus {
  return state.regions.find((r) => r.id === region)?.status ?? 'safe';
}

export function hexStatus(state: GameState, hex: number): RegionStatus {
  const h = getMap().hexes[hex];
  return h ? regionStatus(state, h.region) : 'safe';
}

export function isProtected(region: RegionId): boolean {
  return REGION_DEFS[region].protected;
}

export function hasSkill(state: Pick<GameState, 'learned'>, skill: SkillId): boolean {
  return state.learned.includes(skill);
}

/** Cached cost fields, keyed by the (sealed) explored array and checked against the (sealed) regions. */
const fieldCache = new WeakMap<readonly number[], { readonly regions: GameState['regions']; readonly field: CostField }>();

function computeSiteCosts(state: GameState): CostField {
  const map = getMap();
  const unsafe = new Set(state.regions.filter((r) => r.status === 'unsafe').map((r) => r.id));
  return costField(map.ark, (i) => {
    const h = map.hexes[i];
    if (!h || state.explored[i] !== 1 || unsafe.has(h.region)) return null;
    return TERRAIN_COST[h.terrain];
  });
}

/**
 * Section 2: path costs from the site over explored hexes. Hexes in an `unsafe` region and water
 * are blocked. Cached only for explored hexes and regions that the core froze throughout itself
 * (sealed), so the cache can never go stale: an array that can still change is never used as a key.
 */
export function siteCosts(state: GameState): CostField {
  const cacheable = isSealed(state.explored) && isSealed(state.regions);
  if (!cacheable) return computeSiteCosts(state);
  const entry = fieldCache.get(state.explored);
  if (entry && entry.regions === state.regions) return entry.field;
  const field = computeSiteCosts(state);
  fieldCache.set(state.explored, { regions: state.regions, field });
  return field;
}

/** Entry cost of a hex if it could be entered (terrain and region only), else `null`. */
function entryCost(state: GameState, hex: number): number | null {
  const h = getMap().hexes[hex];
  if (!h || regionStatus(state, h.region) === 'unsafe') return null;
  return TERRAIN_COST[h.terrain];
}

/**
 * Path from the site to a hex, with its cost `d`. An unexplored hex that touches an explored one
 * is reached through its cheapest explored neighbour (for `explore`). `null` if blocked.
 */
export function pathTo(state: GameState, hex: number): { readonly cost: number; readonly path: readonly number[] } | null {
  if (!Number.isInteger(hex) || hex < 0 || hex >= HEX_COUNT) return null;
  const field = siteCosts(state);
  if (state.explored[hex] === 1) {
    const path = pathFrom(field, hex);
    return path ? { cost: field.cost[hex] as number, path } : null;
  }
  const step = entryCost(state, hex);
  if (step === null) return null;
  let best = -1;
  for (const n of neighbours(hex)) {
    if (state.explored[n] !== 1) continue;
    if (best === -1 || (field.cost[n] as number) < (field.cost[best] as number)) best = n;
  }
  if (best === -1 || !Number.isFinite(field.cost[best])) return null;
  const path = pathFrom(field, best);
  return path ? { cost: (field.cost[best] as number) + step, path: [...path, hex] } : null;
}

/**
 * Objects that the core has frozen all the way down itself. Only these are taken as frozen
 * throughout: an object a caller froze (perhaps only at the top) is never trusted, and its inner
 * objects are never frozen by the core.
 */
const sealed = new WeakSet<object>();

/** Whether the core froze this value all the way down itself. */
export function isSealed(value: unknown): boolean {
  return value !== null && typeof value === 'object' && sealed.has(value);
}

/**
 * Freezes plain data that the core made itself, and everything in it. Never call it on a value a
 * caller handed in (use `owned`): it would freeze the caller's objects.
 */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !sealed.has(value)) {
    Object.freeze(value);
    if (Array.isArray(value)) {
      // The same walk as below, without a copy of the array: long arrays of numbers (timber, the
      // explored land) are frozen on every tick of the engine in real time.
      for (let i = 0; i < value.length; i++) {
        const v: unknown = value[i];
        if (v !== null && typeof v === 'object') deepFreeze(v);
      }
    } else {
      for (const v of Object.values(value as object)) deepFreeze(v);
    }
    sealed.add(value);
  }
  return value;
}

/**
 * Plain data that a caller handed in, as the core may keep it: itself if the core sealed it,
 * otherwise a sealed copy. The caller's value is never frozen or changed.
 */
export function owned<T>(value: T): T {
  if (value === null || typeof value !== 'object' || sealed.has(value)) return value;
  return deepFreeze(clone(value)) as T;
}
