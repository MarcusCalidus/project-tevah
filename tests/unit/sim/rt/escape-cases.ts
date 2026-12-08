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
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { ticksAlong } from '../../../../src/sim/rt/walk.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { acting, allExplored, at, fedGame, member, patchRt, withMembers } from './helpers.ts';

/*
 * Step 21, the lead's decision of 2026-12-08 after the review of step 21 (blocker 1, proof 1d i): the
 * exhaustive check that a recall is the way out, everywhere on the map. Every state of the seven regions
 * that can change (each `safe` or `unsafe`), every non-empty set of the safe ones turning `threatened`
 * at once with whole windows, every walkable hex that had a way home over safe land before: a member
 * recalled there in that tick is out of every threatened region before its window ends, on their way
 * home or to safe land, never over unsafe land. A member is recalled standing at the centre of every
 * piece of land they can stand on (the planner's own measure); the engine plays the slowest of these
 * cases, and a sample of the others, tick by tick (the second review of step 21). The 2059 states of
 * the regions are cut into PART_COUNT parts of about equal work, one test file each (escape-a to
 * escape-h.test.ts), so that every part takes a few seconds and they run side by side; each part checks
 * its own counts, and escape.test.ts checks that the parts add up to the whole.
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
  /** The most ticks from the recall until out of every threatened region (the window is 1200 since decision 192; 600 before). */
  readonly worstOut: number;
  /** The most ticks from the recall until home. */
  readonly worstHome: number;
  /** The cases with no way out in time, as `unsafe|threatened|hex`. */
  readonly lost: readonly string[];
  /** The cases whose way out takes SLOW_OUT ticks or more (the review's choice), as [mask, sub, hex]. */
  readonly slow: readonly SlowCase[];
}

/** A case by its state of the regions and its hex. */
export type SlowCase = readonly [mask: number, sub: number, hex: number];

/** The second review of step 21: every case whose way out takes this many ticks or more is played through the engine (escape-slow-*.test.ts). */
export const SLOW_OUT = 575;

export const caseName = (unsafe: readonly RegionId[], threatened: readonly RegionId[], hex: number): string => `${unsafe.join(',')}|${threatened.join(',')}|${hex}`;

/**
 * The cases with no way out in time, by name. With a window of 600 ticks (a season of 300) there were
 * 135, in two corners of the far east, when two of the three river regions are unsafe and the third
 * turns threatened together with eastern_plain and far_uplands, the hills in any state: their quickest
 * way home takes 712 to 751 ticks. Since decision 192 (a season of 600 ticks, a window of 1200) none is
 * left: every one of them, and the 405 who waited in safe land before, comes home in time. The two
 * corners stay named, as the slowest of the slow cases.
 */
export const NORTH_EAST = [19, 20, 21, 22, 23, 43, 44, 45, 46, 47];
export const SOUTH_EAST = [379, 380, 381, 382, 383];
export function namedLost(): string[] {
  return [];
}

/** Checks every case of the given states of the regions (with `expect`) and counts them. */
export function examine(assignments: readonly Assignment[]): Tally {
  let cases = 0;
  let home = 0;
  let safe = 0;
  let worstOut = 0;
  let worstHome = 0;
  const lost: string[] = [];
  const slow: SlowCase[] = [];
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
      if (times.out >= SLOW_OUT) slow.push([a.mask, a.sub, h]);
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
  return { cases, home, safe, worstOut, worstHome, lost, slow };
}

/**
 * The counts of each part, as found when the check was cut up (2026-12-08), and part 4 again with a
 * season of 600 ticks (decision 192; before: 74,460 home, 405 in safe land, 135 lost, the worst time out
 * 589). Their sums are the whole check's: 598,870 cases, all home in time; the worst time out of
 * threatened land 651 ticks of the window's 1200, the worst walk home 751 (escape.test.ts).
 */
export const PINNED: readonly Omit<Tally, 'lost' | 'slow'>[] = [
  { cases: 74942, home: 74942, safe: 0, worstOut: 489, worstHome: 751 },
  { cases: 75090, home: 75090, safe: 0, worstOut: 523, worstHome: 751 },
  { cases: 74612, home: 74612, safe: 0, worstOut: 523, worstHome: 751 },
  { cases: 75000, home: 75000, safe: 0, worstOut: 651, worstHome: 751 },
  { cases: 74708, home: 74708, safe: 0, worstOut: 523, worstHome: 589 },
  { cases: 75028, home: 75028, safe: 0, worstOut: 523, worstHome: 589 },
  { cases: 74752, home: 74752, safe: 0, worstOut: 489, worstHome: 557 },
  { cases: 74738, home: 74738, safe: 0, worstOut: 457, worstHome: 557 },
];

/**
 * The cases whose way out takes SLOW_OUT ticks or more, as found when they were first counted
 * (2026-12-08): 360, all in part 4, five hexes in each of 72 states of the regions. Since decision 192
 * the cases that were lost or waited in safe land come home too, with ways out of 575 ticks or more: the
 * two corners of the far east join them, ten hexes in each of the 36 northern states and five in each of
 * the 36 southern ones, 900 in all. Each part checks that it finds exactly its own of them;
 * escape-slow-a to escape-slow-d.test.ts play them all.
 */
const SLOW_GROUPS: readonly { readonly mask: number; readonly subs: readonly number[]; readonly hexes: readonly number[] }[] = (() => {
  const west = [...NORTH_EAST, 67, 68, 69, 70, 71];
  const east = [355, 356, 357, 358, 359, ...SOUTH_EAST];
  const sixteen = [4, 5, 6, 7, 12, 13, 14, 15, 20, 21, 22, 23, 28, 29, 30, 31];
  const eight = [2, 3, 6, 7, 10, 11, 14, 15];
  const four = [1, 3, 5, 7];
  return [
    { mask: 20, subs: sixteen, hexes: west },
    { mask: 21, subs: eight, hexes: west },
    { mask: 22, subs: eight, hexes: west },
    { mask: 23, subs: four, hexes: west },
    { mask: 24, subs: sixteen, hexes: east },
    { mask: 25, subs: eight, hexes: east },
    { mask: 26, subs: eight, hexes: east },
    { mask: 27, subs: four, hexes: east },
  ];
})();
export const SLOW_CASES: readonly SlowCase[] = SLOW_GROUPS.flatMap((g) => g.subs.flatMap((sub) => g.hexes.map((hex): SlowCase => [g.mask, sub, hex])));

/** The test of part `p` (one per file, escape-a to escape-h.test.ts): its counts as pinned, its lost cases those named, its slow cases those pinned. */
export function describePart(p: number): void {
  describe(`the lead’s decision of 2026-12-08 (review of step 21, 1d i): a recall is the way out, from the centre of every piece of land a member can stand on, part ${p + 1} of ${PART_COUNT}`, () => {
    it('brings a member recalled at the centre of any hex that had a way home over safe land out of every threatened region before its window ends, home or to safe land, but for the cases named', () => {
      const part = partOf(p);
      const { lost, slow, ...counts } = examine(part);
      expect(counts).toEqual(PINNED[p]);
      expect([...lost].sort()).toEqual(part.flatMap(namedLost).sort());
      const mine = SLOW_CASES.filter(([mask, sub]) => part.some((a) => a.mask === mask && a.sub === sub));
      expect(slow).toEqual(mine);
    });
  });
}

/** A case: the regions unsafe and threatened, and the hex the member stands at when recalled. */
export type Case = { readonly unsafe: readonly RegionId[]; readonly threatened: readonly RegionId[]; readonly hex: number };

/**
 * Plays a case through the engine, tick by tick from the recall to the window's end, and checks it
 * against the plan: lost only where the plan has no way out (failing at the window's last tick); home in
 * time, never later than the plan's count; or waiting in the safe land the plan leads to. Returns which.
 */
export function playThrough(c: Case): 'home' | 'safe' | 'lost' {
  const s0 = withMembers(patchRt(base, { tick: START, violence: 0, regions: regionsOf(c.unsafe, c.threatened) }), { japheth: { where: at(c.hex), doing: 'idle', why: null } });
  const w = working(withMembers(s0, { japheth: { recall: { from: [] } } }));
  const plan = escape(w, w.members.find((x) => x.id === 'japheth') as WorkingMember);
  let s: RtState = acting(s0, { type: 'recall', members: ['japheth'] });
  let failed: string | null = null;
  let homeAt = -1;
  while (s.tick < START + WINDOW) {
    const r = tick(s);
    if (!r.ok) {
      failed = `${r.failure.id}:${String(r.failure.params.member)}:${s.tick}`;
      break;
    }
    s = r.state;
    if (homeAt < 0 && member(s, 'japheth').where.kind === 'place' && hexOfMember(member(s, 'japheth')) === map.home) homeAt = s.tick;
  }
  const name = caseName(c.unsafe, c.threatened, c.hex);
  if (plan === null) {
    expect(failed, name).toBe(`member_in_danger:japheth:${START + WINDOW - 1}`);
    return 'lost';
  }
  expect(failed, name).toBeNull();
  // Out of every threatened region at the window's end.
  expect(c.threatened, name).not.toContain(map.hexes[hexOfMember(member(s, 'japheth'))]?.region);
  if (plan.home) {
    // Never later than the plan's count.
    const due = Math.ceil(plan.arrives / 1000);
    if (due <= START + WINDOW) expect(homeAt, name).toBeGreaterThan(0);
    if (homeAt > 0) expect(homeAt, name).toBeLessThanOrEqual(due);
    return 'home';
  }
  expect(member(s, 'japheth'), name).toMatchObject({ where: { kind: 'place', hex: plan.way[plan.way.length - 1] }, doing: 'idle', why: 'cut_off' });
  return 'safe';
}

/** How many files the slow cases are played in (escape-slow-a to escape-slow-d.test.ts). */
export const SLOW_PARTS = 4;

/** The test of a share of the slow cases (the second review of step 21): each played through the engine, the member out in time. */
export function describeSlow(q: number): void {
  const size = Math.ceil(SLOW_CASES.length / SLOW_PARTS);
  const share = SLOW_CASES.slice(q * size, (q + 1) * size);
  describe(`the second review of step 21: the slowest ways out (${SLOW_OUT} ticks or more), played through the engine, part ${q + 1} of ${SLOW_PARTS}`, () => {
    it(`brings the member out of every threatened region before its window ends in each of ${share.length} cases, as planned`, () => {
      const kinds = share.map(([mask, sub, hex]) => playThrough({ unsafe: unsafeOf(mask), threatened: threatenedOf({ mask, sub }), hex }));
      expect(kinds.filter((k) => k === 'lost')).toEqual([]);
    });
  });
}
