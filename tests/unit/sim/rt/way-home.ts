import { REGIONS } from '../../../../src/sim/ids.ts';
import type { RegionId, RegionStatus } from '../../../../src/sim/ids.ts';
import { HEX_COUNT, neighbours } from '../../../../src/sim/hex.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';

/*
 * Decision 194 (no land is ever cut off), told by the tests in their own way, apart from the engine's
 * (src/sim/rt/course.ts uses a search from home; this uses connected pieces of land): which land has a
 * way home over the whole map, explored or not, crossing the river at fords only. Land of a `safe`
 * region: over `safe` land; land of a `threatened` region: over its own region's land and `safe` land;
 * `unsafe` land and water: none.
 */

const map = getMap();
const LAND: readonly boolean[] = map.hexes.map((h) => h.terrain !== 'water');
const REGION_OF: readonly RegionId[] = map.hexes.map((h) => h.region);

/** The piece of connected land each hex lies in, over the hexes `inside` lets in (union and find). */
function pieces(inside: (hex: number) => boolean): number[] {
  const parent = Array.from({ length: HEX_COUNT }, (_, h) => h);
  const find = (h: number): number => {
    let r = h;
    while (parent[r] !== r) r = parent[r] as number;
    let x = h;
    while (parent[x] !== r) [x, parent[x]] = [parent[x] as number, r];
    return r;
  };
  for (let h = 0; h < HEX_COUNT; h++) {
    if (!inside(h)) continue;
    for (const n of neighbours(h)) if (inside(n)) parent[find(n)] = find(h);
  }
  return Array.from({ length: HEX_COUNT }, (_, h) => find(h));
}

/** The status of each region, by id, from a list of regions or a record. */
export type Statuses = Readonly<Record<RegionId, RegionStatus>>;
export const statusesOf = (regions: readonly { readonly id: RegionId; readonly status: RegionStatus }[]): Statuses =>
  Object.fromEntries(REGIONS.map((id) => [id, regions.find((r) => r.id === id)?.status ?? 'safe'])) as Statuses;

const known = new Map<string, readonly boolean[]>();

/** Decision 194: whether each hex has a way home with the regions at `status`. */
export function hasWayHome(status: Statuses): readonly boolean[] {
  const key = REGIONS.map((r) => status[r]).join(',');
  const hit = known.get(key);
  if (hit) return hit;
  const home = map.home;
  const out = new Array<boolean>(HEX_COUNT).fill(false);
  const safe = pieces((h) => LAND[h] === true && status[REGION_OF[h] as RegionId] === 'safe');
  for (let h = 0; h < HEX_COUNT; h++) if (LAND[h] && status[REGION_OF[h] as RegionId] === 'safe') out[h] = safe[h] === safe[home];
  for (const t of REGIONS) {
    if (status[t] !== 'threatened') continue;
    const via = pieces((h) => LAND[h] === true && (REGION_OF[h] === t || status[REGION_OF[h] as RegionId] === 'safe'));
    for (let h = 0; h < HEX_COUNT; h++) if (LAND[h] && REGION_OF[h] === t) out[h] = via[h] === via[home];
  }
  known.set(key, out);
  return out;
}

/** The hexes that have a way home at `before` and none at `after`: land the change would cut off. */
export function cutOffBy(before: Statuses, after: Statuses): number[] {
  const a = hasWayHome(before);
  const b = hasWayHome(after);
  const out: number[] = [];
  for (let h = 0; h < HEX_COUNT; h++) if (a[h] && !b[h]) out.push(h);
  return out;
}
