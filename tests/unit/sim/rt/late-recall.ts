import { describe, expect, it } from 'vitest';
import { REGION_DEFS } from '../../../../src/sim/data/map.ts';
import { HURRY_PACE, PACE, SEASON_TICKS, WALK_MM_PER_TICK } from '../../../../src/sim/data/rt.ts';
import { HEX_COUNT, neighbours } from '../../../../src/sim/hex.ts';
import { REGIONS } from '../../../../src/sim/ids.ts';
import type { RegionId, RoleId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { escape } from '../../../../src/sim/rt/escape.ts';
import { inDangerFrom } from '../../../../src/sim/rt/danger.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import type { Point } from '../../../../src/sim/rt/geometry.ts';
import { lineAhead, lineHexAt, lineHexes, lineLength, nextCrossing, offLength } from '../../../../src/sim/rt/line.ts';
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
 * - whoever is lost had no land outside the threat within reach at the recall, by the tests' own search
 *   (`reachTime`) over all land, explored or not (decision 206: a recalled member with no explored way
 *   home walks over land nobody has explored), apart from the planner and on the engine's own
 *   arithmetic; and whoever had such land
 *   within reach in the ticks left is not lost (the second review of step 22b, point 1: until then the
 *   planner was a few thousandths of a tick stricter than the safety check, and the sweeps allowed it a
 *   margin of 0.02 ticks);
 * - wherever the planner finds a way out at the recall, playing it loses nobody; and nobody is out of the
 *   threatened land sooner than the search over all land allows.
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

/** A point of a walk on the engine's arithmetic: `ticks` whole ticks walked since the recall, `left` millimetres of the last of them not yet used, at `speed` millimetres a tick. */
interface Mark {
  readonly ticks: number;
  readonly left: number;
  readonly speed: number;
}
/** Whether a mark is earlier than another: fewer ticks less what is left of the last, compared in whole numbers. */
const earlier = (a: Mark, b: Mark): boolean => (a.ticks * a.speed - a.left) * b.speed < (b.ticks * b.speed - b.left) * a.speed;
/** The mark after `mm` more millimetres at `speed` (the carry of the tick in progress scaled and rounded down, as `walkWays` does), and the tick in which `first` of them is reached. */
function onward(m: Mark, speed: number, mm: number, first: number): { readonly mark: Mark; readonly reached: number } {
  const left = Math.floor((m.left * speed) / m.speed);
  const reached = left >= first ? m.ticks : m.ticks + Math.ceil((first - left) / speed);
  if (left >= mm) return { mark: { ticks: m.ticks, left: left - mm, speed }, reached };
  const more = Math.ceil((mm - left) / speed);
  return { mark: { ticks: m.ticks + more, left: more * speed - (mm - left), speed }, reached };
}

/**
 * The tests' own search, written apart from the planner: the fewest whole ticks after the recall in
 * which a recalled member at `where` can stand on land that is under no threat, leaving every
 * `threatened` region's land before its window ends (counted in the next piece of land by the tick at
 * whose end the window ends), never on `unsafe` land; Infinity where they cannot. With the engine's own
 * arithmetic (rules section 3 as walk.ts walks it): along a line tick by tick at the pace of the hex the
 * point is in at the tick's start, to its first point in land under no threat or to an end, or (step
 * 22e) straight to the middle of the land under the point, where they stand or from the first point of
 * any land the line enters, stopping there for the rest of that tick; on a way on along the stretch or back; from a
 * place, an end or that middle on over every stretch between neighbouring hexes
 * that can be walked, at the pace of the hex entered, what is left of a tick carried on and rounded
 * down; a member counted in a stretch's far hex once past its middle. Over the land explored at the
 * recall, or with `anyLand` over all land. A member stands outside in time exactly when this is at most
 * the ticks left.
 */
export function reachTime(s: RtState, where: RtWhere, anyLand = false): number {
  const status = (h: number) => s.regions.find((r) => r.id === regionOf(h))?.status;
  const due = (h: number): number => {
    const r = s.regions.find((x) => x.id === regionOf(h));
    return r?.status === 'threatened' ? (r.changeAt + 1) * SEASON_TICKS - s.tick : Infinity;
  };
  const outside = (h: number): boolean => status(h) !== 'threatened';
  const first = (a: number, b: number): number => {
    const length = stretchLength(a, b);
    return length % 2 === 0 && hexOfMember({ where: { kind: 'way', from: a, to: b, mm: length / 2 } }) === b ? length / 2 : Math.floor(length / 2) + 1;
  };
  if (outside(hexOfMember({ where }))) return 0;
  let best = Infinity;
  const marks: (Mark | null)[] = new Array<Mark | null>(HEX_COUNT).fill(null);
  const seed = (h: number, m: Mark): void => {
    const known = marks[h];
    if (open(s, h, anyLand) && (!known || earlier(m, known))) marks[h] = m;
  };
  // Step 22e: a member on a line, or leaving it, may walk straight to the middle of the land under their
  // point, at that land's pace, in that land throughout.
  // Further along the line they may stop at the first point of a piece of land it enters and leave it
  // there from the next tick (`after`: the ticks walked along the line to that point).
  const off = (from: number, to: number, at: number, gone: number, after = 0): void => {
    const hex = lineHexAt(from, to, at);
    const rest = offLength(from, to, at) - gone;
    const speed = hurried(hex);
    const ticks = Math.ceil(rest / speed);
    seed(hex, rest > 0 ? { ticks: after + ticks, left: ticks * speed - rest, speed } : { ticks: after, left: 0, speed: 1 });
  };
  if (where.kind === 'place') seed(where.hex, { ticks: 0, left: 0, speed: 1 });
  else if (where.kind === 'off_line') off(where.lineFrom, where.lineTo, where.at, where.gone);
  else {
    if (where.kind === 'line') off(where.from, where.to, where.mm, 0);
    const length = stretchLength(where.from, where.to);
    for (const [a, b, mm] of [
      [where.from, where.to, where.mm],
      [where.to, where.from, length - where.mm],
    ] as const) {
      if (where.kind === 'line') {
        let x = mm;
        let ticks = 0;
        let ok = true;
        while (x < length && ok) {
          const speed = hurried(lineHexAt(a, b, x));
          ticks++;
          const end = Math.min(length, x + speed);
          for (let y = x; y < end; ) {
            const cross = nextCrossing(a, b, y);
            if (cross > end || cross >= length) break;
            const h = lineHexAt(a, b, cross);
            if (ticks > due(lineHexAt(a, b, y)) || !open(s, h, anyLand)) {
              ok = false;
              break;
            }
            if (outside(h)) {
              best = Math.min(best, ticks);
              ok = false;
              break;
            }
            off(a, b, cross, 0, ticks);
            y = cross;
          }
          if (ok && end === length) seed(b, { ticks, left: speed - (length - x), speed });
          x = end;
        }
      } else if (open(s, b, anyLand)) {
        const counted = mm >= first(a, b);
        const step = onward({ ticks: 0, left: 0, speed: 1 }, hurried(b), length - mm, counted ? 0 : first(a, b) - mm);
        if (counted || step.reached <= due(a)) {
          if (outside(b)) best = Math.min(best, counted ? 0 : step.reached);
          seed(b, step.mark);
        }
      }
    }
  }
  // Dijkstra over the centres (few hexes: a plain scan).
  const done = new Array<boolean>(HEX_COUNT).fill(false);
  for (;;) {
    let h = -1;
    for (let k = 0; k < HEX_COUNT; k++) {
      const m = marks[k];
      if (!done[k] && m && (h < 0 || earlier(m, marks[h] as Mark))) h = k;
    }
    if (h < 0) break;
    done[h] = true;
    const at = marks[h] as Mark;
    if (at.ticks >= best) continue;
    for (const n of neighbours(h)) {
      if (!open(s, n, anyLand)) continue;
      const step = onward(at, hurried(n), stretchLength(h, n), first(h, n));
      if (step.reached > due(h)) continue;
      if (outside(n)) best = Math.min(best, step.reached);
      else seed(n, step.mark);
    }
  }
  return best;
}

/** The hexes a member's walk still leads through: their own, the line or stretch ahead, the route. */
function ahead(m: RtMember): number[] {
  if (m.where.kind === 'place') return [m.where.hex, ...m.route];
  if (m.where.kind === 'line') return [...lineAhead(m.where.from, m.where.to, m.where.mm), ...m.route];
  if (m.where.kind === 'off_line') return [hexOfMember(m), ...m.route];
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
  // The tests' own search over all land, explored or not (decision 206: a recalled member with no
  // explored way home walks over land nobody has explored): nobody is out of the threatened region sooner.
  const reachAny = fromSafe ? 0 : reachTime(before, c.where, true);
  const w = working(s);
  const planned = escape(w, w.members.find((x) => x.id === 'shem') as WorkingMember) !== null;
  // The planner and the tests' own search agree exactly: a way out exactly where land outside is within reach.
  if (!fromSafe && planned !== reachAny <= c.left) expect({ planned, reachAny }, name).toEqual({ planned: reachAny <= c.left, reachAny });
  while (s.tick < END) {
    const was = member(s, 'shem');
    const r = tick(s);
    if (!r.ok) {
      expect(r.failure, name).toMatchObject({ id: 'member_in_danger', params: { member: 'shem', region } });
      expect(s.tick, name).toBe(END - 1);
      // Lost: they stood in the threatened region, no land outside it was within reach, and the planner found no way out.
      expect(fromSafe, name).toBe(false);
      if (reachAny <= c.left) expect(reachAny, `${name}: lost though land outside was within reach`).toBeGreaterThan(c.left);
      expect(planned, `${name}: lost on a way the planner found`).toBe(false);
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
    if (wasIn && !isIn && r.state.tick - before.tick < reachAny) expect(r.state.tick - before.tick, `${name}: out sooner than the bound`).toBeGreaterThanOrEqual(reachAny);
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
 * (2026-12-08) and pinned again in step 22e when the planner was made exact (point 1 of the second
 * review: 37 fewer lost at places and on ways, none fewer on lines; two more steps into the threatened
 * land on a way home that is out in time), and again when a recalled member could leave a line for the
 * land under it (points 2 and 3: on lines 2,247 lost became 2,222, every one of the 25 saved played to
 * home), and again with decision 206 (a recalled member with no explored way home walks over land nobody
 * has explored: at places and on ways 7,176 lost became 7,116; every fifth of the 97 saved since step
 * 22b played to home; 27 more steps from safe land into the threatened land, each on a way home that is out in time);
 * late-recall.test.ts checks that the parts add up to the whole.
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
