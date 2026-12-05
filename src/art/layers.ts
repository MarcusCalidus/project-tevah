/**
 * Layers for what changes during play, one hex at a time, so the base terrain (painter.ts) stays
 * cached. The renderer caches each layer per hex and per state and draws it over the terrain, rows
 * from the top down so that what stands in front covers what is behind:
 *
 *   paintStand     the trees of a forest hex at a timber level (see `timberLevel`)
 *   paintCrop      the crop of a field in a state (bare, sown, growing, ripe)
 *   paintLogPile, paintTarHeap (marks.ts)   piles on a hex
 *   paintFog, paintThreatened, paintUnsafe (overlays.ts)   on top of everything
 *
 * Each painter draws round a hex centre (cx, cy) in the canvas it is given; `hexLayerBox` gives the
 * size of a canvas that holds any of them and where the hex centre goes in it. Painters are
 * deterministic: the same hex and state give the same pixels.
 */

import { FIELD_ROUND, fieldEdge, furrowSpacing, hexDistance } from './ground.ts';
import { hashInts, SALT, Variation } from './hash.ts';
import { HEX_RADIUS, hexHeight, insideHex, TILT, worldCentre } from './hex.ts';
import type { Point } from './hex.ts';
import { cssRgba, PALETTE } from './palette.ts';
import type { Rgb } from './palette.ts';
import { Pen, taperedBand } from './pen.ts';
import type { Ctx, Detail } from './pen.ts';
import { conifer, coniferShadow, stump } from './trees.ts';

/** How far trees may rise above their hex's top corner, in hex widths. */
const LAYER_RISE = 0.55;
/** Room to the sides and below, in hex widths. */
const LAYER_SIDE = 0.15;

/** The canvas for one hex's layer at a scale, and where in it the hex centre lies. */
export function hexLayerBox(scale: number): { readonly width: number; readonly height: number; readonly cx: number; readonly cy: number } {
  const width = Math.ceil(scale * (1 + 2 * LAYER_SIDE));
  const height = Math.ceil(hexHeight(scale) + scale * (LAYER_RISE + LAYER_SIDE));
  return { width, height, cx: width / 2, cy: Math.round(scale * LAYER_RISE + HEX_RADIUS * TILT * scale) };
}

/** Timber is drawn at five levels; the renderer caches one stand per level. */
export const TIMBER_LEVELS = 5;

/** The level (0 = cleared, TIMBER_LEVELS − 1 = full) for a share of full timber, 0 to 1. */
export function timberLevel(share: number): number {
  return Math.round(Math.min(1, Math.max(0, share)) * (TIMBER_LEVELS - 1));
}

/** Haze over a layer: the same tint the terrain painter gives the ground at that height of the map. */
export function hazeOver(ctx: Ctx, box: { width: number; height: number }, amount: number): void {
  if (amount <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = cssRgba(PALETTE.sky.light, amount);
  ctx.fillRect(0, 0, box.width, box.height);
  ctx.restore();
}

// ----- The stand of a forest -----

interface TreeSpot {
  readonly at: Point;
  readonly h: number;
  /** Order in which the stand is thinned: the lowest go first. */
  readonly felling: number;
  readonly seed: number;
}

/** Rows of the planting grid (tilted units) and the spacing along a row. */
const STAND_ROWS = [-0.24, -0.14, -0.04, 0.06, 0.16, 0.26, 0.34];
const STAND_STEP = 0.15;

/** Where the trees of a forest hex stand. A small clearing is kept at the centre, where a figure stands. */
function treeSpots(col: number, row: number): TreeSpot[] {
  const v = new Variation(hashInts(col, row, SALT.trees));
  const spots: TreeSpot[] = [];
  for (const [ri, gy] of STAND_ROWS.entries()) {
    const offset = ri % 2 ? STAND_STEP / 2 : 0;
    for (let gx = -0.45 + offset; gx <= 0.45; gx += STAND_STEP) {
      const at = { x: gx + v.range(-0.05, 0.05), y: gy * TILT + v.range(-0.025, 0.025) };
      const h = v.range(0.28, 0.42);
      const felling = v.next();
      const seed = hashInts(col, row, Math.floor(v.next() * 0x7fffffff));
      if (!insideHex(at, 0.06)) continue;
      // The bare part of the trunk stays inside the hex, so it never stands across a border line.
      if (!insideHex({ x: at.x, y: at.y - h * 0.45 }, 0.02)) continue;
      // The clearing: nothing grows right behind a figure at the centre.
      if (Math.abs(at.x) < 0.13 && at.y > -0.2 && at.y < 0.06) continue;
      spots.push({ at, h, felling, seed });
    }
  }
  return spots;
}

/** The trees of the forest hex (col, row) at timber `level` (0 to TIMBER_LEVELS − 1). */
export function paintStand(ctx: Ctx, cx: number, cy: number, scale: number, detail: Detail, col: number, row: number, level: number): void {
  const pen = new Pen(ctx, cx, cy, scale);
  const share = Math.min(1, Math.max(0, level / (TIMBER_LEVELS - 1)));
  if (detail === 'planning') {
    if (share > 0) conifer(pen, { x: 0.02, y: 0.16 }, 0.48, hashInts(col, row, SALT.trees), 'planning', true);
    return;
  }
  const spots = treeSpots(col, row);
  const order = [...spots].sort((a, b) => a.felling - b.felling);
  const felled = new Set(order.slice(0, Math.round((1 - share) * spots.length)));
  const sorted = [...spots].sort((a, b) => a.at.y - b.at.y);
  // All shadows lie on the ground first; then the trees, back to front.
  for (const s of sorted) if (!felled.has(s)) coniferShadow(pen, s.at, s.h);
  for (const s of sorted) {
    if (felled.has(s)) {
      if (s.felling < 0.85) stump(pen, s.at, s.h, s.seed);
    } else {
      conifer(pen, s.at, s.h, s.seed, detail);
    }
  }
}

// ----- The crop of a field -----

export type FieldLook = 'bare' | 'sown' | 'growing' | 'ripe';
export const FIELD_LOOKS: readonly FieldLook[] = ['bare', 'sown', 'growing', 'ripe'];

/** Rows end this far inside the soil's edge (world units). */
const ROW_MARGIN = 0.075;
/** Height of a row of crop (units): growing, ripe. */
const GROWING_HEIGHT = 0.03;
const RIPE_HEIGHT = 0.045;

const PLANNING_TONE: Readonly<Record<FieldLook, Rgb>> = {
  bare: PALETTE.soil.base,
  sown: PALETTE.soil.light,
  growing: PALETTE.crop.base,
  ripe: PALETTE.grain.base,
};

/** The crop on the field hex (col, row) in state `look`. Rows lie on the base terrain's furrow ridges. */
export function paintCrop(ctx: Ctx, cx: number, cy: number, scale: number, detail: Detail, col: number, row: number, look: FieldLook): void {
  const pen = new Pen(ctx, cx, cy, scale);
  const edge = fieldEdge(scale);
  if (detail === 'planning') {
    if (look === 'bare') return;
    const pts: number[] = [];
    for (let i = 0; i < 6; i++) {
      const a = ((-90 + 60 * i) * Math.PI) / 180;
      const r = edge / Math.cos(Math.PI / 6);
      pts.push(Math.cos(a) * r, Math.sin(a) * r * TILT);
    }
    pen.fill(pts, PLANNING_TONE[look]);
    return;
  }
  if (look === 'bare') return;
  const v = new Variation(hashInts(col, row, SALT.field));
  const centre = worldCentre(col, row);
  const spacing = furrowSpacing(scale);
  const limit = edge - ROW_MARGIN;
  // Ridges of the furrows lie where sin(2π y / spacing) = 1.
  const k0 = Math.ceil((centre.y - 0.5) / spacing - 0.25);
  const k1 = Math.floor((centre.y + 0.5) / spacing - 0.25);
  for (let k = k0; k <= k1; k++) {
    const ly = (k + 0.25) * spacing - centre.y;
    const half = rowHalfLength(ly, limit);
    if (half < 0.06) continue;
    const y = ly * TILT;
    const l = { x: -half, y };
    const r = { x: half, y };
    switch (look) {
      case 'sown':
        sownRow(pen, l, r, v);
        break;
      case 'growing':
        cropRow(pen, l, r, GROWING_HEIGHT, v, PALETTE.crop.light, PALETTE.crop.base, PALETTE.crop.shade, detail);
        break;
      case 'ripe':
        cropRow(pen, l, r, RIPE_HEIGHT, v, PALETTE.grain.pale, PALETTE.grain.base, PALETTE.grain.shade, detail);
        break;
    }
  }
}

/** How far a row at `ly` may run each way from the middle and stay `limit` inside the field's rounded outline. */
function rowHalfLength(ly: number, limit: number): number {
  let lo = 0;
  let hi = 0.5;
  const fd = (lx: number): number => hexDistance(lx, ly) * (1 - FIELD_ROUND) + Math.hypot(lx, ly) * FIELD_ROUND * 0.93;
  if (fd(0) >= limit) return 0;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (fd(mid) < limit) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Freshly sown: short green shoots in a broken line along the ridge, each a small slanted stroke. */
function sownRow(pen: Pen, l: Point, r: Point, v: Variation): void {
  const step = Math.max(0.03, 4 / pen.w);
  const len = Math.max(0.012, 2 / pen.w);
  for (let x = l.x + step / 2; x < r.x - step / 2; x += step) {
    const xx = x + v.range(-0.2, 0.2) * step;
    pen.fill(taperedBand({ x: xx, y: l.y }, { x: xx + len * 0.6, y: l.y - len }, Math.max(0.008, 1 / pen.w)), PALETTE.crop.light, 0.95);
  }
}

/** A row of crop standing up from its ridge: a ragged top, tapered ends, lit on top, a shadow below. */
function cropRow(pen: Pen, l: Point, r: Point, height: number, v: Variation, light: Rgb, mid: Rgb, dark: Rgb, detail: Detail): void {
  const len = r.x - l.x;
  const n = Math.max(3, Math.min(24, Math.round((len * pen.w) / (detail === 'close' ? 3 : 4))));
  const top: number[] = [];
  for (let i = 1; i < n; i++) {
    const s = i / n;
    const fall = Math.min(1, Math.min(s, 1 - s) * 5);
    top.push(l.x + len * s, l.y - height * fall * v.range(0.7, 1.05));
  }
  const shape = [l.x, l.y, ...top, r.x, r.y, r.x - len * 0.1, r.y + height * 0.2, l.x + len * 0.1, l.y + height * 0.2];
  pen.shadow(shape, height * 0.4);
  pen.fillLinear(shape, l.x, l.y - height, l.x, l.y + height * 0.2, [
    [0, light],
    [0.55, mid],
    [1, dark],
  ]);
}
