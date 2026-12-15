/**
 * The map's large features, worked out from its hexes as far as they may be told: the winding river,
 * the worn paths from home, the masses of hills and woods, and each field's plot. Pure data in world
 * units (see hex.ts), no canvas. The ground model (ground.ts) reads them per pixel; the painter and the
 * layers read them to place things.
 *
 * Everything is deterministic: it depends on the map, on which hexes may be told, and on hashes of
 * hex positions only.
 *
 * The land as told (step 26i). The map shows nothing of land still hidden (docs/tier1-rules.md on
 * exploring), so the features are made from the hexes that may be told (explored, home and the
 * building ground) and from nothing of a hidden hex but that it is hidden: the river from told water
 * and fords only, running on into hidden land as its last told stretch heads (`toldRiver`, the same
 * course as the planning view's); the masses of told hills and woods only, which reach into hidden
 * land as level ground does there (heights.ts lays it level under the mist); the worn paths over told
 * land only, to told places. When a hill or a wood beside told land is told, its mass grows into the
 * land told before, within about 0.6 of a hex of the border, where the land's easing toward the mist
 * moves with the border anyway: the picture is completed, not shifted (the lead's reading, step 26i).
 * `toldFeatures(map, told)` gives them for a set of told hexes; `features(map)` for the set the map's
 * layers last showed (`showLand`, which plots.ts `showPlots` calls), every hex until then. With every
 * hex told they are the map's own, as before.
 */

import type { GameMap, TerrainId } from '../sim/index.ts';
import { DIRECTION_ANGLES, HEX_RADIUS, hexAtWorld, worldCentre } from './hex.ts';
import type { Point } from './hex.ts';
import { hashInts, SALT, Variation } from './hash.ts';
import { buildingGround } from './site.ts';

/** Axial direction vectors in the simulation's order: E, NE, NW, W, SW, SE. */
export const AXIAL: readonly (readonly [number, number])[] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

/** The neighbour of hex `index` in direction `d`, or −1 off the map. */
export function neighbourAt(map: GameMap, index: number, d: number): number {
  const hex = map.hexes[index];
  const step = AXIAL[d];
  if (!hex || !step) return -1;
  const r = hex.r + step[1];
  const col = hex.q + step[0] + (r - (r & 1)) / 2;
  if (r < 0 || r >= map.rows || col < 0 || col >= map.cols) return -1;
  return r * map.cols + col;
}

export function neighbourList(map: GameMap, index: number): number[] {
  const out: number[] = [];
  for (let d = 0; d < 6; d++) {
    const n = neighbourAt(map, index, d);
    if (n >= 0) out.push(n);
  }
  return out;
}

// ----- Polylines with a bucket per hex, for fast nearest-point queries -----

/** A sampled curve: points, the arc length at each point, and the signed curvature at each point. */
export interface Curve {
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  readonly s: Float64Array;
  readonly k: Float64Array;
}

/** Catmull-Rom through `pts`, `per` samples per span (exported for the planning view's river drawn from told hexes only, ground.ts). */
export function catmullRom(pts: readonly Point[], per: number, before?: Point, after?: Point): Curve {
  const xs: number[] = [];
  const ys: number[] = [];
  // Points before the first and after the last set the curve's direction at its ends (else it starts along its first stretch).
  const at = (i: number): Point => (i < 0 && before ? before : i >= pts.length && after ? after : (pts[Math.max(0, Math.min(pts.length - 1, i))] as Point));
  for (let i = 0; i + 1 < pts.length; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    for (let j = 0; j < per; j++) {
      const t = j / per;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number): number => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      xs.push(f(p0.x, p1.x, p2.x, p3.x));
      ys.push(f(p0.y, p1.y, p2.y, p3.y));
    }
  }
  const last = at(pts.length - 1);
  xs.push(last.x);
  ys.push(last.y);
  const n = xs.length;
  const s = new Float64Array(n);
  for (let i = 1; i < n; i++) s[i] = (s[i - 1] as number) + Math.hypot((xs[i] as number) - (xs[i - 1] as number), (ys[i] as number) - (ys[i - 1] as number));
  const k = new Float64Array(n);
  for (let i = 1; i + 1 < n; i++) {
    const ax = (xs[i] as number) - (xs[i - 1] as number);
    const ay = (ys[i] as number) - (ys[i - 1] as number);
    const bx = (xs[i + 1] as number) - (xs[i] as number);
    const by = (ys[i + 1] as number) - (ys[i] as number);
    const turn = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
    const ds = (Math.hypot(ax, ay) + Math.hypot(bx, by)) / 2 || 1e-9;
    k[i] = turn / ds;
  }
  // Smooth the curvature a little, so a bend reads as one bend.
  const ks = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let w = 0;
    for (let j = -4; j <= 4; j++) {
      const v = k[i + j];
      if (v === undefined) continue;
      sum += v;
      w++;
    }
    ks[i] = w ? sum / w : 0;
  }
  return { xs: Float64Array.from(xs), ys: Float64Array.from(ys), s, k: ks };
}

/** For each hex, the segments (curve index, point index) that pass within `reach` of its centre (exported for the planning view's river, ground.ts). */
export function bucket(map: GameMap, curves: readonly Curve[], reach: number): (readonly number[])[] {
  const out: number[][] = map.hexes.map(() => []);
  const rowStep = 1.5 * HEX_RADIUS;
  curves.forEach((c, ci) => {
    for (let i = 0; i + 1 < c.xs.length; i++) {
      const mx = ((c.xs[i] as number) + (c.xs[i + 1] as number)) / 2;
      const my = ((c.ys[i] as number) + (c.ys[i + 1] as number)) / 2;
      const len = Math.hypot((c.xs[i + 1] as number) - (c.xs[i] as number), (c.ys[i + 1] as number) - (c.ys[i] as number));
      // Only the hexes whose middles can lie within reach (the same lists as looking at every hex).
      const r0 = Math.max(0, Math.floor((my - reach - len) / rowStep) - 1);
      const r1 = Math.min(map.rows - 1, Math.ceil((my + reach + len) / rowStep) + 1);
      const c0 = Math.max(0, Math.floor(mx - reach - len) - 1);
      const c1 = Math.min(map.cols - 1, Math.ceil(mx + reach + len) + 1);
      for (let row = r0; row <= r1; row++) {
        for (let col = c0; col <= c1; col++) {
          const h = worldCentre(col, row);
          if (Math.abs(h.x - mx) > reach + len || Math.abs(h.y - my) > reach + len) continue;
          if (Math.hypot(h.x - mx, h.y - my) <= reach + len / 2) (out[row * map.cols + col] as number[]).push(ci * 1_000_000 + i);
        }
      }
    }
  });
  return out;
}

/** The nearest point on bucketed curves. Filled by `nearest`. */
export interface Near {
  d: number;
  /** +1 or −1: which side of the curve's direction the point lies on. */
  side: number;
  /** Arc length along the curve at the nearest point, and the curve's curvature there. */
  s: number;
  k: number;
  curve: number;
  /** The nearest point on the curve (world units). */
  px: number;
  py: number;
}

export function newNear(): Near {
  return { d: Infinity, side: 1, s: 0, k: 0, curve: -1, px: 0, py: 0 };
}

export function nearest(curves: readonly Curve[], segs: readonly number[], wx: number, wy: number, out: Near): void {
  out.d = Infinity;
  out.curve = -1;
  for (const code of segs) {
    const ci = Math.floor(code / 1_000_000);
    const i = code - ci * 1_000_000;
    const c = curves[ci] as Curve;
    const ax = c.xs[i] as number;
    const ay = c.ys[i] as number;
    const ex = (c.xs[i + 1] as number) - ax;
    const ey = (c.ys[i + 1] as number) - ay;
    const len2 = ex * ex + ey * ey || 1e-12;
    const t = Math.min(1, Math.max(0, ((wx - ax) * ex + (wy - ay) * ey) / len2));
    const qx = wx - (ax + ex * t);
    const qy = wy - (ay + ey * t);
    const d = Math.hypot(qx, qy);
    if (d < out.d) {
      out.d = d;
      out.side = ex * qy - ey * qx >= 0 ? 1 : -1;
      out.s = (c.s[i] as number) + ((c.s[i + 1] as number) - (c.s[i] as number)) * t;
      out.k = (c.k[i] as number) + ((c.k[i + 1] as number) - (c.k[i] as number)) * t;
      out.curve = ci;
      out.px = wx - qx;
      out.py = wy - qy;
    }
  }
}

// ----- The river -----

/** How far the river's line may drift sideways from a hex's middle, and along a shared edge. */
export const RIVER_DRIFT_CENTRE = 0.17;
export const RIVER_DRIFT_EDGE = 0.1;
/** How far beyond the map's rim the river runs on, so that it leaves the map. */
export const RIVER_RUN_OUT = 0.6;

/**
 * The told river's end where it runs on into hidden land (step 26i, round 2): over RIVER_END_EASE
 * (world units along the river from its last told point, negative beyond it) it narrows to
 * RIVER_END_WIDTH of its width and its bed rises to the land's level, so that it goes under the mist
 * quietly, with low banks, never wider than it was. Since round 3 all of that lies beyond the last
 * told point, where the tongue's mist is full (fields.test.ts): the narrowing moves with the end at a
 * reveal, and so must never be seen; on told land the river keeps its width up to the mist.
 */
export const RIVER_END_EASE: readonly [number, number] = [-0.6, 0];
export const RIVER_END_WIDTH = 0.45;

/** How far along river curve `curve` the point at arc length `s` lies inside told land from the nearest end that runs into hidden land (Infinity where none does; negative beyond it). */
export function riverEndDistance(f: Pick<Features, 'riverEnds'>, curve: number, s: number): number {
  const e = f.riverEnds[curve];
  if (!e) return Infinity;
  return Math.min(e.head === null ? Infinity : s - e.head, e.tail === null ? Infinity : e.tail - s);
}

/** How far the river keeps its width and its depth at that point (1 inside told land, falling to 0 beyond its end). */
export function riverEndEase(f: Pick<Features, 'riverEnds'>, curve: number, s: number): number {
  const d = riverEndDistance(f, curve, s);
  if (d >= RIVER_END_EASE[1]) return 1;
  const t = Math.min(1, Math.max(0, (d - RIVER_END_EASE[0]) / (RIVER_END_EASE[1] - RIVER_END_EASE[0])));
  return t * t * (3 - 2 * t);
}

const isRiver = (t: TerrainId | undefined): boolean => t === 'water' || t === 'ford';

/**
 * The river as it may be told (`told`; every hex when not given), as curves: from the told hexes of
 * water and fords only, so that nothing of it on told land depends on hidden land (step 26h for the
 * planning view, step 26i for the 3D ground, the water and the mist's tongue). Each run of told river
 * hexes is laid through each hex's middle, drifted across the river by the hex's hash, and the middles
 * of shared edges, drifted along the edge; at each end it runs on along its last told stretch's
 * heading where only land that is not told (hidden, or off the map) lies ahead, else into the
 * neighbour not told nearest that heading, and ends half a hex and RIVER_RUN_OUT from the hex's middle
 * (under the mist, or off the map). A told river hex with no
 * told river beside it runs between the two such neighbours most nearly opposite each other. With
 * every hex told this is the map's whole river, leaving the map at its rim.
 */
function toldRiver(map: GameMap, told: (index: number) => boolean): Curve[] {
  const river = map.hexes.filter((h) => isRiver(h.terrain) && told(h.index));
  const isOn = new Set(river.map((h) => h.index));
  const centre = (i: number): Point => {
    const h = map.hexes[i] as { col: number; row: number };
    return worldCentre(h.col, h.row);
  };
  const along = (i: number): number[] => [0, 1, 2, 3, 4, 5].filter((d) => isOn.has(neighbourAt(map, i, d)));
  // The ways out of a hex into land that is not told (or off the map).
  const outs = (i: number): number[] =>
    [0, 1, 2, 3, 4, 5].filter((d) => {
      const n = neighbourAt(map, i, d);
      return n < 0 || !told(n);
    });
  const outPoint = (i: number, d: number): Point => {
    const c = centre(i);
    const a = DIRECTION_ANGLES[d] as number;
    return { x: c.x + Math.cos(a) * (0.5 + RIVER_RUN_OUT), y: c.y + Math.sin(a) * (0.5 + RIVER_RUN_OUT) };
  };
  const turn = (a: number, b: number): number => {
    const d = Math.abs(a - b) % (Math.PI * 2);
    return Math.min(d, Math.PI * 2 - d);
  };
  // The way out nearest to heading `a` (radians), or -1.
  const outNear = (i: number, a: number): number => {
    let best = -1;
    for (const d of outs(i)) if (best < 0 || turn(DIRECTION_ANGLES[d] as number, a) < turn(DIRECTION_ANGLES[best] as number, a)) best = d;
    return best;
  };
  // Whether a point lies on land that is not told (or off the map).
  const untoldAt = (x: number, y: number): boolean => {
    const { col, row } = hexAtWorld(x, y);
    return col < 0 || row < 0 || col >= map.cols || row >= map.rows || !told(row * map.cols + col);
  };
  // Where the river runs on out of told hex `i` along its last told stretch's heading `a`: straight on,
  // where everything from the hex's edge to the end is land that is not told (so the end goes under
  // the mist as it came, with no turn toward an edge's middle at the border: step 26i, round 2); else
  // through the way out nearest that heading; null where there is none.
  const runOut = (i: number, a: number): Point | null => {
    const c = centre(i);
    const far = 0.5 + RIVER_RUN_OUT;
    const end = { x: c.x + Math.cos(a) * far, y: c.y + Math.sin(a) * far };
    let straight = true;
    for (let t = HEX_RADIUS + 0.02; t <= far + 1e-9; t += 0.05) if (!untoldAt(c.x + Math.cos(a) * t, c.y + Math.sin(a) * t)) straight = false;
    if (straight) return end;
    const d = outNear(i, a);
    return d >= 0 ? outPoint(i, d) : null;
  };
  // Runs of told river hexes, from an end (a hex with at most one told river neighbour) where there is one.
  const seen = new Set<number>();
  const chains: number[][] = [];
  const starts = [...river.filter((h) => along(h.index).length <= 1), ...river];
  for (const st of starts) {
    if (seen.has(st.index)) continue;
    const chain = [st.index];
    seen.add(st.index);
    for (;;) {
      const cur = chain[chain.length - 1] as number;
      const next = along(cur)
        .map((d) => neighbourAt(map, cur, d))
        .find((n) => !seen.has(n));
      if (next === undefined) break;
      chain.push(next);
      seen.add(next);
    }
    chains.push(chain);
  }
  return chains.map((chain) => {
    const first = chain[0] as number;
    const last = chain[chain.length - 1] as number;
    let head: Point | null;
    let tail: Point | null;
    if (chain.length === 1) {
      // No told river beside it: between the two ways out most nearly opposite (by its hash where they tie).
      const ways = outs(first);
      const v = new Variation(hashInts(map.hexes[first]?.col ?? 0, map.hexes[first]?.row ?? 0, SALT.water, 27));
      let pair: [number, number] | null = null;
      let best = -1;
      for (let i = 0; i < ways.length; i++) {
        for (let j = i + 1; j < ways.length; j++) {
          const score = turn(DIRECTION_ANGLES[ways[i] as number] as number, DIRECTION_ANGLES[ways[j] as number] as number) + v.next() * 1e-3;
          if (score > best) {
            best = score;
            pair = [ways[i] as number, ways[j] as number];
          }
        }
      }
      head = pair ? outPoint(first, pair[0]) : ways.length > 0 ? outPoint(first, ways[0] as number) : null;
      tail = pair ? outPoint(first, pair[1]) : null;
    } else {
      const c0 = centre(first);
      const c1 = centre(chain[1] as number);
      head = runOut(first, Math.atan2(c0.y - c1.y, c0.x - c1.x));
      const a = centre(chain[chain.length - 2] as number);
      const b = centre(last);
      tail = runOut(last, Math.atan2(b.y - a.y, b.x - a.x));
    }
    const pts: Point[] = [];
    if (head) pts.push(head);
    chain.forEach((index, k) => {
      const h = map.hexes[index] as { col: number; row: number };
      const v = new Variation(hashInts(h.col, h.row, SALT.water));
      const c = centre(index);
      // At an end, the drift is set across the last told stretch's heading, not across the way the
      // river runs out (which telling land beside the end may turn): so that a reveal there does not
      // move the last told hex's middle (step 26i, round 3).
      const before = k > 0 ? centre(chain[k - 1] as number) : null;
      const after = k + 1 < chain.length ? centre(chain[k + 1] as number) : null;
      const prev = before ?? (after ? { x: 2 * c.x - after.x, y: 2 * c.y - after.y } : (head ?? c));
      const next = after ?? (before ? { x: 2 * c.x - before.x, y: 2 * c.y - before.y } : (tail ?? c));
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      const drift = v.range(-RIVER_DRIFT_CENTRE, RIVER_DRIFT_CENTRE);
      pts.push({ x: c.x - (dy / len) * drift, y: c.y + (dx / len) * drift });
      if (k + 1 < chain.length) {
        // The shared edge's midpoint, drifted along the edge.
        const n = centre(chain[k + 1] as number);
        const ex = -(n.y - c.y);
        const ey = n.x - c.x;
        const el = Math.hypot(ex, ey) || 1;
        const ed = v.range(-RIVER_DRIFT_EDGE, RIVER_DRIFT_EDGE);
        pts.push({ x: (c.x + n.x) / 2 + (ex / el) * ed, y: (c.y + n.y) / 2 + (ey / el) * ed });
      }
    });
    if (tail) pts.push(tail);
    if (pts.length === 1) pts.push({ x: (pts[0] as Point).x + 0.001, y: (pts[0] as Point).y });
    return catmullRom(pts, 10);
  });
}

// ----- Paths -----

/** Cost of walking into each terrain, for laying out the worn paths (not the game's rule). */
const WALK: Readonly<Record<TerrainId, number>> = {
  plain: 1,
  field: Infinity,
  forest: 2.2,
  hill: 3,
  water: Infinity,
  ford: 1.5,
  tarpit: 4,
  settlement: 2,
  home: 1,
  ark: 1,
};

/** A path to a field ends this far along from its last hex to the field's middle: at the field's bank. */
const PATH_INTO_FIELD = 0.58;
/** Fields within this many steps of home get a path. */
const PATH_FIELD_REACH = 4;

/** The cheapest ways from hex `from` over told land (`told`): a hex that is not told is not walked into, as if it were not there. */
function walkTree(map: GameMap, from: number, told: (index: number) => boolean): { cost: Float64Array; prev: Int32Array } {
  const n = map.hexes.length;
  // The ark's own row is where the hull stands: a path may end at the ark hex, never run through the row.
  const hull = new Set(map.arkRow ?? []);
  const cost = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  cost[from] = 0;
  for (;;) {
    let best = -1;
    for (let i = 0; i < n; i++) if (!done[i] && (cost[i] as number) < Infinity && (best < 0 || (cost[i] as number) < (cost[best] as number))) best = i;
    if (best < 0) break;
    done[best] = 1;
    if (hull.has(best) && best !== from) continue;
    for (const nb of neighbourList(map, best)) {
      const step = !told(nb) || (hull.has(nb) && nb !== map.ark) ? Infinity : WALK[map.hexes[nb]?.terrain ?? 'water'];
      const c = (cost[best] as number) + step;
      if (c < (cost[nb] as number)) {
        cost[nb] = c;
        prev[nb] = best;
      }
    }
  }
  return { cost, prev };
}

function routeTo(prev: Int32Array, target: number): number[] {
  const out: number[] = [];
  for (let i = target; i >= 0; i = prev[i] as number) out.unshift(i);
  return out;
}

/**
 * The worn paths from home, over told land to told places only (step 26i): the fields near home, the
 * building ground, the nearest told wood and the nearest told ford and on across it. A place still
 * hidden has no path, and no path is laid through hidden land, so nothing of it tells what lies there.
 */
function pathCurves(map: GameMap, told: (index: number) => boolean): { curves: Curve[]; net: PathNetwork } {
  const { cost, prev } = walkTree(map, map.home, told);
  const centre = (i: number): Point => {
    const h = map.hexes[i] as { col: number; row: number };
    return worldCentre(h.col, h.row);
  };
  const routes: { hexes: number[]; end: Point }[] = [];
  const reachable = (i: number): boolean => (cost[i] as number) < Infinity;
  // Fields near home: the path runs to the best neighbour, then ends at the field's edge.
  for (const f of map.fields) {
    if (!told(f)) continue;
    let best = -1;
    for (const nb of neighbourList(map, f)) if (reachable(nb) && (best < 0 || (cost[nb] as number) < (cost[best] as number))) best = nb;
    if (best < 0 || (cost[best] as number) > PATH_FIELD_REACH) continue;
    const a = centre(best);
    const b = centre(f);
    routes.push({ hexes: routeTo(prev, best), end: { x: a.x + (b.x - a.x) * PATH_INTO_FIELD, y: a.y + (b.y - a.y) * PATH_INTO_FIELD } });
  }
  // The building ground, the nearest forest, the nearest ford and on across it.
  const nearestOf = (t: TerrainId): number => {
    let best = -1;
    map.hexes.forEach((h) => {
      if (h.terrain === t && reachable(h.index) && (best < 0 || (cost[h.index] as number) < (cost[best] as number))) best = h.index;
    });
    return best;
  };
  // The building ground's path ends at the hull's east end, where the ark stands (site.ts).
  const ark = map.ark;
  const ground = buildingGround(map);
  if (reachable(ark)) {
    // Up to the hex before the ark's, then to the hull's east end (the ark hex's middle is inside the hull).
    const way = routeTo(prev, ark);
    routes.push(ground && way.length > 1 ? { hexes: way.slice(0, -1), end: { x: ground.arkEast + 0.05, y: ground.rowY + 0.1 } } : { hexes: way, end: centre(ark) });
  }
  const forest = nearestOf('forest');
  if (forest >= 0) routes.push({ hexes: routeTo(prev, forest), end: centre(forest) });
  const ford = nearestOf('ford');
  if (ford >= 0) {
    const way = routeTo(prev, ford);
    const before = way[way.length - 2] ?? ford;
    // The hex straight across the ford from where the path arrives.
    let across = -1;
    for (let d = 0; d < 6; d++) if (neighbourAt(map, ford, d) === before) across = neighbourAt(map, ford, (d + 3) % 6);
    const tail = across >= 0 && told(across) && WALK[map.hexes[across]?.terrain ?? 'water'] < Infinity ? [across] : [];
    const hexes = [...way, ...tail];
    routes.push({ hexes, end: centre(hexes[hexes.length - 1] as number) });
  }
  const net = pathNetworkOf(map, routes, centre);
  return { curves: networkCurves(net), net };
}

/** How far apart forks are set where more than three ways would meet in one point (world units; a path is about 0.06 wide). */
const FORK_STEP = 0.22;

/** The worn paths as one network: points and the edges between them (indices into `points`). */
export interface PathNetwork {
  readonly points: readonly Point[];
  readonly edges: readonly (readonly [number, number])[];
}

/**
 * The routes from home as one network, every stretch drawn once. Routes share the hexes they pass
 * through, so they join and part at shared points, never crossing each other. No point joins more
 * than three ways (CONTRIBUTING section 3: four ways meeting in one point make a cross): where more
 * meet, the extra branch leaves from a fork a little way along one of the others.
 */
function pathNetworkOf(map: GameMap, routes: readonly { hexes: number[]; end: Point }[], centre: (i: number) => Point): PathNetwork {
  const points: Point[] = [];
  const ids = new Map<string, number>();
  const ends = new Map<number, Point>();
  for (const r of routes) {
    const last = r.hexes[r.hexes.length - 1] as number;
    const c = centre(last);
    // A field's path ends at its bank (a point of its own); others end at the hex's middle.
    if (Math.hypot(r.end.x - c.x, r.end.y - c.y) < 1e-9) ends.set(last, r.end);
  }
  const node = (key: string, at: () => Point): number => {
    let id = ids.get(key);
    if (id === undefined) {
      id = points.length;
      points.push(at());
      ids.set(key, id);
    }
    return id;
  };
  const hexNode = (i: number, first: boolean): number =>
    node(`h${i}`, () => {
      const c = centre(i);
      if (first || ends.has(i)) return ends.get(i) ?? c;
      const h = map.hexes[i] as { col: number; row: number };
      const v = new Variation(hashInts(h.col, h.row, SALT.marks));
      return { x: c.x + v.range(-0.1, 0.1), y: c.y + v.range(-0.1, 0.1) };
    });
  const adj = new Map<number, Set<number>>();
  const link = (a: number, b: number): void => {
    if (a === b) return;
    (adj.get(a) ?? adj.set(a, new Set()).get(a) as Set<number>).add(b);
    (adj.get(b) ?? adj.set(b, new Set()).get(b) as Set<number>).add(a);
  };
  const unlink = (a: number, b: number): void => {
    adj.get(a)?.delete(b);
    adj.get(b)?.delete(a);
  };
  const root = routes.length > 0 ? hexNode(routes[0]?.hexes[0] as number, true) : -1;
  for (const r of routes) {
    const ns = r.hexes.map((i, k) => hexNode(i, k === 0));
    const last = r.hexes[r.hexes.length - 1] as number;
    if (!ends.has(last)) ns.push(node(`e${points.length}:${r.end.x.toFixed(4)},${r.end.y.toFixed(4)}`, () => r.end));
    for (let k = 0; k + 1 < ns.length; k++) link(ns[k] as number, ns[k + 1] as number);
  }
  // Parents by a walk from home, so a fork goes towards home where it can.
  const parent = new Map<number, number>();
  const queue = root >= 0 ? [root] : [];
  const seen = new Set(queue);
  while (queue.length > 0) {
    const v = queue.shift() as number;
    for (const u of adj.get(v) ?? []) {
      if (seen.has(u)) continue;
      seen.add(u);
      parent.set(u, v);
      queue.push(u);
    }
  }
  const angle = (a: number, b: number): number => {
    const p = points[a] as Point;
    const q = points[b] as Point;
    return Math.atan2(q.y - p.y, q.x - p.x);
  };
  const turn = (x: number, y: number): number => Math.abs(Math.atan2(Math.sin(x - y), Math.cos(x - y)));
  // Where more than three ways meet, the extra ones leave from forks along the way home, each fork
  // FORK_STEP further on, so no two forks are closer than a path is wide.
  const count = points.length;
  for (let v = 0; v < count; v++) {
    const near = [...(adj.get(v) ?? [])];
    if (near.length <= 3) continue;
    // The way the forks are strung along: home's way, or at home the way with most others close to it.
    const close = (c: number): number => near.filter((o) => o !== c && turn(angle(v, o), angle(v, c)) < (75 * Math.PI) / 180).length;
    const up = parent.get(v) ?? (near.slice().sort((a, b) => close(b) - close(a))[0] as number);
    const towards = angle(v, up);
    // The two ways most unlike it stay at the point; the others part from forks along it, the more
    // unlike first (nearest the point), so that on each side the ways part in order and never cross.
    const others = near.filter((c) => c !== up).sort((a, b) => turn(angle(v, b), towards) - turn(angle(v, a), towards));
    let carrier = v;
    for (const extra of others.slice(2)) {
      const next = carrier === v ? up : (parent.get(carrier) as number);
      const pc = points[carrier] as Point;
      const pu = points[next] as Point;
      const len = Math.max(1e-6, Math.hypot(pu.x - pc.x, pu.y - pc.y));
      const k = Math.min(0.5, FORK_STEP / len);
      const w = points.length;
      points.push({ x: pc.x + (pu.x - pc.x) * k, y: pc.y + (pu.y - pc.y) * k });
      unlink(carrier, next);
      link(carrier, w);
      link(w, next);
      parent.set(w, next);
      if (carrier !== v || parent.has(v)) parent.set(carrier, w);
      unlink(v, extra);
      link(w, extra);
      parent.set(extra, w);
      carrier = w;
    }
  }
  const edges: [number, number][] = [];
  for (const [a, set] of adj) for (const b of set) if (a < b) edges.push([a, b]);
  return { points, edges };
}

/** A fork whose drawn ways would leave within this of a right angle of each other is laid by rule (forkLaid). */
const FORK_SQUARE_CLEAR = (30 * Math.PI) / 180;
/** The most a branch turns from the through way it parts from, where it leaves a fork (forkLaid). */
const FORK_BRANCH_MOST = (50 * Math.PI) / 180;
/** How far each way runs straight from a fork along its laid direction before it bends to its own course (world units), at most this share of its first stretch. */
const FORK_STUB = 0.3;
const FORK_STUB_SHARE = 0.4;

/**
 * The directions in which the three ways of fork `p` leave it where it is laid by rule, by each way's
 * first point (step 26i, round 3: every set of told hexes has a network of its own, so the slant may
 * not depend on how the hexes fall). The two ways most opposite each other leave along one line, the difference of their
 * directions: a through way. The third leaves from the nearer half of that line, turned from it
 * toward its own course by at most FORK_BRANCH_MOST. So no two ways leave within 40° of a right angle
 * of each other (CONTRIBUTING section 3: routes do not meet at right angles), and a branch always
 * parts at a slant, a Y.
 */
function forkLaid(p: Point, ways: readonly (readonly [number, Point])[]): Map<number, Point> {
  const dirs = ways.map(([, q]) => {
    const l = Math.max(1e-9, Math.hypot(q.x - p.x, q.y - p.y));
    return { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
  });
  const ang = (a: Point, b: Point): number => Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y)));
  let ta = 0;
  let tb = 1;
  for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) if (ang(dirs[i] as Point, dirs[j] as Point) > ang(dirs[ta] as Point, dirs[tb] as Point)) [ta, tb] = [i, j];
  const tc = [0, 1, 2].find((k) => k !== ta && k !== tb) as number;
  const da = dirs[ta] as Point;
  const db = dirs[tb] as Point;
  const tl = Math.max(1e-9, Math.hypot(da.x - db.x, da.y - db.y));
  const t = { x: (da.x - db.x) / tl, y: (da.y - db.y) / tl };
  const e = dirs[tc] as Point;
  const n = e.x * t.x + e.y * t.y >= 0 ? t : { x: -t.x, y: -t.y };
  const by = Math.min(ang(e, n), FORK_BRANCH_MOST) * (n.x * e.y - n.y * e.x >= 0 ? 1 : -1);
  const out = new Map<number, Point>();
  out.set(ways[ta]?.[0] as number, t);
  out.set(ways[tb]?.[0] as number, { x: -t.x, y: -t.y });
  out.set(ways[tc]?.[0] as number, { x: n.x * Math.cos(by) - n.y * Math.sin(by), y: n.x * Math.sin(by) + n.y * Math.cos(by) });
  return out;
}

/** The network as curves: each run between two forks (or a fork and an end) one smooth curve. */
function networkCurves(net: PathNetwork): Curve[] {
  const adj = new Map<number, number[]>();
  for (const [a, b] of net.edges) {
    (adj.get(a) ?? adj.set(a, []).get(a) as number[]).push(b);
    (adj.get(b) ?? adj.set(b, []).get(b) as number[]).push(a);
  }
  const used = new Set<string>();
  const key = (a: number, b: number): string => (a < b ? `${a},${b}` : `${b},${a}`);
  const curves: Curve[] = [];
  const starts = [...adj.keys()].filter((v) => (adj.get(v)?.length ?? 0) !== 2).sort((a, b) => a - b);
  /**
   * At a fork, the point a run seems to come from: straight on from the way opposite it, so that a
   * branch leaves the way it parts from at a slant (a Y), never square to it.
   */
  const ghost = (v: number, first: number): Point | undefined => {
    const near = adj.get(v) ?? [];
    if (near.length < 3) return undefined;
    const p = net.points[v] as Point;
    const q = net.points[first] as Point;
    const dir = Math.atan2(q.y - p.y, q.x - p.x);
    let opp = -1;
    let best = -Infinity;
    for (const u of near) {
      if (u === first) continue;
      const r = net.points[u] as Point;
      const a = Math.atan2(r.y - p.y, r.x - p.x);
      const away = Math.abs(Math.atan2(Math.sin(a - dir), Math.cos(a - dir)));
      if (away > best) {
        best = away;
        opp = u;
      }
    }
    const o = net.points[opp] as Point;
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    const ol = Math.max(1e-9, Math.hypot(o.x - p.x, o.y - p.y));
    return { x: p.x + ((o.x - p.x) / ol) * len, y: p.y + ((o.y - p.y) / ol) * len };
  };
  /**
   * A fork laid by rule (forkLaid): each way leaves it along its laid direction, running a short stub
   * straight along it (FORK_STUB) before it bends to its course, so the drawn path leaves at that slant.
   */
  const laidForks = new Set<number>();
  const laid = new Map<number, Map<number, Point>>();
  const stub = (v: number, first: number): { at: Point; before: Point } | undefined => {
    const near = adj.get(v) ?? [];
    if (near.length !== 3 || !laidForks.has(v)) return undefined;
    let m = laid.get(v);
    if (!m) laid.set(v, (m = forkLaid(net.points[v] as Point, near.map((u) => [u, net.points[u] as Point] as const))));
    const d = m.get(first) as Point;
    const p = net.points[v] as Point;
    const q = net.points[first] as Point;
    const s = Math.min(FORK_STUB, FORK_STUB_SHARE * Math.hypot(q.x - p.x, q.y - p.y));
    return { at: { x: p.x + d.x * s, y: p.y + d.y * s }, before: { x: p.x - d.x * s, y: p.y - d.y * s } };
  };
  const walk = (from: number, next: number): void => {
    const run = [from, next];
    used.add(key(from, next));
    let prev = from;
    let at = next;
    while ((adj.get(at)?.length ?? 0) === 2) {
      const on = (adj.get(at) as number[]).find((x) => x !== prev) as number;
      if (used.has(key(at, on))) break;
      used.add(key(at, on));
      run.push(on);
      prev = at;
      at = on;
    }
    const n = run.length;
    const pts = run.map((i) => net.points[i] as Point);
    const head = stub(run[0] as number, run[1] as number);
    const tail = stub(run[n - 1] as number, run[n - 2] as number);
    if (head) pts.splice(1, 0, head.at);
    if (tail) pts.splice(pts.length - 1, 0, tail.at);
    curves.push(catmullRom(pts, 10, head?.before ?? ghost(run[0] as number, run[1] as number), tail?.before ?? ghost(run[n - 1] as number, run[n - 2] as number)));
  };
  const lay = (): void => {
    curves.length = 0;
    used.clear();
    for (const v of [...starts, ...adj.keys()]) for (const u of adj.get(v) ?? []) if (!used.has(key(v, u))) walk(v, u);
  };
  // Laid as above first; a fork whose drawn ways leave within FORK_SQUARE_CLEAR of a right angle of each
  // other (a Y whose ways stand about 120° apart can) is then laid by rule, and the curves drawn again.
  // Every set of told hexes has a network of its own (step 26i), so no fork may rely on its hexes falling well.
  for (let round = 0; round < 3; round++) {
    lay();
    let more = false;
    for (const [v, near] of adj) {
      if (near.length !== 3 || laidForks.has(v)) continue;
      if (forkLeaves(net.points[v] as Point, curves).some((d, i, all) => all.some((e, j) => j > i && Math.abs(Math.abs(Math.atan2(Math.sin(d - e), Math.cos(d - e))) - Math.PI / 2) < FORK_SQUARE_CLEAR))) {
        laidForks.add(v);
        more = true;
      }
    }
    if (!more) break;
  }
  if (laidForks.size > 0) lay();
  return curves;
}

/** The directions in which the drawn curves leave point `p` (over their first three samples), for the forks' check. */
function forkLeaves(p: Point, curves: readonly Curve[]): number[] {
  const out: number[] = [];
  for (const c of curves) {
    const n = c.xs.length;
    for (const [i, j] of [[0, 3], [n - 1, n - 4]] as const) {
      if (Math.hypot((c.xs[i] as number) - p.x, (c.ys[i] as number) - p.y) < 1e-6) out.push(Math.atan2((c.ys[j] as number) - (c.ys[i] as number), (c.xs[j] as number) - (c.xs[i] as number)));
    }
  }
  return out;
}

/** The worn paths' network of a map as it is told now (`features`; for tests: no point joins more than three ways). */
export function pathNetwork(map: GameMap): PathNetwork {
  return pathNetworks.get(features(map)) as PathNetwork;
}

const pathNetworks = new WeakMap<Features, PathNetwork>();

/** The worn paths for a set of told hexes, worked out afresh (for tests: the paths' rules hold for every set the player can come to). */
export function toldPaths(map: GameMap, told: (index: number) => boolean): { curves: Curve[]; net: PathNetwork } {
  return pathCurves(map, told);
}

// ----- Masses: hills and woods -----

export interface Bump {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly h: number;
}

/** Reach of a hill's or a wood's mass from its hex, in world units: neighbours overlap and join. */
export const MASS_RADIUS = 0.85;
/** Height of a hill's mass. */
const HILL_HEIGHT = [0.2, 0.3] as const;

/** Each hex's mass bumps: its own (a told hex of `terrain` only) and its neighbours'. A hidden hill or wood has no mass: its land lies level under the mist. */
function massBumps(map: GameMap, terrain: TerrainId, salt: number, height: readonly [number, number], told: (index: number) => boolean): Bump[][] {
  const own: Bump[][] = map.hexes.map(() => []);
  for (const hex of map.hexes) {
    if (hex.terrain !== terrain || !told(hex.index)) continue;
    const v = new Variation(hashInts(hex.col, hex.row, salt));
    const c = worldCentre(hex.col, hex.row);
    // Set off the hex's middle, so a lone knoll never rounds behind a figure's head there.
    const a = v.range(0, Math.PI * 2);
    const off = v.range(0.1, 0.18);
    own[hex.index] = [{ x: c.x + Math.cos(a) * off, y: c.y + Math.sin(a) * off, r: MASS_RADIUS * v.range(0.9, 1.1), h: v.range(height[0], height[1]) }];
  }
  return map.hexes.map((h) => [...(own[h.index] ?? []), ...neighbourList(map, h.index).flatMap((j) => own[j] ?? [])]);
}

// ----- Fields -----

export interface Plot {
  /** Direction of the furrows (radians from the x axis, on the ground). */
  readonly angle: number;
  /** Phase of the furrows, so neighbouring fields do not line up. */
  readonly phase: number;
}

/** The furrows of two neighbouring plots differ by at least this much, so their rows never line up. */
export const FURROW_ANGLE_APART = (15 * Math.PI) / 180;

/** The three turns of the furrows, one per class of a three-colouring of the hexes; each plot is turned a little off its own. */
const FURROW_SLOTS = [(-26 * Math.PI) / 180, 0, (26 * Math.PI) / 180] as const;
const FURROW_JITTER = (5 * Math.PI) / 180;

/**
 * Each field's furrows from its own place alone, so a plot tells nothing of the land beside it (hidden
 * or not): the hexes are coloured in three classes so that no two neighbours share one (in axial
 * coordinates, q − r modulo 3), each class has its own turn, and a hash turns each plot a little off
 * it. Neighbours then differ by at least 26° − 2 × 5° = 16°, never less than FURROW_ANGLE_APART.
 */
function plots(map: GameMap): (Plot | null)[] {
  return map.hexes.map((h) => {
    if (h.terrain !== 'field') return null;
    const v = new Variation(hashInts(h.col, h.row, SALT.field));
    const q = h.col - (h.row - (h.row & 1)) / 2;
    const slot = (((q - h.row) % 3) + 3) % 3;
    const angle = (FURROW_SLOTS[slot] as number) + v.range(-FURROW_JITTER, FURROW_JITTER);
    const phase = v.next();
    return { angle, phase };
  });
}

// ----- All of it -----

export interface Features {
  readonly river: readonly Curve[];
  readonly riverNear: readonly (readonly number[])[];
  /** Arc length of each ford's middle along its river, by curve. */
  /** Where each ford lies on the river: its curve, the arc length there, and the ford hex's middle. */
  readonly fords: readonly { curve: number; s: number; x: number; y: number }[];
  /**
   * Where each river curve runs out of told land into land still hidden on the map (riverEndDistance):
   * the arc length at its head's and its tail's last told point, null where it does not (it leaves the
   * map there, or every hex is told).
   */
  readonly riverEnds: readonly { readonly head: number | null; readonly tail: number | null }[];
  readonly paths: readonly Curve[];
  readonly pathNear: readonly (readonly number[])[];
  readonly hills: readonly (readonly Bump[])[];
  readonly woods: readonly (readonly Bump[])[];
  readonly plots: readonly (Plot | null)[];
}

/** The features last made for each set of told hexes of a map (a key of one character a hex), newest last. */
const made = new WeakMap<GameMap, { key: string; f: Features }[]>();
const KEEP = 6;
const ALL = 'all';

/** The features of a map with every hex told: the map's own. */
const everything = (): boolean => true;

/** A set of told hexes as a key. */
function keyOf(map: GameMap, told: ((index: number) => boolean) | null): string {
  if (!told) return ALL;
  let key = '';
  let all = true;
  for (let i = 0; i < map.hexes.length; i++) {
    const t = told(i);
    if (!t) all = false;
    key += t ? '1' : '0';
  }
  return all ? ALL : key;
}

function featuresFor(map: GameMap, told: (index: number) => boolean): Features {
  const river = toldRiver(map, told);
  const fords: { curve: number; s: number; x: number; y: number }[] = [];
  const near = newNear();
  const riverNear = bucket(map, river, 0.95);
  for (const h of map.hexes) {
    if (h.terrain !== 'ford' || !told(h.index)) continue;
    const c = worldCentre(h.col, h.row);
    nearest(river, riverNear[h.index] ?? [], c.x, c.y, near);
    if (near.curve >= 0) fords.push({ curve: near.curve, s: near.s, x: c.x, y: c.y });
  }
  const { curves: paths, net } = pathCurves(map, told);
  const onMap = (x: number, y: number): { told: boolean; on: boolean } => {
    const { col, row } = hexAtWorld(x, y);
    const on = col >= 0 && row >= 0 && col < map.cols && row < map.rows;
    return { on, told: on && told(row * map.cols + col) };
  };
  const riverEnds = river.map((c) => {
    const n = c.xs.length;
    let first = -1;
    let last = -1;
    for (let i = 0; i < n; i++) {
      if (!onMap(c.xs[i] as number, c.ys[i] as number).told) continue;
      if (first < 0) first = i;
      last = i;
    }
    if (first < 0) return { head: null, tail: null };
    const headEnd = onMap(c.xs[0] as number, c.ys[0] as number);
    const tailEnd = onMap(c.xs[n - 1] as number, c.ys[n - 1] as number);
    return { head: headEnd.on && !headEnd.told ? (c.s[first] as number) : null, tail: tailEnd.on && !tailEnd.told ? (c.s[last] as number) : null };
  });
  const out: Features = {
    river,
    riverNear,
    fords,
    riverEnds,
    paths,
    pathNear: bucket(map, paths, 0.8),
    hills: massBumps(map, 'hill', SALT.hill, HILL_HEIGHT, told),
    woods: massBumps(map, 'forest', SALT.trees, [1, 1], told),
    plots: plots(map),
  };
  pathNetworks.set(out, net);
  return out;
}

/**
 * The features of the land as far as it may be told (`told`; without it, every hex: the map's own),
 * kept for the last few sets asked for. The same set gives the same object.
 */
export function toldFeatures(map: GameMap, told?: (index: number) => boolean): Features {
  const key = keyOf(map, told ?? null);
  let list = made.get(map);
  if (!list) made.set(map, (list = []));
  const hit = list.find((e) => e.key === key);
  if (hit) return hit.f;
  const bits = key === ALL ? null : key;
  const f = featuresFor(map, bits ? (i) => bits.charCodeAt(i) === 49 : everything);
  list.push({ key, f });
  if (list.length > KEEP) list.shift();
  return f;
}

/** What the map's layers last showed of a map (`showLand`): the told hexes as a key, and each hex's land version. */
interface Land {
  readonly key: string;
  readonly told: ((index: number) => boolean) | null;
  readonly versions: Uint32Array;
  /** Their features, once asked for (`features`, read per point: kept here, so that the key is not made again each time). */
  f?: Features;
}
const lands = new WeakMap<GameMap, Land>();
/** The map's own features, for a map nothing was shown for yet. */
const whole = new WeakMap<GameMap, Features>();

/** The features of the land as the map's layers last showed it (`showLand`; every hex until then). */
export function features(map: GameMap): Features {
  const land = lands.get(map);
  if (land) return (land.f ??= toldFeatures(map, land.told ?? undefined));
  let f = whole.get(map);
  if (!f) whole.set(map, (f = toldFeatures(map)));
  return f;
}

/**
 * Shows the features of the land for the hexes `shown` says may be told (plots.ts `showPlots` calls it
 * with what the view shows, before anything is placed or painted): `features(map)` gives them from now
 * on. Returns the hexes whose features changed (a mass, the river, a path or a ford there), whose land
 * version (`landVersion`) is counted up: whatever was placed or painted on them from the features is
 * made again.
 */
export function showLand(map: GameMap, shown: (index: number) => boolean): readonly number[] {
  const old = lands.get(map);
  const key = keyOf(map, shown);
  if ((old?.key ?? ALL) === key) return [];
  const before = features(map);
  const bits = key === ALL ? null : key;
  const told = bits ? (i: number): boolean => bits.charCodeAt(i) === 49 : null;
  const versions = old ? old.versions : new Uint32Array(map.hexes.length);
  lands.set(map, { key, told, versions });
  const after = features(map);
  const changed: number[] = [];
  for (let h = 0; h < map.hexes.length; h++) {
    if (landSignature(before, h) === landSignature(after, h)) continue;
    versions[h] = (versions[h] as number) + 1;
    changed.push(h);
  }
  return changed;
}

/** Which hexes the map's layers last showed as told (`showLand`), or null: every hex. */
export function landTold(map: GameMap): ((index: number) => boolean) | null {
  return lands.get(map)?.told ?? null;
}

/** How often the features on hex `index` have changed with what was shown (`showLand`): 0 until they first do. */
export function landVersion(map: GameMap, index: number): number {
  return lands.get(map)?.versions[index] ?? 0;
}

/** Everything of the features that a point of hex `h` reads (ground.ts), as text: its masses, the river's and the paths' segments near it, and the fords along them. */
const signatures = new WeakMap<Features, (string | undefined)[]>();
function landSignature(f: Features, h: number): string {
  let list = signatures.get(f);
  if (!list) signatures.set(f, (list = []));
  const hit = list[h];
  if (hit !== undefined) return hit;
  const n = (v: number): string => v.toFixed(5);
  const bumps = (b: readonly Bump[] | undefined): string => (b ?? []).map((x) => `${n(x.x)},${n(x.y)},${n(x.r)},${n(x.h)}`).join(';');
  const segs = (curves: readonly Curve[], near: readonly number[] | undefined, fords: boolean): string =>
    (near ?? [])
      .map((code) => {
        const ci = Math.floor(code / 1_000_000);
        const i = code - ci * 1_000_000;
        const c = curves[ci] as Curve;
        let out = `${n(c.xs[i] as number)},${n(c.ys[i] as number)},${n(c.xs[i + 1] as number)},${n(c.ys[i + 1] as number)},${n(c.k[i] as number)},${n(c.k[i + 1] as number)}`;
        // A ford widens the river within FORD_REACH of it along the river (ground.ts fordAt): how far along it lies from here.
        if (fords) for (const fd of f.fords) if (fd.curve === ci && Math.abs(fd.s - (c.s[i] as number)) < 1) out += `f${n(fd.s - (c.s[i] as number))}`;
        // The river's end (riverEndEase) where it is near.
        if (fords) {
          const e0 = riverEndEase(f, ci, c.s[i] as number);
          const e1 = riverEndEase(f, ci, c.s[i + 1] as number);
          if (e0 < 1 || e1 < 1 || riverEndDistance(f, ci, c.s[i] as number) < 2) out += `e${n(riverEndDistance(f, ci, c.s[i] as number))}`;
        }
        return out;
      })
      .sort()
      .join(';');
  const sig = `${bumps(f.hills[h])}|${bumps(f.woods[h])}|${segs(f.river, f.riverNear[h], true)}|${segs(f.paths, f.pathNear[h], false)}`;
  list[h] = sig;
  return sig;
}

/** One point of the river's course: position (world units), width of the water there, distance along the river. */
export interface CoursePoint {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly s: number;
}
