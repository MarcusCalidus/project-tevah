/**
 * The map's large features, worked out once per map from its hexes: the winding river, the worn
 * paths from home, the masses of hills and woods, and each field's plot. Pure data in world units
 * (see hex.ts), no canvas. The ground model (ground.ts) reads them per pixel; the painter and the
 * layers read them to place things.
 *
 * Everything is deterministic: it depends on the map and on hashes of hex positions only.
 */

import type { GameMap, TerrainId } from '../sim/index.ts';
import { DIRECTION_ANGLES, worldCentre } from './hex.ts';
import type { Point } from './hex.ts';
import { hashInts, SALT, Variation } from './hash.ts';
import { buildingGround } from './site.ts';
import { riverLinks } from './water.ts';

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
  curves.forEach((c, ci) => {
    for (let i = 0; i + 1 < c.xs.length; i++) {
      const mx = ((c.xs[i] as number) + (c.xs[i + 1] as number)) / 2;
      const my = ((c.ys[i] as number) + (c.ys[i + 1] as number)) / 2;
      const len = Math.hypot((c.xs[i + 1] as number) - (c.xs[i] as number), (c.ys[i + 1] as number) - (c.ys[i] as number));
      for (const hex of map.hexes) {
        const h = worldCentre(hex.col, hex.row);
        if (Math.abs(h.x - mx) > reach + len || Math.abs(h.y - my) > reach + len) continue;
        if (Math.hypot(h.x - mx, h.y - my) <= reach + len / 2) (out[hex.index] as number[]).push(ci * 1_000_000 + i);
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
}

export function newNear(): Near {
  return { d: Infinity, side: 1, s: 0, k: 0, curve: -1 };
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
    }
  }
}

// ----- The river -----

/** How far the river's line may drift sideways from a hex's middle, and along a shared edge. */
export const RIVER_DRIFT_CENTRE = 0.17;
export const RIVER_DRIFT_EDGE = 0.1;
/** How far beyond the map's rim the river runs on, so that it leaves the map. */
export const RIVER_RUN_OUT = 0.6;

const isRiver = (t: TerrainId | undefined): boolean => t === 'water' || t === 'ford';

/** The river hexes in order along each river, from one end to the other. */
function riverChains(map: GameMap): number[][] {
  const seen = new Set<number>();
  const chains: number[][] = [];
  const links = map.hexes.map((h) => riverLinks(map, h.index));
  const ends = map.hexes.filter((h) => isRiver(h.terrain) && (links[h.index] ?? []).some((on, d) => on && neighbourAt(map, h.index, d) < 0));
  const starts = [...ends, ...map.hexes.filter((h) => isRiver(h.terrain))];
  for (const start of starts) {
    if (seen.has(start.index)) continue;
    const chain = [start.index];
    seen.add(start.index);
    for (;;) {
      const cur = chain[chain.length - 1] as number;
      let next = -1;
      for (let d = 0; d < 6; d++) {
        const n = neighbourAt(map, cur, d);
        if (n >= 0 && (links[cur] ?? [])[d] && !seen.has(n) && isRiver(map.hexes[n]?.terrain)) {
          next = n;
          break;
        }
      }
      if (next < 0) break;
      chain.push(next);
      seen.add(next);
    }
    chains.push(chain);
  }
  return chains;
}

/** The point where the river leaves hex `index` off the map, run on beyond the rim; null if it does not. */
function runOut(map: GameMap, index: number): Point | null {
  const hex = map.hexes[index];
  if (!hex) return null;
  const links = riverLinks(map, index);
  for (let d = 0; d < 6; d++) {
    if (links[d] && neighbourAt(map, index, d) < 0) {
      const c = worldCentre(hex.col, hex.row);
      const a = DIRECTION_ANGLES[d] as number;
      return { x: c.x + Math.cos(a) * (0.5 + RIVER_RUN_OUT), y: c.y + Math.sin(a) * (0.5 + RIVER_RUN_OUT) };
    }
  }
  return null;
}

function riverCurve(map: GameMap, chain: readonly number[]): Curve {
  const pts: Point[] = [];
  const centre = (i: number): Point => {
    const h = map.hexes[i] as { col: number; row: number };
    return worldCentre(h.col, h.row);
  };
  const first = runOut(map, chain[0] as number);
  if (first) pts.push(first);
  chain.forEach((index, k) => {
    const h = map.hexes[index] as { col: number; row: number };
    const v = new Variation(hashInts(h.col, h.row, SALT.water));
    const c = centre(index);
    const prev = k > 0 ? centre(chain[k - 1] as number) : (pts[0] ?? c);
    const next = k + 1 < chain.length ? centre(chain[k + 1] as number) : (runOut(map, index) ?? c);
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const drift = v.range(-RIVER_DRIFT_CENTRE, RIVER_DRIFT_CENTRE);
    pts.push({ x: c.x - (dy / len) * drift, y: c.y + (dx / len) * drift });
    if (k + 1 < chain.length) {
      // The shared edge's midpoint, drifted along the edge.
      const n = centre(chain[k + 1] as number);
      const mx = (c.x + n.x) / 2;
      const my = (c.y + n.y) / 2;
      const ex = -(n.y - c.y);
      const ey = n.x - c.x;
      const el = Math.hypot(ex, ey) || 1;
      const ed = v.range(-RIVER_DRIFT_EDGE, RIVER_DRIFT_EDGE);
      pts.push({ x: mx + (ex / el) * ed, y: my + (ey / el) * ed });
    }
  });
  const last = runOut(map, chain[chain.length - 1] as number);
  if (last && chain.length > 1) pts.push(last);
  if (pts.length === 1) pts.push({ x: (pts[0] as Point).x + 0.001, y: (pts[0] as Point).y });
  return catmullRom(pts, 10);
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

function walkTree(map: GameMap, from: number): { cost: Float64Array; prev: Int32Array } {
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
      const step = hull.has(nb) && nb !== map.ark ? Infinity : WALK[map.hexes[nb]?.terrain ?? 'water'];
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

function pathCurves(map: GameMap): Curve[] {
  const { cost, prev } = walkTree(map, map.home);
  const centre = (i: number): Point => {
    const h = map.hexes[i] as { col: number; row: number };
    return worldCentre(h.col, h.row);
  };
  const routes: { hexes: number[]; end: Point }[] = [];
  const reachable = (i: number): boolean => (cost[i] as number) < Infinity;
  // Fields near home: the path runs to the best neighbour, then ends at the field's edge.
  for (const f of map.fields) {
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
    const tail = across >= 0 && WALK[map.hexes[across]?.terrain ?? 'water'] < Infinity ? [across] : [];
    const hexes = [...way, ...tail];
    routes.push({ hexes, end: centre(hexes[hexes.length - 1] as number) });
  }
  const net = pathNetworkOf(map, routes, centre);
  pathNetworkCache.set(map, net);
  return networkCurves(net);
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
    curves.push(catmullRom(run.map((i) => net.points[i] as Point), 10, ghost(run[0] as number, run[1] as number), ghost(run[n - 1] as number, run[n - 2] as number)));
  };
  for (const v of [...starts, ...adj.keys()]) for (const u of adj.get(v) ?? []) if (!used.has(key(v, u))) walk(v, u);
  return curves;
}

/** The worn paths' network of a map (for tests: no point joins more than three ways). */
export function pathNetwork(map: GameMap): PathNetwork {
  return pathNetworkCache.get(map) ?? (features(map), pathNetworkCache.get(map) as PathNetwork);
}

const pathNetworkCache = new WeakMap<GameMap, PathNetwork>();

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

function massBumps(map: GameMap, terrain: TerrainId, salt: number, height: readonly [number, number]): Bump[][] {
  const own: Bump[][] = map.hexes.map(() => []);
  for (const hex of map.hexes) {
    if (hex.terrain !== terrain) continue;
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
  readonly fords: readonly { curve: number; s: number }[];
  readonly paths: readonly Curve[];
  readonly pathNear: readonly (readonly number[])[];
  readonly hills: readonly (readonly Bump[])[];
  readonly woods: readonly (readonly Bump[])[];
  readonly plots: readonly (Plot | null)[];
}

const cache = new WeakMap<GameMap, Features>();

export function features(map: GameMap): Features {
  const hit = cache.get(map);
  if (hit) return hit;
  const river = riverChains(map).map((chain) => riverCurve(map, chain));
  const fords: { curve: number; s: number }[] = [];
  const near = newNear();
  const riverNear = bucket(map, river, 0.95);
  for (const h of map.hexes) {
    if (h.terrain !== 'ford') continue;
    const c = worldCentre(h.col, h.row);
    nearest(river, riverNear[h.index] ?? [], c.x, c.y, near);
    if (near.curve >= 0) fords.push({ curve: near.curve, s: near.s });
  }
  const paths = pathCurves(map);
  const out: Features = {
    river,
    riverNear,
    fords,
    paths,
    pathNear: bucket(map, paths, 0.8),
    hills: massBumps(map, 'hill', SALT.hill, HILL_HEIGHT),
    woods: massBumps(map, 'forest', SALT.trees, [1, 1]),
    plots: plots(map),
  };
  cache.set(map, out);
  return out;
}

/** One point of the river's course: position (world units), width of the water there, distance along the river. */
export interface CoursePoint {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly s: number;
}
