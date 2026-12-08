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
 * WASH_SIGMA, with a still wobble of at most WASH_WOBBLE, through `washEdge`: an edge that can be
 * found, rising from nothing just outside the outline to full within WASH_RISE inside it (a seventh
 * of a hex), soft enough to show no line, and a little stronger just inside it (WASH_RIM). Towards
 * hidden land it runs on softly under the mist's edge (WASH_UNDER_MIST), so no unwashed band lies
 * between the wash and the mist. The threatened wash is then broken into soft patches (THREAT_PATCH),
 * which never fall below THREAT_PATCH.low; the unsafe one stays even. Their colours and strengths are
 * in art/washes.ts.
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

/** The tongue of mist where the river crosses the border (see the head of this file): the bump's spread along the river and across it (Gaussian, world units), how far it lowers the mist's value at its middle, and how far inside hidden land its middle lies. */
export interface TongueShape {
  readonly sigma: number;
  readonly sigmaAcross: number;
  readonly depth: number;
  readonly inset: number;
}
export const TONGUE: TongueShape = { sigma: 0.45, sigmaAcross: 0.6, depth: 0.37, inset: 0.15 };
/** A's scale: A times this is how far the bump lowers the mist's value. */
export const TONGUE_SCALE = 0.5;
/** The river's channel on shown land, kept from the plain's levelling: full to this far beyond the water's edge, gone by the second; and from the border, eased in over CHANNEL_RAMP, so that it rises to the level of hidden land under the tongue's full mist without a wall (world units). */
export const CHANNEL_KEPT = [0.02, 0.1] as const;
export const CHANNEL_RAMP = 0.25;

/** Gaussian blur of the washes' distance fields (world units). */
export const WASH_SIGMA = 0.3;
/** The washes' still wobble (world units, at most). */
export const WASH_WOBBLE = 0.07;
/**
 * A wash's edge (world units of the blurred distance to its region's outline): a smoothstep from
 * WASH_SPILL outside the outline to WASH_FULL inside it, so it rises from a twentieth of its
 * strength to nine tenths within WASH_RISE, about a seventh of a hex, its middle on the outline
 * (before the cure round of step 24 it rose over ±0.23, nearly half a hex, and could not be found).
 */
export const WASH_SPILL = 0.055;
export const WASH_FULL = 0.055;
export const WASH_RISE = 0.14;
/**
 * Where a region meets hidden land, its wash starts this far outside the outline instead, under the
 * mist's thin edge (it is told by the shown land alone: the mist's own field says where hidden land is).
 */
export const WASH_UNDER_MIST = 0.2;
/** Just inside its edge a wash is this share stronger than within, fading over WASH_RIM_FADE: the edge is found, with no line. */
export const WASH_RIM = 0.1;
export const WASH_RIM_FADE = 0.2;
/** A wash's strength well inside its region, as a share of the byte's full (the rim takes the rest). */
export const WASH_INNER = 1 - WASH_RIM;
/**
 * The threatened wash's soft patches: a noise of this many cells per world unit, turned off the
 * grid's axes, giving a strength from `low` (between patches) to 1 (in them). Soft: no outline, no
 * stroke, nothing in rows. The floor is high, so the region has no unwashed hole (it was 0.28).
 */
export const THREAT_PATCH = { cells: 1.9, low: 0.7 } as const;

/** Noise seeds of the fields. */
const SEED = { mist: 1301, wash: 1307, patch: 1311 } as const;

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
  if (from) {
    let changed = 0;
    for (let h = 0; h < flags.length; h++) {
      const a = from.flags[h] as string;
      const b = flags[h] as string;
      if (a === b) continue;
      changed++;
      const w = windowOfHex(map, h);
      if ((a === '.') !== (b === '.')) wMist = join(wMist, w);
      if ((a === 't') !== (b === 't')) wThreat = join(wThreat, w);
      if ((a === 'u') !== (b === 'u')) wUnsafe = join(wUnsafe, w);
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
  const mist = mistW.out;
  const threat = threatW ? threatW.out : null;
  const unsafe = unsafeW ? unsafeW.out : null;
  const data = from ? from.fields.data.slice() : new Uint8Array(n * 4);
  const crossings = riverCrossings(map, input.shown, input.rivers);
  const T: TongueShape = { ...TONGUE, ...input.tongue };
  const reach = 3 * Math.max(T.sigma, T.sigmaAcross) + T.inset;
  const hidden = new Uint8Array(map.cols * map.rows);
  for (let h = 0; h < hidden.length; h++) hidden[h] = input.shown(h) ? 0 : 255;
  // The mist and the washes where they were worked out again (all of it when made afresh); the tongue everywhere.
  const win = from ? join(join(mistW.done, threatW?.done ?? null), unsafeW?.done ?? null) : wholeOf(nx, nz);
  for (let j = 0; j < nz; j++) {
    const z = rect.z0 + (j + 0.5) / FIELD_RES;
    const rowIn = win !== null && j >= win.j0 && j <= win.j1;
    for (let i = 0; i < nx; i++) {
      const x = rect.x0 + (i + 0.5) / FIELD_RES;
      const k = j * nx + i;
      if (rowIn && win && i >= win.i0 && i <= win.i1) {
        data[k * 4] = encodeMist((mist[k] as number) + mistWobble(x, z));
        data[k * 4 + 1] = 0;
        data[k * 4 + 2] = 0;
        const t = threat ? (threat[k] as number) : -MIST_REACH;
        const u = unsafe ? (unsafe[k] as number) : -MIST_REACH;
        const near = -WASH_UNDER_MIST - WASH_WOBBLE;
        const ww = t > near || u > near ? washWobble(x, z) : 0;
        // How far the wash spills: little between shown regions, more where hidden land lies (the
        // mist's own field, blurred: no step where the two meet).
        const spill = t > near || u > near ? washSpill(mist[k] as number) : WASH_SPILL;
        if (t > near) data[k * 4 + 1] = Math.round(washEdge(t + ww, spill) * threatPatch(x, z) * 255);
        if (u > near) data[k * 4 + 2] = Math.round(washEdge(u + ww, spill) * 255);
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
export function washEdge(d: number, spill: number = WASH_SPILL): number {
  const rim = 1 - smoothstep(WASH_FULL, WASH_FULL + WASH_RIM_FADE, d);
  return smoothstep(-spill, WASH_FULL, d) * (WASH_INNER + WASH_RIM * rim);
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

/** How much the mist covers at a mist value (1 full, 0 none), as the shader draws it. */
export function mistCover(value: number): number {
  return 1 - smoothstep(MIST_FULL, MIST_CLEAR, value);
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
