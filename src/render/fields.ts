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
 * The washes (G threatened, B unsafe): for each state, the signed distance to the outline of the
 * shown hexes of regions in that state (so nothing is told of land under the mist), blurred with
 * WASH_SIGMA, with a still wobble of at most WASH_WOBBLE, through `smoothstep(±WASH_EDGE)`: an edge
 * soft over about 0.4 of a hex that wanders a little, its middle near the region's outline. The
 * threatened wash is then broken into soft patches (THREAT_PATCH); the unsafe one stays even. Their
 * colours and strengths are in art/washes.ts.
 */

import { HEX_RADIUS, hexAtWorld, worldCentre } from '../art/hex.ts';
import { valueNoise } from '../art/noise.ts';
import type { GameMap } from '../sim/index.ts';
import { mapRect } from './coords.ts';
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

/** Gaussian blur of the washes' distance fields (world units). */
export const WASH_SIGMA = 0.3;
/** The washes' still wobble (world units, at most). */
export const WASH_WOBBLE = 0.07;
/** Half the width of a wash's soft edge, world units: it rises from nothing to full over twice this, about half a hex. */
export const WASH_EDGE = 0.23;
/**
 * The threatened wash's soft patches: a noise of this many cells per world unit, turned off the
 * grid's axes, giving a strength from `low` (between patches) to 1 (in them). Soft: no outline, no
 * stroke, nothing in rows.
 */
export const THREAT_PATCH = { cells: 1.9, low: 0.28 } as const;

/** Noise seeds of the fields. */
const SEED = { mist: 1301, wash: 1307, patch: 1311 } as const;

export interface GroundFields {
  /** World rectangle of the grid: point (i, j) lies at x0 + (i + 0.5) / FIELD_RES, z0 + (j + 0.5) / FIELD_RES. */
  readonly rect: Rect;
  readonly nx: number;
  readonly nz: number;
  /** RGBA bytes, row by row: R the mist (MIST_RANGE encoding), G the threatened wash, B the unsafe wash, A 255. */
  readonly data: Uint8Array;
}

/** What the fields are made from, per hex: shown (explored, home, building ground) or not, and the region's state there. */
export interface FieldInput {
  readonly shown: (hex: number) => boolean;
  readonly state: (hex: number) => 'safe' | 'threatened' | 'unsafe';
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

/** A separable Gaussian blur of a grid of numbers (edges held), in place. */
function blur(values: Float32Array, nx: number, nz: number, sigma: number): void {
  const s = sigma * FIELD_RES;
  const radius = Math.ceil(3 * s);
  const kernel = new Float32Array(2 * radius + 1);
  let sum = 0;
  for (let k = -radius; k <= radius; k++) sum += kernel[k + radius] = Math.exp(-(k * k) / (2 * s * s));
  for (let k = 0; k < kernel.length; k++) kernel[k] = (kernel[k] as number) / sum;
  const tmp = new Float32Array(values.length);
  for (let j = 0; j < nz; j++) {
    const row = j * nx;
    for (let i = 0; i < nx; i++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) acc += (kernel[k + radius] as number) * (values[row + Math.min(nx - 1, Math.max(0, i + k))] as number);
      tmp[row + i] = acc;
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) acc += (kernel[k + radius] as number) * (tmp[Math.min(nz - 1, Math.max(0, j + k)) * nx + i] as number);
      values[j * nx + i] = acc;
    }
  }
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

/** The washes' still wobble at a point, at most WASH_WOBBLE either way. */
export function washWobble(x: number, z: number): number {
  return (turnedNoise(x, z, 2.1, SEED.wash) * 0.7 + turnedNoise(x, z, 4.7, SEED.wash + 1) * 0.3) * WASH_WOBBLE;
}

/** The threatened wash's patches at a point: from THREAT_PATCH.low to 1, soft. */
export function threatPatch(x: number, z: number): number {
  const n = turnedNoise(x, z, THREAT_PATCH.cells, SEED.patch) * 0.75 + turnedNoise(x, z, THREAT_PATCH.cells * 2.3, SEED.patch + 1) * 0.25;
  const t = smoothstep(-0.25, 0.35, n);
  return THREAT_PATCH.low + (1 - THREAT_PATCH.low) * t;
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
  const { rect, nx, nz } = fieldGrid(map);
  const out = new Float32Array(nx * nz);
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
  for (let j = 0; j < nz; j++) {
    const z = rect.z0 + (j + 0.5) / FIELD_RES;
    for (let i = 0; i < nx; i++) {
      const x = rect.x0 + (i + 0.5) / FIELD_RES;
      const { col, row } = hexAtWorld(x, z);
      out[j * nx + i] = isUniform(col, row) ? (has(sideIndex(map, col, row)) ? MIST_REACH : -MIST_REACH) : signedBorderDistance(map, has, x, z);
    }
  }
  blur(out, nx, nz, sigma);
  return out;
}

/** The fields for a map and its flags. */
export function groundFields(map: Pick<GameMap, 'cols' | 'rows'>, input: FieldInput): GroundFields {
  const { rect, nx, nz } = fieldGrid(map);
  const n = nx * nz;
  const mist = blurredBorder(map, input.shown, MIST_SIGMA);
  // Only shown land is washed: nothing is told of a region's land under the mist.
  const states = new Map<number, 'safe' | 'threatened' | 'unsafe'>();
  const state = (hex: number): 'safe' | 'threatened' | 'unsafe' => {
    let s = states.get(hex);
    if (s === undefined) states.set(hex, (s = input.shown(hex) ? input.state(hex) : 'safe'));
    return s;
  };
  let anyThreat = false;
  let anyUnsafe = false;
  for (let h = 0; h < map.cols * map.rows; h++) {
    const s = state(h);
    if (s === 'threatened') anyThreat = true;
    else if (s === 'unsafe') anyUnsafe = true;
  }
  const threat = anyThreat ? blurredBorder(map, (h) => state(h) === 'threatened', WASH_SIGMA) : null;
  const unsafe = anyUnsafe ? blurredBorder(map, (h) => state(h) === 'unsafe', WASH_SIGMA) : null;
  const data = new Uint8Array(n * 4);
  for (let j = 0; j < nz; j++) {
    const z = rect.z0 + (j + 0.5) / FIELD_RES;
    for (let i = 0; i < nx; i++) {
      const x = rect.x0 + (i + 0.5) / FIELD_RES;
      const k = j * nx + i;
      data[k * 4] = encodeMist((mist[k] as number) + mistWobble(x, z));
      const t = threat ? (threat[k] as number) : -MIST_REACH;
      const u = unsafe ? (unsafe[k] as number) : -MIST_REACH;
      const ww = t > -WASH_EDGE - WASH_WOBBLE || u > -WASH_EDGE - WASH_WOBBLE ? washWobble(x, z) : 0;
      if (t > -WASH_EDGE - WASH_WOBBLE) data[k * 4 + 1] = Math.round(washEdge(t + ww) * threatPatch(x, z) * 255);
      if (u > -WASH_EDGE - WASH_WOBBLE) data[k * 4 + 2] = Math.round(washEdge(u + ww) * 255);
      data[k * 4 + 3] = 255;
    }
  }
  return { rect, nx, nz, data };
}

/** A wash's strength (before its pattern) at a blurred signed distance to its region's outline. */
export function washEdge(d: number): number {
  return smoothstep(-WASH_EDGE, WASH_EDGE, d);
}

/** A channel of the fields at a world point, as the graphics chip reads it (bilinear between grid points, edges held), 0 to 255. */
export function sampleField(f: GroundFields, channel: 0 | 1 | 2, x: number, z: number): number {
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

/** The mist's field value at a world point (before the drift). */
export function mistValue(f: GroundFields, x: number, z: number): number {
  return decodeMist(sampleField(f, 0, x, z));
}

/** How much the mist covers at a field value (1 full, 0 none), as the shader draws it. */
export function mistCover(value: number): number {
  return 1 - smoothstep(MIST_FULL, MIST_CLEAR, value);
}

/** How plain the ground is at a field value (1 the plain tone of hidden land, 0 the land's own), as the shader draws it. */
export function plainCover(value: number): number {
  return 1 - smoothstep(PLAIN_FULL, PLAIN_CLEAR, value);
}

/** The plain of a set of fields at world points (heights.ts `reveal`). */
export function plainOf(f: GroundFields): (x: number, z: number) => number {
  return (x, z) => plainCover(mistValue(f, x, z));
}

/** Whether a point lies clear of the mist at every phase of its drift, with room for a thing's own footprint. */
export function clearOfMist(f: GroundFields, x: number, z: number): boolean {
  return mistValue(f, x, z) - MIST_DRIFT >= MIST_CLEAR + STAND_MARGIN;
}
