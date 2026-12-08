import { describe, expect, it } from 'vitest';
import { REGION_DEFS } from '../../../../src/sim/data/map.ts';
import { SEASON_TICKS, THREAT_WINDOW_SEASONS } from '../../../../src/sim/data/rt.ts';
import { REGIONS } from '../../../../src/sim/ids.ts';
import type { RegionId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { escape, windowEnd } from '../../../../src/sim/rt/escape.ts';
import type { Escape } from '../../../../src/sim/rt/escape.ts';
import { buildNetwork } from '../../../../src/sim/rt/network.ts';
import { ticksAlong } from '../../../../src/sim/rt/walk.ts';
import { allExplored, fedGame, patchRt, withMembers } from './helpers.ts';

/*
 * Step 21, the lead's decision of 2026-12-08 after the review of step 21 (blocker 1, proof 1d i): the
 * exhaustive check that a recall is the way out, everywhere on the map. Every state of the seven regions
 * that can change (each `safe` or `unsafe`), every non-empty set of the safe ones turning `threatened`
 * at once with whole windows, every walkable hex that had a way home over safe land before: a member
 * recalled there in that tick is out of every threatened region before its window ends, on their way
 * home or to safe land, never over unsafe land. The 2059 states of the regions are cut into PART_COUNT
 * parts of about equal work, one test file each (escape-a to escape-h.test.ts), so that every part
 * takes a few seconds and they run side by side; each part checks its own counts, and escape.test.ts
 * checks that the parts add up to the whole.
 */

export const map = getMap();
/** The seven regions whose state can change (the other two are protected). */
export const CHANGEABLE = REGIONS.filter((r) => !REGION_DEFS[r].protected);
/** The recall comes at the start of season 7, at the alert of the end of season 6: the window ends at the end of season 8. */
export const START = 7 * SEASON_TICKS;
const CHANGE_AT = 6 + THREAT_WINDOW_SEASONS;
export const WINDOW = windowEnd({ changeAt: CHANGE_AT }) - START;
export const LAND = map.hexes.map((_, k) => k).filter((k) => map.hexes[k]?.terrain !== 'water');
export const base = allExplored(fedGame(7, 1e6));

/** The state of the regions: `unsafe` ones until season 27, `threatened` ones with whole windows from season 6. */
export function regionsOf(unsafe: readonly RegionId[], threatened: readonly RegionId[]) {
  return base.regions.map((r) => (unsafe.includes(r.id) ? { ...r, status: 'unsafe' as const, changeAt: 27 } : threatened.includes(r.id) ? { ...r, status: 'threatened' as const, changeAt: CHANGE_AT } : r));
}

/** What a plan gives when walked exactly (`ticksAlong`, the arithmetic of `walkTick`): the ticks until it is out of every threatened region it crosses, and until it ends. */
function walked(out: Escape, threatened: readonly RegionId[]): { readonly out: number; readonly end: number } {
  let leaves = 0;
  for (let k = 1; k < out.way.length; k++) {
    if (threatened.includes(map.hexes[out.way[k - 1] as number]?.region as RegionId)) leaves = ticksAlong(out.way.slice(0, k + 1), 0, false, true);
  }
  return { out: leaves, end: ticksAlong(out.way, 0, false, true) };
}

/** One state of the regions: `mask` marks the unsafe ones among CHANGEABLE, `sub` the threatened ones among the rest. */
export interface Assignment {
  readonly mask: number;
  readonly sub: number;
}

export const unsafeOf = (mask: number): RegionId[] => CHANGEABLE.filter((_, i) => mask & (1 << i));
export const safeOf = (mask: number): RegionId[] => CHANGEABLE.filter((_, i) => !(mask & (1 << i)));
export const threatenedOf = (a: Assignment): RegionId[] => safeOf(a.mask).filter((_, i) => a.sub & (1 << i));

/** For each mask, the walkable hexes that had a way home over safe land before. */
export const STARTS: readonly (readonly number[])[] = Array.from({ length: 1 << CHANGEABLE.length }, (_, mask) => {
  const before = buildNetwork(base.explored, regionsOf(unsafeOf(mask), []));
  return LAND.filter((h) => (before.cost[h] as number) >= 0);
});

/** Every state of the regions, in order: masks upwards, and within a mask the threatened sets upwards. */
export const ASSIGNMENTS: readonly Assignment[] = Array.from({ length: 1 << CHANGEABLE.length }, (_, mask) =>
  Array.from({ length: (1 << safeOf(mask).length) - 1 }, (_, k) => ({ mask, sub: k + 1 })),
).flat();

/** How many parts (and test files) the check is cut into. */
export const PART_COUNT = 8;

/** The states of the regions of part `p` (0 to PART_COUNT − 1): consecutive ones, about an equal share of the cases. */
export function partOf(p: number): Assignment[] {
  const total = ASSIGNMENTS.reduce((n, a) => n + (STARTS[a.mask] as readonly number[]).length, 0);
  const out: Assignment[] = [];
  let before = 0;
  for (const a of ASSIGNMENTS) {
    if (Math.floor((before * PART_COUNT) / total) === p) out.push(a);
    before += (STARTS[a.mask] as readonly number[]).length;
  }
  return out;
}

/** What a part found. */
export interface Tally {
  readonly cases: number;
  readonly home: number;
  readonly safe: number;
  /** The most ticks from the recall until out of every threatened region (the window is 600). */
  readonly worstOut: number;
  /** The most ticks from the recall until home. */
  readonly worstHome: number;
  /** The cases with no way out in time, as `unsafe|threatened|hex`. */
  readonly lost: readonly string[];
}

export const caseName = (unsafe: readonly RegionId[], threatened: readonly RegionId[], hex: number): string => `${unsafe.join(',')}|${threatened.join(',')}|${hex}`;

/**
 * The cases with no way out in time, by name, reported to the lead (decided 2026-12-08: nothing is
 * built for them; rules section 11, "How far the window reaches"): two corners of the far east, when two
 * of the three river regions are unsafe and the third turns threatened together with eastern_plain and
 * far_uplands, the hills in any state. The quickest way out there takes 712 to 751 ticks.
 */
export const NORTH_EAST = [19, 20, 21, 22, 23, 43, 44, 45, 46, 47];
export const SOUTH_EAST = [379, 380, 381, 382, 383];
export function namedLost(a: Assignment): string[] {
  const unsafe = unsafeOf(a.mask);
  const threatened = threatenedOf(a);
  const plain = (list: readonly RegionId[]): string => list.filter((r) => r !== 'northern_hills' && r !== 'southern_hills').sort().join(',');
  const corner = (u: string, t: string, hexes: readonly number[]): string[] => (plain(unsafe) === u && plain(threatened) === t ? hexes.map((h) => caseName(unsafe, threatened, h)) : []);
  return [...corner('river_bend,upper_river', 'eastern_plain,far_uplands,lower_river', NORTH_EAST), ...corner('lower_river,river_bend', 'eastern_plain,far_uplands,upper_river', SOUTH_EAST)];
}

/** Checks every case of the given states of the regions (with `expect`) and counts them. */
export function examine(assignments: readonly Assignment[]): Tally {
  let cases = 0;
  let home = 0;
  let safe = 0;
  let worstOut = 0;
  let worstHome = 0;
  const lost: string[] = [];
  for (const a of assignments) {
    const unsafe = unsafeOf(a.mask);
    const threatened = threatenedOf(a);
    const stillSafe = [...safeOf(a.mask).filter((r) => !threatened.includes(r)), 'home_valley', 'western_woods'];
    const s = withMembers(patchRt(base, { tick: START, regions: regionsOf(unsafe, threatened) }), { japheth: { recall: { from: [] } } });
    const w = working(s);
    const m = w.members.find((x) => x.id === 'japheth') as WorkingMember;
    for (const h of STARTS[a.mask] as readonly number[]) {
      cases++;
      m.where = { kind: 'place', hex: h };
      m.route = [];
      const out = escape(w, m);
      if (out === null) {
        // Standing in safe land a member always has a way of one hex: they stay. So this one stands in threatened land and cannot get out.
        expect(threatened).toContain(map.hexes[h]?.region);
        lost.push(caseName(unsafe, threatened, h));
        continue;
      }
      const times = walked(out, threatened);
      // Out in time, by the exact arithmetic of the walk, and never over unsafe land.
      if (times.out > WINDOW) expect(times.out, caseName(unsafe, threatened, h)).toBeLessThanOrEqual(WINDOW);
      if (out.way.some((k) => unsafe.includes(map.hexes[k]?.region as RegionId))) expect(out.way, caseName(unsafe, threatened, h)).toEqual('no unsafe land');
      worstOut = Math.max(worstOut, times.out);
      if (out.home) {
        home++;
        worstHome = Math.max(worstHome, times.end);
      } else {
        // Waiting in safe land: the way ends in a safe region.
        expect(stillSafe).toContain(map.hexes[out.way[out.way.length - 1] as number]?.region);
        safe++;
      }
    }
  }
  return { cases, home, safe, worstOut, worstHome, lost };
}

/**
 * The counts of each part, as found when the check was cut up (2026-12-08). Their sums are the whole
 * check's: 598,870 cases, 598,330 home in time, 405 in safe land in time, 135 lost; the worst time out of
 * threatened land 589 ticks of the window's 600, the worst walk home 751 (escape.test.ts).
 */
export const PINNED: readonly Omit<Tally, 'lost'>[] = [
  { cases: 74942, home: 74942, safe: 0, worstOut: 489, worstHome: 751 },
  { cases: 75090, home: 75090, safe: 0, worstOut: 523, worstHome: 751 },
  { cases: 74612, home: 74612, safe: 0, worstOut: 523, worstHome: 751 },
  { cases: 75000, home: 74460, safe: 405, worstOut: 589, worstHome: 751 },
  { cases: 74708, home: 74708, safe: 0, worstOut: 523, worstHome: 589 },
  { cases: 75028, home: 75028, safe: 0, worstOut: 523, worstHome: 589 },
  { cases: 74752, home: 74752, safe: 0, worstOut: 489, worstHome: 557 },
  { cases: 74738, home: 74738, safe: 0, worstOut: 457, worstHome: 557 },
];

/** The test of part `p` (one per file, escape-a to escape-h.test.ts): its counts as pinned, and its lost cases those named. */
export function describePart(p: number): void {
  describe(`the lead’s decision of 2026-12-08 (review of step 21, 1d i): a recall is the way out, everywhere on the map, part ${p + 1} of ${PART_COUNT}`, () => {
    it('brings every member who had a way home over safe land out of every threatened region before its window ends, home or to safe land, but for the cases named', () => {
      const part = partOf(p);
      const { lost, ...counts } = examine(part);
      expect(counts).toEqual(PINNED[p]);
      expect([...lost].sort()).toEqual(part.flatMap(namedLost).sort());
    });
  });
}
