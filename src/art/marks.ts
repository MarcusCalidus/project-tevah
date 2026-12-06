/**
 * Marks on a hex and yield icons.
 *
 * - A pile of logs, seen from the front: every log lying down shows one end, its cut face toward
 *   the viewer; the far end is rounded off with bark and never shows a second face. No lashing,
 *   no tie, no band across the pile.
 * - A heap of raw tar: dark lumps, a dull sheen.
 * - Yield icons for timber, tar and food on a small parchment chip. The timber icon is a tree as it
 *   grows (trees.ts); tar is a drop; food is a bowl of grain. No icon is a cross, a plus, an X, or
 *   four squares two by two.
 */

import type { Point } from './hex.ts';
import { hashInts, Variation } from './hash.ts';
import { PALETTE } from './palette.ts';
import { LIGHT_ON_MAP } from './light.ts';
import { blob, Pen, SHADOW_DIRECTION } from './pen.ts';
import type { Ctx, Detail } from './pen.ts';

/** A many-sided round shape (octagon by default); never an ellipse, which a renderer may turn into a plus sign when tiny. */
function polyRound(cx: number, cy: number, r: number, sides = 8, squash = 1): number[] {
  const out: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = ((i + 0.5) / sides) * Math.PI * 2;
    out.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r * squash);
  }
  return out;
}

/** How many logs a pile shows, in rows from the bottom, for an amount of 0 to 1. */
export function logRows(amount: number): readonly number[] {
  const n = Math.max(1, Math.min(6, Math.ceil(amount * 6)));
  return ([[1], [2], [2, 1], [3, 1], [3, 2], [3, 2, 1]] as const)[n - 1] as readonly number[];
}

/**
 * A pile of logs whose bottom middle stands at (x, y) in pixels; `size` is the pile's width in
 * pixels. `amount` (0 to 1) sets how many logs show.
 */
export function paintLogPile(ctx: Ctx, x: number, y: number, size: number, amount: number, seed = 0, detail: Detail = 'normal'): void {
  const pen = new Pen(ctx, x, y, size);
  const v = new Variation(hashInts(seed, 0x10c));
  const rows = logRows(amount);
  const r = 0.16;
  // The logs run back and up to the right, away from the viewer.
  const back = { x: 0.42, y: -0.3 };
  const ends: { c: Point; r: number }[] = [];
  rows.forEach((count, ri) => {
    for (let i = 0; i < count; i++) {
      const c = { x: (i - (count - 1) / 2) * 2 * r * 1.02 + v.range(-0.01, 0.01), y: -r - ri * r * 1.72 };
      ends.push({ c, r: r * v.range(0.92, 1.04) });
    }
  });
  // Cast shadow of the whole pile, away from the sun (light.ts), behind it.
  const width = (rows[0] as number) * r * 2;
  pen.softShadow(SHADOW_DIRECTION.x * width * 0.4, -0.06, width * 0.85, 0.12, 0.4);
  // Long sides, lowest row first, so the logs above lie over those below.
  for (const { c, r: lr } of ends) {
    const len = Math.hypot(back.x, back.y);
    const nx = (-back.y / len) * lr;
    const ny = (back.x / len) * lr;
    const fx = c.x + back.x;
    const fy = c.y + back.y;
    const body = [c.x + nx, c.y + ny, fx + nx, fy + ny];
    // Rounded far end: half of a many-sided round, bark coloured, no second cut face.
    for (let i = 1; i < 6; i++) {
      const a = Math.atan2(ny, nx) - (i / 6) * Math.PI;
      body.push(fx + Math.cos(a) * lr, fy + Math.sin(a) * lr);
    }
    body.push(fx - nx, fy - ny, c.x - nx, c.y - ny);
    pen.shadow(body, 0.02);
    const lit = nx * LIGHT_ON_MAP.x + ny * LIGHT_ON_MAP.y >= 0 ? 1 : -1;
    pen.fillLinear(body, c.x + lit * nx, c.y + lit * ny, c.x - lit * nx, c.y - lit * ny, [
      [0, PALETTE.bark.light],
      [0.5, PALETTE.bark.base],
      [1, PALETTE.bark.deep],
    ]);
    if (detail !== 'planning' && pen.shows(lr * 0.3, 1.5)) {
      // Light along the side of the log towards the sun (light.ts). `n` points down and to the right.
      const k = nx * LIGHT_ON_MAP.x + ny * LIGHT_ON_MAP.y >= 0 ? 1 : -1;
      pen.fill([c.x + k * nx * 0.9, c.y + k * ny * 0.9, fx + k * nx * 0.9, fy + k * ny * 0.9, fx + k * nx * 0.45, fy + k * ny * 0.45, c.x + k * nx * 0.45, c.y + k * ny * 0.45], PALETTE.bark.light, 0.6);
    }
  }
  // The near ends, the cut faces: bark ring, wood, and a growth ring where there is room.
  for (const { c, r: lr } of ends) {
    pen.fill(polyRound(c.x, c.y, lr), PALETTE.bark.shade);
    pen.fillLit(polyRound(c.x, c.y, lr * 0.8), PALETTE.wood.light, PALETTE.wood.base, PALETTE.wood.shade);
    if (detail !== 'planning' && pen.shows(lr * 0.45, 4)) pen.fill(polyRound(c.x, c.y, lr * 0.45), PALETTE.wood.shade, 0.45);
  }
}

/** A heap of raw tar whose bottom middle stands at (x, y) in pixels; `size` is its width in pixels. */
export function paintTarHeap(ctx: Ctx, x: number, y: number, size: number, amount: number, seed = 0, detail: Detail = 'normal'): void {
  const pen = new Pen(ctx, x, y, size);
  const v = new Variation(hashInts(seed, 0x7a2));
  const n = Math.max(2, Math.min(7, Math.ceil(amount * 7)));
  pen.softShadow(SHADOW_DIRECTION.x * 0.2, -0.06, 0.6, 0.12, 0.45);
  const lumps: { x: number; y: number; r: number }[] = [];
  const bottom = Math.min(n, 4);
  for (let i = 0; i < bottom; i++) lumps.push({ x: (i - (bottom - 1) / 2) * 0.24, y: -0.12, r: v.range(0.14, 0.18) });
  for (let i = 0; i < n - bottom; i++) lumps.push({ x: (i - (n - bottom - 1) / 2) * 0.22 + v.range(-0.03, 0.03), y: -0.28, r: v.range(0.13, 0.16) });
  for (const l of lumps) {
    const lump = blob(l.x, l.y, l.r * 1.15, l.r * 0.8, v, 7, 0.2);
    pen.shadow(lump, 0.02);
    pen.fillLit(lump, PALETTE.tar.light, PALETTE.tar.base, PALETTE.tar.deep);
    if (detail !== 'planning' && pen.shows(l.r * 0.5, 2)) {
      pen.fill(blob(l.x - l.r * 0.35, l.y - l.r * 0.35, l.r * 0.4, l.r * 0.14, v, 6, 0.2), PALETTE.tar.pale, 0.55);
    }
  }
}

/**
 * The timber icon: a pine as it grows, a leaning bare trunk under a crown that is widest at the top
 * and lopsided, so it can never be read as a stack of triangles.
 */
function timberGlyph(pen: Pen, v: Variation): void {
  const foot = { x: -0.06, y: 0.38 };
  const top = { x: 0.06, y: -0.18 };
  pen.fillLinear([foot.x - 0.035, foot.y, foot.x + 0.035, foot.y, top.x + 0.018, top.y, top.x - 0.018, top.y], foot.x - 0.04, 0, foot.x + 0.04, 0, [
    [0, PALETTE.bark.light],
    [1, PALETTE.bark.deep],
  ]);
  // A short bough to the left, off the trunk at a slant.
  pen.fill([-0.02, 0.06, -0.15, -0.03, -0.14, -0.06, -0.01, 0.02], PALETTE.bark.base);
  const clumps = [
    { x: -0.15, y: -0.06, rx: 0.15, ry: 0.08 },
    { x: 0.13, y: -0.2, rx: 0.25, ry: 0.11 },
    { x: -0.02, y: -0.3, rx: 0.15, ry: 0.08 },
  ];
  for (const c of clumps) {
    const shape = blob(c.x, c.y, c.rx, c.ry, v, 11, 0.18);
    pen.shadow(shape, 0.03);
    pen.fillLinear(shape, c.x - c.rx * 0.7, c.y - c.ry, c.x + c.rx * 0.6, c.y + c.ry, [
      [0, PALETTE.needle.light],
      [0.45, PALETTE.needle.base],
      [1, PALETTE.needle.deep],
    ]);
  }
}

export type YieldKind = 'timber' | 'tar' | 'food';
export const YIELD_KINDS: readonly YieldKind[] = ['timber', 'tar', 'food'];

/** A yield icon centred on (x, y), `size` pixels wide. */
export function paintYieldIcon(ctx: Ctx, kind: YieldKind, x: number, y: number, size: number): void {
  const pen = new Pen(ctx, x, y, size);
  // The chip: a parchment octagon with a soft shadow.
  const c = 0.14;
  const h = 0.5;
  const chip = [-h + c, -h, h - c, -h, h, -h + c, h, h - c, h - c, h, -h + c, h, -h, h - c, -h, -h + c];
  pen.shadow(chip, 0.04);
  pen.fillLit(chip, PALETTE.parchment.light, PALETTE.parchment.base, PALETTE.parchment.shade);
  const v = new Variation(hashInts(0x1c0, kind.length));
  switch (kind) {
    case 'timber':
      timberGlyph(pen, v);
      break;
    case 'tar': {
      // A drop: a point at the top, full and round below.
      const drop: number[] = [0.02, -0.36];
      for (let i = 0; i <= 10; i++) {
        const a = -Math.PI * 0.18 + (i / 10) * Math.PI * 1.36;
        drop.push(0.02 + Math.cos(a) * 0.22, 0.12 + Math.sin(a) * 0.22);
      }
      pen.shadow(drop, 0.035);
      pen.fillLit(drop, PALETTE.tar.light, PALETTE.tar.base, PALETTE.tar.deep);
      pen.fill([-0.1, 0.02, -0.06, -0.08, -0.03, 0.0, -0.06, 0.14], PALETTE.tar.pale, 0.6);
      break;
    }
    case 'food': {
      // A bowl of grain: a heap of grain over a plain earthen bowl.
      pen.fillLit(blob(0, -0.02, 0.3, 0.17, v, 9, 0.12), PALETTE.grain.pale, PALETTE.grain.base, PALETTE.grain.shade);
      pen.fill(blob(-0.08, -0.08, 0.14, 0.06, v, 7, 0.2), PALETTE.grain.pale, 0.8);
      const bowl: number[] = [];
      for (let i = 0; i <= 10; i++) {
        const a = (i / 10) * Math.PI;
        bowl.push(Math.cos(a) * 0.36, 0.02 + Math.sin(a) * 0.26);
      }
      pen.shadow(bowl, 0.03);
      pen.fillLit(bowl, PALETTE.wall.base, PALETTE.wall.shade, PALETTE.wall.deep);
      pen.fill([-0.36, 0.02, 0.36, 0.02, 0.33, 0.07, -0.33, 0.07], PALETTE.wall.light);
      break;
    }
  }
}
