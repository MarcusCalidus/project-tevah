/**
 * Resinous trees, drawn as they grow (CONTRIBUTING section 3): a trunk that may lean, and boughs
 * in ragged clumps of uneven size set unevenly to either side. Never a stack of triangles, never a
 * symmetric cone in tiers. Two growth habits share the drawing: a pine-like tree whose crown sits
 * high on a bare trunk, and a narrow, cypress-like tree whose clumps reach lower.
 *
 * Every clump is lit from the upper left and shaded at the lower right; the tree casts a soft
 * shadow down and to the right and has a contact shadow at its foot. `coniferShadow` and `conifer`
 * are separate so that a stand can lay all shadows on the ground before any tree stands on them.
 */

import type { Point } from './hex.ts';
import { Variation } from './hash.ts';
import { PALETTE } from './palette.ts';
import { blob } from './pen.ts';
import type { Detail, Pen } from './pen.ts';

interface Clump {
  readonly x: number;
  readonly y: number;
  readonly rx: number;
  readonly ry: number;
}

/** The tree's shape, derived from its seed alone, so that shadow and tree agree. */
interface TreeForm {
  readonly lean: number;
  readonly clumps: readonly Clump[];
  readonly dark: boolean;
}

/** Share of the tree's height where the trunk ends. */
const TRUNK_TOP = 0.9;

/** Growth habit: pine-like (crown high on a bare trunk), cypress-like (a ragged narrow column), or chosen by the seed. */
export type Habit = 'pine' | 'cypress' | 'any';

function treeForm(base: Point, h: number, seed: number, simple: boolean, habit: Habit): TreeForm {
  const v = new Variation(seed);
  const roll = v.next();
  const pine = habit === 'pine' || (habit === 'any' && roll < 0.45);
  const lean = v.range(-0.12, 0.12) + (v.next() < 0.25 ? v.sign() * 0.1 : 0);
  const at = (t: number): Point => ({ x: base.x + Math.sin(lean) * h * t, y: base.y - Math.cos(lean) * h * t });
  const clumps: Clump[] = [];
  if (simple) {
    const r = h * 0.24;
    const a = at(0.55);
    const b = at(0.86);
    clumps.push({ x: a.x - r * 0.15, y: a.y, rx: r, ry: r * 0.6 }, { x: b.x + r * 0.2, y: b.y, rx: r * 0.7, ry: r * 0.55 });
  } else if (pine) {
    const n = v.int(3, 4);
    let side = v.sign();
    for (let i = 0; i < n; i++) {
      const p = at(0.5 + (0.45 * i) / (n - 1) + v.range(-0.04, 0.04));
      const r = h * (i === n - 1 ? v.range(0.13, 0.18) : v.range(0.19, 0.29));
      clumps.push({ x: p.x + side * h * v.range(0.04, 0.12), y: p.y, rx: r, ry: r * v.range(0.45, 0.6) });
      side = v.next() < 0.75 ? -side : side;
    }
  } else {
    // Clumps overlap closely and vary in width without growing smaller step by step: a ragged
    // column, never tiers.
    const n = v.int(5, 7);
    let side = v.sign();
    for (let i = 0; i < n; i++) {
      const p = at(0.28 + (0.68 * i) / (n - 1) + v.range(-0.03, 0.03));
      const taper = i === n - 1 ? 0.6 : 1 - 0.25 * (i / n);
      const r = h * v.range(0.1, 0.16) * taper;
      clumps.push({ x: p.x + side * h * v.range(0.01, 0.06), y: p.y, rx: r, ry: r * v.range(0.9, 1.25) });
      side = v.next() < 0.6 ? -side : side;
    }
  }
  return { lean, clumps, dark: v.next() < 0.35 };
}

/** The shadow a conifer casts on the ground: soft, down and to the right. */
export function coniferShadow(pen: Pen, base: Point, h: number): void {
  pen.softShadow(base.x + h * 0.3, base.y + h * 0.06, h * 0.36, h * 0.12, 0.32);
}

/**
 * One conifer standing at `base` (units), `h` units tall, its form drawn from `seed`.
 * `simple`: the planning view's mark, a trunk and two clumps in one tone.
 */
export function conifer(pen: Pen, base: Point, h: number, seed: number, detail: Detail, simple = false, habit: Habit = 'any'): void {
  const form = treeForm(base, h, seed, simple, habit);
  const v = new Variation(seed ^ 0x5a5a);
  const ux = Math.sin(form.lean);
  const uy = -Math.cos(form.lean);
  const top = { x: base.x + ux * h * TRUNK_TOP, y: base.y + uy * h * TRUNK_TOP };

  // Contact shadow at the foot.
  if (!simple) pen.softShadow(base.x + h * 0.03, base.y + h * 0.01, h * 0.1, h * 0.035, 0.45);

  // Trunk, tapering, lit on its left; at least about one pixel wide.
  const bw = Math.max(h * 0.075, 1.1 / pen.w) / 2;
  const tw = Math.max(h * 0.03, 0.8 / pen.w) / 2;
  const nx = -uy;
  const ny = ux;
  const trunk = [base.x - nx * bw, base.y - ny * bw, base.x + nx * bw, base.y + ny * bw, top.x + nx * tw, top.y + ny * tw, top.x - nx * tw, top.y - ny * tw];
  if (simple) pen.fill(trunk, PALETTE.bark.base);
  else pen.fillLinear(trunk, base.x - bw, base.y, base.x + bw, base.y, [
    [0, PALETTE.bark.light],
    [0.45, PALETTE.bark.base],
    [1, PALETTE.bark.deep],
  ]);

  // Clumps, bottom to top; each upper clump lies over the one below and shades it.
  const needle = form.dark ? PALETTE.needle.shade : PALETTE.needle.base;
  for (const c of form.clumps) {
    const shape = blob(c.x, c.y, c.rx, c.ry, v, simple ? 7 : 12, simple ? 0.15 : 0.38);
    if (simple) {
      pen.fill(shape, PALETTE.needle.shade);
      continue;
    }
    pen.softShadow(c.x + c.rx * 0.25, c.y + c.ry * 0.55, c.rx * 0.95, c.ry * 0.5, 0.25);
    pen.fillLinear(shape, c.x - c.rx * 0.7, c.y - c.ry, c.x + c.rx * 0.6, c.y + c.ry, [
      [0, PALETTE.needle.light],
      [0.45, needle],
      [1, PALETTE.needle.deep],
    ]);
    if (detail === 'close' && pen.shows(c.rx * 0.25, 2.5)) {
      // Tufts of needles: lighter on the lit side, darker below, all ragged.
      for (let i = 0; i < 4; i++) {
        const a = v.range(-2.6, -0.6);
        pen.fill(blob(c.x + Math.cos(a) * c.rx * 0.55, c.y + Math.sin(a) * c.ry * 0.5, c.rx * 0.22, c.ry * 0.2, v, 6, 0.35), PALETTE.needle.pale, 0.45);
      }
      for (let i = 0; i < 3; i++) {
        const a = v.range(0.4, 2.6);
        pen.fill(blob(c.x + Math.cos(a) * c.rx * 0.55, c.y + Math.sin(a) * c.ry * 0.45, c.rx * 0.25, c.ry * 0.2, v, 6, 0.35), PALETTE.needle.deep, 0.5);
      }
    }
  }
}

/** The stump of a felled tree: a short trunk with its cut top. Drawn only where it is at least a few pixels wide. */
export function stump(pen: Pen, base: Point, h: number, seed: number): void {
  const w = h * 0.12;
  if (!pen.shows(w, 2.5)) return;
  const v = new Variation(seed);
  const sh = w * v.range(0.45, 0.7);
  const half = w / 2;
  pen.softShadow(base.x + w * 0.6, base.y + w * 0.1, w * 1.1, w * 0.35, 0.35);
  pen.fillLinear([base.x - half, base.y, base.x + half, base.y, base.x + half, base.y - sh, base.x - half, base.y - sh], base.x - half, 0, base.x + half, 0, [
    [0, PALETTE.bark.light],
    [1, PALETTE.bark.deep],
  ]);
  // The cut top, a flat many-sided face (not an ellipse, which turns into a plus sign when tiny).
  const ty = base.y - sh;
  const ry = half * 0.45;
  pen.fill([base.x - half, ty, base.x - half * 0.6, ty - ry, base.x + half * 0.6, ty - ry, base.x + half, ty, base.x + half * 0.6, ty + ry, base.x - half * 0.6, ty + ry], PALETTE.wood.base);
}
