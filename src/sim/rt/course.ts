import { REGION_DEFS } from '../data/map.ts';
import { THREAT_WINDOW_SEASONS } from '../data/rt.ts';
import { NAMED_UNSAFE_MAX_SEASONS, NAMED_UNSAFE_MIN_SEASONS, THREAT_FACTOR, UNSAFE_MAX_SEASONS, UNSAFE_MIN_SEASONS } from '../data/violence.ts';
import { HEX_COUNT, neighbours } from '../hex.ts';
import { REGIONS } from '../ids.ts';
import type { RegionId, RegionStatus } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { draw, drawInt } from '../random.ts';
import { entryCost } from './network.ts';
import type { RtRegion } from './types.ts';

/*
 * Rules section 11, the regions' course at a season's end, with the maintainer's decision 194 of
 * 2026-12-08: "No land is ever cut off". A region does not come under threat while it is the only way
 * home for land that is not unsafe.
 *
 * The lead's reading, as built here:
 * - Where a region would become `threatened` (its draw, or a named event on a `safe` region), it does
 *   so only if every piece of land that has a way home before still has one afterwards, the region in
 *   question counted as under threat. Otherwise it stays `safe` this time (it is held back); its draw at
 *   the next season's end may bring it under threat then.
 * - "Afterwards" is the regions as this season's end leaves them: the windows that end and the unsafe
 *   times that end are applied first, and those judged before it.
 * - A way home is over the map's land as the data has it, all of it, explored or not: every hex that is
 *   not water, crossing the river at fords only. For land in a `safe` region it leads through `safe`
 *   land only; for land in a `threatened` region through that region's own land and `safe` land (whoever
 *   is there is on the way out). `unsafe` land has none and needs none.
 * - Several regions that would come under threat at one season's end are judged one after another,
 *   each with those before it applied: the region of a named event first, then the others in the order
 *   of the regions (REGIONS).
 * - A named event whose region is held back is not told yet: it comes, with its unity loss, at the
 *   first season's end at which its region may come under threat (the level stays reached).
 * - The draws: every draw is a pure function of the seed, the season, a tag and an index
 *   (src/sim/random.ts); nothing is consumed. A region held back draws nothing more in that season, and
 *   at the next season's end it draws as every `safe` region does. So the course is a function of the
 *   seed alone: of the regions, the violence level and the named events, never of where a member is,
 *   of what is explored or of anything the player did.
 */

/** For each hex its region's index in REGIONS, and whether it can be walked (not water). Fixed with the map. */
let land: { readonly region: readonly number[]; readonly walkable: readonly boolean[] } | null = null;
function landOf(): { readonly region: readonly number[]; readonly walkable: readonly boolean[] } {
  if (land) return land;
  const hexes = getMap().hexes;
  const region = Array.from({ length: HEX_COUNT }, (_, h) => REGIONS.indexOf(hexes[h]?.region as RegionId));
  const walkable = Array.from({ length: HEX_COUNT }, (_, h) => hexes[h] !== undefined && entryCost(h) !== null);
  land = Object.freeze({ region: Object.freeze(region), walkable: Object.freeze(walkable) });
  return land;
}

/** The hexes reached from home over walkable land whose region `allowed` lets in. */
function reached(allowed: (region: number) => boolean): boolean[] {
  const { region, walkable } = landOf();
  const home = getMap().home;
  const seen = new Array<boolean>(HEX_COUNT).fill(false);
  seen[home] = true;
  const queue = [home];
  for (let k = 0; k < queue.length; k++) {
    for (const n of neighbours(queue[k] as number)) {
      if (seen[n] || !walkable[n] || !allowed(region[n] as number)) continue;
      seen[n] = true;
      queue.push(n);
    }
  }
  return seen;
}

/** Results of `wayHomeLand` by the regions' states written out; at most 3^7 of them (the map never changes). */
const known = new Map<string, readonly boolean[]>();

/**
 * Decision 194: which hexes have a way home, by the regions' states in the order of REGIONS. Land of a
 * `safe` region: a way over `safe` land; land of a `threatened` region: a way over its own region's land
 * and `safe` land; `unsafe` land and water: none. Over the whole map, explored or not. Frozen.
 */
export function wayHomeLand(status: readonly RegionStatus[]): readonly boolean[] {
  const key = status.join(',');
  const hit = known.get(key);
  if (hit) return hit;
  const { region, walkable } = landOf();
  const out = new Array<boolean>(HEX_COUNT).fill(false);
  const safe = reached((r) => status[r] === 'safe');
  for (let h = 0; h < HEX_COUNT; h++) if (walkable[h] && status[region[h] as number] === 'safe') out[h] = safe[h] as boolean;
  for (const [t, s] of status.entries()) {
    if (s !== 'threatened') continue;
    const seen = reached((r) => r === t || status[r] === 'safe');
    for (let h = 0; h < HEX_COUNT; h++) if (walkable[h] && region[h] === t) out[h] = seen[h] as boolean;
  }
  const frozen = Object.freeze(out);
  known.set(key, frozen);
  return frozen;
}

/**
 * Decision 194: whether `region` may come under threat while the regions stand at `status` (in the order
 * of REGIONS): every hex that has a way home now still has one with `region` counted as `threatened`.
 */
export function mayComeUnderThreat(status: readonly RegionStatus[], region: RegionId): boolean {
  const k = REGIONS.indexOf(region);
  const before = wayHomeLand(status);
  const after = wayHomeLand(status.map((s, i) => (i === k ? 'threatened' : s)));
  for (let h = 0; h < HEX_COUNT; h++) if (before[h] && !after[h]) return false;
  return true;
}

/** The regions' course at one season's end (`regionCourse`). */
export interface RegionCourse {
  /** The regions after it, in the order they came in. */
  readonly regions: readonly RtRegion[];
  /** Whether the named event that is due (`namedRegion`) comes now; false when its region was held back. */
  readonly named: boolean;
  /** The regions that would have come under threat and were held back (decision 194), in the order they were judged. */
  readonly heldBack: readonly RegionId[];
}

/**
 * Rules section 11 at the end of season `turn` (its index): the regions' course, with decision 194.
 * `regions` as they stand at the season's start (each region's index among them is its draw's index, as
 * in tier 1), `violence` the level then, `namedRegion` the region of a named event that is due (its
 * level reached), or null. A function of these and the seed alone. Pure.
 * - A protected region is `safe`.
 * - A `threatened` region becomes `unsafe` at the end of season `changeAt`, for a drawn time, the long
 *   one after a named event; a named event on it only makes that time the long one.
 * - An `unsafe` region becomes `safe` at the end of season `changeAt`; a named event on it draws its end
 *   anew, as tier 1 does.
 * - A `safe` region whose draw falls below `level ÷ 100 × weight × THREAT_FACTOR`, or the region of a
 *   named event, becomes `threatened` for THREAT_WINDOW_SEASONS, unless decision 194 holds it back.
 */
export function regionCourse(regions: readonly RtRegion[], seed: number, turn: number, violence: number, namedRegion: RegionId | null): RegionCourse {
  const out: RtRegion[] = [];
  const candidates: RegionId[] = [];
  for (const [k, r] of regions.entries()) {
    const def = REGION_DEFS[r.id];
    const named = namedRegion === r.id;
    if (def.protected) {
      out.push({ id: r.id, status: 'safe', changeAt: -1, named: false });
    } else if (r.status === 'safe') {
      const chance = (violence / 100) * def.weight * THREAT_FACTOR;
      if (named || draw(seed, turn, 'region_threat', k) < chance) candidates.push(r.id);
      out.push({ ...r });
    } else if (r.status === 'threatened') {
      // The window is never shortened: a named event on a region that is already threatened only makes
      // its unsafe time the long one.
      if (turn < r.changeAt) out.push({ ...r, named: r.named || named });
      else {
        const long = r.named || named;
        const seasons = long ? drawInt(seed, turn, 'named_unsafe', k, NAMED_UNSAFE_MIN_SEASONS, NAMED_UNSAFE_MAX_SEASONS) : drawInt(seed, turn, 'unsafe_duration', k, UNSAFE_MIN_SEASONS, UNSAFE_MAX_SEASONS);
        out.push({ id: r.id, status: 'unsafe', changeAt: turn + seasons, named: false });
      }
    } else if (named) {
      out.push({ ...r, changeAt: turn + drawInt(seed, turn, 'named_unsafe', k, NAMED_UNSAFE_MIN_SEASONS, NAMED_UNSAFE_MAX_SEASONS) });
    } else if (turn >= r.changeAt) {
      out.push({ id: r.id, status: 'safe', changeAt: -1, named: false });
    } else {
      out.push({ ...r });
    }
  }
  // Decision 194: the candidates judged one after another, the named event's region first, each with
  // those before it applied, on the regions as this season's end leaves them otherwise.
  const order = [...candidates].sort((a, b) => Number(b === namedRegion) - Number(a === namedRegion) || REGIONS.indexOf(a) - REGIONS.indexOf(b));
  const status: RegionStatus[] = REGIONS.map((id) => out.find((r) => r.id === id)?.status ?? 'safe');
  const heldBack: RegionId[] = [];
  for (const id of order) {
    if (!mayComeUnderThreat(status, id)) {
      heldBack.push(id);
      continue;
    }
    status[REGIONS.indexOf(id)] = 'threatened';
    const k = out.findIndex((r) => r.id === id);
    out[k] = { id, status: 'threatened', changeAt: turn + THREAT_WINDOW_SEASONS, named: id === namedRegion };
  }
  return { regions: out, named: namedRegion !== null && !heldBack.includes(namedRegion), heldBack };
}
