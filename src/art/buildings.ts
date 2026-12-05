/**
 * Plain dwellings, the household's store and a settlement's low wall. A box with earthen walls and
 * a flat roof, seen from above and in front: the roof catches the light (upper left), the front and
 * the east side are in shade, and the house casts its shadow down and to the right. A door is a dark
 * opening set to one side, with no frame or beam round it. No temple, altar, idol, image or banner
 * (CONTRIBUTING section 3).
 *
 * The flat earthen roof is the plainest form; it is a game assumption still to be checked.
 */

import { TILT } from './hex.ts';
import type { Point } from './hex.ts';
import type { Variation } from './hash.ts';
import { PALETTE } from './palette.ts';
import type { Tones } from './palette.ts';
import { blob, rect } from './pen.ts';
import type { Detail, Pen } from './pen.ts';

export interface Dwelling {
  /** Middle of the front wall's foot, on the ground (units, round the hex centre). */
  readonly at: Point;
  /** Width of the front wall, its height, and the depth of the house (untilted). */
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly roof: Tones;
  /** Where the door sits along the front wall, −1 (left) to 1 (right); null for none. */
  readonly door: number | null;
}

/** How far the back of a house shows to the right of its front (an oblique hint of its east side). */
const SIDE_SHOW = 0.28;
/** The roof's overhang beyond the walls, as a share of the width (at most `MAX_EAVE` units). */
const EAVE_SHARE = 0.05;
const MAX_EAVE = 0.012;
/** Length of a cast shadow per unit of height. */
const SHADOW_REACH = 0.9;

export function dwelling(pen: Pen, d: Dwelling, detail: Detail, v: Variation): void {
  const { at, width, height } = d;
  const back = { x: d.depth * SIDE_SHOW, y: -d.depth * TILT };
  const left = at.x - width / 2;
  const right = at.x + width / 2;
  const top = at.y - height;

  if (detail === 'planning') {
    pen.fill([left, at.y, right, at.y, right + back.x, top + back.y, left + back.x, top + back.y, left, top], d.roof.base);
    return;
  }

  // Cast shadow, away from the light, then a contact shadow along the foot.
  const sx = height * SHADOW_REACH * 0.62;
  const sy = height * SHADOW_REACH * 0.5;
  pen.fill([left + width * 0.1, at.y, right, at.y, right + back.x, at.y + back.y, right + back.x + sx, at.y + back.y + sy, right + sx, at.y + sy, left + width * 0.1 + sx * 0.4, at.y + sy * 0.6], PALETTE.dusk.base, 0.28);
  pen.softShadow(at.x + width * 0.05, at.y + 0.004, width * 0.62, 0.018, 0.35);

  // East side, deep in shade.
  pen.fillLinear([right, at.y, right + back.x, at.y + back.y, right + back.x, top + back.y, right, top], right, top, right + back.x, at.y, [
    [0, PALETTE.wall.shade],
    [1, PALETTE.wall.deep],
  ]);
  // Front wall, in shade, a little darker under the eave.
  pen.fillLinear(rect(left, top, width, height), left, top, left, at.y, [
    [0, PALETTE.wall.deep],
    [0.25, PALETTE.wall.shade],
    [1, PALETTE.wall.base],
  ]);
  if (detail === 'close' && pen.shows(width * 0.3, 6)) {
    // Patches of fresher plaster, irregular.
    for (let i = 0; i < 2; i++) {
      const px = left + width * v.range(0.15, 0.85);
      const py = top + height * v.range(0.35, 0.8);
      pen.fill(blob(px, py, width * 0.08, height * 0.12, v, 7, 0.3), PALETTE.wall.light, 0.25);
    }
  }
  if (d.door !== null && pen.shows(width * 0.18, 2)) {
    const dw = Math.max(width * 0.2, 1.4 / pen.w);
    const dh = height * 0.62;
    const dx = at.x + d.door * (width / 2 - dw * 0.9) - dw / 2;
    pen.fill(rect(dx, at.y - dh, dw, dh), PALETTE.dusk.base, 0.8);
  }

  // Roof, lit from the upper left, with its front edge in shade.
  const eave = Math.min(width * EAVE_SHARE, MAX_EAVE);
  const roof = [left - eave, top, right + eave, top, right + eave + back.x, top + back.y, left - eave + back.x, top + back.y];
  pen.fillLinear(roof, left, top + back.y, right + back.x, top, [
    [0, d.roof.pale],
    [0.55, d.roof.light],
    [1, d.roof.base],
  ]);
  const edge = Math.max(height * 0.1, 0.8 / pen.w);
  pen.fill([left - eave, top, right + eave, top, right + eave, top + edge, left - eave, top + edge], d.roof.shade);
}

/** A low earthen wall along a polyline (ground points, units): a lit top and a shaded face, solid, with no posts and no rails. */
export function lowWall(pen: Pen, points: readonly Point[], height: number, thickness: number, detail: Detail): void {
  const t = thickness * TILT;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i] as Point;
    const b = points[i + 1] as Point;
    if (detail !== 'planning') pen.fill([a.x, a.y, b.x, b.y, b.x + height * 0.55, b.y + height * 0.45, a.x + height * 0.55, a.y + height * 0.45], PALETTE.dusk.base, 0.22);
    pen.fill([a.x, a.y, b.x, b.y, b.x, b.y - height, a.x, a.y - height], detail === 'planning' ? PALETTE.wall.base : PALETTE.wall.shade);
    pen.fill([a.x, a.y - height, b.x, b.y - height, b.x, b.y - height - t, a.x, a.y - height - t], PALETTE.wall.light);
  }
}

/** A dwelling of the settlement (common roof). */
export function settlementHouse(at: Point, v: Variation): Dwelling {
  return {
    at,
    width: v.range(0.16, 0.23),
    height: v.range(0.085, 0.11),
    depth: v.range(0.1, 0.13),
    roof: PALETTE.roof,
    door: v.next() < 0.8 ? v.range(-0.7, 0.7) : null,
  };
}
