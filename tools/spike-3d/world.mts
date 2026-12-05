/**
 * The piece of the real map that the study shows, and everything derived from it on the CPU:
 * hex geometry, the per-hex states the study pretends (forest, fields, regions, fog), the river's
 * centre line, the paths, and a grid of heights and terrain weights that the ground mesh, the
 * painted ground texture and the placement of objects all read.
 */
import { getMap, distance, hexIndex, TERRAINS } from '../../src/sim/index.ts';
import type { GameMap, MapHex, RegionId, TerrainId } from '../../src/sim/index.ts';
import { fbm, hash2, lerp, noise, smoothstep } from './noise.mts';

export const SQ3 = Math.sqrt(3);
export const MAP: GameMap = getMap();
export const HOME = MAP.hexes[MAP.home] as MapHex;
export const ARK = MAP.hexes[MAP.ark] as MapHex;

/** The sample: 15 columns by 10 rows round `home` (which is at column 9, row 8). */
export const SAMPLE = { col0: 6, col1: 20, row0: 5, row1: 14 } as const;

/** Centre of a hex in world units (hex circumradius 1; x east, z south). */
export function centre(col: number, row: number): [number, number] {
  return [SQ3 * (col + 0.5 * (row & 1)), 1.5 * row];
}

/** The hex (column, row) that contains a point, clamped to the map. */
export function hexAt(x: number, z: number): [number, number] {
  const q = (SQ3 / 3) * x - z / 3;
  const r = (2 / 3) * z;
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  const row = rr;
  const col = rq + (row - (row & 1)) / 2;
  return [col, row];
}

export function hexOf(col: number, row: number): MapHex {
  const c = Math.min(MAP.cols - 1, Math.max(0, col));
  const r = Math.min(MAP.rows - 1, Math.max(0, row));
  return MAP.hexes[hexIndex(c, r)] as MapHex;
}

export function inSample(col: number, row: number): boolean {
  return col >= SAMPLE.col0 && col <= SAMPLE.col1 && row >= SAMPLE.row0 && row <= SAMPLE.row1;
}

/** World rectangle of the sample (x0, z0, x1, z1) and of the ground, which adds a margin. */
export const SAMPLE_RECT = (() => {
  const [ax] = centre(SAMPLE.col0, SAMPLE.row0);
  const [bx] = centre(SAMPLE.col1, SAMPLE.row0 + 1);
  return { x0: ax - SQ3 / 2, z0: 1.5 * SAMPLE.row0 - 1, x1: bx + SQ3 / 2, z1: 1.5 * SAMPLE.row1 + 1 };
})();
const MARGIN = 2.6;
export const GROUND_RECT = {
  x0: SAMPLE_RECT.x0 - MARGIN,
  z0: SAMPLE_RECT.z0 - MARGIN,
  x1: SAMPLE_RECT.x1 + MARGIN,
  z1: SAMPLE_RECT.z1 + MARGIN,
};

// ---------------------------------------------------------------------------------------------
// States the study pretends, so that each look can be judged. None of this is game logic.

export type ForestState = 'full' | 'thinned' | 'stumps';
export type FieldStage = 'bare' | 'sown' | 'growing' | 'ripe';

const key = (col: number, row: number): string => `${col},${row}`;

/** The forest edge next to home is being cut: one hex mostly stumps, two thinned. */
const FOREST_STATES: Readonly<Record<string, ForestState>> = {
  [key(8, 9)]: 'stumps',
  [key(7, 9)]: 'thinned',
  [key(9, 10)]: 'thinned',
  [key(12, 11)]: 'thinned',
};
export function forestState(col: number, row: number): ForestState {
  return FOREST_STATES[key(col, row)] ?? 'full';
}

const FIELD_STAGES: readonly FieldStage[] = ['bare', 'sown', 'growing', 'ripe'];
const FIELD_OVERRIDES: Readonly<Record<string, FieldStage>> = {
  [key(8, 7)]: 'ripe',
  [key(9, 7)]: 'growing',
  [key(7, 8)]: 'sown',
  [key(11, 9)]: 'bare',
  [key(7, 11)]: 'growing',
  [key(8, 11)]: 'ripe',
};
export function fieldStage(col: number, row: number): FieldStage {
  return FIELD_OVERRIDES[key(col, row)] ?? (FIELD_STAGES[Math.floor(hash2(col, row, 7) * 4)] as FieldStage);
}

/**
 * Furrow direction of a field, in radians in the plan (x east, z south). Only directions parallel to
 * a family of hex edges (30°, 90°, 150°, give or take 6°) are used: there the furrows meet the other
 * two edge families at 60°, never at a right angle, so grid and furrows draw no plus signs.
 */
export function furrowAngle(col: number, row: number): number {
  const base = [30, 90, 150][Math.floor(hash2(col, row, 11) * 3)] as number;
  return ((base + (hash2(col, row, 12) - 0.5) * 12) * Math.PI) / 180;
}

/** Region states shown by the overlays: one threatened, one unsafe. */
export const THREATENED: RegionId = 'lower_river';
export const UNSAFE: RegionId = 'river_bend';
export function regionStatus(region: RegionId): 0 | 1 | 2 {
  return region === THREATENED ? 1 : region === UNSAFE ? 2 : 0;
}

/** A band of unexplored hexes in the north and north-west of the sample (and beyond it). */
export function explored(col: number, row: number): boolean {
  if (col < 0 || row < 0 || col >= MAP.cols || row >= MAP.rows) return false;
  const near = distance(hexIndex(col, row), MAP.home) <= 3;
  if (near) return true;
  if (row <= 6 && col <= 14) return false;
  if (col <= 6 && row <= 8) return false;
  return true;
}

// ---------------------------------------------------------------------------------------------
// River and paths as smooth curves in the plan.

type Pt = readonly [number, number];

function catmull(points: readonly Pt[], step: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)] as Pt;
    const p1 = points[i] as Pt;
    const p2 = points[i + 1] as Pt;
    const p3 = points[Math.min(points.length - 1, i + 2)] as Pt;
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const n = Math.max(2, Math.ceil(len / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number): number =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(points[points.length - 1] as Pt);
  return out;
}

/** The river: water and ford hexes in row order, joined by a smooth curve that leaves the map. */
const riverHexes = MAP.hexes.filter((h) => h.terrain === 'water' || h.terrain === 'ford').sort((a, b) => a.row - b.row);
const riverCentres: Pt[] = riverHexes.map((h) => centre(h.col, h.row));
const first = riverCentres[0] as Pt;
const last = riverCentres[riverCentres.length - 1] as Pt;
export const RIVER_LINE: readonly Pt[] = catmull([[first[0], first[1] - 3], ...riverCentres, [last[0], last[1] + 3]], 0.08);
export const FORDS: readonly Pt[] = riverHexes.filter((h) => h.terrain === 'ford').map((h) => centre(h.col, h.row));

function plus(c: Pt, dx: number, dz: number): Pt {
  return [c[0] + dx, c[1] + dz];
}
const H = centre(HOME.col, HOME.row);
/**
 * Footpaths of bare earth. They branch at the home yard at wide angles and never cross one another.
 * Each leaves the yard along a diagonal, so no path meets the hex grid at a right angle there.
 */
export const PATHS: readonly (readonly Pt[])[] = [
  // East to the ford and on to the settlement.
  catmull(
    [plus(H, 0.35, -0.1), centre(10, 7), plus(centre(12, 7), 0, 0.3), plus(centre(14, 8), 0, -0.2), centre(15, 7), plus(centre(16, 7), 0.2, 0.1), centre(17, 7), plus(centre(18, 7), 0, -0.55), centre(19, 7)],
    0.06,
  ),
  // South-west to the cut forest edge.
  catmull([plus(H, -0.25, 0.3), plus(centre(8, 9), 0.3, -0.25), centre(8, 9)], 0.06),
  // South past the building ground to the tar pit.
  catmull([plus(H, 0.15, 0.45), plus(centre(10, 9), -0.2, 0.2), centre(10, 10), plus(centre(9, 11), 0.5, 0.1), centre(9, 12), plus(centre(8, 13), 0.3, 0), centre(7, 14)], 0.06),
];

function distToLine(line: readonly Pt[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i] as Pt;
    const b = line[i + 1] as Pt;
    const vx = b[0] - a[0];
    const vz = b[1] - a[1];
    const wx = x - a[0];
    const wz = z - a[1];
    const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / (vx * vx + vz * vz)));
    const dx = wx - vx * t;
    const dz = wz - vz * t;
    const d = dx * dx + dz * dz;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

// ---------------------------------------------------------------------------------------------
// Buildings (plan positions); the meshes are made in buildings.mts.

export interface House {
  readonly x: number;
  readonly z: number;
  readonly w: number;
  readonly d: number;
  readonly h: number;
  readonly yaw: number;
  readonly roof: 'gable' | 'flat';
}

const S = centre(19, 7);
export const HOUSES: readonly House[] = [
  // Home: the household's dwelling and the store.
  { x: H[0] - 0.12, z: H[1] - 0.12, w: 0.46, d: 0.26, h: 0.15, yaw: 0.18, roof: 'gable' },
  { x: H[0] + 0.3, z: H[1] + 0.2, w: 0.24, d: 0.18, h: 0.11, yaw: -0.35, roof: 'gable' },
  // The settlement: plain dwellings, nothing else.
  { x: S[0] - 0.3, z: S[1] - 0.18, w: 0.3, d: 0.22, h: 0.13, yaw: 0.4, roof: 'flat' },
  { x: S[0] + 0.12, z: S[1] - 0.36, w: 0.26, d: 0.2, h: 0.12, yaw: -0.2, roof: 'gable' },
  { x: S[0] + 0.34, z: S[1] + 0.06, w: 0.28, d: 0.2, h: 0.13, yaw: 1.2, roof: 'flat' },
  { x: S[0] - 0.02, z: S[1] + 0.3, w: 0.32, d: 0.2, h: 0.14, yaw: 0.1, roof: 'gable' },
  { x: S[0] - 0.4, z: S[1] + 0.24, w: 0.22, d: 0.18, h: 0.11, yaw: -0.6, roof: 'flat' },
];
export const SETTLEMENT_CENTRE: Pt = S;
export const HOME_CENTRE: Pt = H;

/** The fence round the settlement: a closed irregular loop with an opening towards the ford. */
export function fenceLoop(): Pt[] {
  const pts: Pt[] = [];
  const n = 220;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    // Opening facing west (towards the ford path).
    const fromWest = Math.abs(((a - Math.PI + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    if (fromWest < 0.2) continue;
    const r = 0.7 + 0.1 * (noise(Math.cos(a) * 2 + 5, Math.sin(a) * 2 + 5, 31) - 0.5) + 0.06 * Math.sin(a * 3 + 1);
    pts.push([S[0] + Math.cos(a) * r, S[1] + Math.sin(a) * r * 0.9]);
  }
  return pts;
}

// ---------------------------------------------------------------------------------------------
// The field: heights and terrain weights on a regular grid over the ground.

export const TERRAIN_INDEX: Readonly<Record<TerrainId, number>> = Object.fromEntries(TERRAINS.map((t, i) => [t, i])) as Record<
  TerrainId,
  number
>;
export const T = TERRAIN_INDEX;
export const TERRAIN_COUNT = TERRAINS.length;
export const WATER_Y = -0.05;

export interface Field {
  readonly nx: number;
  readonly nz: number;
  readonly step: number;
  readonly height: Float32Array;
  /** TERRAIN_COUNT weights per grid point, summing to 1. */
  readonly weights: Float32Array;
  /** Distance to the river's centre line, to the nearest path, and to the nearest house. */
  readonly river: Float32Array;
  readonly path: Float32Array;
  readonly yard: Float32Array;
  /** Wobble of the soft borders between terrains (plan offset). */
  readonly warpX: Float32Array;
  readonly warpZ: Float32Array;
}

/** Height of one terrain's own shape at a point (before the river is cut in). */
function terrainHeight(t: number, x: number, z: number, base: number): number {
  switch (t) {
    case T.hill:
      return 0.22 + 0.55 * fbm(x * 0.55, z * 0.55, 41, 4) + 0.08 * fbm(x * 2.2, z * 2.2, 42, 3);
    case T.field:
      return 0.03 + 0.35 * base;
    case T.forest:
      return 0.06 + base + 0.03 * fbm(x * 3, z * 3, 43, 2);
    case T.water:
      return -0.02 + 0.5 * base;
    case T.ford:
      return 0.0 + 0.5 * base;
    case T.tarpit:
      return 0.04 + 0.4 * base;
    case T.settlement:
    case T.home:
      return 0.05 + 0.25 * base;
    case T.ark:
      return 0.06;
    default:
      return 0.03 + base + 0.025 * fbm(x * 2.5, z * 2.5, 44, 2);
  }
}

/** Terrain weights at one plan point: soft, irregular borders from a warped soft-min over hex centres. */
export function weightsAt(x: number, z: number, out: Float32Array, offset: number, sharp = 7): [number, number] {
  const wx = (fbm(x * 0.8, z * 0.8, 3, 3) - 0.5) * 0.7 + (noise(x * 4, z * 4, 4) - 0.5) * 0.12;
  const wz = (fbm(x * 0.8, z * 0.8, 5, 3) - 0.5) * 0.7 + (noise(x * 4, z * 4, 6) - 0.5) * 0.12;
  const px = x + wx;
  const pz = z + wz;
  const [c0, r0] = hexAt(px, pz);
  for (let t = 0; t < TERRAIN_COUNT; t++) out[offset + t] = 0;
  const cand: [number, number][] = [[c0, r0]];
  const odd = r0 & 1;
  const dirs = odd
    ? [[1, 0], [-1, 0], [0, -1], [1, -1], [0, 1], [1, 1]]
    : [[1, 0], [-1, 0], [-1, -1], [0, -1], [-1, 1], [0, 1]];
  for (const [dc, dr] of dirs) cand.push([c0 + (dc as number), r0 + (dr as number)]);
  let dmin = Infinity;
  const ds: number[] = [];
  for (const [c, r] of cand) {
    const [cx, cz] = centre(c, r);
    const d = Math.hypot(px - cx, pz - cz);
    ds.push(d);
    if (d < dmin) dmin = d;
  }
  let sum = 0;
  cand.forEach(([c, r], k) => {
    const w = Math.exp(-sharp * ((ds[k] as number) - dmin));
    const t = TERRAIN_INDEX[hexOf(c, r).terrain];
    out[offset + t] = (out[offset + t] as number) + w;
    sum += w;
  });
  for (let t = 0; t < TERRAIN_COUNT; t++) out[offset + t] = (out[offset + t] as number) / sum;
  return [wx, wz];
}

export function buildField(step = 0.1): Field {
  const nx = Math.ceil((GROUND_RECT.x1 - GROUND_RECT.x0) / step) + 1;
  const nz = Math.ceil((GROUND_RECT.z1 - GROUND_RECT.z0) / step) + 1;
  const n = nx * nz;
  const height = new Float32Array(n);
  const weights = new Float32Array(n * TERRAIN_COUNT);
  const river = new Float32Array(n);
  const path = new Float32Array(n);
  const yard = new Float32Array(n);
  const warpX = new Float32Array(n);
  const warpZ = new Float32Array(n);
  const tar = centre(7, 14);
  const ark = centre(ARK.col, ARK.row);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const x = GROUND_RECT.x0 + i * step;
      const z = GROUND_RECT.z0 + j * step;
      const [wx, wz] = weightsAt(x, z, weights, k * TERRAIN_COUNT);
      warpX[k] = wx;
      warpZ[k] = wz;
      const base = 0.1 * (fbm(x * 0.3, z * 0.3, 2, 4) - 0.5);
      let h = 0;
      for (let t = 0; t < TERRAIN_COUNT; t++) {
        const w = weights[k * TERRAIN_COUNT + t] as number;
        if (w > 0.002) h += w * terrainHeight(t, x, z, base);
      }
      // The building ground is level.
      const da = Math.hypot(x - ark[0], z - ark[1]);
      h = lerp(h, 0.06, smoothstep(0.95, 0.6, da));
      // The tar seep lies in a hollow.
      const dt = Math.hypot(x - tar[0], z - tar[1]);
      h -= 0.12 * smoothstep(0.75, 0.15, dt);
      // The river: a channel along its centre line, shallow at the fords, between banks.
      const dr = distToLine(RIVER_LINE, x, z);
      river[k] = dr;
      const half = 0.36 + 0.1 * (noise(x * 0.9, z * 0.9, 51) - 0.5);
      let ford = 0;
      for (const f of FORDS) ford = Math.max(ford, smoothstep(0.75, 0.3, Math.hypot(x - f[0], z - f[1])));
      const bed = lerp(-0.36, -0.1, ford) + 0.04 * (noise(x * 3, z * 3, 52) - 0.5);
      const bank = smoothstep(half + 0.22, half - 0.12, dr);
      h = lerp(h, bed, bank);
      // Low ground beside the river.
      h -= 0.05 * smoothstep(1.4, 0.4, dr) * (1 - bank);
      height[k] = h;
      let dp = Infinity;
      for (const p of PATHS) dp = Math.min(dp, distToLine(p, x, z));
      path[k] = dp;
      let dy = Infinity;
      for (const hs of HOUSES) dy = Math.min(dy, Math.hypot(x - hs.x, z - hs.z) - Math.max(hs.w, hs.d) * 0.5);
      yard[k] = dy;
    }
  }
  return { nx, nz, step, height, weights, river, path, yard, warpX, warpZ };
}

/** Bilinear lookup in a grid array of the field. */
export function sample(field: Field, arr: Float32Array, x: number, z: number, stride = 1, offset = 0): number {
  const fx = Math.min(field.nx - 1.001, Math.max(0, (x - GROUND_RECT.x0) / field.step));
  const fz = Math.min(field.nz - 1.001, Math.max(0, (z - GROUND_RECT.z0) / field.step));
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const u = fx - i;
  const v = fz - j;
  const k = j * field.nx + i;
  const a = arr[k * stride + offset] as number;
  const b = arr[(k + 1) * stride + offset] as number;
  const c = arr[(k + field.nx) * stride + offset] as number;
  const d = arr[(k + field.nx + 1) * stride + offset] as number;
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function heightAt(field: Field, x: number, z: number): number {
  return sample(field, field.height, x, z);
}

export function weightAt(field: Field, t: number, x: number, z: number): number {
  return sample(field, field.weights, x, z, TERRAIN_COUNT, t);
}
