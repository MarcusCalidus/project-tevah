/**
 * The pen for everything that stands up or lies on the map as a shape (trees, dwellings, piles,
 * overlays, icons). It draws into a Canvas 2D context, in units of one hex width round a centre.
 * One light for the whole map (light.ts: the morning sun in the south-east) comes from the lower
 * right; every cast shadow falls up and to the left (`SHADOW_DIRECTION`). Lit and shaded sides are drawn with gradients between tones of one
 * palette family, never with a hue the palette does not have.
 */

import type { Point } from './hex.ts';
import { LIGHT_ON_MAP } from './light.ts';
import type { Variation } from './hash.ts';
import { cssColour, cssRgba, PALETTE } from './palette.ts';
import type { Rgb } from './palette.ts';

/** A Canvas 2D context, on screen or offscreen. */
export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Level of detail. */
export type Detail = 'planning' | 'normal' | 'close';
export const DETAILS: readonly Detail[] = ['planning', 'normal', 'close'];

/** Direction in which every shadow falls (a unit vector, screen space): away from the sun, up and to the left. */
export const SHADOW_DIRECTION: Point = { x: -LIGHT_ON_MAP.x, y: -LIGHT_ON_MAP.y };
/** Strength of each of the two layers of a soft shadow. */
const SHADOW_ALPHA = 0.16;

/** A gradient stop: position 0 to 1 and colour. */
export type Stop = readonly [number, Rgb];

export class Pen {
  readonly ctx: Ctx;
  /** Centre in pixels. */
  readonly x: number;
  readonly y: number;
  /** Pixels per unit (one hex width). */
  readonly w: number;

  constructor(ctx: Ctx, x: number, y: number, w: number) {
    this.ctx = ctx;
    this.x = x;
    this.y = y;
    this.w = w;
  }

  /** Pixels covered by a length of `u` units. */
  px(u: number): number {
    return u * this.w;
  }

  /** Whether a piece of `u` units is big enough on screen (at least `minPx` pixels) to be drawn. */
  shows(u: number, minPx = 2): boolean {
    return u * this.w >= minPx;
  }

  private path(points: readonly number[], dx = 0, dy = 0, close = true): void {
    const c = this.ctx;
    c.beginPath();
    for (let i = 0; i < points.length; i += 2) {
      const px = this.x + ((points[i] as number) + dx) * this.w;
      const py = this.y + ((points[i + 1] as number) + dy) * this.w;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    if (close) c.closePath();
  }

  /** A flat shape. */
  fill(points: readonly number[], colour: Rgb, alpha = 1): void {
    this.path(points);
    this.ctx.globalAlpha = alpha;
    this.ctx.fillStyle = cssColour(colour);
    this.ctx.fill();
    this.ctx.globalAlpha = 1;
  }

  /** A shape filled with a straight gradient from (x0, y0) to (x1, y1) (units). */
  fillLinear(points: readonly number[], x0: number, y0: number, x1: number, y1: number, stops: readonly Stop[], alpha = 1): void {
    const g = this.ctx.createLinearGradient(this.x + x0 * this.w, this.y + y0 * this.w, this.x + x1 * this.w, this.y + y1 * this.w);
    for (const [o, c] of stops) g.addColorStop(o, cssColour(c));
    this.path(points);
    this.ctx.globalAlpha = alpha;
    this.ctx.fillStyle = g;
    this.ctx.fill();
    this.ctx.globalAlpha = 1;
  }

  /** A shape lit from the sun's side (light.ts): `light` on the side of its bounds towards the sun, `dark` on the far side. */
  fillLit(points: readonly number[], light: Rgb, mid: Rgb, dark: Rgb, alpha = 1): void {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < points.length; i += 2) {
      x0 = Math.min(x0, points[i] as number);
      x1 = Math.max(x1, points[i] as number);
      y0 = Math.min(y0, points[i + 1] as number);
      y1 = Math.max(y1, points[i + 1] as number);
    }
    const sx = LIGHT_ON_MAP.x >= 0;
    const sy = LIGHT_ON_MAP.y >= 0;
    this.fillLinear(points, sx ? x1 : x0, sy ? y1 : y0, sx ? x0 : x1, sy ? y0 : y1, [
      [0, light],
      [0.5, mid],
      [1, dark],
    ], alpha);
  }

  /** A soft shadow round a point (units): an elliptical patch that fades out towards its rim. */
  softShadow(cx: number, cy: number, rx: number, ry: number, alpha: number): void {
    const c = this.ctx;
    const r = rx * this.w;
    // A soft spot of a pixel or two reads as a plus sign: leave it out.
    if (r < 1.5) return;
    c.save();
    c.translate(this.x + cx * this.w, this.y + cy * this.w);
    c.scale(1, Math.max(0.05, ry / Math.max(rx, 1e-6)));
    const fade = c.createRadialGradient(0, 0, 0, 0, 0, r);
    fade.addColorStop(0, cssRgba(PALETTE.dusk.base, alpha));
    fade.addColorStop(0.55, cssRgba(PALETTE.dusk.base, alpha * 0.6));
    fade.addColorStop(1, cssRgba(PALETTE.dusk.base, 0));
    c.fillStyle = fade;
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  /** The soft shadow a shape raised by `lift` units casts (no shape on top). */
  shadow(points: readonly number[], lift: number): void {
    const d = Math.max(lift, 0.9 / this.w);
    this.ctx.fillStyle = cssColour(PALETTE.dusk.base);
    this.ctx.globalAlpha = SHADOW_ALPHA;
    this.path(points, SHADOW_DIRECTION.x * d * 0.5, SHADOW_DIRECTION.y * d * 0.5);
    this.ctx.fill();
    this.path(points, SHADOW_DIRECTION.x * d, SHADOW_DIRECTION.y * d);
    this.ctx.fill();
    this.ctx.globalAlpha = 1;
  }

  /** A shape raised by `lift` units: its shadow, then the shape. */
  layer(points: readonly number[], colour: Rgb, lift: number, alpha = 1): void {
    this.shadow(points, lift);
    this.fill(points, colour, alpha);
  }

  /** An open or closed line of `widthPx` pixels. */
  line(points: readonly number[], colour: Rgb, widthPx: number, alpha: number, closed: boolean): void {
    this.path(points, 0, 0, closed);
    this.ctx.globalAlpha = alpha;
    this.ctx.strokeStyle = cssColour(colour);
    this.ctx.lineWidth = widthPx;
    this.ctx.lineJoin = 'round';
    this.ctx.lineCap = 'butt';
    this.ctx.stroke();
    this.ctx.globalAlpha = 1;
  }
}

/** A ragged blob round (cx, cy): `n` corners on an ellipse, each pushed in or out by up to `jag`. */
export function blob(cx: number, cy: number, rx: number, ry: number, v: Variation, n = 8, jag = 0.22, turn = v.next() * Math.PI): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * Math.PI * 2 + v.range(-0.25, 0.25) * (Math.PI / n);
    const k = 1 + v.range(-jag, jag);
    out.push(cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k);
  }
  return out;
}

/** An axis-aligned rectangle. */
export function rect(x: number, y: number, w: number, h: number): number[] {
  return [x, y, x + w, y, x + w, y + h, x, y + h];
}

/** A band whose ends taper to points: for furrows and crop rows, so that no end meets another line square. */
export function taperedBand(a: Point, b: Point, t: number): number[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy * (t / 2);
  const ny = ux * (t / 2);
  const taper = Math.min(len / 3, t * 1.5);
  return [
    a.x,
    a.y,
    a.x + ux * taper + nx,
    a.y + uy * taper + ny,
    b.x - ux * taper + nx,
    b.y - uy * taper + ny,
    b.x,
    b.y,
    b.x - ux * taper - nx,
    b.y - uy * taper - ny,
    a.x + ux * taper - nx,
    a.y + uy * taper - ny,
  ];
}
