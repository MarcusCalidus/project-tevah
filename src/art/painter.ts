/**
 * The terrain painter: paints any rectangle of the map into a Canvas 2D context.
 *
 * paintTerrain(ctx, { map, scale, detail, x, y, width, height })
 *   map     the simulation's map (getMap())
 *   scale   pixels per hex width (44 is a hex 44 px wide)
 *   detail  'planning' (flat fills, no light, no texture), 'normal' or 'close'
 *   x, y, width, height
 *           the rectangle in map pixels (see hex.ts: pixel 0 is the left edge of column 0 and the
 *           top corner of row 0); it is painted at (0, 0) of `ctx`, so the canvas needs to be
 *           `width` × `height`. Use integer values.
 *
 * Guarantees:
 *   - Same input, same pixels: no Math.random, no clock; every variation comes from hashes of
 *     world coordinates and hex positions.
 *   - Adjacent chunks join without a seam: every pixel is computed from its world position alone;
 *     the relief and its shadows are worked out over a margin round the rectangle; the hex grid is
 *     computed per pixel too; dwellings and walls are drawn from every hex that reaches into the
 *     rectangle, in one global order.
 *   - Safe for any rectangle, also one that reaches past the map: land beyond the rim continues
 *     the nearest hex.
 *   - Paints only the base terrain, which never changes during play. What changes (the trees of a
 *     forest, the crop of a field, piles, fog, region states) is painted by layers.ts, one hex at a
 *     time, for the renderer to cache per state and draw on top.
 *
 * Order: ground (per pixel: material, texture, light, shadow, haze, and the quiet hex grid, which
 * is left out over water), then dwellings and walls, which stand in front of the grid lines.
 *
 * Cost: the per-pixel pass dominates. For a quick first view, paint at half the scale and let the
 * renderer stretch it, then paint at full scale (`coarse` below).
 */

import type { GameMap, TerrainId } from '../sim/index.ts';
import { dwelling, lowWall, settlementHouse } from './buildings.ts';
import { groundModel, MAT, newSample, sampleGround, shadeSample } from './ground.ts';
import { hashInts, Variation, SALT } from './hash.ts';
import { HEX_RADIUS, hexAtWorld, hexPixelCentre, insideHex, mapPixelSize, pixelToWorld, TILT, worldCentre } from './hex.ts';
import type { Point } from './hex.ts';
import { PALETTE } from './palette.ts';
import { blob, Pen } from './pen.ts';
import type { Ctx, Detail } from './pen.ts';

export interface PaintRequest {
  readonly map: GameMap;
  readonly scale: number;
  readonly detail: Detail;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The light, a unit vector pointing towards it: from the upper left (north-west), fairly high. */
const LIGHT = (() => {
  const v = { x: -0.55, y: -0.6, z: 0.75 };
  const n = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / n, y: v.y / n, z: v.z / n };
})();
/** How strongly a slope turned towards or away from the light moves its colour along the ramp. */
const LIGHT_GAIN = 1.1;
const LIGHT_MIN = -0.42;
const LIGHT_MAX = 0.3;
/** Cast shadows of the relief: how far to look towards the light (world units), in how many steps, and how dark. */
const SHADOW_LOOK = 0.24;
const SHADOW_STEPS = 6;
const SHADOW_DARK = 0.35;
/** Rises smaller than this cast no shadow (keeps the soft relief of the meadow free of streaks), and over this much more the shadow is full. */
const SHADOW_TOLERANCE = 0.012;
const SHADOW_SOFTNESS = 0.04;
/** Haze of distance at the top of the map (a share of the way to the sky's light tone). */
const HAZE_TOP = 0.12;
/** Hex grid: line width as a share of the scale (at least one pixel), and its strength. */
const GRID_SHARE = 0.016;
const GRID_ALPHA = 0.34;
/** Half the width of the grid line's soft edge, in pixels, and its least width. */
const GRID_SOFT = 0.65;
const GRID_MIN_PX = 1.3;

/** Largest canvas side the renderer should ask for (the painter itself takes any size). */
export const MAX_CHUNK = 2048;

/** Paints the rectangle of the map described by `req` into `ctx` at (0, 0). */
export function paintTerrain(ctx: Ctx, req: PaintRequest): void {
  paintGround(ctx, req);
  paintStructures(ctx, req);
}

/** The haze of distance at map pixel height `py` (0 at the bottom of the map, HAZE_TOP at its top). */
export function hazeAt(py: number, mapHeight: number): number {
  return HAZE_TOP * Math.max(0, 1 - py / mapHeight);
}

const GRID_RGB = [(PALETTE.border.base >> 16) & 255, (PALETTE.border.base >> 8) & 255, PALETTE.border.base & 255] as const;

/** Normals of the three pairs of hex edges (untilted world units). */
const EDGE_NORMALS = [
  [1, 0],
  [0.5, 0.8660254],
  [-0.5, 0.8660254],
] as const;

/**
 * How much of a pixel the hex grid covers (0 to 1), for a line `widthPx` wide. Worked out per pixel
 * from its world position, so the grid is the same in every chunk, three lines meet at each corner,
 * and it is left out over water (a line across the river would make a cross with it).
 */
function gridCover(map: GameMap, wx: number, wy: number, scale: number, widthPx: number): number {
  const { col, row } = hexAtWorld(wx, wy);
  if (col < 0 || row < 0 || col >= map.cols || row >= map.rows) return 0;
  const c = worldCentre(col, row);
  const lx = wx - c.x;
  const ly = wy - c.y;
  let best = Infinity;
  for (const [nx, ny] of EDGE_NORMALS) {
    const along = Math.abs(nx * lx + ny * ly);
    // Distance to that edge in screen pixels: the edge's normal measured in pixel space.
    const perPixel = Math.hypot(nx / scale, ny / (scale * TILT));
    best = Math.min(best, (0.5 - along) / perPixel);
  }
  // A soft edge over a little more than a pixel, so a thin slanted line stays whole and never breaks into dots.
  const t = Math.min(1, Math.max(0, (best - (widthPx / 2 - GRID_SOFT)) / (2 * GRID_SOFT)));
  return 1 - t * t * (3 - 2 * t);
}

/** Map pixel size of the whole map at a scale. */
export function terrainSize(map: GameMap, scale: number): { readonly width: number; readonly height: number } {
  return mapPixelSize(map.cols, map.rows, scale);
}

function paintGround(ctx: Ctx, req: PaintRequest): void {
  const { map, scale, x, y, width, height } = req;
  const flat = req.detail === 'planning';
  const model = groundModel(map);
  const full = terrainSize(map, scale);
  // The margin round the rectangle in which relief is computed, for slopes and cast shadows.
  const pad = flat ? 0 : Math.ceil(SHADOW_LOOK * scale) + 2;
  const W = width + 2 * pad;
  const H = height + 2 * pad;
  const heights = new Float32Array(W * H);
  const mats = new Uint8Array(W * H);
  const aux = new Float32Array(W * H);
  const aux2 = new Float32Array(W * H);
  const shoal = new Float32Array(W * H);
  const bar = new Float32Array(W * H);
  const s = newSample();

  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const w = pixelToWorld(x - pad + i + 0.5, y - pad + j + 0.5, scale);
      sampleGround(model, w.x, w.y, scale, flat, s);
      const k = j * W + i;
      heights[k] = s.height;
      mats[k] = s.mat;
      aux[k] = s.aux;
      aux2[k] = s.aux2;
      shoal[k] = s.shoal;
      bar[k] = s.bar;
    }
  }

  const gridWidth = Math.max(GRID_MIN_PX, scale * GRID_SHARE);
  const image = ctx.createImageData(width, height);
  const data = image.data;
  // World size of one pixel, across and down.
  const pxW = 1 / scale;
  const pxH = 1 / (scale * TILT);
  // Light direction in pixels, for the shadow march.
  const lightLen = Math.hypot(LIGHT.x, LIGHT.y);
  const stepWorld = SHADOW_LOOK / SHADOW_STEPS;
  const marchX = (LIGHT.x / lightLen) * stepWorld * scale;
  const marchY = (LIGHT.y / lightLen) * stepWorld * scale * TILT;
  const sunRise = (LIGHT.z / lightLen) * stepWorld;
  for (let j = 0; j < height; j++) {
    const py = y + j + 0.5;
    const haze = hazeAt(py, full.height);
    for (let i = 0; i < width; i++) {
      const k = (j + pad) * W + (i + pad);
      let light = 0;
      let slope = 0;
      if (!flat) {
        const hx = ((heights[k + 1] as number) - (heights[k - 1] as number)) / (2 * pxW);
        const hy = ((heights[k + W] as number) - (heights[k - W] as number)) / (2 * pxH);
        const n = Math.hypot(hx, hy, 1);
        const lambert = (-hx * LIGHT.x - hy * LIGHT.y + LIGHT.z) / n;
        light = Math.min(LIGHT_MAX, Math.max(LIGHT_MIN, (lambert - LIGHT.z) * LIGHT_GAIN));
        slope = Math.hypot(hx, hy);
        // Soft cast shadow: the share of the look towards the light that the land blocks.
        const h0 = heights[k] as number;
        let blocked = 0;
        for (let t = 1; t <= SHADOW_STEPS; t++) {
          const si = Math.round(i + pad + marchX * t);
          const sj = Math.round(j + pad + marchY * t);
          if (si < 0 || sj < 0 || si >= W || sj >= H) break;
          const rise = (heights[sj * W + si] as number) - h0 - sunRise * t;
          blocked += Math.min(1, Math.max(0, (rise - SHADOW_TOLERANCE) / SHADOW_SOFTNESS));
        }
        blocked /= SHADOW_STEPS;
        light -= blocked * SHADOW_DARK;
      }
      const w = pixelToWorld(x + i + 0.5, py, scale);
      s.mat = mats[k] as typeof s.mat;
      s.aux = aux[k] as number;
      s.aux2 = aux2[k] as number;
      s.shoal = shoal[k] as number;
      s.bar = bar[k] as number;
      s.height = heights[k] as number;
      const o = (j * width + i) * 4;
      shadeSample(s, w.x, w.y, scale, flat, light, slope, flat ? 0 : haze, data, o);
      const line = gridCover(map, w.x, w.y, scale, gridWidth) * GRID_ALPHA * (s.mat === MAT.water ? 0 : 1);
      if (line > 0) {
        data[o] = (data[o] as number) + (GRID_RGB[0] - (data[o] as number)) * line;
        data[o + 1] = (data[o + 1] as number) + (GRID_RGB[1] - (data[o + 1] as number)) * line;
        data[o + 2] = (data[o + 2] as number) + (GRID_RGB[2] - (data[o + 2] as number)) * line;
      }
    }
  }
  ctx.putImageData(image, 0, 0);
}

/** The hexes whose drawings may reach into the rectangle (with `reach` units of room above and below). */
function hexesNear(req: PaintRequest, reach: number): { col: number; row: number; centre: Point }[] {
  const { map, scale, x, y, width, height } = req;
  const out: { col: number; row: number; centre: Point }[] = [];
  const marginX = scale * (0.5 + reach);
  const marginY = scale * (HEX_RADIUS * TILT + reach);
  for (let row = 0; row < map.rows; row++) {
    for (let col = 0; col < map.cols; col++) {
      const c = hexPixelCentre(col, row, scale);
      if (c.x + marginX < x || c.x - marginX > x + width || c.y + marginY < y || c.y - marginY > y + height) continue;
      out.push({ col, row, centre: { x: c.x - x, y: c.y - y } });
    }
  }
  return out;
}

/** Dwellings, the household's store and settlement walls, which never change. */
function paintStructures(ctx: Ctx, req: PaintRequest): void {
  const { map, scale, detail } = req;
  for (const h of hexesNear(req, 0.4)) {
    const terrain = map.hexes[h.row * map.cols + h.col]?.terrain;
    const pen = new Pen(ctx, h.centre.x, h.centre.y, scale);
    if (detail === 'close' && terrain) scatter(pen, h.col, h.row, terrain);
    if (terrain === 'settlement') settlement(pen, h.col, h.row, detail);
    else if (terrain === 'home') home(pen, h.col, h.row, detail);
    else if (terrain === 'hill' && detail === 'planning') hillMark(pen);
  }
}

/** Close detail: low clumps of grass on open land, stones on hills. Each at least a few pixels across, none at the centre. */
const SCATTER: Partial<Record<TerrainId, { count: number; size: number; kind: 'grass' | 'stone' }>> = {
  plain: { count: 7, size: 0.028, kind: 'grass' },
  hill: { count: 6, size: 0.022, kind: 'stone' },
  tarpit: { count: 3, size: 0.026, kind: 'grass' },
  water: { count: 3, size: 0.026, kind: 'grass' },
};
const SCATTER_MIN_PX = 3;
const SCATTER_CLEAR = 0.16;

function scatter(pen: Pen, col: number, row: number, terrain: TerrainId): void {
  const spec = SCATTER[terrain];
  if (!spec || !pen.shows(spec.size, SCATTER_MIN_PX)) return;
  const v = new Variation(hashInts(col, row, SALT.ground));
  const spots: Point[] = [];
  for (let i = 0; i < spec.count * 4 && spots.length < spec.count; i++) {
    const p = { x: v.range(-0.42, 0.42), y: v.range(-0.38, 0.38) * TILT };
    if (insideHex(p, 0.08) && Math.hypot(p.x, p.y / TILT) > SCATTER_CLEAR) spots.push(p);
  }
  spots.sort((a, b) => a.y - b.y);
  for (const p of spots) {
    const r = spec.size * v.range(0.75, 1.25);
    pen.softShadow(p.x + r * 0.5, p.y + r * 0.35, r * 1.3, r * 0.5, 0.35);
    const shape = blob(p.x, p.y - r * 0.4, r * 1.2, r * 0.8, v, 7, 0.3);
    if (spec.kind === 'grass') pen.fillLit(shape, PALETTE.meadow.pale, PALETTE.meadow.light, PALETTE.meadow.shade);
    else pen.fillLit(shape, PALETTE.clay.pale, PALETTE.clay.base, PALETTE.earth.shade);
  }
}

/** Planning view: one simple rise on a hill, off the hex's centre. */
function hillMark(pen: Pen): void {
  pen.fill([-0.3, 0.16, -0.18, 0.02, -0.04, -0.06, 0.06, -0.02, 0.2, 0.1, 0.28, 0.16], PALETTE.hill.light);
}

const SETTLEMENT_SLOTS: readonly Point[] = [
  { x: -0.17, y: -0.06 },
  { x: 0.13, y: -0.09 },
  { x: -0.28, y: 0.1 },
  { x: 0.27, y: 0.07 },
  { x: 0.0, y: 0.14 },
  { x: -0.05, y: -0.13 },
];

function settlement(pen: Pen, col: number, row: number, detail: Detail): void {
  const v = new Variation(hashInts(col, row, SALT.buildings));
  if (detail === 'planning') {
    dwelling(pen, { at: { x: 0, y: 0.12 }, width: 0.34, height: 0.12, depth: 0.16, roof: PALETTE.roof, door: null }, 'planning', v);
    return;
  }
  const chosen = SETTLEMENT_SLOTS.map((p) => ({ p: { x: p.x + v.range(-0.03, 0.03), y: p.y + v.range(-0.02, 0.02) }, k: v.next() }))
    .sort((a, b) => a.k - b.k)
    .slice(0, v.int(4, 5))
    .map((s) => s.p)
    .sort((a, b) => a.y - b.y);
  for (const at of chosen) dwelling(pen, settlementHouse(at, v), detail, v);
  // A low earthen wall across the front, in two runs with an opening between them.
  const wy = 0.27;
  lowWall(pen, [{ x: -0.4, y: 0.06 }, { x: -0.3, y: wy - 0.01 }, { x: -0.07, y: wy + 0.04 }], 0.035, 0.025, detail);
  lowWall(pen, [{ x: 0.08, y: wy + 0.04 }, { x: 0.3, y: wy - 0.01 }, { x: 0.4, y: 0.06 }], 0.035, 0.025, detail);
}

function home(pen: Pen, col: number, row: number, detail: Detail): void {
  const v = new Variation(hashInts(col, row, SALT.buildings));
  if (detail === 'planning') {
    dwelling(pen, { at: { x: 0, y: 0.12 }, width: 0.36, height: 0.13, depth: 0.16, roof: PALETTE.household, door: null }, 'planning', v);
    return;
  }
  // The store behind, the dwelling in front of it to the left.
  dwelling(pen, { at: { x: 0.21, y: -0.03 }, width: 0.22, height: 0.11, depth: 0.13, roof: PALETTE.store, door: 0.5 }, detail, v);
  dwelling(pen, { at: { x: -0.1, y: 0.15 }, width: 0.36, height: 0.15, depth: 0.17, roof: PALETTE.household, door: -0.45 }, detail, v);
  if (detail === 'close') lowWall(pen, [{ x: 0.14, y: 0.27 }, { x: 0.34, y: 0.2 }], 0.025, 0.02, detail);
}

/**
 * Paints the whole map in chunks of at most `chunk` pixels a side, calling `make(width, height)`
 * for each canvas. `coarse` paints at that share of the scale (for a quick first view).
 */
export function paintMapChunks<C extends { getContext(id: '2d'): Ctx | null }>(
  map: GameMap,
  scale: number,
  detail: Detail,
  make: (width: number, height: number) => C,
  chunk = MAX_CHUNK,
): { x: number; y: number; canvas: C }[] {
  const size = terrainSize(map, scale);
  const out: { x: number; y: number; canvas: C }[] = [];
  for (let y = 0; y < size.height; y += chunk) {
    for (let x = 0; x < size.width; x += chunk) {
      const width = Math.min(chunk, size.width - x);
      const height = Math.min(chunk, size.height - y);
      const canvas = make(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      paintTerrain(ctx, { map, scale, detail, x, y, width, height });
      out.push({ x, y, canvas });
    }
  }
  return out;
}
