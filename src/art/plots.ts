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
import { showLand } from './features.ts';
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
export const PLOT_WANDER = 0;
/** The waves along the hex borders: their strength and how far they reach from a border (world units). */
export const EDGE_WAVE = 0.11;
const EDGE_REACH = 0.34;
/** The share of the faint second bend in a border's wave (the first is one bow). */
const EDGE_SECOND = 0.35;
/** Along a border that is not between two fields, the bow alone, this much of it (the land's edge bends, never in S). */
const OUTER_BOW = 0;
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
/** How round the field land's edge turns from one neighbour's line to the next (world units: the smooth minimum's width). */
export const OUTER_ROUND = 0.1;
/** How far the field land's edge towards open land swells out and draws in (world units, at most). */
export const OUTER_LOBE = 0.03;
/**
 * Towards open land each field's land is a rough four- or five-sided shape, as worked plots are, not
 * a round one (round ovals before the third round of step 24 summed to discs and beans): its sides
 * run straight over their middle and its corners are rounded over PLOT_CORNER. A plot is ploughed
 * long: its long sides' normals stand half-way between two of the hex's side normals (30 degrees
 * off each, turned by up to PLOT_TURN_JITTER), so where a long side crosses a hex border it crosses
 * steeply; its ends stand square to them, parallel to a hex border but PLOT_SIDE[1]'s distance out,
 * clear of the border's band. Each side lies at the weight's distance divided by its share
 * (PLOT_SIDE: long sides, ends), varied by PLOT_SIDE_VARY; one plot in PLOT_FIFTH has a fifth side
 * cutting a corner, its normal again half-way between two hex side normals.
 */
const PLOT_CORNER = 0.07;
const PLOT_TURN_JITTER = (3 * Math.PI) / 180;
const PLOT_SIDE = [1.51, 0.855] as const;
const PLOT_SIDE_VARY = [0.05, 0.03] as const;
const PLOT_FIFTH = 0.5;
/** A plot's shape reaches no further from its middle than this (world units; its rectangle's corners lie at about 0.71). */
const PLOT_REACH = 0.78;
/** Its noise's cells per world unit: long enough that the bends never straighten the line (its curve stays below a piece's own). */
const LOBE_CELLS = 0.9;
/** How broadly the shapes of neighbouring fields join into one field land (world units: the smooth union's width; 0.3 before the third round, which made a cluster one blob). */
const FIELDS_JOIN = 0.1;
/** Between these distances from the middle of the nearest open hex (world units) the field land's edge lifts away, by OPEN_LIFT. */
const OPEN_NEAR = [0.95, 1.35] as const;
const OPEN_LIFT = 0.5;
/** The radius of a piece's land towards open land before its area is evened out (world units: a circle of a hex's area has 0.525). */
const PLOT_RADIUS = 0.53;
/** Towards kept-back land the line wanders less (this share of the warp), so it never crosses the border. */
const KEEP_BEND = 0.45;
/** The bound's width on one side of an outline (world units): between two pieces (each side), and at the field land's edge. */
export const BOUND_SHARED = [0.014, 0.034] as const;
export const BOUND_OUTER = [0.03, 0.065] as const;
/** The bound's gaps: where its noise lies below the first value there is none; it is whole above the second. */
const GAP = [0.29, 0.35] as const;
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

/**
 * Where a plot's rows begin, in from its outline (world units): past the widest bound, at one distance
 * all round, so the rows stop in a clean line and the headland between them and the bound is as wide
 * as the bound leaves it. Furrows are painted from here (art/ground.ts) and crop rows stand from here
 * (render/crops.ts); a person at work on the field stands short of it (art/placement.ts HEADLAND).
 */
export const ROWS_FROM = 0.08;
/** Over this much (world units) the furrows come up from flat soil to their full depth at ROWS_FROM. */
export const ROWS_EASE = 0.012;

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
  /** Which hexes are shown (1) to the plots; null: every hex. */
  readonly shown: Uint8Array | null;
  /** Per hex, how often its piece has changed with what is shown (`showPlots`). */
  readonly versions: Uint32Array;
  /** The weights before each area pass and after the last (AREA_PASSES + 1 of them), so the next model measures again only the pieces whose land changed. */
  readonly passes: readonly Float64Array[];
}

const models = new WeakMap<GameMap, PlotModel>();

/**
 * Tells the plots which hexes are shown, and returns the field hexes whose piece changed with it
 * (their outline, bound or furrows may now be drawn otherwise). A hex that is not shown counts as
 * open land, whatever it is, and a field that is not shown has no piece and joins nothing: so no
 * piece's shape tells anything of hidden land (blocker 1 of the review of step 24). Every reader of
 * the plots (the ground, its heights, the bound and banks, the crops, the placements, picking and
 * the planning view) takes this one answer. Until it is first called every hex counts as shown.
 * Calling it again with the same hexes costs a pass over the map and changes nothing.
 *
 * The rest of the land's features follow the same hexes (features.ts `showLand`, step 26i): the
 * river, the masses and the worn paths as far as they may be told. Which hexes they changed on is
 * told by features.ts `landVersion`.
 */
export function showPlots(map: GameMap, shown: (hex: number) => boolean): readonly number[] {
  showLand(map, shown);
  const old = plotModel(map);
  const mask = new Uint8Array(map.cols * map.rows);
  for (const h of map.hexes) mask[h.row * map.cols + h.col] = shown(h.index) ? 1 : 0;
  if (old.shown ? sameBytes(old.shown, mask) : mask.every((v) => v === 1)) return [];
  // Only the kinds of the hexes shape the pieces: a newly shown hex of open land (or a hidden one
  // that was open land) leaves every piece as it was, and the model is kept (no rebuild, no cost).
  let same = true;
  for (const h of map.hexes) {
    const i = h.row * map.cols + h.col;
    if ((mask[i] ? kindOf(h.terrain) : 0) !== old.kind[i]) {
      same = false;
      break;
    }
  }
  if (same) {
    models.set(map, { ...old, shown: mask });
    return [];
  }
  const next = buildModel(map, mask, old.versions, old);
  // A piece's outline is made from the kinds of the hexes up to two rings round the point (in the
  // bent plane) and the weights of the fields among them; its weight from its own area. A field
  // whose neighbourhood out to PIECE_REACH rings changed in kind, or whose weight or a near field's
  // weight changed, has a new piece.
  const changed: number[] = [];
  const nb = new Int32Array(12);
  for (const h of map.hexes) {
    const i = h.row * map.cols + h.col;
    if ((old.kind[i] as number) !== 1 && (next.kind[i] as number) !== 1) continue;
    let moved = old.kind[i] !== next.kind[i] || Math.abs((old.weight[i] as number) - (next.weight[i] as number)) > WEIGHT_STILL;
    const seen = new Set<number>([i]);
    let front = [i];
    for (let r = 0; r < PIECE_REACH && !moved; r++) {
      const grown: number[] = [];
      for (const k of front) {
        ring(k % map.cols, Math.floor(k / map.cols), nb);
        for (let j = 0; j < 6; j++) {
          const c = nb[j * 2] as number;
          const rr = nb[j * 2 + 1] as number;
          if (c < 0 || rr < 0 || c >= map.cols || rr >= map.rows) continue;
          const n = rr * map.cols + c;
          if (seen.has(n)) continue;
          seen.add(n);
          grown.push(n);
          if (old.kind[n] !== next.kind[n] || Math.abs((old.weight[n] as number) - (next.weight[n] as number)) > WEIGHT_STILL) moved = true;
        }
      }
      front = grown;
    }
    if (moved) {
      changed.push(i);
      next.versions[i] = (next.versions[i] as number) + 1;
    }
  }
  return changed;
}

/** Whether hex `index` counts as shown to the plots (`showPlots`; every hex until it is first called). */
export function shownToPlots(map: GameMap, index: number): boolean {
  const m = plotModel(map);
  return !m.shown || m.shown[index] === 1;
}

/** How often the piece of field hex `index` has changed with what is shown: a reader keeps the number it drew with and draws again when it differs. */
export function pieceVersion(map: GameMap, index: number): number {
  return plotModel(map).versions[index] ?? 0;
}

/**
 * The weight of field hex `index` exactly as `plotAt` reads it now (0 for a hex that is no shown
 * field). A piece's version stays when its weight moves by less than `WEIGHT_STILL`, while `plotAt`
 * already reads the new weight: a reader that keeps answers of `plotAt` itself (not a drawing made
 * with a version) keys them on this, so that what it keeps is what `plotAt` would answer now.
 */
export function pieceWeight(map: GameMap, index: number): number {
  return plotModel(map).weight[index] ?? 0;
}

/**
 * A number that changes whenever the piece of hex `index` or of one of its six neighbours changes:
 * what stands on a hex keeps clear of the pieces that reach onto it, so a reader that keys its
 * things by this number places them again when one does.
 */
export function piecesAround(map: GameMap, index: number): number {
  const m = plotModel(map);
  const col = index % map.cols;
  const row = Math.floor(index / map.cols);
  const nb = ring(col, row, aroundRing);
  let sum = m.versions[index] ?? 0;
  for (let j = 0; j < 6; j++) {
    const c = nb[j * 2] as number;
    const r = nb[j * 2 + 1] as number;
    if (c >= 0 && r >= 0 && c < map.cols && r < map.rows) sum += m.versions[r * map.cols + c] as number;
  }
  return sum;
}
const aroundRing = new Int32Array(12);

/** How many rings round a field the land is read that can change its piece (two round a point of it, and one more for its own reach). */
const PIECE_REACH = 3;
/** A weight that moves by less than this (world units, a fifth of a millimetre) leaves its piece as drawn: the evening out of the areas ripples on far out, ever less. */
const WEIGHT_STILL = 1e-5;

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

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
  return models.get(map) ?? buildModel(map, null, new Uint32Array(map.cols * map.rows));
}

/** The plots of a map for the hexes `shown` (null: all), set as the map's from now on. */
function buildModel(map: GameMap, shown: Uint8Array | null, versions: Uint32Array, old: PlotModel | null = null): PlotModel {
  const n = map.cols * map.rows;
  const kind = new Int8Array(n).fill(-1);
  for (const h of map.hexes) {
    const i = h.row * map.cols + h.col;
    kind[i] = shown && !shown[i] ? 0 : kindOf(h.terrain);
  }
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
    // The radius of its land towards open land: about a hex's, more where it gives land up elsewhere.
    weight[i] = PLOT_RADIUS + (open > 0 ? Math.min(PLOT_SPILL, (given * PLOT_KEEP) / open) : 0);
  }
  const passes: Float64Array[] = [];
  const model = { cols: map.cols, rows: map.rows, kind, weight, near, shown, versions, passes };
  models.set(map, model);
  // Only a piece whose land within AREA_DEPENDS rings changed (a hex's kind, or a weight before this
  // pass) measures to another area: the others take the old model's step for the pass as it was, so
  // the result is the same as measuring every piece again (tests/unit/render/rebuild.test.ts).
  const reuse = old && old.cols === map.cols && old.rows === map.rows && old.passes.length === AREA_PASSES + 1 ? old : null;
  const kindMoved = new Uint8Array(n);
  if (reuse) for (let i = 0; i < n; i++) kindMoved[i] = kind[i] !== reuse.kind[i] ? 1 : 0;
  // The warp's wander makes some pieces larger and some smaller: measure each and move its line
  // towards open land in or out by the difference.
  const p = newPlotPoint();
  for (let pass = 0; pass < AREA_PASSES; pass++) {
    passes.push(weight.slice());
    let dirty: Uint8Array | null = null;
    if (reuse) {
      const before = reuse.passes[pass] as Float64Array;
      const moved: number[] = [];
      for (let i = 0; i < n; i++) if (kindMoved[i] || weight[i] !== before[i]) moved.push(i);
      dirty = ringsAround(map.cols, map.rows, moved, AREA_DEPENDS);
    }
    const change: [number, number][] = [];
    for (const h of map.hexes) {
      const i = h.row * map.cols + h.col;
      if (kind[i] !== 1) continue;
      if (reuse && dirty && !dirty[i]) {
        change.push([i, ((reuse.passes[pass + 1] as Float64Array)[i] as number) - ((reuse.passes[pass] as Float64Array)[i] as number)]);
        continue;
      }
      ring(h.col, h.row, nb);
      let open = 0;
      for (let j = 0; j < 6; j++) if (at(nb[j * 2] as number, nb[j * 2 + 1] as number) === 0) open++;
      if (open === 0) continue;
      const area = pieceArea(map, h.index, p);
      change.push([i, (AREA_GAIN * (HEX_AREA - area)) / (open * HEX_SIDE)]);
    }
    for (const [i, dw] of change) weight[i] = (weight[i] as number) + dw;
  }
  passes.push(weight.slice());
  return model;
}

/**
 * The area pass: how often, and how strongly a piece's line towards open land is moved by its
 * area's difference (a plot's sides move by the weight divided by their share, PLOT_SIDE, so more
 * than a circle's 0.9; three passes of 0.9 before the third round of step 24).
 */
const AREA_PASSES = 4;
/** How many rings round a piece's hex the land that its area depends on reaches: its outline lies within about a hex and a quarter of its middle (PLOT_REACH and the bound), and a point of the outline is shaped by the kinds two rings round it and the weights of the fields among them. */
const AREA_DEPENDS = 4;

/** The hexes within `rings` rings of any of `from` (indices into a cols × rows grid). */
function ringsAround(cols: number, rows: number, from: readonly number[], rings: number): Uint8Array {
  const out = new Uint8Array(cols * rows);
  const nb = new Int32Array(12);
  let front = [...from];
  for (const i of front) out[i] = 1;
  for (let r = 0; r < rings && front.length > 0; r++) {
    const grown: number[] = [];
    for (const k of front) {
      ring(k % cols, Math.floor(k / cols), nb);
      for (let j = 0; j < 6; j++) {
        const c = nb[j * 2] as number;
        const rr = nb[j * 2 + 1] as number;
        if (c < 0 || rr < 0 || c >= cols || rr >= rows) continue;
        const m = rr * cols + c;
        if (out[m]) continue;
        out[m] = 1;
        grown.push(m);
      }
    }
    front = grown;
  }
  return out;
}
const AREA_GAIN = 1.25;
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

const boxes = new WeakMap<GameMap, Map<number, { version: number; box: { x0: number; y0: number; x1: number; y1: number } }>>();
/** Lobes of a piece narrower than the outline's rays can tell stay inside the box by this margin (world units). */
const BOX_MARGIN = 0.04;

/** The box round field hex `index`'s piece, world units (from its outline, with a margin; remembered). */
export function pieceBox(map: GameMap, index: number): { x0: number; y0: number; x1: number; y1: number } {
  let all = boxes.get(map);
  if (!all) {
    all = new Map();
    boxes.set(map, all);
  }
  const version = pieceVersion(map, index);
  const hit = all.get(index);
  if (hit && hit.version === version) return hit.box;
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const q of pieceOutline(map, index, 96)) {
    box.x0 = Math.min(box.x0, q.x - BOX_MARGIN);
    box.y0 = Math.min(box.y0, q.y - BOX_MARGIN);
    box.x1 = Math.max(box.x1, q.x + BOX_MARGIN);
    box.y1 = Math.max(box.y1, q.y + BOX_MARGIN);
  }
  all.set(index, { version, box });
  return box;
}

/** Points on the outline of a field hex's piece, `n` of them round its middle (world coordinates). */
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
const BORDER = 13;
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
  // The two hexes the border lies between.
  const a = hexAtWorld((ax + bx) / 2 - (dy / len) * 0.25, (ay + by) / 2 + (dx / len) * 0.25);
  const b = hexAtWorld((ax + bx) / 2 + (dy / len) * 0.25, (ay + by) / 2 - (dx / len) * 0.25);
  out[o + 9] = a.col;
  out[o + 10] = a.row;
  out[o + 11] = b.col;
  out[o + 12] = b.row;
}

const warpScratch = new Float64Array(2);
/** The distance between two rows of hex middles. */
const ROW_STEP = 1.5 / Math.sqrt(3);
const ringA = new Int32Array(12);

/**
 * The point (wx, wy) in the bent plane, into `out`. The waves along hex borders bend only the borders
 * between two fields (the lines the pieces share); the field land's edge towards other land is left
 * calm, its corners rounded (OUTER_ROUND).
 */
function plotWarp(m: PlotModel, wx: number, wy: number, out: Float64Array = warpScratch): Float64Array {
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
    const between = kindAt(m, b[o + 9] as number, b[o + 10] as number) === 1 && kindAt(m, b[o + 11] as number, b[o + 12] as number) === 1;
    // Flat at both corners (where three borders' waves meet), so the bent land never folds there.
    // One long bow over the border, to one side, and a faint second bend: a line a plough can follow.
    const sp = Math.sin(Math.PI * t);
    const profile = between ? (b[o + 7] as number) * sp * sp + (b[o + 8] as number) * EDGE_SECOND * Math.sin(2 * Math.PI * t) * sp : (b[o + 7] as number) * OUTER_BOW * sp * sp;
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
  /** The open land and the kept-back land round the point: col, row, squared distance (kept-back land from the less bent point). */
  no: 0,
  oc: new Int32Array(AROUND.length),
  or: new Int32Array(AROUND.length),
  od: new Float64Array(AROUND.length),
  nk: 0,
  kc: new Int32Array(AROUND.length),
  kr: new Int32Array(AROUND.length),
  kd: new Float64Array(AROUND.length),
};

/** Fills `around` for (wx, wy). */
function cellsAround(m: PlotModel, wx: number, wy: number): void {
  const q = plotWarp(m, wx, wy);
  const qx = q[0] as number;
  const qy = q[1] as number;
  around.qx = qx;
  around.qy = qy;
  const kx = wx + (qx - wx) * KEEP_BEND;
  const ky = wy + (qy - wy) * KEEP_BEND;
  around.kx = kx;
  around.ky = ky;
  around.n = 0;
  around.no = 0;
  around.nk = 0;
  const under = hexAtWorld(qx, qy);
  const r0 = under.row;
  const q0 = under.col - (r0 - (r0 & 1)) / 2;
  for (const [dq, dr] of AROUND) {
    const r = r0 + dr;
    const c = q0 + dq + (r - (r & 1)) / 2;
    const px = c + (r & 1 ? 0.5 : 0);
    const py = r * ROW_STEP;
    const d = (qx - px) ** 2 + (qy - py) ** 2;
    const kind = kindAt(m, c, r);
    if (kind === 1) {
      around.fc[around.n] = c;
      around.fr[around.n] = r;
      around.fd[around.n] = d;
      around.n++;
    } else if (kind === 0) {
      around.oc[around.no] = c;
      around.or[around.no] = r;
      around.od[around.no] = d;
      around.no++;
    } else {
      around.kc[around.nk] = c;
      around.kr[around.nk] = r;
      around.kd[around.nk] = (kx - px) ** 2 + (ky - py) ** 2;
      around.nk++;
    }
  }
}

/**
 * The signed distance from the outline of the piece of the field at (col, row), whose squared
 * distance in the bent plane is `dh`: to the line shared with each other field, to the line towards
 * open land (moved out by the fields' reach) and to the line towards kept-back land (moved in by
 * PLOT_KEEP). The nearest of them, and whether it is a shared line, into `edgeOut`.
 */
const edgeOut = { edge: 0, shared: false };
const shapes = new Map<number, Float64Array>();
/** A field hex's shape towards open land (PLOT_SIDE): per side its normal (x, y) and its share, three numbers a side, from its place alone. */
function shapeOf(col: number, row: number): Float64Array {
  const key = (col + 1024) * 4096 + (row + 1024);
  let o = shapes.get(key);
  if (!o) {
    const rnd = (k: number): number => hashInts(col, row, SALT.field, 125 + k) / 4294967296;
    const a0 = (Math.floor(rnd(0) * 6) * Math.PI) / 3 + Math.PI / 6;
    const sides: number[] = [];
    for (let k = 0; k < 4; k++) {
      const a = a0 + (k * Math.PI) / 2 + (k % 2 === 0 ? (rnd(2 + k) * 2 - 1) * PLOT_TURN_JITTER : 0);
      const share = (PLOT_SIDE[k % 2] as number) * (1 + (rnd(6 + k) * 2 - 1) * (PLOT_SIDE_VARY[k % 2] as number));
      sides.push(Math.cos(a), Math.sin(a), share);
    }
    if (rnd(10) < PLOT_FIFTH) {
      // A fifth side across one corner: its normal 60 degrees from a long side's, 30 from an end's.
      const k = Math.floor(rnd(11) * 4);
      const a = a0 + (k * Math.PI) / 2 + (k % 2 === 0 ? Math.PI / 3 : Math.PI / 6);
      sides.push(Math.cos(a), Math.sin(a), PLOT_SIDE[1] * (0.98 + 0.04 * rnd(12)));
    }
    o = new Float64Array(sides);
    shapes.set(key, o);
  }
  return o;
}

/** The long bends of the field land's edge at a point of the bent plane: a smooth noise of the land's own, at most OUTER_LOBE either way. */
function outerLobe(qx: number, qy: number): number {
  const u = qx * 0.8 - qy * 0.6;
  const v = qx * 0.6 + qy * 0.8;
  return OUTER_LOBE * (valueNoise(u * LOBE_CELLS, v * LOBE_CELLS, 131) * 2 - 1);
}
const outerTerms = new Float64Array(2 * AROUND.length);
const blobTerms = new Float64Array(AROUND.length);
function edgeOf(m: PlotModel, hc: number, hr: number, dh: number): void {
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
  // The lines towards open and kept-back land, joined with rounded corners (a smooth minimum over
  // OUTER_ROUND): the land's edge bends where it turns from one neighbour to the next, as a plough's
  // headland does, never at a hex's corner.
  let outer = Infinity;
  let sum = 0;
  const terms = outerTerms;
  let nt = 0;
  // Towards open land: the edge of the field land as a whole, one line for all pieces, so two that
  // meet always agree where it crosses their shared line. Round each field's middle lies an oval of
  // its own radius (its weight), longer along one of the hex's side normals as fields are ploughed
  // long, so the line crosses hex sides at a slant; the ovals are joined smoothly over FIELDS_JOIN
  // (no waist where two pieces meet) and swell and draw in a little in long bends (OUTER_LOBE). Far
  // from any open land the line lifts away, so only other land's own lines bound a piece there.
  let oo = Infinity;
  for (let i = 0; i < around.no; i++) if ((around.od[i] as number) < oo) oo = around.od[i] as number;
  const lift = OPEN_LIFT * ss(OPEN_NEAR[0], OPEN_NEAR[1], Math.sqrt(oo));
  if (lift < OPEN_LIFT) {
    let um = Infinity;
    const blobs = blobTerms;
    for (let i = 0; i < around.n; i++) {
      const c = around.fc[i] as number;
      const r = around.fr[i] as number;
      const sh = shapeOf(c, r);
      const lx = around.qx - (c + (r & 1 ? 0.5 : 0));
      const ly = around.qy - r * ROW_STEP;
      // The rounded polygon's distance: a smooth maximum of the sides' (straight where one side is
      // nearest, round over PLOT_CORNER where two meet).
      let mx = -Infinity;
      for (let k = 0; k < sh.length; k += 3) mx = Math.max(mx, (lx * (sh[k] as number) + ly * (sh[k + 1] as number)) * (sh[k + 2] as number));
      let ms = 0;
      for (let k = 0; k < sh.length; k += 3) ms += Math.exp(((lx * (sh[k] as number) + ly * (sh[k + 1] as number)) * (sh[k + 2] as number) - mx) / PLOT_CORNER);
      // Never further from its middle than PLOT_REACH: a plot's shape does not reach in front of its
      // neighbour's and take its land, whatever its weight.
      const w = weightAt(m, c, r);
      const b = Math.max(mx + PLOT_CORNER * Math.log(ms) - w, Math.hypot(lx, ly) - PLOT_REACH);
      blobs[i] = b;
      if (b < um) um = b;
    }
    let bs = 0;
    for (let i = 0; i < around.n; i++) bs += Math.exp(-((blobs[i] as number) - um) / FIELDS_JOIN);
    const e = -(um - FIELDS_JOIN * Math.log(bs)) + outerLobe(around.qx, around.qy) + lift;
    terms[nt++] = e;
    if (e < outer) outer = e;
  }
  if (around.nk > 0) {
    const dk = (around.kx - h.x) ** 2 + (around.ky - h.y) ** 2;
    for (let i = 0; i < around.nk; i++) {
      const e = ((around.kd[i] as number) - (dk + 2 * PLOT_KEEP)) / apart(around.kc[i] as number, around.kr[i] as number);
      terms[nt++] = e;
      if (e < outer) outer = e;
    }
  }
  if (outer < Infinity) {
    for (let i = 0; i < nt; i++) sum += Math.exp(-((terms[i] as number) - outer) / OUTER_ROUND);
    outer -= OUTER_ROUND * Math.log(sum);
    if (outer < edge) {
      edge = outer;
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
  edgeOf(m, hc, hr, around.fd[best] as number);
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
  edgeOf(m, hc, hr, (around.qx - h.x) ** 2 + (around.qy - h.y) ** 2);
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
