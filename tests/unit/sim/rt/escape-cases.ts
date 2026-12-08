import { describe, expect, it } from 'vitest';
import { REGION_DEFS } from '../../../../src/sim/data/map.ts';
import { SEASON_TICKS, THREAT_WINDOW_SEASONS } from '../../../../src/sim/data/rt.ts';
import { REGIONS } from '../../../../src/sim/ids.ts';
import type { RegionId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { stateAt } from '../../../../src/sim/rt/clock.ts';
import { escape, windowEnd } from '../../../../src/sim/rt/escape.ts';
import type { Escape } from '../../../../src/sim/rt/escape.ts';
import { buildNetwork } from '../../../../src/sim/rt/network.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { ticksAlong } from '../../../../src/sim/rt/walk.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { acting, allExplored, at, fedGame, member, patchRt, withMembers } from './helpers.ts';
import { cutOffBy, statusesOf } from './way-home.ts';

/*
 * Step 21, the lead's decision of 2026-12-08 after the review of step 21 (blocker 1, proof 1d i): the
 * exhaustive check that a recall is the way out, everywhere on the map. Every state of the seven regions
 * that can change (each `safe` or `unsafe`), every non-empty set of the safe ones turning `threatened`
 * at once with whole windows that the rule of decision 194 lets come under threat (no land is ever cut
 * off: `admitted`), every walkable hex that had a way home over safe land before: a member recalled
 * there in that tick is out of every threatened region before its window ends, on their way home or to
 * safe land, never over unsafe land. Since decision 194 no case is lost. A member is recalled standing at
 * the centre of every piece of land they can stand on (the planner's own measure); the engine plays the
 * slowest of these cases, and a sample of the others, tick by tick (the second review of step 21). The
 * states of the regions are cut into PART_COUNT parts of about equal work, one test file each (escape-a
 * to escape-h.test.ts), so that every part takes a few seconds and they run side by side; each part
 * checks its own counts, and escape.test.ts checks that the parts add up to the whole.
 *
 * The counts follow the window's length (WINDOW): they are pinned for a window of 600 ticks (a season of
 * 300) and of 1200 ticks (a season of 600, decision 192), both measured on 2026-12-08 with the same
 * walking, the second with the threatened regions' window set four seasons of 300 ticks long.
 */

export const map = getMap();
/** The seven regions whose state can change (the other two are protected). */
export const CHANGEABLE = REGIONS.filter((r) => !REGION_DEFS[r].protected);
/** The recall comes at the start of season 7, at the alert of the end of season 6: the window ends at the end of season 8. */
export const START = 7 * SEASON_TICKS;
export const CHANGE_AT = 6 + THREAT_WINDOW_SEASONS;
/** The window in ticks: 600 with a season of 300 ticks, 1200 with one of 600 (decision 192). */
export const WINDOW = windowEnd({ changeAt: CHANGE_AT }) - START;
/** The window that ends at the end of season `changeAt`, in ticks from the recall. */
export const windowOf = (changeAt: number): number => windowEnd({ changeAt }) - START;
export const LAND = map.hexes.map((_, k) => k).filter((k) => map.hexes[k]?.terrain !== 'water');
export const base = allExplored(fedGame(7, 1e6));

/** The state of the regions: `unsafe` ones until season 27, `threatened` ones with whole windows from season 6 (by default). */
export function regionsOf(unsafe: readonly RegionId[], threatened: readonly RegionId[], changeAt = CHANGE_AT) {
  return base.regions.map((r) => (unsafe.includes(r.id) ? { ...r, status: 'unsafe' as const, changeAt: 27 } : threatened.includes(r.id) ? { ...r, status: 'threatened' as const, changeAt } : r));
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
export const EVERY_ASSIGNMENT: readonly Assignment[] = Array.from({ length: 1 << CHANGEABLE.length }, (_, mask) =>
  Array.from({ length: (1 << safeOf(mask).length) - 1 }, (_, k) => ({ mask, sub: k + 1 })),
).flat();

/**
 * Decision 194 (no land is ever cut off): whether the rule lets the regions of `sub` come under threat
 * together, with those of `mask` unsafe and the others safe: no land that has a way home before has
 * none after (told in the tests' own way, way-home.ts). Judged one after another, each with those
 * before it applied, they come under threat exactly when this holds of them all together: a threat only
 * ever takes ways away, so a set that cuts nothing off has no member that does.
 */
export function admitted(a: Assignment): boolean {
  const before = statusesOf(regionsOf(unsafeOf(a.mask), []));
  const after = statusesOf(regionsOf(unsafeOf(a.mask), threatenedOf(a)));
  return cutOffBy(before, after).length === 0;
}

/** Every state of the regions that the rule lets come about at an alert's tick: the cases of the check. */
export const ASSIGNMENTS: readonly Assignment[] = EVERY_ASSIGNMENT.filter(admitted);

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
  /** The most ticks from the recall until out of every threatened region (of the window, WINDOW). */
  readonly worstOut: number;
  /** The most ticks from the recall until home. */
  readonly worstHome: number;
  /** The cases with no way out in time, as `unsafe|threatened|hex`: since decision 194, none. */
  readonly lost: readonly string[];
  /** The cases whose way out takes SLOW_OUT ticks or more (the review's choice), as [mask, sub, hex]. */
  readonly slow: readonly SlowCase[];
}

/** A case by its state of the regions and its hex. */
export type SlowCase = readonly [mask: number, sub: number, hex: number];

/**
 * The second review of step 21: the slowest ways out are played through the engine (escape-slow-*.test.ts).
 * It chose those of 575 ticks or more, 25 short of the window; since decision 194 the slowest takes 334,
 * so it is every case from 330 ticks on, at any length of the window.
 */
export const SLOW_OUT = 330;

export const caseName = (unsafe: readonly RegionId[], threatened: readonly RegionId[], hex: number): string => `${unsafe.join(',')}|${threatened.join(',')}|${hex}`;

/**
 * The 135 cases that were lost before decision 194 (step 21, `docs/progress.md` U49): two corners of the
 * far east, when two of the three river regions are unsafe and the third turns threatened together with
 * eastern_plain and far_uplands, the hills in any state. The quickest way out there took 712 to 751
 * ticks. The rule lets none of these 18 states of the regions come about (escape.test.ts).
 */
export const NORTH_EAST = [19, 20, 21, 22, 23, 43, 44, 45, 46, 47];
export const SOUTH_EAST = [379, 380, 381, 382, 383];
export function formerlyLost(a: Assignment): string[] {
  const unsafe = unsafeOf(a.mask);
  const threatened = threatenedOf(a);
  const plain = (list: readonly RegionId[]): string => list.filter((r) => r !== 'northern_hills' && r !== 'southern_hills').sort().join(',');
  const corner = (u: string, t: string, hexes: readonly number[]): string[] => (plain(unsafe) === u && plain(threatened) === t ? hexes.map((h) => caseName(unsafe, threatened, h)) : []);
  return [...corner('river_bend,upper_river', 'eastern_plain,far_uplands,lower_river', NORTH_EAST), ...corner('lower_river,river_bend', 'eastern_plain,far_uplands,upper_river', SOUTH_EAST)];
}

/** Checks every case of the given states of the regions (with `expect`) and counts them, with the threatened regions' window ending at the end of season `changeAt`. */
export function examine(assignments: readonly Assignment[], changeAt = CHANGE_AT): Tally {
  const window = windowOf(changeAt);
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
    const s = withMembers(patchRt(base, { tick: START, regions: regionsOf(unsafe, threatened, changeAt) }), { japheth: { recall: { from: [] } } });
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
      if (times.out > window) expect(times.out, caseName(unsafe, threatened, h)).toBeLessThanOrEqual(window);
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
 * The counts of each part, as found when the rule of decision 194 was built (2026-12-08). Their sums are
 * the whole check's: 385,066 cases, every one home in time, none in safe land, none lost; the worst time
 * out of threatened land 334 ticks, the worst walk home 751 (escape.test.ts). Measured with a window of
 * 600 ticks and of 1200 ticks, the same: every way out is out of threatened land within 334 ticks, so the
 * window's length chooses nothing. Before decision 194 the check had 598,870 cases (every state of the
 * regions), 598,330 home, 405 in safe land and 135 lost (`formerlyLost`), the worst out 589 ticks.
 * Measured again with a season of 600 ticks (decision 192) and the walk's arithmetic of decision 193
 * (`ticksAlong` carries what is left of a tick into the next stretch), at the window of 1200 ticks: the
 * same counts, the same worst times, the same slow cases.
 */
const PINNED_COUNTS: readonly Omit<Tally, 'lost' | 'slow'>[] = [
  { cases: 48405, home: 48405, safe: 0, worstOut: 334, worstHome: 751 },
  { cases: 47910, home: 47910, safe: 0, worstOut: 334, worstHome: 751 },
  { cases: 48180, home: 48180, safe: 0, worstOut: 334, worstHome: 751 },
  { cases: 48201, home: 48201, safe: 0, worstOut: 334, worstHome: 751 },
  { cases: 48234, home: 48234, safe: 0, worstOut: 334, worstHome: 589 },
  { cases: 48030, home: 48030, safe: 0, worstOut: 334, worstHome: 557 },
  { cases: 48264, home: 48264, safe: 0, worstOut: 334, worstHome: 557 },
  { cases: 47842, home: 47842, safe: 0, worstOut: 334, worstHome: 529 },
];
export const PINNED_BY_WINDOW: Readonly<Record<number, readonly Omit<Tally, 'lost' | 'slow'>[]>> = { 600: PINNED_COUNTS, 1200: PINNED_COUNTS };
export const PINNED: readonly Omit<Tally, 'lost' | 'slow'>[] = PINNED_BY_WINDOW[WINDOW] ?? [];

/**
 * The cases whose way out takes SLOW_OUT ticks or more, as found when the rule of decision 194 was built
 * (2026-12-08), the same with a window of 600 and of 1200 ticks: 489, all at hex 2 (the north-west corner
 * of northern_hills, under threat), each 334 ticks, in 489 states of the regions (64 sets of unsafe ones). For each mask of
 * the unsafe regions, the sets of threatened ones (`sub`). Each part checks that it finds exactly its own
 * of them; escape-slow-a to escape-slow-d.test.ts play them all.
 */
const SLOW_GROUPS: readonly { readonly masks: readonly number[]; readonly subs: readonly number[] }[] = [
  { masks: [0], subs: [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 33, 35, 37, 39, 41, 43, 45, 47, 49, 51, 53, 55, 65, 67, 69, 71, 73, 75, 77, 79, 81, 83, 89, 91, 97, 99, 101, 103, 105, 107, 109, 111, 113, 115] },
  { masks: [2], subs: [1, 3, 5, 7, 9, 11, 13, 17, 19, 21, 23, 25, 27, 33, 35, 37, 39, 41, 45, 49, 51, 53, 55, 57] },
  { masks: [4], subs: [1, 3, 5, 7, 9, 11, 17, 19, 21, 23, 25, 27, 33, 35, 37, 39, 49, 51, 53, 55] },
  { masks: [6], subs: [1, 3, 5, 9, 11, 13, 17, 19, 25, 27] },
  { masks: [8], subs: [1, 3, 5, 7, 9, 11, 17, 19, 21, 23, 33, 35, 37, 39, 41, 43, 49, 51, 53, 55] },
  { masks: [10], subs: [1, 3, 5, 9, 11, 17, 19, 21, 25, 27] },
  { masks: [12, 80], subs: [1, 3, 9, 11, 17, 19, 25, 27] },
  { masks: [14, 82], subs: [1, 5, 9, 13] },
  { masks: [16], subs: [1, 3, 5, 7, 9, 11, 17, 19, 21, 23, 33, 35, 41, 43, 49, 51] },
  { masks: [18], subs: [1, 3, 5, 9, 11, 17, 21, 25] },
  { masks: [20, 42, 44, 50, 52, 70, 76, 88], subs: [1, 3, 9, 11] },
  { masks: [22, 46, 54, 78, 90], subs: [1, 5] },
  { masks: [24], subs: [1, 3, 17, 19] },
  { masks: [26], subs: [1, 9] },
  { masks: [28, 56, 84, 98, 100, 104, 112], subs: [1, 3, 5, 7, 9, 11, 13, 15] },
  { masks: [30, 58, 60, 86, 92, 102, 106, 108, 114, 116, 120], subs: [1, 3, 5, 7] },
  { masks: [32], subs: [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 33, 35, 37, 39, 41, 43, 45, 47, 49, 51, 53, 55] },
  { masks: [34, 36, 72], subs: [1, 3, 5, 7, 9, 11, 17, 19, 21, 23, 25, 27] },
  { masks: [38, 74], subs: [1, 3, 5, 9, 11, 13] },
  { masks: [40, 48, 68], subs: [1, 3, 5, 7, 17, 19, 21, 23] },
  { masks: [62, 94, 110, 118, 122, 124], subs: [1, 3] },
  { masks: [64], subs: [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 25, 27, 33, 35, 37, 39, 41, 43, 45, 47, 49, 51, 57, 59] },
  { masks: [66], subs: [1, 3, 5, 7, 9, 13, 17, 19, 21, 23, 25, 29] },
  { masks: [96], subs: [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31] },
  { masks: [126], subs: [1] },
];
export const SLOW_CASES: readonly SlowCase[] = SLOW_GROUPS.flatMap((g) => g.masks.flatMap((mask) => g.subs.map((sub) => [mask, sub, 2] as const)))
  .sort((a, b) => a[0] - b[0] || a[1] - b[1])
  .map((c): SlowCase => [c[0], c[1], c[2]]);

/** The test of part `p` (one per file, escape-a to escape-h.test.ts): its counts as pinned, no case lost, its slow cases those pinned. */
export function describePart(p: number): void {
  describe(`the lead’s decision of 2026-12-08 (review of step 21, 1d i) and decision 194: a recall is the way out, from the centre of every piece of land a member can stand on, part ${p + 1} of ${PART_COUNT}`, () => {
    it('brings a member recalled at the centre of any hex that had a way home over safe land out of every threatened region before its window ends, home or to safe land, in every case', () => {
      const part = partOf(p);
      const { lost, slow, ...counts } = examine(part);
      expect(counts).toEqual(PINNED[p]);
      expect(lost).toEqual([]);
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
    const due = stateAt(plan.arrives);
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
