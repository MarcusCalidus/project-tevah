import { describe, expect, it } from 'vitest';
import { REGION_DEFS } from '../../../../src/sim/data/map.ts';
import { HURRY_PACE, PACE, SEASON_TICKS, WALK_MM_PER_TICK } from '../../../../src/sim/data/rt.ts';
import { HEX_COUNT, neighbours } from '../../../../src/sim/hex.ts';
import { REGIONS } from '../../../../src/sim/ids.ts';
import type { RegionId, RoleId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { inDangerFrom } from '../../../../src/sim/rt/danger.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import type { Point } from '../../../../src/sim/rt/geometry.ts';
import { lineAhead, lineHexAt, lineHexes, lineLength, nextCrossing } from '../../../../src/sim/rt/line.ts';
import { straightLand, straightTicks } from '../../../../src/sim/rt/loops.ts';
import { buildNetwork, entryCost } from '../../../../src/sim/rt/network.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtLoad, RtMember, RtState, RtWhere } from '../../../../src/sim/rt/types.ts';
import { targetOf } from '../../../../src/sim/rt/walk.ts';
import { hexOfMember, stretchLength } from '../../../../src/sim/rt/zones.ts';
import { allExplored, fedGame, member, patchRt, withMembers } from './helpers.ts';
import { cutOffBy, statusesOf } from './way-home.ts';

/*
 * The review of step 22b (points 1 and 2): late recalls. The exhaustive check (escape-cases.ts) recalls
 * a member in the alert's own tick, at a hex's centre, on a fully explored map. These sweeps recall a
 * member late in the window, with 1, 3, 6, 10, 20, 30, 60, 100, 300 and all 1200 of its ticks left, on
 * a straight line inside a work zone (point 1), and at a place or on a stretch of a way, with a load or
 * without, on land partly unexplored (point 2). One region is under threat (its window ends at tick
 * END), the others are safe or, in point 2, one of them unsafe. Each case is played through the engine
 * tick by tick, and three things are held:
 * - nobody who stood on `safe` land at the recall is lost;
 * - nobody steps from `safe` land into land under threat except on a way home (and then out in time:
 *   the case is not lost);
 * - whoever is lost had no `safe` land within reach at the recall, by the tests' own search
 *   (`reachTime`), apart from the planner: a lower bound of the time to any point of land outside the
 *   threatened region, at the hurrying pace, over every stretch between neighbouring hexes of explored
 *   land that is not water nor `unsafe`, and along the member's own line or stretch; every case also
 *   checks that the member is never out sooner than this bound.
 */

export const map = getMap();
/** The threatened region's window ends at the end of season 8: tick 5400. */
export const CHANGE_AT = 8;
export const END = (CHANGE_AT + 1) * SEASON_TICKS;
/** The ticks left of the window at the recall; 1200 is the whole window (the recall in the alert's tick). */
export const LEFTS: readonly number[] = [1, 3, 6, 10, 20, 30, 60, 100, 300, 1200];
/** The regions whose state can change. */
export const CHANGEABLE: readonly RegionId[] = REGIONS.filter((r) => !REGION_DEFS[r].protected);
const regionOf = (h: number): RegionId => map.hexes[h]?.region as RegionId;
/** The pace of a recalled member entering a hex, unloaded (a recall lays every load down): millimetres a tick, from the rules' values (data/rt.ts). */
const hurried = (h: number): number => Math.round(WALK_MM_PER_TICK * (PACE[map.hexes[h]?.terrain ?? 'water'] ?? 0) * HURRY_PACE);

/** One case: the household of `seed` with the share `share` of the land explored (all of it: null), the member Shem at `where`, `threatened` under threat, `unsafe` unsafe, recalled with `left` ticks of the window left. */
export interface LateCase {
  readonly seed: number;
  readonly share: number | null;
  readonly where: RtWhere;
  readonly role: RoleId | null;
  readonly zone: Point | null;
  readonly load: RtLoad | null;
  readonly field: number;
  readonly threatened: RegionId;
  readonly unsafe: RegionId | null;
  readonly left: number;
}

/** A case's name, for a failing check. */
export const nameOf = (c: LateCase): string => `seed ${c.seed}, explored ${c.share ?? 'all'}, ${JSON.stringify(c.where)}, load ${c.load?.cargo ?? 'none'}, threatened ${c.threatened}, unsafe ${c.unsafe ?? 'none'}, ${c.left} ticks left`;

/** What became of a case: out of the threatened land in time (home, on the way with nothing of it ahead, or waiting outside it), or lost. */
export type Outcome = 'out' | 'lost';

const bases = new Map<number, RtState>();
function baseOf(seed: number): RtState {
  let s = bases.get(seed);
  if (!s) {
    s = allExplored(fedGame(seed, 1e6));
    bases.set(seed, s);
  }
  return s;
}
const explorations = new Map<string, readonly number[]>();
function exploredFor(seed: number, share: number | null): readonly number[] {
  if (share === null) return baseOf(seed).explored;
  const key = `${seed}:${share}`;
  let e = explorations.get(key);
  if (!e) {
    e = exploredOf(seed, share);
    explorations.set(key, e);
  }
  return e;
}

/** The state of a case at the recall (before it). */
export function caseState(c: LateCase): RtState {
  const base = baseOf(c.seed);
  const regions = base.regions.map((r) =>
    r.id === c.threatened ? { ...r, status: 'threatened' as const, changeAt: CHANGE_AT, named: false } : r.id === c.unsafe ? { ...r, status: 'unsafe' as const, changeAt: 27, named: false } : { ...r, status: 'safe' as const, changeAt: -1, named: false },
  );
  const s = withMembers(patchRt(base, { tick: END - c.left, violence: 0, regions, explored: exploredFor(c.seed, c.share), alerts: [{ region: c.threatened, members: [] }] }), {
    shem: { where: c.where, route: [], role: c.role, zone: c.zone, load: c.load, job: { claim: null, walkTicks: 0, field: c.field }, doing: c.where.kind === 'place' ? 'idle' : 'walk_to_work', why: null },
  });
  return patchRt(s, { alerts: [{ region: c.threatened, members: inDangerFrom(s, c.threatened) }] });
}

/** Whether a hex can be walked by a recalled member in a state: land, explored (unless `anyLand`), not `unsafe`. */
function open(s: RtState, h: number, anyLand: boolean): boolean {
  const status = s.regions.find((r) => r.id === regionOf(h))?.status;
  return entryCost(h) !== null && (anyLand || s.explored[h] === 1) && status !== 'unsafe';
}

/**
 * The tests' own search: a lower bound of the time, in ticks from the recall, a recalled member at
 * `where` needs to stand on land outside `region`. Along their line, tick by tick at the pace of the hex
 * the point is in, to its first point outside the region in either direction (counted at the end of the
 * tick in which they cross into it); on a way, to the middle of their stretch where its other end lies
 * outside; and from each end of the line or the stretch, over every stretch between neighbouring hexes
 * that can be walked (each at the pace of the hex it enters), to the middle of a stretch into land
 * outside the region (where a member on the way is first counted there). Every part at the hurrying
 * pace, in fractions of a tick, with nothing lost between stretches or at a line's end, so no walk of the
 * engine is quicker. Not rounded: a member is out in time when this is at most the ticks left. Over the
 * land explored at the recall (members walk on explored land only), or with `anyLand` over all land, as
 * a walk may explore more on its way: that one bounds every walk of the engine, and each case checks it.
 */
export function reachTime(s: RtState, where: RtWhere, region: RegionId, anyLand = false): number {
  const outside = (h: number): boolean => regionOf(h) !== region;
  const time = new Array<number>(HEX_COUNT).fill(Infinity);
  let best = Infinity;
  const seed = (h: number, t: number): void => {
    if (open(s, h, anyLand) && t < (time[h] as number)) time[h] = t;
  };
  if (outside(hexOfMember({ where }))) return 0;
  if (where.kind === 'place') {
    seed(where.hex, 0);
  } else {
    const length = stretchLength(where.from, where.to);
    for (const [a, b, mm] of [
      [where.from, where.to, where.mm],
      [where.to, where.from, length - where.mm],
    ] as const) {
      if (where.kind === 'line') {
        // Tick by tick along the line, to the first point outside the region or to the end.
        let x = mm;
        let ticks = 0;
        let found = false;
        let lastPart = 0;
        while (x < length && !found) {
          const speed = hurried(lineHexAt(a, b, x));
          ticks++;
          const end = Math.min(length, x + speed);
          lastPart = (end - x) / speed;
          for (let y = x; y < end; ) {
            const cross = nextCrossing(a, b, y);
            if (cross > end || cross >= length) break;
            const h = lineHexAt(a, b, cross);
            if (!open(s, h, anyLand)) {
              ticks = Infinity;
              break;
            }
            if (outside(h)) {
              best = Math.min(best, ticks);
              found = true;
              break;
            }
            y = cross;
          }
          if (ticks === Infinity) break;
          x = end;
        }
        // Not out along the line: its end, within the last tick (what is left of it carries on).
        if (!found && ticks < Infinity) seed(b, ticks - 1 + lastPart);
      } else {
        const speed = hurried(b);
        if (outside(b) && open(s, b, anyLand)) best = Math.min(best, Math.max(0, length / 2 - mm) / speed);
        seed(b, (length - mm) / speed);
      }
    }
  }
  // Dijkstra over the centres (few hexes: a plain scan).
  const done = new Array<boolean>(HEX_COUNT).fill(false);
  for (;;) {
    let h = -1;
    for (let k = 0; k < HEX_COUNT; k++) if (!done[k] && (time[k] as number) < Infinity && (h < 0 || (time[k] as number) < (time[h] as number))) h = k;
    if (h < 0) break;
    done[h] = true;
    for (const n of neighbours(h)) {
      if (!open(s, n, anyLand)) continue;
      const len = stretchLength(h, n);
      const speed = hurried(n);
      if (outside(n)) best = Math.min(best, (time[h] as number) + len / 2 / speed);
      else if ((time[h] as number) + len / speed < (time[n] as number)) time[n] = (time[h] as number) + len / speed;
    }
  }
  return best;
}

/**
 * The planner counts every walk a little long, so that the walk itself is never later than its count
 * (escape.ts: each stretch rounded up to a thousandth of a tick, and one millimetre's time more for what
 * a tick's carry loses); so a member whose way out would end within this much of the window's end may
 * be lost though the tests' bound reaches outside in time.
 */
export const PLANNER_MARGIN = 0.02;

/** The hexes a member's walk still leads through: their own, the line or stretch ahead, the route. */
function ahead(m: RtMember): number[] {
  if (m.where.kind === 'place') return [m.where.hex, ...m.route];
  if (m.where.kind === 'line') return [...lineAhead(m.where.from, m.where.to, m.where.mm), ...m.route];
  return [hexOfMember(m), m.where.to, ...m.route];
}

/** What a case showed: its outcome, whether the member stood on safe land at the recall, and whether they stepped from safe land into the threatened region (always on a way home). */
export interface Played {
  readonly outcome: Outcome;
  readonly fromSafe: boolean;
  readonly steppedIn: boolean;
}

/**
 * Plays a case through the engine from the recall to the window's end, holding the three things. It
 * stops early, with the same outcome, once the member is home, or stands outside the threatened region
 * with nothing of it ahead, or has stood still outside it for a tick: nothing changes before the window
 * ends (no region changes at a season's end with violence 0).
 */
export function playLate(c: LateCase): Played {
  const name = nameOf(c);
  const before = caseState(c);
  const region = c.threatened;
  const fromSafe = regionOf(hexOfMember(member(before, 'shem'))) !== region;
  const recalled = act(before, { type: 'recall', members: ['shem'] });
  if (!recalled.ok) throw new Error(`${name}: recall refused, ${recalled.reason}`);
  let s = recalled.state;
  // A load is never lost: the recall laid it down (logs, raw tar) or back at its field (the crop).
  if (member(s, 'shem').load !== null) expect(member(s, 'shem').load, name).toBeNull();
  let steppedIn = false;
  // The tests' bound is a lower bound: a member who stood in the threatened region is never out of it
  // sooner than over all land (a walk explores on its way).
  const reach = fromSafe ? 0 : reachTime(before, c.where, region);
  const reachAny = fromSafe ? 0 : reachTime(before, c.where, region, true);
  while (s.tick < END) {
    const was = member(s, 'shem');
    const r = tick(s);
    if (!r.ok) {
      expect(r.failure, name).toMatchObject({ id: 'member_in_danger', params: { member: 'shem', region } });
      expect(s.tick, name).toBe(END - 1);
      // Lost: they stood in the threatened region, and no land outside it was within reach.
      expect(fromSafe, name).toBe(false);
      if (reach <= c.left - PLANNER_MARGIN) expect(reach, name).toBeGreaterThan(c.left - PLANNER_MARGIN);
      return { outcome: 'lost', fromSafe, steppedIn };
    }
    const now = member(r.state, 'shem');
    const wasIn = regionOf(hexOfMember(was)) === region;
    const isIn = regionOf(hexOfMember(now)) === region;
    // From safe land into land under threat only on a way home.
    if (!wasIn && isIn) {
      steppedIn = true;
      if (targetOf(now as WorkingMember) !== map.home) expect(targetOf(now as WorkingMember), name).toBe(map.home);
    }
    if (wasIn && !isIn && r.state.tick - before.tick < reachAny - 1e-9) expect(r.state.tick - before.tick, `${name}: out sooner than the bound`).toBeGreaterThanOrEqual(reachAny);
    s = r.state;
    if (isIn) continue;
    if ((now.where.kind === 'place' && now.where.hex === map.home) || !ahead(now).some((h) => regionOf(h) === region) || JSON.stringify(now.where) === JSON.stringify(was.where)) return { outcome: 'out', fromSafe, steppedIn };
  }
  expect(regionOf(hexOfMember(member(s, 'shem'))), name).not.toBe(region);
  return { outcome: 'out', fromSafe, steppedIn };
}

/** A tally of what cases showed. */
export interface Tally {
  readonly cases: number;
  readonly lost: number;
  readonly fromSafe: number;
  readonly steppedIn: number;
}
export const tallyOf = (played: readonly Played[]): Tally => ({
  cases: played.length,
  lost: played.filter((p) => p.outcome === 'lost').length,
  fromSafe: played.filter((p) => p.fromSafe).length,
  steppedIn: played.filter((p) => p.steppedIn).length,
});

/*
 * Point 1: the lines.
 */

/** A zone's point for two pieces of land: the middle between their centres. */
const middle = (a: number, b: number): Point => ({ x: Math.round((centreOf(a).x + centreOf(b).x) / 2), y: Math.round((centreOf(a).y + centreOf(b).y) / 2) });

/** The role whose zone takes in a kind of land. */
const ROLE_OF: Readonly<Record<'forest' | 'tarpit' | 'field', RoleId>> = { forest: 'feller', tarpit: 'tar_gatherer', field: 'farmer' };

/** A line a member could walk inside a zone: its ends (in the direction walked), the role and the zone's point. */
export interface ZoneLine {
  readonly from: number;
  readonly to: number;
  readonly role: RoleId;
  readonly zone: Point;
}

/**
 * Every line the engine lets a member walk (`straightTicks`, on the whole map explored and every region
 * safe) between two pieces of land of one zone (wood, tar pit, fields), the zone's point between them,
 * whose hexes lie in more than one region: in both directions.
 */
export const BORDER_LINES: readonly ZoneLine[] = (() => {
  const s = baseOf(7);
  const open = patchRt(s, { regions: s.regions.map((r) => ({ ...r, status: 'safe' as const, changeAt: -1, named: false })) });
  const out: ZoneLine[] = [];
  const kinds: ['forest' | 'tarpit' | 'field', readonly number[]][] = [
    ['forest', map.forests],
    ['tarpit', map.tarpits],
    ['field', map.fields],
  ];
  for (const [kind, land] of kinds) {
    for (const a of land) {
      for (const b of land) {
        if (a === b || new Set(lineHexes(a, b).map(regionOf)).size < 2) continue;
        const zone = middle(a, b);
        const w = working(withMembers(open, { shem: { where: { kind: 'place', hex: a }, route: [], role: ROLE_OF[kind], zone } }));
        const m = w.members.find((x) => x.id === 'shem') as WorkingMember;
        if (straightTicks(w, m, a, b, straightLand(w, m)) !== null) out.push({ from: a, to: b, role: ROLE_OF[kind], zone });
      }
    }
  }
  return out;
})();

/**
 * The points of a line the sweep recalls a member at: every LINE_STEP_MM millimetres (from 1 mm walked
 * from the lower hex, from half a step walked from the higher, so that the two directions together
 * stand every half step), and on both sides of every crossing into another region.
 */
export const LINE_STEP_MM = 20000;
export function linePoints(a: number, b: number): number[] {
  const length = lineLength(a, b);
  const out = new Set<number>();
  for (let mm = a < b ? 1 : LINE_STEP_MM / 2; mm < length; mm += LINE_STEP_MM) out.add(mm);
  for (let x = 0; ; ) {
    const cross = nextCrossing(a, b, x);
    if (cross >= length) break;
    if (regionOf(lineHexAt(a, b, cross)) !== regionOf(lineHexAt(a, b, x))) {
      out.add(cross - 1);
      out.add(cross);
    }
    x = cross;
  }
  return [...out].filter((mm) => mm > 0 && mm < length).sort((x, y) => x - y);
}

/** The cases of point 1 for the lines `lines`, on `seed`: each point, each changeable region the line touches under threat, each `left`. */
export function lineCases(lines: readonly ZoneLine[], seed: number): LateCase[] {
  const out: LateCase[] = [];
  for (const l of lines) {
    const regions = [...new Set(lineHexes(l.from, l.to).map(regionOf))].filter((r) => CHANGEABLE.includes(r)).sort();
    for (const mm of linePoints(l.from, l.to)) {
      for (const threatened of regions) {
        for (const left of LEFTS) out.push({ seed, share: null, where: { kind: 'line', from: l.from, to: l.to, mm }, role: l.role, zone: l.zone, load: null, field: -1, threatened, unsafe: null, left });
      }
    }
  }
  return out;
}

/*
 * Point 2: places and stretches of ways, land partly unexplored.
 */

/** A seeded share of the land explored (a fixed hash, no draw of the game's), with everything within 60 m of home, and only what the network from home reaches. */
export function exploredOf(seed: number, share: number): number[] {
  const home = centreOf(map.home);
  const hash = (h: number): number => {
    let x = Math.imul(h + 1, 0x9e3779b1) ^ Math.imul(seed + 7, 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
    return ((x ^ (x >>> 13)) >>> 0) / 0x100000000;
  };
  return Array.from({ length: HEX_COUNT }, (_, h) => (Math.hypot(centreOf(h).x - home.x, centreOf(h).y - home.y) <= 60000 || hash(h) < share ? 1 : 0));
}

/**
 * The cases of point 2 on `seed` with `explored`, with `threatened` under threat and `unsafe` unsafe:
 * every place of land the network from home reaches (with every region safe, and with `unsafe` unsafe)
 * that lies in the threatened region or next to it, and the stretch of the way home from each that has
 * an end in the threatened region, in both directions, at its middle and just past it;
 * on the stretches the member carries nothing, logs, raw tar or the crop in turn. Each with every
 * `left`.
 */
export function wayCases(seed: number, share: number, threatened: RegionId, unsafe: RegionId | null): LateCase[] {
  const base = baseOf(seed);
  const explored = exploredFor(seed, share);
  const safe = base.regions.map((r) => ({ ...r, status: 'safe' as const }));
  const net = buildNetwork(explored, safe);
  const before = buildNetwork(explored, safe.map((r) => (r.id === unsafe ? { ...r, status: 'unsafe' as const } : r)));
  const near = (h: number): boolean => regionOf(h) === threatened || neighbours(h).some((n) => regionOf(n) === threatened);
  const places = Array.from({ length: HEX_COUNT }, (_, h) => h).filter((h) => h !== map.home && (net.cost[h] as number) >= 0 && (before.cost[h] as number) >= 0 && near(h));
  const loads: (RtLoad | null)[] = [null, { cargo: 'logs', amount: 30 }, { cargo: 'raw_tar', amount: 30 }, { cargo: 'food', amount: 20 }];
  const field = map.fields[0] as number;
  const out: LateCase[] = [];
  let k = 0;
  for (const h of places) {
    const wheres: RtWhere[] = [{ kind: 'place', hex: h }];
    const parent = net.prev[h] as number;
    if (parent >= 0 && (before.cost[parent] as number) >= 0 && (regionOf(h) === threatened || regionOf(parent) === threatened)) {
      const length = stretchLength(h, parent);
      for (const [a, b] of [
        [h, parent],
        [parent, h],
      ] as const) {
        for (const mm of [Math.floor(length / 2), Math.floor(length / 2) + 1]) wheres.push({ kind: 'way', from: a, to: b, mm });
      }
    }
    for (const where of wheres) {
      const load = where.kind === 'way' ? (loads[k++ % loads.length] as RtLoad | null) : null;
      for (const left of LEFTS) out.push({ seed, share, where, role: null, zone: null, load, field: load?.cargo === 'food' ? field : -1, threatened, unsafe, left });
    }
  }
  return out;
}

/**
 * For point 2's second household: the first changeable region next to `threatened` (in the order of the
 * regions) that can be `unsafe` while `threatened` comes under threat, by decision 194 as the tests tell
 * it (way-home.ts: no land that has a way home with it unsafe loses it), so that ways go round it; null
 * where none can.
 */
export function unsafeBeside(threatened: RegionId): RegionId | null {
  for (const u of CHANGEABLE) {
    if (u === threatened || !map.regionNeighbours[threatened].includes(u)) continue;
    const before = statusesOf(REGIONS.map((id) => ({ id, status: id === u ? 'unsafe' : 'safe' })));
    const after = statusesOf(REGIONS.map((id) => ({ id, status: id === u ? 'unsafe' : id === threatened ? 'threatened' : 'safe' })));
    if (cutOffBy(before, after).length === 0) return u;
  }
  return null;
}

/*
 * The test files: point 1 in LINE_PARTS files (late-lines-a to late-lines-d.test.ts), the lines dealt out
 * in turn, each part on a seed of its own; point 2 in three (late-ways-a to late-ways-c.test.ts). Each
 * checks every case and its own counts, pinned when the cures of the review of step 22b were built
 * (2026-12-08); late-recall.test.ts checks that the parts add up to the whole.
 */

export const LINE_PARTS = 4;
/** The seed of each part of point 1. The map is the same for every seed; with the regions set by the sweep and violence 0 the seed decides no draw on these walks, so each part takes another. */
export const LINE_SEEDS: readonly number[] = [7, 1, 12, 2968];
export const linePart = (p: number): ZoneLine[] => BORDER_LINES.filter((_, k) => k % LINE_PARTS === p);

/** The households of point 2: a seed, the share of the land explored, the threatened regions, and whether a region beside it is unsafe. */
export const WAY_PARTS: readonly { readonly seed: number; readonly share: number; readonly regions: readonly RegionId[]; readonly unsafe: boolean }[] = [
  { seed: 1, share: 0.75, regions: CHANGEABLE.slice(0, 4), unsafe: false },
  { seed: 1, share: 0.75, regions: CHANGEABLE.slice(4), unsafe: false },
  { seed: 2, share: 0.6, regions: CHANGEABLE, unsafe: true },
];
export const wayPart = (p: number): LateCase[] => {
  const part = WAY_PARTS[p];
  if (!part) return [];
  return part.regions.flatMap((r) => wayCases(part.seed, part.share, r, part.unsafe ? unsafeBeside(r) : null));
};

/** The test of a part: every case played, none breaking the three things, and the counts as pinned. */
export function describeLate(title: string, cases: () => readonly LateCase[], pinned: Tally): void {
  describe(`the review of step 22b: late recalls, ${title}`, () => {
    it(`with ${LEFTS.join(', ')} ticks of the window left: nobody lost who stood on safe land, nobody into the threatened land but on a way home, and the lost had no land outside it within reach`, () => {
      expect(tallyOf(cases().map(playLate))).toEqual(pinned);
      // About 20 seconds a part on its own; the suite runs it beside the others.
    }, 300_000);
  });
}
