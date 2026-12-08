/**
 * The fields as plots of land: one piece for each field hex, joined to the pieces of neighbouring
 * field hexes without meadow between them, each with its own outline that follows no hex.
 *
 * How a piece is made. The plane is bent a little by a smooth, fixed warp: every hex, by its col and
 * row alone (no seed, no state), pushes the land round its middle a short way and turns it a few
 * degrees, and these pushes are blended between neighbouring hexes. In the bent plane each hex keeps
 * the land nearest its middle, so the line between two pieces is one line, the same from both sides,
 * which wanders across the border of their hexes. Three pieces meet in a point, never four (the
 * hexes' own corners join three, and the warp is too gentle to fold). Each kind of land is weighed:
 * a field reaches a little way into plain beside it (more where other sides are given up, so a
 * piece keeps about a hex's area), never into a wood, a hill, a yard, the river or the building
 * ground, from which it keeps back. A lone field is one uneven plot.
 *
 * Round its outline each piece has a low bound: rough grass with stones and a low bank of earth,
 * uneven in width and broken by gaps. Between two pieces the bound lies on their shared line, half
 * on each; at the edge of the field land it lies inside the piece. The soil fills the rest.
 *
 * `plotAt` answers for one point: whose piece it is, how far in from the piece's outline (in the
 * bent plane: near enough world units), whether that outline is shared, and how wide the bound is
 * there. It is a pure function of the map and the point.
 */

import type { GameMap, TerrainId } from '../sim/index.ts';
import { hashInts, SALT } from './hash.ts';
import { hexAtWorld, UNIT_CORNERS, worldCentre } from './hex.ts';
import { valueNoise } from './noise.ts';

/** The warp: how far a hex pushes its land (world units, at most) and turns it (radians, at most). */
export const PLOT_PUSH = 0.09;
export const PLOT_TURN = 0.3;
/**
 * And a finer wander over it, fixed in the code: three waves on each axis, in other directions and
 * of other lengths (about two thirds of a hex), so that no stretch of a line keeps one direction for
 * long. Its strength is that of each wave (world units); the whole bends the land gently enough that
 * it never folds.
 */
export const PLOT_WANDER = 0.015;
/** The waves along the hex borders: their strength and how far they reach from a border (world units). */
export const EDGE_WAVE = 0.11;
const EDGE_REACH = 0.26;
/** Waves as (kx, ky, phase, share): sin(kx x + ky y + phase) * share. */
const WAVES_X = [9.1, 3.7, 0.3, 1, -4.3, 8.2, 1.9, 1, 6.3, -6.9, 4.1, 0.7] as const;
const WAVES_Y = [3.9, -8.8, 2.2, 1, 8.4, 4.6, 5.3, 1, -6.6, -6.1, 0.7, 0.7] as const;

function wave(x: number, y: number, w: readonly number[]): number {
  let v = 0;
  for (let i = 0; i < w.length; i += 4) v += Math.sin((w[i] as number) * x + (w[i + 1] as number) * y + (w[i + 2] as number)) * (w[i + 3] as number);
  return v;
}
/** The reach of one hex's push: it fades out over this distance from its middle (world units). */
const BLEND_REACH = 1.12;
/** How far a piece may reach into plain beside it, and how far it keeps back from other land. */
export const PLOT_SPILL = 0.1;
export const PLOT_KEEP = 0.12;
/** How far past its hex's edge a piece may reach at most, all of the warp and its reach together (tested). */
export const PIECE_PAST_HEX = 0.35;
/** Towards kept-back land the line wanders less (this share of the warp), so it never crosses the border. */
const KEEP_BEND = 0.45;
/** The bound's width on one side of an outline (world units): between two pieces (each side), and at the field land's edge. */
export const BOUND_SHARED = [0.014, 0.034] as const;
export const BOUND_OUTER = [0.03, 0.065] as const;
/** The bound's gaps: where its noise lies below the first value there is none; it is whole above the second. */
const GAP = [0.27, 0.33] as const;
/** The bound's rise at its crest (world units: one is about 20 m, so lower than a knee). */
export const BOUND_RISE = 0.012;

const ss = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** What `plotAt` finds at a point. Reused between calls. */
export interface PlotPoint {
  /** The field hex whose piece holds the point, or −1. */
  owner: number;
  /** Signed distance from the nearest piece's outline: inward positive (in `owner`'s piece), outside negative. */
  edge: number;
  /** Whether the outline nearest the point is shared with another piece. */
  shared: boolean;
  /** The bound's width on this side of the outline here (0 in a gap; outside a piece 0; far inside, at least BOUND_FAR in, its widest). */
  bound: number;
}

/** How far in from a piece's outline its bound's true width is worked out (world units, tested). */
export const BOUND_FAR = 0.2;

export function newPlotPoint(): PlotPoint {
  return { owner: -1, edge: -Infinity, shared: false, bound: 0 };
}

/** −1 land a field keeps back from, 0 open land, 1 field. */
type Kind = -1 | 0 | 1;

interface PlotModel {
  readonly cols: number;
  readonly rows: number;
  readonly kind: Int8Array;
  /** A field's reach into open land beside it, twice (its weight against open land); 0 for other hexes. */
  readonly weight: Float64Array;
  /** Whether a field piece may reach a point of this hex (the hex or a neighbour is a field). */
  readonly near: Uint8Array;
}

const models = new WeakMap<GameMap, PlotModel>();

/**
 * Open land a field may reach into a little: plain, and hill and wood too (a field cleared into a
 * wood's edge or up a hill's foot). The river, a ford, a yard, a settlement, a tar pit and the
 * building ground it keeps back from. That open land is one kind also means a piece never tells
 * whether hidden land beside it is plain, hill or wood.
 */
const kindOf = (t: TerrainId): Kind => (t === 'field' ? 1 : t === 'plain' || t === 'hill' || t === 'forest' ? 0 : -1);

/** The six neighbours of (col, row) in odd-row offset coordinates, as (col, row) pairs. */
function ring(col: number, row: number, out: Int32Array): Int32Array {
  const odd = row & 1;
  const d = odd ? RING_ODD : RING_EVEN;
  for (let k = 0; k < 6; k++) {
    out[k * 2] = col + (d[k * 2] as number);
    out[k * 2 + 1] = row + (d[k * 2 + 1] as number);
  }
  return out;
}
const RING_EVEN = [1, 0, 0, -1, -1, -1, -1, 0, -1, 1, 0, 1];
const RING_ODD = [1, 0, 1, -1, 0, -1, -1, 0, 0, 1, 1, 1];

function plotModel(map: GameMap): PlotModel {
  const hit = models.get(map);
  if (hit) return hit;
  const n = map.cols * map.rows;
  const kind = new Int8Array(n).fill(-1);
  for (const h of map.hexes) kind[h.row * map.cols + h.col] = kindOf(h.terrain);
  const at = (c: number, r: number): Kind => (c < 0 || r < 0 || c >= map.cols || r >= map.rows ? -1 : (kind[r * map.cols + c] as Kind));
  const weight = new Float64Array(n);
  const near = new Uint8Array(n);
  const nb = new Int32Array(12);
  for (const h of map.hexes) {
    const i = h.row * map.cols + h.col;
    const k = kind[i] as Kind;
    ring(h.col, h.row, nb);
    if (k !== 1) {
      for (let j = 0; j < 6; j++) if (at(nb[j * 2] as number, nb[j * 2 + 1] as number) === 1) near[i] = 1;
      continue;
    }
    near[i] = 1;
    // Reach into open land so far that the piece keeps about a hex's area for what it gives up elsewhere.
    let open = 0;
    let given = 0;
    for (let j = 0; j < 6; j++) {
      const t = at(nb[j * 2] as number, nb[j * 2 + 1] as number);
      if (t === 0) open++;
      else if (t === -1) given++;
    }
    weight[i] = open > 0 ? 2 * Math.min(PLOT_SPILL, (given * PLOT_KEEP) / open) : 0;
  }
  const model = { cols: map.cols, rows: map.rows, kind, weight, near };
  models.set(map, model);
  // The warp's wander makes some pieces larger and some smaller: measure each and move its line
  // towards open land in or out by the difference, twice.
  const p = newPlotPoint();
  for (let pass = 0; pass < 2; pass++) {
    const change: [number, number][] = [];
    for (const h of map.hexes) {
      if (h.terrain !== 'field') continue;
      const i = h.row * map.cols + h.col;
      ring(h.col, h.row, nb);
      let open = 0;
      for (let j = 0; j < 6; j++) if (at(nb[j * 2] as number, nb[j * 2 + 1] as number) === 0) open++;
      if (open === 0) continue;
      const area = pieceArea(map, h.index, p);
      change.push([i, (2 * 0.9 * (HEX_AREA - area)) / (open * HEX_SIDE)]);
    }
    for (const [i, dw] of change) weight[i] = (weight[i] as number) + dw;
  }
  return model;
}

const HEX_AREA = Math.sqrt(3) / 2;
const HEX_SIDE = 1 / Math.sqrt(3);

/** The area of a field hex's piece, its bound included, from its outline seen from its middle (a piece is star-shaped round it). */
export function pieceArea(map: GameMap, index: number, p: PlotPoint = newPlotPoint()): number {
  const ring = pieceOutline(map, index, 64, p);
  let area = 0;
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k] as { x: number; y: number };
    const b = ring[(k + 1) % ring.length] as { x: number; y: number };
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) / 2;
}

/** Points on the outline of a field hex's piece, `n` of them round its middle (world coordinates). */
const boxes = new WeakMap<GameMap, Map<number, { x0: number; y0: number; x1: number; y1: number }>>();
/** Lobes of a piece narrower than the outline's rays can tell stay inside the box by this margin (world units). */
const BOX_MARGIN = 0.04;

/** The box round field hex `index`'s piece, world units (from its outline, with a margin; remembered). */
export function pieceBox(map: GameMap, index: number): { x0: number; y0: number; x1: number; y1: number } {
  let all = boxes.get(map);
  if (!all) {
    all = new Map();
    boxes.set(map, all);
  }
  const hit = all.get(index);
  if (hit) return hit;
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const q of pieceOutline(map, index, 96)) {
    box.x0 = Math.min(box.x0, q.x - BOX_MARGIN);
    box.y0 = Math.min(box.y0, q.y - BOX_MARGIN);
    box.x1 = Math.max(box.x1, q.x + BOX_MARGIN);
    box.y1 = Math.max(box.y1, q.y + BOX_MARGIN);
  }
  all.set(index, box);
  return box;
}

export function pieceOutline(map: GameMap, index: number, n: number, p: PlotPoint = newPlotPoint()): { x: number; y: number }[] {
  const col = index % map.cols;
  const row = Math.floor(index / map.cols);
  const c = worldCentre(col, row);
  const out: { x: number; y: number }[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    let lo = 0;
    let hi = 0.85;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (plotAt(map, c.x + dx * mid, c.y + dy * mid, p) && p.owner === index) lo = mid;
      else hi = mid;
    }
    out.push({ x: c.x + dx * lo, y: c.y + dy * lo });
  }
  return out;
}

/**
 * What the warp needs of one hex, worked out once: its middle, its push (a shift and a turn) and the
 * twelve borders round it with their waves (its own six, and the six leaving its corners), each as
 * ax, ay, dx, dy (its ends in one order), 1/len², nx, ny, and the wave's two shares.
 */
interface HexWarp {
  readonly x: number;
  readonly y: number;
  readonly sx: number;
  readonly sy: number;
  readonly cos: number;
  readonly sin: number;
  readonly borders: Float64Array;
}
const BORDER = 9;
const hexWarps = new Map<number, HexWarp>();

function hexWarp(col: number, row: number): HexWarp {
  const key = (col + 1024) * 4096 + (row + 1024);
  const hit = hexWarps.get(key);
  if (hit) return hit;
  const c = worldCentre(col, row);
  const a = (hashInts(col, row, SALT.field, 101) / 4294967296) * Math.PI * 2;
  const m = PLOT_PUSH * (0.35 + 0.65 * (hashInts(col, row, SALT.field, 102) / 4294967296));
  const t = PLOT_TURN * ((hashInts(col, row, SALT.field, 103) / 4294967296) * 2 - 1);
  const borders = new Float64Array(12 * BORDER);
  for (let k = 0; k < 6; k++) {
    const u = UNIT_CORNERS[k] as { x: number; y: number };
    const v = UNIT_CORNERS[(k + 1) % 6] as { x: number; y: number };
    const ax = c.x + u.x;
    const ay = c.y + u.y;
    // The border between this hex and the one across it, and the border leaving corner u outwards.
    borderInto(borders, k * 2, ax, ay, c.x + v.x, c.y + v.y);
    borderInto(borders, k * 2 + 1, ax, ay, ax + u.x, ay + u.y);
  }
  const w: HexWarp = { x: c.x, y: c.y, sx: Math.cos(a) * m, sy: Math.sin(a) * m, cos: Math.cos(t), sin: Math.sin(t), borders };
  hexWarps.set(key, w);
  return w;
}

/** One border's numbers into slot `k` of `out` (see HexWarp). Its wave is drawn from its middle, so both sides see the same one. */
function borderInto(out: Float64Array, k: number, ax: number, ay: number, bx: number, by: number): void {
  if (ax > bx + 1e-6 || (Math.abs(ax - bx) <= 1e-6 && ay > by)) {
    const tx = ax;
    const ty = ay;
    ax = bx;
    ay = by;
    bx = tx;
    by = ty;
  }
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  const mx = Math.round((ax + bx) * 8);
  const my = Math.round((ay + by) * 8);
  const h1 = hashInts(mx, my, SALT.field, 111) / 4294967296;
  const h2 = hashInts(mx, my, SALT.field, 112) / 4294967296;
  const o = k * BORDER;
  out[o] = ax;
  out[o + 1] = ay;
  out[o + 2] = dx;
  out[o + 3] = dy;
  out[o + 4] = 1 / (len * len);
  out[o + 5] = -dy / len;
  out[o + 6] = dx / len;
  out[o + 7] = (h1 < 0.5 ? -1 : 1) * (0.65 + 0.7 * Math.abs(h1 - 0.5));
  out[o + 8] = (h2 - 0.5) * 0.9;
}

const warpScratch = new Float64Array(2);
/** The distance between two rows of hex middles. */
const ROW_STEP = 1.5 / Math.sqrt(3);
const ringA = new Int32Array(12);

/** The point (wx, wy) in the bent plane, into `out`. */
export function plotWarp(wx: number, wy: number, out: Float64Array = warpScratch): Float64Array {
  const { col, row } = hexAtWorld(wx, wy);
  ring(col, row, ringA);
  let sum = 0;
  let px = 0;
  let py = 0;
  for (let k = -1; k < 6; k++) {
    const h = hexWarp(k < 0 ? col : (ringA[k * 2] as number), k < 0 ? row : (ringA[k * 2 + 1] as number));
    const dx = wx - h.x;
    const dy = wy - h.y;
    const d = (dx * dx + dy * dy) / (BLEND_REACH * BLEND_REACH);
    if (d >= 1) continue;
    const w = (1 - d) * (1 - d);
    sum += w;
    px += w * (h.sx + (h.cos * dx - h.sin * dy - dx));
    py += w * (h.sy + (h.sin * dx + h.cos * dy - dy));
  }
  px = px / sum + PLOT_WANDER * wave(wx, wy, WAVES_X);
  py = py / sum + PLOT_WANDER * wave(wx, wy, WAVES_Y);
  // Along each hex border, a wave that pushes the land across it one way in one part and the other
  // way in the next, fading out away from the border and to nothing at its two corners: the line
  // between two cells then crosses their border at a slant instead of running along it.
  const b = hexWarp(col, row).borders;
  for (let k = 0; k < 12; k++) {
    const o = k * BORDER;
    const rx = wx - (b[o] as number);
    const ry = wy - (b[o + 1] as number);
    const t = (rx * (b[o + 2] as number) + ry * (b[o + 3] as number)) * (b[o + 4] as number);
    if (t <= 0 || t >= 1) continue;
    const nx = b[o + 5] as number;
    const ny = b[o + 6] as number;
    const d = rx * nx + ry * ny;
    if (d >= EDGE_REACH || d <= -EDGE_REACH) continue;
    // Flat at both corners (where three borders' waves meet), so the bent land never folds there.
    const profile = ((b[o + 7] as number) * Math.sin(2 * Math.PI * t) + (b[o + 8] as number) * Math.sin(3 * Math.PI * t)) * Math.sin(Math.PI * t);
    const fall = 1 - (d * d) / (EDGE_REACH * EDGE_REACH);
    const push = EDGE_WAVE * profile * fall * fall;
    px += nx * push;
    py += ny * push;
  }
  out[0] = wx + px;
  out[1] = wy + py;
  return out;
}

function kindAt(m: PlotModel, c: number, r: number): Kind {
  return c < 0 || r < 0 || c >= m.cols || r >= m.rows ? -1 : (m.kind[r * m.cols + c] as Kind);
}
function weightAt(m: PlotModel, c: number, r: number): number {
  return c < 0 || r < 0 || c >= m.cols || r >= m.rows ? 0 : (m.weight[r * m.cols + c] as number);
}

/** The bound's width on one side of an outline at (wx, wy): uneven, and none in a gap. */
export function boundWidth(wx: number, wy: number, shared: boolean): number {
  const [lo, hi] = shared ? BOUND_SHARED : BOUND_OUTER;
  const width = lo + (hi - lo) * valueNoise(wx * 5.3, wy * 5.3, 211);
  const gap = valueNoise(wx * 2.9 + 17.1, wy * 2.9, 223) * 0.6 + valueNoise(wx * 6.1, wy * 6.1 + 3.7, 227) * 0.4;
  return width * ss(GAP[0], GAP[1], gap);
}

/** The hexes round a point that may hold it or bound its cell: the one under it, its ring and the next ring. */
const AROUND: readonly (readonly [number, number])[] = (() => {
  const out: [number, number][] = [];
  // Axial offsets within two steps.
  for (let dq = -2; dq <= 2; dq++) for (let dr = -2; dr <= 2; dr++) if (Math.abs(dq) <= 2 && Math.abs(dr) <= 2 && Math.abs(dq + dr) <= 2) out.push([dq, dr]);
  return out;
})();

/** What the cells round a point say, filled by `cellsAround` (one scratch, reused). */
const around = {
  qx: 0,
  qy: 0,
  /** The point bent less, for the line towards kept-back land. */
  kx: 0,
  ky: 0,
  /** The fields round the point: their col, row and squared distance in the bent plane. */
  n: 0,
  fc: new Int32Array(AROUND.length),
  fr: new Int32Array(AROUND.length),
  fd: new Float64Array(AROUND.length),
  /** The fields' reach into open land, blended between them by distance (twice, as a weight). */
  spill: 0,
  /** The nearest open land's middle and the nearest kept-back land's middle (squared distance, col, row). */
  o: Infinity,
  oc: 0,
  or: 0,
  k: Infinity,
  kc: 0,
  kr: 0,
};

/** Fills `around` for (wx, wy). */
function cellsAround(m: PlotModel, wx: number, wy: number): void {
  const q = plotWarp(wx, wy);
  const qx = q[0] as number;
  const qy = q[1] as number;
  around.qx = qx;
  around.qy = qy;
  const kx = wx + (qx - wx) * KEEP_BEND;
  const ky = wy + (qy - wy) * KEEP_BEND;
  around.kx = kx;
  around.ky = ky;
  around.n = 0;
  around.o = Infinity;
  around.k = Infinity;
  const under = hexAtWorld(qx, qy);
  const r0 = under.row;
  const q0 = under.col - (r0 - (r0 & 1)) / 2;
  let spillSum = 0;
  let spillW = 0;
  for (const [dq, dr] of AROUND) {
    const r = r0 + dr;
    const c = q0 + dq + (r - (r & 1)) / 2;
    const px = c + (r & 1 ? 0.5 : 0);
    const py = r * ROW_STEP;
    const d = (qx - px) ** 2 + (qy - py) ** 2;
    const kind = kindAt(m, c, r);
    if (kind === 1) {
      const b = d / (BLEND_REACH * BLEND_REACH);
      if (b < 1) {
        spillW += (1 - b) * (1 - b);
        spillSum += (1 - b) * (1 - b) * weightAt(m, c, r);
      }
      around.fc[around.n] = c;
      around.fr[around.n] = r;
      around.fd[around.n] = d;
      around.n++;
    } else if (kind === 0) {
      if (d < around.o) {
        around.o = d;
        around.oc = c;
        around.or = r;
      }
    } else {
      const dk = (kx - px) ** 2 + (ky - py) ** 2;
      if (dk < around.k) {
        around.k = dk;
        around.kc = c;
        around.kr = r;
      }
    }
  }
  around.spill = spillW > 0 ? spillSum / spillW : 0;
}

/**
 * The signed distance from the outline of the piece of the field at (col, row), whose squared
 * distance in the bent plane is `dh`: to the line shared with each other field, to the line towards
 * open land (moved out by the fields' reach) and to the line towards kept-back land (moved in by
 * PLOT_KEEP). The nearest of them, and whether it is a shared line, into `edgeOut`.
 */
const edgeOut = { edge: 0, shared: false };
function edgeOf(hc: number, hr: number, dh: number): void {
  const h = worldCentre(hc, hr);
  const apart = (c: number, r: number): number => 2 * Math.hypot(c + (r & 1 ? 0.5 : 0) - h.x, r * ROW_STEP - h.y);
  let edge = Infinity;
  let shared = false;
  for (let i = 0; i < around.n; i++) {
    const c = around.fc[i] as number;
    const r = around.fr[i] as number;
    if (c === hc && r === hr) continue;
    const e = ((around.fd[i] as number) - dh) / apart(c, r);
    if (e < edge) {
      edge = e;
      shared = true;
    }
  }
  if (around.o !== Infinity) {
    const e = (around.o - (dh - around.spill)) / apart(around.oc, around.or);
    if (e < edge) {
      edge = e;
      shared = false;
    }
  }
  if (around.k !== Infinity) {
    const dk = (around.kx - h.x) ** 2 + (around.ky - h.y) ** 2;
    const e = (around.k - (dk + 2 * PLOT_KEEP)) / apart(around.kc, around.kr);
    if (e < edge) {
      edge = e;
      shared = false;
    }
  }
  edgeOut.edge = edge;
  edgeOut.shared = shared;
}

/**
 * Fills `out` for world point (wx, wy): whose piece it is, how far in from the outline, whether the
 * outline is shared, and the bound's width there. Returns whether a piece holds the point. Far from
 * any field it answers at once.
 *
 * Between two fields the line is the plain one of the bent plane (the same from both sides). Towards
 * open land the fields' side is moved out by their reach (blended between neighbouring fields, so
 * the outline has no step); towards kept-back land it is moved in.
 */
export function plotAt(map: GameMap, wx: number, wy: number, out: PlotPoint): boolean {
  const m = plotModel(map);
  out.owner = -1;
  out.edge = -Infinity;
  out.shared = false;
  out.bound = 0;
  const here = hexAtWorld(wx, wy);
  if (here.col < 0 || here.row < 0 || here.col >= m.cols || here.row >= m.rows || !m.near[here.row * m.cols + here.col]) return false;
  cellsAround(m, wx, wy);
  if (around.n === 0) return false;
  // The nearest field in the bent plane: the only one whose piece may hold the point.
  let best = 0;
  for (let i = 1; i < around.n; i++) if ((around.fd[i] as number) < (around.fd[best] as number)) best = i;
  const hc = around.fc[best] as number;
  const hr = around.fr[best] as number;
  edgeOf(hc, hr, around.fd[best] as number);
  out.edge = edgeOut.edge;
  out.shared = edgeOut.shared;
  if (out.edge <= 0) return false;
  // Far inside, the bound is given as its widest: no use of it can tell that from its true width
  // there (all compare the edge with the bound plus less than BOUND_FAR − the widest bound), and
  // the noise it costs is spared on most of the soil.
  out.bound = out.edge < BOUND_FAR ? boundWidth(wx, wy, out.shared) : (out.shared ? BOUND_SHARED : BOUND_OUTER)[1];
  out.owner = hr * m.cols + hc;
  return true;
}

/**
 * The signed distance of (wx, wy) from the outline of field hex `index`'s piece: positive inside it
 * (equal to `plotAt`'s edge there), negative outside, as far as the cells round the point tell.
 */
export function pieceSigned(map: GameMap, index: number, wx: number, wy: number): number {
  const m = plotModel(map);
  const hc = index % m.cols;
  const hr = Math.floor(index / m.cols);
  cellsAround(m, wx, wy);
  const h = worldCentre(hc, hr);
  edgeOf(hc, hr, (around.qx - h.x) ** 2 + (around.qy - h.y) ** 2);
  return edgeOut.edge;
}

/** Whether a piece's soil holds the point, at least `inset` in from its bound. */
export function onSoil(map: GameMap, wx: number, wy: number, inset = 0, owner = -1, p: PlotPoint = scratchPoint): boolean {
  if (!plotAt(map, wx, wy, p)) return false;
  if (owner >= 0 && p.owner !== owner) return false;
  return p.edge >= p.bound + inset;
}

/** How far the point lies from field land (0 on a piece or its bound; Infinity far from any). */
export function plotClearance(map: GameMap, wx: number, wy: number, p: PlotPoint = scratchPoint): number {
  if (plotAt(map, wx, wy, p)) return 0;
  return -p.edge;
}

const scratchPoint = newPlotPoint();

/**
 * The bound's shape at a point, from `plotAt`: 0 off it, rising to 1 at its crest where it is widest. Between two pieces
 * the crest lies on their shared line; at the field land's edge in the middle of the bound.
 */
export function boundProfile(p: PlotPoint): number {
  if (p.bound <= 0 || p.edge < 0 || p.edge > p.bound) return 0;
  const t = p.shared ? 1 - p.edge / p.bound : 1 - Math.abs(p.edge / p.bound - 0.5) * 2;
  // A narrow stretch (towards a gap) is lower too, so the bound never stands up steeply.
  return ss(0, 1, t) * Math.min(1, p.bound / (p.shared ? BOUND_SHARED[1] : BOUND_OUTER[1]));
}
