/**
 * The painters of the map's flat pictures. Each paints any rectangle of the map into a Canvas 2D
 * context:
 *
 *   paintGroundColour(ctx, req)  the ground's unlit surface colour, for the 3D terrain's texture
 *   paintRoughness(ctx, req)     roughness for the 3D material, as grey (black shiny, white matt)
 *   paintHeight(ctx, req)        the height field as grey, for looking at it (not needed by the scene)
 *   paintPlanning(ctx, req)      the flat planning view, with simple marks (no hex lines: decision 156)
 *
 * req = { map, scale, x, y, width, height, fields?, grid? }
 *   map     the simulation's map (getMap())
 *   scale   pixels per hex width of the picture
 *   x, y, width, height
 *           the rectangle in map pixels (hex.ts: pixel 0 is the left edge of column 0 and the top
 *           corner of row 0; one scale on both axes, seen straight from above). It is painted at
 *           (0, 0) of `ctx`, so the canvas needs to be `width` × `height`. Use integers.
 *   fields  the crop state of each field hex (default bare); repaint a field's rectangle
 *           (`hexPixelRect`) when its state changes
 *   grid    draw the quiet hex grid into the picture (default off; no picture the game shows has
 *           it since decision 156: only the art sheet's own grid pictures ask for it); it is left out
 *           over the river bed and paths
 *
 * Guarantees, for every painter:
 *   - Same input, same pixels: no Math.random, no clock; every variation comes from hashes of world
 *     coordinates and hex positions.
 *   - Adjacent chunks join without a seam: every pixel is computed from its world position alone,
 *     and the few shapes (planning marks) are drawn from every hex that reaches into the rectangle.
 *   - Safe for any rectangle, also one that reaches past the map: land beyond the rim continues the
 *     nearest hex.
 *   - No light is baked into the ground colour or the roughness: no shading, shadows or haze.
 */

import type { GameMap } from '../sim/index.ts';
import { colourOf, groundModel, heightAt, MAT, newSample, planningColourOf, roughnessOf, sampleGround, samplePlanning } from './ground.ts';
import type { FieldLook } from './ground.ts';
import { hashInts, SALT, Variation } from './hash.ts';
import { HEX_RADIUS, hexAtWorld, hexPixelCentre, mapPixelSize, pixelToWorld, worldCentre } from './hex.ts';
import type { Point } from './hex.ts';
import { PALETTE } from './palette.ts';
import { blob, Pen } from './pen.ts';
import type { Ctx } from './pen.ts';

export interface PaintRequest {
  readonly map: GameMap;
  readonly scale: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fields?: (index: number) => FieldLook;
  readonly grid?: boolean;
  /**
   * Which hexes may be told (explored, or home and the building ground). A hex it leaves out is
   * painted in one plain meadow tone, with no mark: nothing of it is read from the map. Without it,
   * every hex is painted.
   */
  readonly shown?: (index: number) => boolean;
}

/** Whether the pixel at (wx, wy) lies on a hex of the map that may not be told. */
function hidden(req: PaintRequest, wx: number, wy: number): boolean {
  if (!req.shown) return false;
  // Beyond the rim the ground continues its rim hex: it is hidden with it.
  const h = hexAtWorld(wx, wy);
  const col = Math.min(req.map.cols - 1, Math.max(0, h.col));
  const row = Math.min(req.map.rows - 1, Math.max(0, h.row));
  return !req.shown(row * req.map.cols + col);
}

// Hidden land is one plain meadow tone: it says nothing, and where the mist's edge thins it reads as
// grass (a pale tone there, lit and grained by the ground's shader, would read as frost).
export const HIDDEN_GROUND = PALETTE.meadow.base;
const MIST_RGB = [(HIDDEN_GROUND >> 16) & 255, (HIDDEN_GROUND >> 8) & 255, HIDDEN_GROUND & 255] as const;

function mistPixel(data: Uint8ClampedArray, o: number): void {
  data[o] = MIST_RGB[0];
  data[o + 1] = MIST_RGB[1];
  data[o + 2] = MIST_RGB[2];
  data[o + 3] = 255;
}

/** Largest canvas side the renderer should ask for (the painters themselves take any size). */
export const MAX_CHUNK = 2048;
/** Hex grid: line width as a share of the scale, its least width and soft edge (pixels), its strength. */
const GRID_SHARE = 0.016;
const GRID_MIN_PX = 1.3;
const GRID_SOFT = 0.65;
const GRID_ALPHA = 0.34;
/** Height picture: the heights that map to black and to white (world units). */
const HEIGHT_RANGE = [-0.12, 0.45] as const;

const bare = (): FieldLook => 'bare';

/** Map pixel size of the whole map at a scale. */
export function terrainSize(map: GameMap, scale: number): { readonly width: number; readonly height: number } {
  return mapPixelSize(map.cols, map.rows, scale);
}

/** The rectangle of map pixels that hex (col, row) covers at a scale (to repaint one field). */
export function hexPixelRect(col: number, row: number, scale: number): { x: number; y: number; width: number; height: number } {
  const c = hexPixelCentre(col, row, scale);
  const x = Math.floor(c.x - scale / 2) - 1;
  const y = Math.floor(c.y - HEX_RADIUS * scale) - 1;
  return { x, y, width: Math.ceil(scale) + 2, height: Math.ceil(2 * HEX_RADIUS * scale) + 2 };
}

const GRID_RGB = [(PALETTE.border.base >> 16) & 255, (PALETTE.border.base >> 8) & 255, PALETTE.border.base & 255] as const;
const EDGE_NORMALS = [
  [1, 0],
  [0.5, 0.8660254],
  [-0.5, 0.8660254],
] as const;

/** How much of a pixel the hex grid covers (0 to 1), worked out from its world position. Three lines meet at each corner. */
function gridCover(map: GameMap, wx: number, wy: number, scale: number, widthPx: number): number {
  const { col, row } = hexAtWorld(wx, wy);
  if (col < 0 || row < 0 || col >= map.cols || row >= map.rows) return 0;
  const c = worldCentre(col, row);
  let best = Infinity;
  for (const [nx, ny] of EDGE_NORMALS) best = Math.min(best, (0.5 - Math.abs(nx * (wx - c.x) + ny * (wy - c.y))) * scale);
  // A soft edge over a little more than a pixel, so a thin slanted line stays whole and never breaks into dots.
  const t = Math.min(1, Math.max(0, (best - (widthPx / 2 - GRID_SOFT)) / (2 * GRID_SOFT)));
  return 1 - t * t * (3 - 2 * t);
}

function blendGrid(data: Uint8ClampedArray, o: number, line: number): void {
  if (line <= 0) return;
  data[o] = (data[o] as number) + (GRID_RGB[0] - (data[o] as number)) * line;
  data[o + 1] = (data[o + 1] as number) + (GRID_RGB[1] - (data[o + 1] as number)) * line;
  data[o + 2] = (data[o + 2] as number) + (GRID_RGB[2] - (data[o + 2] as number)) * line;
}

/** Runs `pixel` for every pixel of the rectangle, with its world position, and puts the result into `ctx`. */
function perPixel(ctx: Ctx, req: PaintRequest, pixel: (wx: number, wy: number, data: Uint8ClampedArray, o: number) => void): void {
  const image = ctx.createImageData(req.width, req.height);
  const data = image.data;
  for (let j = 0; j < req.height; j++) {
    for (let i = 0; i < req.width; i++) {
      const w = pixelToWorld(req.x + i + 0.5, req.y + j + 0.5, req.scale);
      pixel(w.x, w.y, data, (j * req.width + i) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
}

/** The ground's unlit surface colour. */
export function paintGroundColour(ctx: Ctx, req: PaintRequest): void {
  const model = groundModel(req.map);
  const s = newSample();
  const fields = req.fields ?? bare;
  const gridWidth = Math.max(GRID_MIN_PX, req.scale * GRID_SHARE);
  perPixel(ctx, req, (wx, wy, data, o) => {
    if (hidden(req, wx, wy)) return mistPixel(data, o);
    sampleGround(model, wx, wy, req.scale, s);
    colourOf(s, wx, wy, req.scale, fields, data, o);
    if (req.grid && s.mat !== MAT.bed && s.wear < 0.5) blendGrid(data, o, gridCover(req.map, wx, wy, req.scale, gridWidth) * GRID_ALPHA);
  });
}

/** Roughness as grey: black is shiny (water bed, tar), white is matt. */
export function paintRoughness(ctx: Ctx, req: PaintRequest): void {
  const model = groundModel(req.map);
  const s = newSample();
  perPixel(ctx, req, (wx, wy, data, o) => {
    const g = hidden(req, wx, wy) ? 255 : Math.round((sampleGround(model, wx, wy, req.scale, s), roughnessOf(s, wx, wy)) * 255);
    data[o] = g;
    data[o + 1] = g;
    data[o + 2] = g;
    data[o + 3] = 255;
  });
}

/** The height field as grey, from HEIGHT_RANGE (black) to white, for looking at it. */
export function paintHeight(ctx: Ctx, req: PaintRequest): void {
  perPixel(ctx, req, (wx, wy, data, o) => {
    const t = (heightAt(req.map, wx, wy) - HEIGHT_RANGE[0]) / (HEIGHT_RANGE[1] - HEIGHT_RANGE[0]);
    const g = Math.round(Math.min(1, Math.max(0, t)) * 255);
    data[o] = g;
    data[o + 1] = g;
    data[o + 2] = g;
    data[o + 3] = 255;
  });
}

/** The flat planning view: flat fills, the river as a band, one simple mark per hex; the hex grid only if asked for. */
export function paintPlanning(ctx: Ctx, req: PaintRequest): void {
  const model = groundModel(req.map);
  const s = newSample();
  const fields = req.fields ?? bare;
  const gridWidth = Math.max(GRID_MIN_PX, req.scale * GRID_SHARE);
  perPixel(ctx, req, (wx, wy, data, o) => {
    if (hidden(req, wx, wy)) return mistPixel(data, o);
    samplePlanning(model, wx, wy, s);
    planningColourOf(s, fields, data, o);
    if (req.grid === true && s.mat !== MAT.bed) blendGrid(data, o, gridCover(req.map, wx, wy, req.scale, gridWidth) * GRID_ALPHA);
  });
  for (const h of hexesNear(req)) {
    const index = h.row * req.map.cols + h.col;
    if (req.shown && !req.shown(index)) continue;
    const terrain = req.map.hexes[index]?.terrain;
    const pen = new Pen(ctx, h.centre.x, h.centre.y, req.scale);
    const v = new Variation(hashInts(h.col, h.row, SALT.marks));
    // A wood's or a hill's mark stands off the hex's middle, each its own way and a little larger or
    // smaller (markPlaces), so the marks do not line up in the hex grid's rows.
    // A wood or a hill whose painted land has no room for its mark goes without one.
    const at = markPlaces(req.map).get(index);
    const off = at ? new Pen(ctx, h.centre.x + at.dx * req.scale, h.centre.y + at.dy * req.scale, req.scale * at.size) : null;
    if (terrain === 'forest' && off) woodMark(off, v);
    else if (terrain === 'hill' && off) hillMark(off, v);
    else if (terrain === 'home') blockMark(pen, PALETTE.household.base, 0.36);
    else if (terrain === 'settlement') blockMark(pen, PALETTE.roof.shade, 0.3);
  }
}

/** How far a wood's or a hill's mark stands off its hex's middle at most (world units, a hex is 1 across), and how much larger or smaller it is drawn. */
export const MARK_OFF = [0, 0.3] as const;
export const MARK_SIZE = [0.88, 1.12] as const;
/** How far a mark reaches from its middle at its own size (world units: both marks are about 0.6 across). */
export const MARK_REACH = 0.3;

const markPlacesOf = new WeakMap<GameMap, Map<number, { dx: number; dy: number; size: number }>>();

/**
 * Where each wood's and hill's planning mark stands, off its hex's middle, and how large it is drawn:
 * for the whole map at once and in the hexes' order, so that every strip of the picture paints the
 * same. Each takes the first of a few places from the map's hash (up to MARK_OFF[1] off, its own
 * size from MARK_SIZE) where all of it lies on land of its own kind and it keeps clear of the marks
 * already placed round it; else it stands smaller, at its hex's middle, or, with no room for it there
 * either, it is left out.
 */
export function markPlaces(map: GameMap): Map<number, { dx: number; dy: number; size: number }> {
  let out = markPlacesOf.get(map);
  if (out) return out;
  out = new Map();
  const placed: { x: number; y: number; r: number }[] = [];
  // What the planning picture paints at a point: a mark lies all on its own land as painted (a wood's
  // or a hill's mass, never the building ground, the river or a field that reaches into the hex).
  const model = groundModel(map);
  const sample = newSample();
  const kindAt = (x: number, y: number): string | undefined => {
    const { col, row } = hexAtWorld(x, y);
    if (col < 0 || row < 0 || col >= map.cols || row >= map.rows) return undefined;
    samplePlanning(model, x, y, sample);
    return sample.mat === MAT.forest ? 'forest' : sample.mat === MAT.hill ? 'hill' : undefined;
  };
  for (const h of map.hexes) {
    if (h.terrain !== 'forest' && h.terrain !== 'hill') continue;
    const c = worldCentre(h.col, h.row);
    const place = new Variation(hashInts(h.col, h.row, SALT.markPlace));
    const size = place.range(MARK_SIZE[0], MARK_SIZE[1]);
    const fits = (x: number, y: number, size: number): boolean => {
      const reach = MARK_REACH * size;
      if (!placed.every((q) => Math.hypot(q.x - x, q.y - y) >= q.r + reach + 0.04)) return false;
      for (const f of [1, 0.6]) for (let j = 0; j < 32; j++) if (kindAt(x + Math.cos((j / 32) * Math.PI * 2) * reach * f, y + Math.sin((j / 32) * Math.PI * 2) * reach * f) !== h.terrain) return false;
      return kindAt(x, y) === h.terrain;
    };
    let chosen: { dx: number; dy: number; size: number } | null = null;
    for (let k = 0; k < 10 && !chosen; k++) {
      const a = place.range(0, Math.PI * 2);
      const r = place.range(MARK_OFF[1] * 0.35, MARK_OFF[1]);
      if (fits(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, size)) chosen = { dx: Math.cos(a) * r, dy: Math.sin(a) * r, size };
    }
    // Else smaller, at its hex's middle; a wood or a hill whose painted land has no room for one goes without.
    for (const smaller of [MARK_SIZE[0], 0.75, 0.62]) if (!chosen && fits(c.x, c.y, smaller)) chosen = { dx: 0, dy: 0, size: smaller };
    if (!chosen) continue;
    out.set(h.index, chosen);
    placed.push({ x: c.x + chosen.dx, y: c.y + chosen.dy, r: MARK_REACH * chosen.size });
  }
  markPlacesOf.set(map, out);
  return out;
}

/** The hexes whose marks may reach into the rectangle. */
function hexesNear(req: PaintRequest): { col: number; row: number; centre: Point }[] {
  const { map, scale, x, y, width, height } = req;
  const out: { col: number; row: number; centre: Point }[] = [];
  for (let row = 0; row < map.rows; row++) {
    for (let col = 0; col < map.cols; col++) {
      const c = hexPixelCentre(col, row, scale);
      if (c.x + scale < x || c.x - scale > x + width || c.y + scale < y || c.y - scale > y + height) continue;
      out.push({ col, row, centre: { x: c.x - x, y: c.y - y } });
    }
  }
  return out;
}

/**
 * Planning view, a wood: one irregular dark clump of boughs, no stem (a stem under a blob can read
 * as a cross at this size).
 */
function woodMark(pen: Pen, v: Variation): void {
  pen.fill(blob(v.range(-0.05, 0.05), v.range(0.0, 0.08), 0.27, 0.19, v, 11, 0.28), PALETTE.needle.shade);
  // The lit boughs on the sun's side (light.ts: the lower right).
  pen.fill(blob(v.range(0.04, 0.12), v.range(0.04, 0.1), 0.11, 0.08, v, 9, 0.3), PALETTE.needle.base);
}

/** Planning view, a hill: one low lopsided rise, off the hex's middle, with no lines. */
function hillMark(pen: Pen, v: Variation): void {
  const side = v.sign();
  pen.fill([-0.3, 0.16, -0.2 + side * 0.04, 0.04, -0.06 + side * 0.06, -0.08, 0.08 + side * 0.04, -0.03, 0.22, 0.08, 0.3, 0.16], PALETTE.hill.light);
}

/** Planning view, dwellings: one plain block (a rectangle with its corners cut), no door, no lines. */
function blockMark(pen: Pen, colour: number, w: number): void {
  const h = w * 0.55;
  const k = w * 0.08;
  pen.fill([-w / 2 + k, -h / 2, w / 2 - k, -h / 2, w / 2, -h / 2 + k, w / 2, h / 2 - k, w / 2 - k, h / 2, -w / 2 + k, h / 2, -w / 2, h / 2 - k, -w / 2, -h / 2 + k], colour);
}

/**
 * Paints the whole map with `paint` in chunks of at most `chunk` pixels a side, calling
 * `make(width, height)` for each canvas.
 */
export function paintMapChunks<C extends { getContext(id: '2d'): Ctx | null }>(
  paint: (ctx: Ctx, req: PaintRequest) => void,
  base: Omit<PaintRequest, 'x' | 'y' | 'width' | 'height'>,
  make: (width: number, height: number) => C,
  chunk = MAX_CHUNK,
): { x: number; y: number; canvas: C }[] {
  const size = terrainSize(base.map, base.scale);
  const out: { x: number; y: number; canvas: C }[] = [];
  for (let y = 0; y < size.height; y += chunk) {
    for (let x = 0; x < size.width; x += chunk) {
      const width = Math.min(chunk, size.width - x);
      const height = Math.min(chunk, size.height - y);
      const canvas = make(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      paint(ctx, { ...base, x, y, width, height });
      out.push({ x, y, canvas });
    }
  }
  return out;
}
