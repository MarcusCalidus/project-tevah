import { HEX_MM, PACE, WALK_MM_PER_TICK } from '../data/rt.ts';
import { HEX_COUNT, neighbours } from '../hex.ts';
import type { RegionId, RegionStatus } from '../ids.ts';
import { getMap } from '../mapgen.ts';

/*
 * Rules sections 3 and 5: the network of ways. It starts at home and is the tree of cheapest ways
 * from home to every hex that can be walked (not water), is explored, and lies in a region that is
 * neither `unsafe` nor `threatened`. Because every way is the tree's branch to home, two ways share
 * their first stretch and part at a fork; they never cross.
 */

/** Costs are kept in whole thousandths of a tick, so that every sum is exact. */
const MILLI = 1000;

/** The network of ways: for each hex the next hex on its way home, and the cost of that way. */
export interface Network {
  /** The hex one step nearer home on the way; −1 at home and where the hex cannot be reached. */
  readonly prev: readonly number[];
  /**
   * The ticks the way home takes, each hex entered at its own terrain's pace (PACE) and with no
   * factor for a load or hurrying, in whole thousandths of a tick; −1 where the hex cannot be reached.
   */
  readonly cost: readonly number[];
}

/** What `buildNetwork` reads of a region. */
export type RegionLike = { readonly id: RegionId; readonly status: RegionStatus };

/**
 * The cost of entering a hex: the ticks it takes to walk its 20 m at its terrain's pace, in whole
 * thousandths of a tick; `null` where nobody walks (water).
 */
export function entryCost(hex: number): number | null {
  const h = getMap().hexes[hex];
  const pace = h ? PACE[h.terrain] : null;
  if (pace === null || pace === undefined) return null;
  return Math.round((HEX_MM * MILLI) / (WALK_MM_PER_TICK * pace));
}

/** Entry costs of every hex, computed once (the map never changes). */
let entryCosts: readonly (number | null)[] | null = null;
function entryCostOf(hex: number): number | null {
  entryCosts ??= Object.freeze(Array.from({ length: HEX_COUNT }, (_, i) => entryCost(i)));
  return entryCosts[hex] ?? null;
}

/**
 * Networks made before, by their whole input written out as a key. The key holds every value the
 * network is made from (the explored land, the state of every region and the regions opened), so an
 * entry can never go stale. Only the most recent few are kept.
 */
const cache = new Map<string, Network>();
const CACHE_SIZE = 16;

function keyOf(explored: readonly number[], regions: readonly RegionLike[], open: readonly RegionId[]): string {
  const states = regions.map((r) => `${r.id}:${r.status}`).join(',');
  return `${explored.join('')}|${states}|${[...open].sort().join(',')}`;
}

/**
 * Rules sections 3 and 5: the network of ways from home. `open` lists `threatened` regions that are
 * opened for one walker (a member inside who comes out, or one the player sent in); an `unsafe` region
 * is never opened. Dijkstra from home; a hex is settled in the order of its cost and, on equal costs,
 * of its index, and its way leads through the neighbour that reaches it most cheaply, on equal costs
 * the one with the lower index. So the tree is the same on every machine. The result is frozen.
 */
export function buildNetwork(explored: readonly number[], regions: readonly RegionLike[], open: readonly RegionId[] = []): Network {
  const key = keyOf(explored, regions, open);
  const known = cache.get(key);
  if (known) return known;
  const network = computeNetwork(explored, regions, open);
  cache.set(key, network);
  if (cache.size > CACHE_SIZE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return network;
}

/** `buildNetwork` without the cache: the network made anew. For the tests of the cache and the tie rule. */
export function computeNetwork(explored: readonly number[], regions: readonly RegionLike[], open: readonly RegionId[] = []): Network {
  const map = getMap();
  const closed = new Set<RegionId>();
  for (const r of regions) {
    if (r.status === 'unsafe' || (r.status === 'threatened' && !open.includes(r.id))) closed.add(r.id);
  }
  const walkable = (i: number): boolean => {
    const h = map.hexes[i];
    return h !== undefined && explored[i] === 1 && entryCostOf(i) !== null && !closed.has(h.region);
  };
  const cost = new Array<number>(HEX_COUNT).fill(-1);
  const prev = new Array<number>(HEX_COUNT).fill(-1);
  const done = new Array<boolean>(HEX_COUNT).fill(false);
  cost[map.home] = 0;
  for (;;) {
    // The unsettled hex with the least cost; on equal costs the lower index (the scan runs upwards).
    let i = -1;
    for (let k = 0; k < HEX_COUNT; k++) {
      const c = cost[k] as number;
      if (done[k] || c < 0) continue;
      if (i === -1 || c < (cost[i] as number)) i = k;
    }
    if (i === -1) break;
    done[i] = true;
    for (const n of neighbours(i)) {
      if (done[n] || !walkable(n)) continue;
      const next = (cost[i] as number) + (entryCostOf(n) as number);
      const c = cost[n] as number;
      if (c < 0 || next < c || (next === c && i < (prev[n] as number))) {
        cost[n] = next;
        prev[n] = i;
      }
    }
  }
  return Object.freeze({ prev: Object.freeze(prev), cost: Object.freeze(cost) });
}

/** The hexes of the way from `hex` home, both included, or `null` where the network does not reach it. */
export function wayHome(network: Network, hex: number): number[] | null {
  if (!Number.isInteger(hex) || hex < 0 || hex >= HEX_COUNT || (network.cost[hex] as number) < 0) return null;
  const way: number[] = [];
  for (let i = hex; i !== -1; i = network.prev[i] as number) way.push(i);
  return way;
}

/**
 * The way from `a` to `b` in the network: up from `a` to the lowest hex both ways home share (a
 * fork, or `a` or `b` itself), then down to `b`. Both ends included; `null` where the network does
 * not reach one of them.
 */
export function wayBetween(network: Network, a: number, b: number): number[] | null {
  const up = wayHome(network, a);
  const down = wayHome(network, b);
  if (!up || !down) return null;
  const onUp = new Map(up.map((h, k) => [h, k]));
  let k = 0;
  while (k < down.length && !onUp.has(down[k] as number)) k++;
  const shared = down[k] as number;
  return [...up.slice(0, (onUp.get(shared) as number) + 1), ...down.slice(0, k).reverse()];
}

const farthest = new WeakMap<Network, number>();

/**
 * The most ticks any way in the network takes from its far end to home, rounded up, without a load:
 * the costs are from home outwards, so a way home differs from it by one hex's entry at each end,
 * which the caller's margin covers. A cheap bound, cached for each network.
 */
export function farthestTicks(network: Network): number {
  let ticks = farthest.get(network);
  if (ticks === undefined) {
    let most = 0;
    for (const c of network.cost) if (c > most) most = c;
    ticks = Math.ceil(most / MILLI);
    farthest.set(network, ticks);
  }
  return ticks;
}

/**
 * The length of a way in whole ticks, rounded up: the hexes after the first are entered, each at its
 * terrain's pace times `factor` (LOADED_PACE with a load, HURRY_PACE after a recall, 1 otherwise).
 */
export function wayTicks(way: readonly number[], factor = 1): number {
  let total = 0;
  for (let k = 1; k < way.length; k++) {
    const c = entryCostOf(way[k] as number);
    if (c === null) throw new Error('way_through_water');
    total += c;
  }
  return Math.ceil(total / (MILLI * factor));
}
