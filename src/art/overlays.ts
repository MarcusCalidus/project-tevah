/**
 * Overlays over a whole hex: fog over unexplored hexes, and the two states of a region. Each is a
 * painter for one hex, for the renderer to cache and draw over the terrain and its layers.
 *
 * `threatened` and `unsafe` differ in pattern and in lightness, not only in hue, so that a player
 * who does not tell red from green still tells them apart:
 *   - threatened: a light amber wash, stronger along the region's outline and fading inward, and a
 *     thin dashed amber rim;
 *   - unsafe: a darker wash, stronger along the outline and fading inward, and a thin solid dark rim.
 * The rims are drawn only along the edges given in `edges`, so a region gets one outline round it.
 * All overlays are still: nothing pulses or flashes, so there is nothing to stop for reduced motion.
 */

import { edgeCorners, hexOutline, UNIT_CORNERS, worldCentre } from './hex.ts';
import type { Point } from './hex.ts';
import { hash2 } from './noise.ts';
import { NOISE } from './noise.ts';
import { cssColour, cssRgba, MIST, PALETTE } from './palette.ts';
import type { Rgb } from './palette.ts';
import { LIGHT_ON_MAP } from './light.ts';
import { Pen } from './pen.ts';
import type { Ctx, Detail } from './pen.ts';
import { TILT } from './hex.ts';

const ALL_EDGES: readonly boolean[] = [true, true, true, true, true, true];
/** Apothem of the unit hex (centre to edge midpoint, untilted). */
const APOTHEM = 0.5;
/** Fog: size of the world cells that each may hold one bank of mist, and the banks' radii. */
const FOG_CELL = 0.34;
const FOG_RADIUS = [0.16, 0.3] as const;

function hexPath(ctx: Ctx, cx: number, cy: number, scale: number): void {
  const pts = hexOutline(cx, cy, scale);
  ctx.beginPath();
  ctx.moveTo(pts[0] as number, pts[1] as number);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i] as number, pts[i + 1] as number);
  ctx.closePath();
}

/** The colour of the low mist over unexplored land (palette.ts), the same in the 3D map and the planning view. */
export { MIST };
/** How far the mist thins in from an edge it shares with explored land (hex widths), and how see-through it is at that edge. */
const MIST_EDGE = 0.16;
const MIST_RIM_CLEAR = 0.35;

/**
 * Low mist over the unexplored hex centred at (cx, cy): one flat, unlit fill, no banks and no light
 * on it. Along the edges in `open` (those shared with explored hexes) it thins over a fifth of a hex
 * towards the edge, so the explored land's rim shows a little through it; elsewhere it is opaque.
 */
export function paintMist(ctx: Ctx, cx: number, cy: number, scale: number, open: readonly boolean[]): void {
  const pts = hexOutline(cx, cy, scale);
  ctx.save();
  hexPath(ctx, cx, cy, scale);
  ctx.clip();
  ctx.fillStyle = cssColour(MIST);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  open.forEach((on, d) => {
    if (!on) return;
    const [ia, ib] = edgeCorners(d);
    const mx = ((pts[ia * 2] as number) + (pts[ib * 2] as number)) / 2;
    const my = ((pts[ia * 2 + 1] as number) + (pts[ib * 2 + 1] as number)) / 2;
    const len = Math.hypot(mx - cx, my - cy) || 1;
    const k = Math.max(0, 1 - (MIST_EDGE * scale) / len);
    const g = ctx.createLinearGradient(mx, my, cx + (mx - cx) * k, cy + (my - cy) * k);
    // Erasing: only the alpha counts.
    g.addColorStop(0, cssRgba(MIST, MIST_RIM_CLEAR));
    g.addColorStop(1, cssRgba(MIST, 0));
    ctx.fillStyle = g;
    ctx.fillRect(cx - scale, cy - scale, 2 * scale, 2 * scale);
  });
  ctx.restore();
}

/**
 * Fog over the unexplored hex (col, row) centred at (cx, cy): opaque, with soft banks of mist lit
 * from the sun's side (light.ts). The banks sit on a grid of world cells, so fog over neighbouring hexes joins.
 */
export function paintFog(ctx: Ctx, cx: number, cy: number, scale: number, col: number, row: number, detail: Detail): void {
  ctx.save();
  hexPath(ctx, cx, cy, scale);
  ctx.clip();
  ctx.fillStyle = cssColour(PALETTE.fog.base);
  ctx.fill();
  if (detail !== 'planning') {
    const c = worldCentre(col, row);
    const i0 = Math.floor((c.x - 0.9) / FOG_CELL);
    const i1 = Math.floor((c.x + 0.9) / FOG_CELL);
    const j0 = Math.floor((c.y - 0.9) / FOG_CELL);
    const j1 = Math.floor((c.y + 0.9) / FOG_CELL);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const wx = (i + hash2(i, j, NOISE.fog)) * FOG_CELL;
        const wy = (j + hash2(i, j, NOISE.fog + 1)) * FOG_CELL;
        const r = (FOG_RADIUS[0] + (FOG_RADIUS[1] - FOG_RADIUS[0]) * hash2(i, j, NOISE.fog + 2)) * scale;
        if (r < 3) continue;
        const px = cx + (wx - c.x) * scale;
        const py = cy + (wy - c.y) * scale * TILT;
        mistBank(ctx, px, py, r);
      }
    }
  }
  ctx.restore();
}

/** One bank of mist: a shaded side away from the sun, a lit side towards it (light.ts), both fading out. */
function mistBank(ctx: Ctx, px: number, py: number, r: number): void {
  for (const [k, colour, alpha] of [
    [-0.27, PALETTE.fog.shade, 0.45],
    [0.13, PALETTE.fog.pale, 0.8],
  ] as const) {
    const dx = LIGHT_ON_MAP.x * k;
    const dy = LIGHT_ON_MAP.y * k;
    ctx.save();
    ctx.translate(px + dx * r, py + dy * r);
    ctx.scale(1, TILT * 0.75);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, cssRgba(colour, alpha));
    g.addColorStop(1, cssRgba(colour, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/** A band along the inside of the chosen edges, `t` units deep. */
function rim(pen: Pen, edges: readonly boolean[], t: number, colour: Rgb, alpha: number): void {
  const k = 1 - t / APOTHEM;
  edges.forEach((on, d) => {
    if (!on) return;
    const [ia, ib] = edgeCorners(d);
    const a = UNIT_CORNERS[ia] as Point;
    const b = UNIT_CORNERS[ib] as Point;
    pen.fill([a.x, a.y, b.x, b.y, b.x * k, b.y * k, a.x * k, a.y * k], colour, alpha);
  });
}

/** How far a region's wash is stronger in from its outline (hex widths): it fades inward over this depth. */
const WASH_FEATHER = 0.26;

/**
 * A region's wash on one hex: an even, light tint of `colour` over the whole hex (`inner`), and along
 * the edges in `edges` (the region's outline) a stronger tint (`border` at the edge) that fades inward
 * over WASH_FEATHER. Each band is a gradient across the whole edge line, clipped to the hex, so the
 * bands of two hexes of a region meet without a seam where the outline turns, like a fade measured
 * from the outline.
 */
function featheredWash(pen: Pen, edges: readonly boolean[], colour: Rgb, inner: number, border: number): void {
  const ctx = pen.ctx;
  ctx.save();
  hexPath(ctx, pen.x, pen.y, pen.w);
  ctx.clip();
  pen.fill(hexOutline(0, 0, 1), colour, inner);
  const k = 1 - WASH_FEATHER / APOTHEM;
  edges.forEach((on, d) => {
    if (!on) return;
    const [ia, ib] = edgeCorners(d);
    const a = UNIT_CORNERS[ia] as Point;
    const b = UNIT_CORNERS[ib] as Point;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const g = ctx.createLinearGradient(pen.x + mx * pen.w, pen.y + my * pen.w, pen.x + mx * k * pen.w, pen.y + my * k * pen.w);
    // Eased: most of the fade lies near the outline, the last of it trails off.
    g.addColorStop(0, cssRgba(colour, border));
    g.addColorStop(0.35, cssRgba(colour, border * 0.5));
    g.addColorStop(0.7, cssRgba(colour, border * 0.15));
    g.addColorStop(1, cssRgba(colour, 0));
    ctx.fillStyle = g;
    ctx.fillRect(pen.x - pen.w, pen.y - pen.w, 2 * pen.w, 2 * pen.w);
  });
  ctx.restore();
}

/** Dashes per edge of a threatened rim, and the share of each edge they cover. */
const DASHES = 2;
const DASH_SHARE = 0.62;

/**
 * Width of a region's boundary stroke (hex widths), and at least this many pixels of the overlay
 * picture, so that it stays a clear line where the picture is coarse (low quality, the planning view).
 */
const THREAT_RIM = 0.036;
const UNSAFE_RIM = 0.04;
const RIM_MIN_PX = 2;

/**
 * A `threatened` region on the hex centred at (cx, cy): a light amber wash, stronger along the
 * region's outline and fading inward, and a thin broken amber rim along the outline (`edges`: E, NE,
 * NW, W, SW, SE). The dashes run along the edges and stop short of every corner, so no line meets or
 * crosses another; no stripes are laid over the land, where they would cross furrows and trunks.
 */
export function paintThreatened(ctx: Ctx, cx: number, cy: number, scale: number, edges: readonly boolean[] = ALL_EDGES, part: OverlayPart = 'all'): void {
  const pen = new Pen(ctx, cx, cy, scale);
  if (part !== 'rim') featheredWash(pen, edges, PALETTE.threat.base, 0.14, 0.24);
  if (part === 'wash') return;
  const t = Math.max(THREAT_RIM, RIM_MIN_PX / scale);
  const k = 1 - t / APOTHEM;
  edges.forEach((on, d) => {
    if (!on) return;
    const [ia, ib] = edgeCorners(d);
    const a = UNIT_CORNERS[ia] as Point;
    const b = UNIT_CORNERS[ib] as Point;
    const slot = 1 / DASHES;
    for (let i = 0; i < DASHES; i++) {
      const s0 = slot * (i + (1 - DASH_SHARE) / 2);
      const s1 = s0 + slot * DASH_SHARE;
      const p0 = { x: a.x + (b.x - a.x) * s0, y: a.y + (b.y - a.y) * s0 };
      const p1 = { x: a.x + (b.x - a.x) * s1, y: a.y + (b.y - a.y) * s1 };
      pen.fill([p0.x, p0.y, p1.x, p1.y, p1.x * k, p1.y * k, p0.x * k, p0.y * k], PALETTE.threat.shade, 0.95);
    }
  });
}

/**
 * An `unsafe` region on the hex centred at (cx, cy): a dark wash, stronger along the region's outline
 * and fading inward, and a thin solid dark rim along the outline: a region closed off.
 */
export function paintUnsafe(ctx: Ctx, cx: number, cy: number, scale: number, edges: readonly boolean[] = ALL_EDGES, part: OverlayPart = 'all'): void {
  const pen = new Pen(ctx, cx, cy, scale);
  if (part !== 'rim') featheredWash(pen, edges, PALETTE.unsafe.base, 0.3, 0.42);
  if (part !== 'wash') rim(pen, edges, Math.max(UNSAFE_RIM, RIM_MIN_PX / scale), PALETTE.unsafe.deep, 0.92);
}

/**
 * Which part of a region's overlay to paint: both, the wash only, or the rim only. The map paints
 * the rims apart so that it can leave them out where a path or the river crosses them (a path across
 * a rim would make a cross).
 */
export type OverlayPart = 'all' | 'wash' | 'rim';
