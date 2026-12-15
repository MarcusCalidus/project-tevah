/**
 * The fields that lie over the ground instead of hexes (decision 156): the mist over unexplored land
 * and the washes of the regions under threat and unsafe. Pure functions, no three.js and no DOM: the
 * renderer uploads the result as a small texture (overlay.ts), and the rule of where things may
 * stand (explored.ts `shownAt`) reads the very same numbers, so the two never disagree.
 *
 * Both are worked out from the same flags as before, one per hex (explored or not, the region's
 * state); only how they are drawn changes. Everything is sampled on a grid of FIELD_RES points per
 * hex width over the map and a margin round it, and blurred, so that no edge follows a hex.
 *
 * The frontier (R): the signed distance to the border between shown and hidden land (positive on
 * shown land, negative in the hidden; held within ±MIST_REACH), blurred with a Gaussian of
 * MIST_SIGMA, plus a still wobble of at most MIST_WOBBLE. Two things are drawn from it:
 *   - the plain: `1 - smoothstep(PLAIN_FULL, PLAIN_CLEAR, value)`, how far the ground is laid in the
 *     one plain tone of hidden land (art/painter.ts) with no photo detail, and the water is gone. It
 *     does not drift. Since the blur keeps every hidden point at or below MIST_BIAS, the plain is full
 *     on every hidden point: nothing of hidden land is drawn, and the hex-shaped seam between the
 *     painted plain and the shown ground lies where both are plain, so it cannot be seen.
 *   - the mist over it: `1 - smoothstep(MIST_FULL, MIST_CLEAR, value + drift)`, with a slow drift of
 *     at most MIST_DRIFT (stopped for reduced motion and still pictures). Its edge lies a little
 *     inside hidden land, so that what stands on explored land near the edge stays clear of it;
 *     from MIST_DEEP into hidden land it covers fully at every phase.
 * Both invariants are tested in tests/unit/render/fields.test.ts.
 *
 * Where the river crosses the border between shown and hidden land (riverCrossings), it runs into
 * a tongue of mist, and its end lies under it (CONTRIBUTING section 4: water runs somewhere):
 *   - the mist comes forward: a soft bump round the crossing (TONGUE: Gaussian, a little longer
 *     across the river than along it, its middle a little inside hidden land) lowers the mist's
 *     value (A), so the mist covers fully where the river meets the border and is clear again, with
 *     its margin, at the nearest ford's stones;
 *   - the water runs on, at full strength, up to the hex border itself and ends there, under that
 *     full mist: it is not faded by the plain. The fields carry which hexes are hidden (`hidden`,
 *     one byte a hex) for that cut (`waterGone`);
 *   - the plain lays the land level toward hidden land, but not the river's channel on shown land
 *     (`plainOf`, for heights.ts), so no level ground rises through the water; the plain's tone is
 *     as before.
 * Nothing of hidden land is drawn for it: hidden land stays plain and level and has no water, and
 * no course beyond the border is drawn.
 *
 * The washes (G threatened, B unsafe): for each state, the signed distance to the outline of the
 * shown hexes of regions in that state (so nothing is told of land under the mist), blurred with
 * WASH_SIGMA, read where a still bend puts each point (WASH_BEND), through `washEdge`: an edge that
 * can be found, rising from nothing just outside the outline to full within WASH_RISE inside it (a
 * seventh of a hex), soft enough to show no line, and a little stronger just inside it (WASH_RIM).
 * Where the two states meet, the threatened wash is what the unsafe one leaves, so they meet on one
 * line with no gap and no wedge. Towards hidden land a wash runs on softly under the mist's edge
 * (WASH_UNDER_MIST), so no unwashed band lies between the wash and the mist. The threatened wash is
 * then broken into soft patches by its look (art/washes.ts THREAT_LOOKS, chosen in washstyle.ts),
 * which never fall below the look's floor; the unsafe one stays even. Their colours and strengths
 * are in art/washes.ts.
 */

import { HEX_RADIUS, hexAtWorld, worldCentre } from '../art/hex.ts';
import { hash2, valueNoise } from '../art/noise.ts';
import type { GameMap } from '../sim/index.ts';
import { mapRect } from './coords.ts';
import { threatLook } from './washstyle.ts';
import type { Rect } from './coords.ts';

/** Grid points per hex width. */
export const FIELD_RES = 12;
/** How far the fields reach beyond the map's rim, world units (the map's own edge mist covers beyond). */
export const FIELD_PAD = 1.25;

/** Gaussian blur of the mist's distance field (world units): wide enough to smooth the hex outline's zigzag away. */
export const MIST_SIGMA = 0.24;
/** The distance field is held within ±MIST_REACH before the blur. */
export const MIST_REACH = 1;
/** The mist's still wobble (world units, at most), baked into the field. */
export const MIST_WOBBLE = 0.04;
/** The mist's slow drift (world units, at most), added by the shader; stopped for reduced motion. */
export const MIST_DRIFT = 0.03;
/**
 * The shape of the mist's edge (step 27, decision 212; `mistEdgeExponent`, shaders.ts `mistEdge`): the
 * cover is raised to an exponent from 1 / MIST_EDGE_SPREAD to MIST_EDGE_SPREAD that changes softly from
 * place to place, so the edge is long and thin here and close and full there. None and full stay none and
 * full: the mist reaches no further onto shown land, and covers fully as deep as before. The spread is
 * held so that the edge is nowhere harder than its plain shape allows (fields.test.ts, "has no hard edge",
 * at both ends of the exponent and at 1): an exponent under 1/2 would rise from none with an endless slope,
 * and one much over 1.6 steepens the middle of the edge past the limit. And so that the planning view's
 * softer edge (shaders.ts PLANNING_FIELDS) still covers at least what the land's mist covers
 * (mist-look.test.ts).
 */
export const MIST_EDGE_SPREAD = 1.6;
/**
 * Where a tongue lies (its A, 0 to 1, from this on), the edge keeps its plain shape (exponent 1): the
 * tongue's mist closes over the river's end within a short way, the edge is steepest there, and the
 * water's end must stay under full mist at every shape (fields.test.ts).
 */
export const MIST_EDGE_TONGUE = 0.05;
/** How fast the mist's banks and the shape of its edge drift, world units a second at most (stopped for reduced motion). */
export const MIST_FLOW = 0.012;
/**
 * The highest value the blur leaves on any hidden point, before the wobble, with room for the byte's
 * rounding (fields.test.ts). The worst case is a lone hidden hex among shown land (about 0.43 σ, 0.102
 * at σ = 0.24): more hidden land round a point can only lower the distance field there, and so its blur.
 */
export const MIST_BIAS = 0.11;
/** Field value at and below which the ground is fully plain (every hidden point), and from which it is the land's own. */
export const PLAIN_FULL = MIST_BIAS + MIST_WOBBLE + 0.005;
export const PLAIN_CLEAR = PLAIN_FULL + 0.27;
/** Field value (with the drift) at and below which the mist covers fully, and from which it is gone. */
export const MIST_FULL = -0.25;
export const MIST_CLEAR = 0.03;
/**
 * How deep into hidden land (world units from shown land) the mist covers fully at every phase of
 * its drift (fields.test.ts): half a hex, so the middle of a lone hidden hex too. Between the border
 * and this depth hidden land shows, if at all, as the plain: level, one tone, no detail.
 */
export const MIST_DEEP = 0.5;
/** How far clear of the mist's last trace, in field value, a thing stands (its own footprint). */
export const STAND_MARGIN = 0.06;
/** The encoding of the mist in its byte: the value range that 0 to 255 covers. */
export const MIST_RANGE = 1;

/**
 * The tongue of mist where the river crosses the border (see the head of this file): the bump's spread
 * along the river and across it (Gaussian, world units), how far it lowers the mist's value at its
 * middle, and how far inside hidden land its middle lies. Since step 26i the river is told by told
 * hexes only (art/features.ts): it runs on out of its last told hex as its last told stretch heads,
 * which may bring its bank nearer the border's corners than the map's own river came; the tongue is a
 * little deeper, longer and wider than before (0.37, 0.45 and 0.6), so that the water's end lies
 * under full mist there too, the mist still rises gently and its edge follows no hex (fields.test.ts).
 */
export interface TongueShape {
  readonly sigma: number;
  readonly sigmaAcross: number;
  readonly depth: number;
  readonly inset: number;
}
export const TONGUE: TongueShape = { sigma: 0.5, sigmaAcross: 0.7, depth: 0.4, inset: 0.15 };
/** A's scale: A times this is how far the bump lowers the mist's value. */
export const TONGUE_SCALE = 0.5;
/** The river's channel on shown land, kept from the plain's levelling: full to this far beyond the water's edge, gone by the second; and from the border, eased in over CHANNEL_RAMP, so that it rises to the level of hidden land under the tongue's full mist without a wall (world units). */
export const CHANNEL_KEPT = [0.02, 0.1] as const;
export const CHANNEL_RAMP = 0.25;

/** Gaussian blur of the washes' distance fields (world units). */
export const WASH_SIGMA = 0.3;
/**
 * The washes' edges are bent by a slow, still displacement of the points they are read at, the same
 * for every wash (so where two meet, they meet on one line) and the same in both views: three waves
 * across the map, their crests 60 degrees apart so that every edge, whichever way it runs, is bent by
 * at least one of them at nearly its full height; each WASH_BEND_WAVE long (world units, a hex is 1)
 * and WASH_BEND high, with phases from the map's hash (SEED.bend). Waves, not a noise: a noise has
 * calm stretches where an edge stays straight. The blurred distance turns a row of hex borders into one
 * straight line; bent, no run of it stays straight for more than about half a hex (fields.test.ts).
 * Where the bend stretches the land, the distance read is put back to its own slope
 * (`bentFields`), so an edge stays as narrow as before. Before the third round of step 24 the edge
 * had only a fine wobble, 0.07 added to the distance, which also parted two washes where they met.
 */
export const WASH_BEND = [0.08, 0.05, 0.025, 0.02] as const;
export const WASH_BEND_WAVE = [1.8, 1.1, 0.55, 0.4] as const;
/**
 * How far a region's wash can lie from its outline either way, towards shown land (world units): the
 * bend at its most, and 0.12 for the edge's soft spill and for the blur, which rounds a corner of the
 * outline off by about a tenth of a hex. From this far inside its region a wash is at its floor or
 * above; from this far outside there is none of it (fields.test.ts; measured: 0.25 and 0.28).
 */
export const WASH_REACH = WASH_BEND.reduce((a, b) => a + b, 0) + 0.12;
/**
 * A wash's edge (world units of the blurred distance to its region's outline): a smoothstep from
 * WASH_SPILL outside the outline to WASH_FULL inside it, so it rises from a twentieth of its
 * strength to nine tenths within WASH_RISE, about a seventh of a hex, its middle on the outline
 * (before the cure round of step 24 it rose over ±0.23, nearly half a hex, and could not be found).
 */
export const WASH_RISE = 0.14;
export const WASH_FULL = WASH_RISE * 0.4;
export const WASH_SPILL = WASH_FULL;
/** Where threatened land meets unsafe land, the threatened wash reaches this far past its outline to meet the unsafe one's edge (world units: the unsafe wash is full WASH_FULL inside its own). */
export const WASH_SEAM = 0.12;
/**
 * Where a region meets hidden land, its wash starts this far outside the outline instead, under the
 * mist's thin edge (it is told by the shown land alone: the mist's own field says where hidden land is).
 */
export const WASH_UNDER_MIST = 0.2;
/** Just inside its edge the unsafe wash is this share stronger than within, fading over WASH_RIM_FADE: the edge is found, with no line (the threatened one's own: its look's rim). */
export const WASH_RIM = 0.1;
export const WASH_RIM_FADE = 0.2;
/** The unsafe wash's strength well inside its region, as a share of the byte's full (the rim takes the rest). */
export const WASH_INNER = 1 - WASH_RIM;
/** The threatened wash's strength well inside its region, as a share of the byte's full: by its look. */
export function threatInner(): number {
  return 1 - threatLook().rim;
}

/** Noise seeds of the fields. */
const SEED = { mist: 1301, wash: 1307, patch: 1311, bend: 1319 } as const;

export interface GroundFields {
  /** World rectangle of the grid: point (i, j) lies at x0 + (i + 0.5) / FIELD_RES, z0 + (j + 0.5) / FIELD_RES. */
  readonly rect: Rect;
  readonly nx: number;
  readonly nz: number;
  /** RGBA bytes, row by row: R the frontier (MIST_RANGE encoding), G the threatened wash, B the unsafe wash, A the tongue's bump (TONGUE_SCALE). */
  readonly data: Uint8Array;
  /** The map's size in hexes, and per hex (row by row) 255 if it is hidden, else 0. */
  readonly cols: number;
  readonly rows: number;
  readonly hidden: Uint8Array;
  /** The river's middle lines with the water's half width, for its channel (`plainOf`). */
  readonly rivers: readonly (readonly { readonly x: number; readonly y: number; readonly half: number }[])[];
}

/** What the fields are made from, per hex: shown (explored, home, building ground) or not, and the region's state there. */
export interface FieldInput {
  readonly shown: (hex: number) => boolean;
  readonly state: (hex: number) => 'safe' | 'threatened' | 'unsafe';
  /** Another shape of the tongue (for tests). */
  readonly tongue?: Partial<TongueShape>;
  /** The river's middle lines (world x, y) and the water's width there, for the tongues of mist where it crosses the border and its channel. */
  readonly rivers?: readonly (readonly { readonly x: number; readonly y: number; readonly width: number }[])[];
}

/**
 * Where the river crosses the border between shown and hidden land: the point, and the direction
 * along the river into the shown land.
 */
export function riverCrossings(map: Pick<GameMap, 'cols' | 'rows'>, shown: (hex: number) => boolean, rivers: FieldInput['rivers']): { x: number; z: number; dx: number; dz: number }[] {
  const out: { x: number; z: number; dx: number; dz: number }[] = [];
  const at = (x: number, z: number): boolean => {
    const { col, row } = hexAtWorld(x, z);
    return shown(sideIndex(map, col, row));
  };
  for (const river of rivers ?? []) {
    for (let i = 1; i < river.length; i++) {
      let a = river[i - 1] as { x: number; y: number };
      let b = river[i] as { x: number; y: number };
      const sa = at(a.x, a.y);
      if (sa === at(b.x, b.y)) continue;
      // The border between the two samples, by halving.
      const towardsShown = sa ? -1 : 1;
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      for (let k = 0; k < 12; k++) {
        const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (at(m.x, m.y) === sa) a = m;
        else b = m;
      }
      const ri = river[i] as { x: number; y: number };
      const rp = river[i - 1] as { x: number; y: number };
      out.push({ x: (a.x + b.x) / 2, z: (a.y + b.y) / 2, dx: (towardsShown * (ri.x - rp.x)) / len, dz: (towardsShown * (ri.y - rp.y)) / len });
    }
  }
  return out;
}

/** The grid's rectangle and size for a map. */
export function fieldGrid(map: Pick<GameMap, 'cols' | 'rows'>): { rect: Rect; nx: number; nz: number } {
  const r = mapRect(map);
  const nx = Math.ceil((r.x1 - r.x0 + 2 * FIELD_PAD) * FIELD_RES);
  const nz = Math.ceil((r.z1 - r.z0 + 2 * FIELD_PAD) * FIELD_RES);
  const x0 = r.x0 - FIELD_PAD;
  const z0 = r.z0 - FIELD_PAD;
  return { rect: { x0, z0, x1: x0 + nx / FIELD_RES, z1: z0 + nz / FIELD_RES }, nx, nz };
}

/** The map hex whose flags count at a hex position that may lie off the map: the rim hex nearest in rows and columns (as the land goes with it, heights.ts). */
function sideIndex(map: Pick<GameMap, 'cols' | 'rows'>, col: number, row: number): number {
  const r = Math.min(map.rows - 1, Math.max(0, row));
  const c = Math.min(map.cols - 1, Math.max(0, col));
  return r * map.cols + c;
}

/** Distance from a point to a pointy-top hex of width 1 centred at (cx, cz): 0 inside. */
function hexDistance(px: number, pz: number, cx: number, cz: number): number {
  // A flat-topped hexagon's distance (apothem 0.5) with the axes swapped.
  let x = Math.abs(pz - cz);
  let y = Math.abs(px - cx);
  const kx = -0.8660254037844386;
  const ky = 0.5;
  const d = 2 * Math.min(kx * x + ky * y, 0);
  x -= d * kx;
  y -= d * ky;
  const lim = HEX_RADIUS / 2;
  x -= Math.min(lim, Math.max(-lim, x));
  y -= 0.5;
  return y > 0 ? Math.hypot(x, y) : 0;
}

/** Axial offsets of the hexes within two steps. */
const RING2: readonly (readonly [number, number])[] = (() => {
  const out: [number, number][] = [];
  for (let dq = -2; dq <= 2; dq++) for (let dr = -2; dr <= 2; dr++) if (Math.abs(dq + dr) <= 2 && (dq !== 0 || dr !== 0)) out.push([dq, dr]);
  return out;
})();

/**
 * The signed distance from a point to the border between shown and hidden land, held within
 * ±MIST_REACH: positive on shown land, negative on hidden land. Off the map, land goes with its rim hex.
 */
export function signedBorderDistance(map: Pick<GameMap, 'cols' | 'rows'>, shown: (hex: number) => boolean, x: number, z: number): number {
  const { col, row } = hexAtWorld(x, z);
  const own = shown(sideIndex(map, col, row));
  const q = col - (row - (row & 1)) / 2;
  let best = MIST_REACH;
  for (const [dq, dr] of RING2) {
    const r = row + dr;
    const c = q + dq + (r - (r & 1)) / 2;
    if (shown(sideIndex(map, c, r)) === own) continue;
    const w = worldCentre(c, r);
    best = Math.min(best, hexDistance(x, z, w.x, w.y));
  }
  return own ? best : -best;
}

/** A window of the grid: columns i0 to i1 and rows j0 to j1, both included. */
interface Win {
  readonly i0: number;
  readonly i1: number;
  readonly j0: number;
  readonly j1: number;
}

/** The whole grid as a window. */
const wholeOf = (nx: number, nz: number): Win => ({ i0: 0, i1: nx - 1, j0: 0, j1: nz - 1 });

/** The blur's kernel and radius in grid points for a sigma. */
function kernelOf(sigma: number): { kernel: Float32Array; radius: number } {
  const s = sigma * FIELD_RES;
  const radius = Math.ceil(3 * s);
  const kernel = new Float32Array(2 * radius + 1);
  let sum = 0;
  for (let k = -radius; k <= radius; k++) sum += kernel[k + radius] = Math.exp(-(k * k) / (2 * s * s));
  for (let k = 0; k < kernel.length; k++) kernel[k] = (kernel[k] as number) / sum;
  return { kernel, radius };
}

/**
 * A separable Gaussian blur of a grid of numbers (edges held), where the values in window `w` changed:
 * the first pass (`tmp`, along the rows) again over the window widened along the rows by the radius,
 * the second (`out`, along the columns) over that widened along the columns too; every value worked out
 * as the whole blur works it out (the same sums in the same order), the rest kept. Returns the window of
 * `out` that was worked out.
 */
function blurIn(values: Float32Array, tmp: Float32Array, out: Float32Array, nx: number, nz: number, sigma: number, w: Win): Win {
  const { kernel, radius } = kernelOf(sigma);
  const i0 = Math.max(0, w.i0 - radius);
  const i1 = Math.min(nx - 1, w.i1 + radius);
  for (let j = w.j0; j <= w.j1; j++) {
    const row = j * nx;
    for (let i = i0; i <= i1; i++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) acc += (kernel[k + radius] as number) * (values[row + Math.min(nx - 1, Math.max(0, i + k))] as number);
      tmp[row + i] = acc;
    }
  }
  const j0 = Math.max(0, w.j0 - radius);
  const j1 = Math.min(nz - 1, w.j1 + radius);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) acc += (kernel[k + radius] as number) * (tmp[Math.min(nz - 1, Math.max(0, j + k)) * nx + i] as number);
      out[j * nx + i] = acc;
    }
  }
  return { i0, i1, j0, j1 };
}

/** A smooth noise in [−1, 1] at a world point, `cells` lattice cells per world unit, its lattice turned off the map's axes. */
export function turnedNoise(x: number, z: number, cells: number, seed: number): number {
  const u = (x * 0.8 - z * 0.6) * cells;
  const v = (x * 0.6 + z * 0.8) * cells;
  return valueNoise(u, v, seed) * 2 - 1;
}

/** The mist's still wobble at a point: two octaves, at most MIST_WOBBLE either way. */
export function mistWobble(x: number, z: number): number {
  return (turnedNoise(x, z, 2.3, SEED.mist) * 0.7 + turnedNoise(x, z, 5.1, SEED.mist + 1) * 0.3) * MIST_WOBBLE;
}

/** The bend's waves: direction of travel, wave number and phase each, made once. */
const BEND_WAVES = WASH_BEND.map((a, o) => {
  const turn = hash2(o, 0, SEED.bend) * Math.PI;
  // The long waves 60 degrees apart; the short ones square to each other, so every edge has a short one too.
  const angle = turn / 3 + (o < 3 ? (o * Math.PI) / 3 : (2 * Math.PI) / 3 + Math.PI / 2);
  return { a, kx: Math.cos(angle) * ((2 * Math.PI) / (WASH_BEND_WAVE[o] as number)), kz: Math.sin(angle) * ((2 * Math.PI) / (WASH_BEND_WAVE[o] as number)), phase: hash2(o, 1, SEED.bend) * 2 * Math.PI };
});

/** Where the washes are read for a point (WASH_BEND): the point moved across each wave's travel, into `out`. */
export function washBent(x: number, z: number, out: [number, number] = [0, 0]): [number, number] {
  let dx = 0;
  let dz = 0;
  for (const w of BEND_WAVES) {
    const k = Math.hypot(w.kx, w.kz);
    const lift = w.a * Math.sin(w.kx * x + w.kz * z + w.phase);
    dx += (-w.kz / k) * lift;
    dz += (w.kx / k) * lift;
  }
  out[0] = x + dx;
  out[1] = z + dz;
  return out;
}

/** The bend's greatest height, all its waves at their crests together (world units). */
const BEND_HEIGHT = WASH_BEND.reduce((a, b) => a + b, 0);

/**
 * A wash's blurred distances read where the bend puts each grid point (near an edge: elsewhere the
 * distance itself), then each divided by its slope, taken from its neighbours on the grid, where the bend
 * has stretched it below 1 (never by less than a third), so the bent edge rises as steeply as the
 * straight one did; and towards hidden land (`hidden` at a grid point, 0 to 1) moved out by the bend's
 * full height, so that it never draws a wash back from the mist (no unwashed band opens between the
 * two; what it moves out lies under the mist).
 */
function bentFields(fields: readonly (Float32Array | null)[], rect: Rect, nx: number, nz: number, near: Uint8Array, hidden: Float32Array): (Float32Array | null)[] {
  const p: [number, number] = [0, 0];
  const bx = new Float32Array(nx * nz);
  const bz = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (!near[k]) continue;
      washBent(rect.x0 + (i + 0.5) / FIELD_RES, rect.z0 + (j + 0.5) / FIELD_RES, p);
      bx[k] = p[0];
      bz[k] = p[1];
    }
  }
  return fields.map((a) => {
    if (!a) return null;
    const read = new Float32Array(a);
    for (let k = 0; k < read.length; k++) if (near[k]) read[k] = gridAt(a, rect, nx, nz, bx[k] as number, bz[k] as number);
    const out = new Float32Array(read);
    const step = 2 / FIELD_RES;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        if (!near[k]) continue;
        const gx = ((read[Math.min(nx - 1, i + 1) + j * nx] as number) - (read[Math.max(0, i - 1) + j * nx] as number)) / step;
        const gz = ((read[i + Math.min(nz - 1, j + 1) * nx] as number) - (read[i + Math.max(0, j - 1) * nx] as number)) / step;
        out[k] = (read[k] as number) / Math.min(1, Math.max(1 / 3, Math.hypot(gx, gz))) + (hidden[k] as number) * BEND_HEIGHT;
      }
    }
    return out;
  });
}

/** The threatened wash's patches at a point (its look's `patch`): from `low` to 1, soft. */
export function threatPatch(x: number, z: number): number {
  const { cells, low, soft } = threatLook().patch;
  const n = turnedNoise(x, z, cells, SEED.patch) * 0.75 + turnedNoise(x, z, cells * 2.3, SEED.patch + 1) * 0.25;
  const t = smoothstep(soft[0], soft[1], n);
  return low + (1 - low) * t;
}

/** A grid of values (fieldGrid's points) read between its points at a world point, edges held. */
function gridAt(a: Float32Array, rect: Rect, nx: number, nz: number, x: number, z: number): number {
  const fx = Math.min(nx - 1, Math.max(0, (x - rect.x0) * FIELD_RES - 0.5));
  const fz = Math.min(nz - 1, Math.max(0, (z - rect.z0) * FIELD_RES - 0.5));
  const i = Math.min(nx - 2, Math.floor(fx));
  const j = Math.min(nz - 2, Math.floor(fz));
  const tx = fx - i;
  const tz = fz - j;
  const k = j * nx + i;
  const a0 = (a[k] as number) + ((a[k + 1] as number) - (a[k] as number)) * tx;
  const a1 = (a[k + nx] as number) + ((a[k + nx + 1] as number) - (a[k + nx] as number)) * tx;
  return a0 + (a1 - a0) * tz;
}

export function smoothstep(e0: number, e1: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** The mist's value as a byte, and back. */
export function encodeMist(v: number): number {
  return Math.round((Math.min(MIST_RANGE, Math.max(-MIST_RANGE, v)) / MIST_RANGE + 1) * 127.5);
}
export function decodeMist(b: number): number {
  return (b / 127.5 - 1) * MIST_RANGE;
}

/**
 * The signed distance to the border of a set of hexes, held within ±MIST_REACH, at every grid point,
 * then blurred by `sigma`: positive inside the set. Grid points whose hex and every hex within two
 * steps lie on the same side are held at once (most of the map).
 */
export function blurredBorder(map: Pick<GameMap, 'cols' | 'rows'>, inSet: (hex: number) => boolean, sigma: number): Float32Array {
  return borderWork(map, inSet, sigma, null, null).out;
}

/** A blurred border's grids: before the blur, after its first pass, and blurred. */
interface BorderWork {
  readonly raw: Float32Array;
  readonly tmp: Float32Array;
  readonly out: Float32Array;
}

/**
 * `blurredBorder` with its grids; with the grids of the set as it was (`before`) and the window of the
 * grid whose hexes may have changed sides (`w`), only what that can move is worked out again: every
 * value as `blurredBorder` works it out, the rest taken from `before`. Returns the grids, and the
 * window of `out` that was worked out.
 */
function borderWork(map: Pick<GameMap, 'cols' | 'rows'>, inSet: (hex: number) => boolean, sigma: number, before: BorderWork | null, w: Win | null): BorderWork & { readonly done: Win } {
  const { rect, nx, nz } = fieldGrid(map);
  const raw = before ? before.raw.slice() : new Float32Array(nx * nz);
  const tmp = before ? before.tmp.slice() : new Float32Array(nx * nz);
  const out = before ? before.out.slice() : new Float32Array(nx * nz);
  const win = before && w ? w : wholeOf(nx, nz);
  const flags = new Map<number, boolean>();
  const has = (hex: number): boolean => {
    let s = flags.get(hex);
    if (s === undefined) flags.set(hex, (s = inSet(hex)));
    return s;
  };
  // Whether a hex position (on or off the map) and all within two steps of it lie on one side.
  const uniform = new Map<number, boolean>();
  const isUniform = (col: number, row: number): boolean => {
    const key = (row + 64) * 4096 + (col + 64);
    let u = uniform.get(key);
    if (u === undefined) {
      const own = has(sideIndex(map, col, row));
      const q = col - (row - (row & 1)) / 2;
      u = RING2.every(([dq, dr]) => {
        const r = row + dr;
        return has(sideIndex(map, q + dq + (r - (r & 1)) / 2, r)) === own;
      });
      uniform.set(key, u);
    }
    return u;
  };
  for (let j = win.j0; j <= win.j1; j++) {
    const z = rect.z0 + (j + 0.5) / FIELD_RES;
    for (let i = win.i0; i <= win.i1; i++) {
      const x = rect.x0 + (i + 0.5) / FIELD_RES;
      const { col, row } = hexAtWorld(x, z);
      raw[j * nx + i] = isUniform(col, row) ? (has(sideIndex(map, col, row)) ? MIST_REACH : -MIST_REACH) : signedBorderDistance(map, has, x, z);
    }
  }
  const done = blurIn(raw, tmp, out, nx, nz, sigma, win);
  return { raw, tmp, out, done };
}

/**
 * The window of the grid whose points may read hex `hex` (its own hex or one within two steps, and
 * beyond the rim the rim hex they continue): its centre ± 3 world units, to the grid's edge on the
 * side of the rim the hex lies on.
 */
function windowOfHex(map: Pick<GameMap, 'cols' | 'rows'>, hex: number): Win {
  const { rect, nx, nz } = fieldGrid(map);
  const col = hex % map.cols;
  const row = Math.floor(hex / map.cols);
  const c = worldCentre(col, row);
  const at = (v: number, v0: number): number => Math.floor((v - v0) * FIELD_RES - 0.5);
  return {
    i0: col === 0 ? 0 : Math.max(0, at(c.x - 3, rect.x0)),
    i1: col === map.cols - 1 ? nx - 1 : Math.min(nx - 1, at(c.x + 3, rect.x0) + 1),
    j0: row === 0 ? 0 : Math.max(0, at(c.y - 3, rect.z0)),
    j1: row === map.rows - 1 ? nz - 1 : Math.min(nz - 1, at(c.y + 3, rect.z0) + 1),
  };
}

/** The smallest window holding two (either may be null). */
const join = (a: Win | null, b: Win | null): Win | null => (!a ? b : !b ? a : { i0: Math.min(a.i0, b.i0), i1: Math.max(a.i1, b.i1), j0: Math.min(a.j0, b.j0), j1: Math.max(a.j1, b.j1) });

/** The fields for a map and its flags. */
export function groundFields(map: Pick<GameMap, 'cols' | 'rows'>, input: FieldInput): GroundFields {
  return groundFieldsWork(map, input, null).fields;
}

/** A field picture with the grids it was made with and its flags per hex ('.' hidden, else 's', 't' or 'u'), for the next. */
export interface FieldsWork {
  readonly flags: string;
  readonly fields: GroundFields;
  readonly mist: BorderWork;
  readonly threat: BorderWork | null;
  readonly unsafe: BorderWork | null;
  /** The land of either wash, where both lie. */
  readonly either: BorderWork | null;
  /** Whether it was made from another (for the tests). */
  readonly fromBefore: boolean;
}

/** At most this many hexes changed for a field picture to be made from the one before. */
const FROM_BEFORE_MOST = 24;

/**
 * `groundFields` with its grids; given the picture made before for other flags of the same map (and
 * the same rivers, with the tongue's own shape), only what the hexes that changed can move is worked
 * out again (step 25b, round 2: when land opens while the clock runs), byte for byte the picture
 * `groundFields` makes.
 */
export function groundFieldsWork(map: Pick<GameMap, 'cols' | 'rows'>, input: FieldInput, before: FieldsWork | null): FieldsWork {
  const { rect, nx, nz } = fieldGrid(map);
  const n = nx * nz;
  // Only shown land is washed: nothing is told of a region's land under the mist.
  const states = new Map<number, 'safe' | 'threatened' | 'unsafe'>();
  const state = (hex: number): 'safe' | 'threatened' | 'unsafe' => {
    let s = states.get(hex);
    if (s === undefined) states.set(hex, (s = input.shown(hex) ? input.state(hex) : 'safe'));
    return s;
  };
  let anyThreat = false;
  let anyUnsafe = false;
  let flags = '';
  for (let h = 0; h < map.cols * map.rows; h++) {
    const s = state(h);
    if (s === 'threatened') anyThreat = true;
    else if (s === 'unsafe') anyUnsafe = true;
    flags += input.shown(h) ? s[0] : '.';
  }
  // From the picture before: only where few hexes changed, and the washes there still are or are not.
  let from = before && !input.tongue && before.flags.length === flags.length && (before.threat !== null) === anyThreat && (before.unsafe !== null) === anyUnsafe ? before : null;
  let wMist: Win | null = null;
  let wThreat: Win | null = null;
  let wUnsafe: Win | null = null;
  let wEither: Win | null = null;
  if (from) {
    let changed = 0;
    const washed = (c: string): boolean => c === 't' || c === 'u';
    for (let h = 0; h < flags.length; h++) {
      const a = from.flags[h] as string;
      const b = flags[h] as string;
      if (a === b) continue;
      changed++;
      const w = windowOfHex(map, h);
      if ((a === '.') !== (b === '.')) wMist = join(wMist, w);
      if ((a === 't') !== (b === 't')) wThreat = join(wThreat, w);
      if ((a === 'u') !== (b === 'u')) wUnsafe = join(wUnsafe, w);
      if (washed(a) !== washed(b)) wEither = join(wEither, w);
    }
    if (changed > FROM_BEFORE_MOST) from = null;
  }
  const part = (inSet: (hex: number) => boolean, sigma: number, was: BorderWork | null, w: Win | null): BorderWork & { done: Win | null } => {
    if (from && was && !w) return { ...was, done: null };
    return borderWork(map, inSet, sigma, from ? was : null, w);
  };
  const mistW = part(input.shown, MIST_SIGMA, from?.mist ?? null, wMist);
  const threatW = anyThreat ? part((h) => state(h) === 'threatened', WASH_SIGMA, from?.threat ?? null, wThreat) : null;
  const unsafeW = anyUnsafe ? part((h) => state(h) === 'unsafe', WASH_SIGMA, from?.unsafe ?? null, wUnsafe) : null;
  // Where both lie, the land of either: where they meet the threatened wash is what the unsafe one
  // leaves (so the two together cover the land with no seam and no unwashed wedge where they meet safe
  // land), and towards safe land each has its own edge.
  const eitherW = threatW && unsafeW ? part((h) => state(h) !== 'safe', WASH_SIGMA, from?.either ?? null, wEither) : null;
  const mist = mistW.out;
  const threat = threatW ? threatW.out : null;
  const unsafe = unsafeW ? unsafeW.out : null;
  const either = eitherW ? eitherW.out : null;
  // The washes' bend and looks are worked out over the whole grid each time (only near an outline).
  const look = threatLook();
  // Where a wash may lie (near a region's outline, or within it), and how near hidden land is there.
  const near = new Uint8Array(n);
  const towardsHidden = new Float32Array(n);
  const reachOut = -WASH_UNDER_MIST - WASH_REACH;
  for (let k = 0; k < n; k++) {
    if ((threat ? (threat[k] as number) : -MIST_REACH) > reachOut || (unsafe ? (unsafe[k] as number) : -MIST_REACH) > reachOut) {
      near[k] = 1;
      towardsHidden[k] = (washSpill(mist[k] as number) - WASH_SPILL) / (WASH_UNDER_MIST - WASH_SPILL);
    }
  }
  const [bt, bu, bw] = bentFields([threat, unsafe, either], rect, nx, nz, near, towardsHidden);
  const data = from ? from.fields.data.slice() : new Uint8Array(n * 4);
  const crossings = riverCrossings(map, input.shown, input.rivers);
  const T: TongueShape = { ...TONGUE, ...input.tongue };
  const reach = 3 * Math.max(T.sigma, T.sigmaAcross) + T.inset;
  const hidden = new Uint8Array(map.cols * map.rows);
  for (let h = 0; h < hidden.length; h++) hidden[h] = input.shown(h) ? 0 : 255;
  // The mist where it was worked out again (all of it when made afresh); the washes and the tongue everywhere.
  const win = from ? mistW.done : wholeOf(nx, nz);
  for (let j = 0; j < nz; j++) {
    const z = rect.z0 + (j + 0.5) / FIELD_RES;
    const rowIn = win !== null && j >= win.j0 && j <= win.j1;
    for (let i = 0; i < nx; i++) {
      const x = rect.x0 + (i + 0.5) / FIELD_RES;
      const k = j * nx + i;
      // The mist where it was worked out again (all of it when made afresh).
      if (rowIn && win && i >= win.i0 && i <= win.i1) data[k * 4] = encodeMist((mist[k] as number) + mistWobble(x, z));
      data[k * 4 + 1] = 0;
      data[k * 4 + 2] = 0;
      if (near[k]) {
        // Read where the bend puts the point (bentFields); how far a wash spills: little between shown
        // regions, more where hidden land lies (the mist's own field, blurred: no step where they meet).
        const spill = washSpill(mist[k] as number);
        const du = bu ? (bu[k] as number) : -MIST_REACH;
        if (bt) {
          // The threatened wash's share: the land of either less the unsafe land, both without their
          // rims (towards safe land it is the threatened land's own edge; where the two meet, what the
          // unsafe wash leaves; where unsafe land meets safe land, nothing), then its rim along the
          // edge it shares with safe land, and its patches.
          const dw = ((bw ?? bt)[k] as number);
          // Held to the threatened land and a seam's width past it, so that no thin threatened line is
          // left along an edge where unsafe land meets safe land (the two distances differ a little).
          const share = Math.min(Math.max(0, washEdge(dw, spill, 0) - (unsafe ? washEdge(du, spill, 0) : 0)), washEdge((bt[k] as number) + WASH_SEAM, spill, 0));
          // Feathered: weaker where it comes in from safe land, full past featherFade (its look).
          const feather = 1 - look.feather * (1 - smoothstep(WASH_FULL, WASH_FULL + look.featherFade, dw));
          data[k * 4 + 1] = Math.round(share * feather * washRim(dw, look.rim, look.rimFade) * threatPatch(x, z) * 255);
        }
        const u = bu ? washEdge(du, spill) : 0;
        data[k * 4 + 2] = Math.round(u * 255);
      }
      let bump = 0;
      for (const c of crossings) {
        if (Math.abs(x - c.x) > reach || Math.abs(z - c.z) > reach) continue;
        const a = (x - c.x) * c.dx + (z - c.z) * c.dz;
        const across = -(x - c.x) * c.dz + (z - c.z) * c.dx;
        bump = Math.max(bump, Math.exp(-((a + T.inset) ** 2 / (2 * T.sigma * T.sigma) + across ** 2 / (2 * T.sigmaAcross * T.sigmaAcross))));
      }
      data[k * 4 + 3] = Math.min(255, Math.round(((bump * T.depth) / TONGUE_SCALE) * 255));
    }
  }
  const rivers = (input.rivers ?? []).map((r) => r.map((p) => ({ x: p.x, y: p.y, half: p.width / 2 })));
  const strip = (b: BorderWork & { done: Win | null }): BorderWork => ({ raw: b.raw, tmp: b.tmp, out: b.out });
  return {
    flags,
    fields: { rect, nx, nz, data, cols: map.cols, rows: map.rows, hidden, rivers },
    mist: strip(mistW),
    threat: threatW ? strip(threatW) : null,
    unsafe: unsafeW ? strip(unsafeW) : null,
    either: eitherW ? strip(eitherW) : null,
    fromBefore: from !== null,
  };
}

/** Whether a world point lies on hidden land (the side rule: off the map, the nearest rim hex). */
export function hiddenAt(f: GroundFields, x: number, z: number): boolean {
  const { col, row } = hexAtWorld(x, z);
  return (f.hidden[sideIndex(f, col, row)] as number) > 0;
}

/**
 * A wash's strength (before its pattern, 0 to 1 of the byte) at a blurred signed distance to its
 * region's outline: from nothing at `spill` outside it to full at WASH_FULL inside, where its rim is
 * strongest (1), easing to WASH_INNER over WASH_RIM_FADE.
 */
export function washEdge(d: number, spill: number = WASH_SPILL, rim: number = WASH_RIM, rimFade: number = WASH_RIM_FADE): number {
  const r = 1 - smoothstep(WASH_FULL, WASH_FULL + rimFade, d);
  return smoothstep(-spill, WASH_FULL, d) * (1 - rim + rim * r);
}

/** A wash's rim at a blurred distance: 1 just inside its edge, easing to 1 − `rim` over `rimFade` (washEdge without its rise). */
export function washRim(d: number, rim: number, rimFade: number): number {
  return 1 - rim + rim * (1 - smoothstep(WASH_FULL, WASH_FULL + rimFade, d));
}

/** How far a wash spills past its outline at a point, from the mist's blurred field there: WASH_SPILL on shown land, WASH_UNDER_MIST towards hidden land. */
export function washSpill(mist: number): number {
  return WASH_SPILL + (WASH_UNDER_MIST - WASH_SPILL) * (1 - smoothstep(-0.1, 0.25, mist));
}

/** A channel of the fields at a world point, as the graphics chip reads it (bilinear between grid points, edges held), 0 to 255. */
export function sampleField(f: GroundFields, channel: 0 | 1 | 2 | 3, x: number, z: number): number {
  const fx = Math.min(f.nx - 1, Math.max(0, (x - f.rect.x0) * FIELD_RES - 0.5));
  const fz = Math.min(f.nz - 1, Math.max(0, (z - f.rect.z0) * FIELD_RES - 0.5));
  const i = Math.min(f.nx - 2, Math.floor(fx));
  const j = Math.min(f.nz - 2, Math.floor(fz));
  const tx = fx - i;
  const tz = fz - j;
  const d = f.data;
  const a = d[(j * f.nx + i) * 4 + channel] as number;
  const b = d[(j * f.nx + i + 1) * 4 + channel] as number;
  const c = d[((j + 1) * f.nx + i) * 4 + channel] as number;
  const e = d[((j + 1) * f.nx + i + 1) * 4 + channel] as number;
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + e) * tx * tz;
}

/** The frontier's value at a world point: the blurred signed distance to hidden land, with its wobble. */
export function frontierValue(f: GroundFields, x: number, z: number): number {
  return decodeMist(sampleField(f, 0, x, z));
}

/** A at a world point, 0 to 1: the tongue's bump, over TONGUE_SCALE. */
export function tongueAt(f: GroundFields, x: number, z: number): number {
  return sampleField(f, 3, x, z) / 255;
}

/** The mist's value at a world point (before the drift): the frontier, lowered by a tongue. */
export function mistValue(f: GroundFields, x: number, z: number): number {
  return frontierValue(f, x, z) - tongueAt(f, x, z) * TONGUE_SCALE;
}

/**
 * The exponent on the mist's cover (shaders.ts `mistExponent`, written from the same constants): `shape`
 * is where the edge's soft patches stand at this point (shaders.ts `mistEdge`, 0 to 1, from the point and
 * the mist's clock), `tongue` the field's A there. From 1 / MIST_EDGE_SPREAD (shape 0) through 1 (shape
 * 1/2) to MIST_EDGE_SPREAD (shape 1), and 1 under a tongue.
 */
export function mistEdgeExponent(shape: number, tongue: number): number {
  return 2 ** ((2 * shape - 1) * Math.log2(MIST_EDGE_SPREAD) * (1 - smoothstep(0, MIST_EDGE_TONGUE, tongue)));
}

/**
 * How much the mist covers at a mist value (1 full, 0 none), as the shader draws it (shaders.ts
 * `mistCoverAt`): its plain cover raised to the edge's exponent at `shape` and `tongue`
 * (`mistEdgeExponent`). The shape is unknown on the CPU (it drifts with the clock); the default, 1/2,
 * is the plain cover. None and full are none and full at every shape, so whatever only asks whether a
 * point is clear (`clearOfMist`) or fully covered holds for every shape.
 */
export function mistCover(value: number, shape = 0.5, tongue = 0): number {
  return (1 - smoothstep(MIST_FULL, MIST_CLEAR, value)) ** mistEdgeExponent(shape, tongue);
}

/** The mist's cover at a world point, lifted by `lift` (the drift's phase) and at an edge `shape`, as the shader draws it. */
export function mistCoverOf(f: GroundFields, x: number, z: number, lift: number, shape = 0.5): number {
  return mistCover(mistValue(f, x, z) + lift, shape, tongueAt(f, x, z));
}

/** How plain the ground is at a frontier value (1 the plain tone of hidden land, 0 the land's own), as the shader draws it. */
export function plainCover(value: number): number {
  return 1 - smoothstep(PLAIN_FULL, PLAIN_CLEAR, value);
}

/** How plain the ground is at a world point, as the shader draws it (full on every hidden point). */
export function plainAt(f: GroundFields, x: number, z: number): number {
  return plainCover(frontierValue(f, x, z));
}

/** How far a world point lies in the river's channel (1 in the water, 0 beyond CHANNEL_KEPT). */
export function channelAt(f: GroundFields, x: number, z: number): number {
  let best = 0;
  for (const river of f.rivers) {
    for (const p of river) {
      if (Math.abs(x - p.x) > p.half + CHANNEL_KEPT[1] || Math.abs(z - p.y) > p.half + CHANNEL_KEPT[1]) continue;
      best = Math.max(best, 1 - smoothstep(p.half + CHANNEL_KEPT[0], p.half + CHANNEL_KEPT[1], Math.hypot(x - p.x, z - p.y)));
    }
  }
  return best;
}

/**
 * How far the land is laid level toward hidden land at world points (heights.ts `reveal`): by the
 * plain, full on every hidden point, but on shown land not in the river's channel.
 */
export function plainOf(f: GroundFields): (x: number, z: number) => number {
  return (x, z) => {
    const p = plainAt(f, x, z);
    if (p <= 0 || hiddenAt(f, x, z)) return p;
    const channel = channelAt(f, x, z);
    if (channel <= 0) return p;
    const sd = signedBorderDistance(f, (h) => f.hidden[h] === 0, x, z);
    return p * (1 - channel * smoothstep(0, CHANNEL_RAMP, sd));
  };
}

/** Whether the river's water is gone at a world point, as the shader draws it: on hidden land, cut at the hex border (under the tongue's full mist). */
export function waterGone(f: GroundFields, x: number, z: number): number {
  return hiddenAt(f, x, z) ? 1 : 0;
}

/** Whether a point lies clear of the mist at every phase of its drift, with room for a thing's own footprint. */
export function clearOfMist(f: GroundFields, x: number, z: number): boolean {
  return mistValue(f, x, z) - MIST_DRIFT >= MIST_CLEAR + STAND_MARGIN;
}
