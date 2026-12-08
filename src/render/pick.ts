/**
 * Picking: which hex a tap means. Pure mathematics on the height field, no GPU read-back.
 *
 * The ray through the tapped pixel is walked until it goes under the ground, then the crossing is
 * refined. Trees, buildings and piles are ignored on purpose: a tap on a tree's crown selects the
 * ground behind it in the line of sight, and a hex hidden behind a wood can still be reached. The
 * hex under the ground point is the nearest hex to the tap, so a hex smaller than a fingertip is
 * still chosen; a tap just off the map's rim gives the nearest hex on the map. A tap on a field's
 * piece gives the field.
 */

import { Vector3 } from 'three';
import type { Ray } from 'three';
import { nearestHex } from './coords.ts';
import { newPlotPoint, plotAt } from '../art/plots.ts';
import type { GameMap } from '../sim/index.ts';

/** Where a ray meets the ground given by `height(x, z)`, or null if it never does within `maxDist`. */
export function groundHit(ray: Ray, height: (x: number, z: number) => number, maxDist = 400, flatY: number | null = null): Vector3 | null {
  const o = ray.origin;
  const d = ray.direction;
  if (flatY !== null) {
    // The flat planning view: a level picture at one height.
    if (d.y >= -1e-6) return null;
    const t = (flatY - o.y) / d.y;
    return t > 0 ? new Vector3(o.x + d.x * t, flatY, o.z + d.z * t) : null;
  }
  // Steps of a hundredth of a hex along the ground, at least; the land is smooth at that size.
  const step = Math.max(0.004, 0.01 / Math.max(0.05, Math.hypot(d.x, d.z)));
  if (o.y - height(o.x, o.z) <= 0) return new Vector3(o.x, height(o.x, o.z), o.z);
  // Start where the ray comes down to the highest land there is, to save steps from a high camera.
  const top = 1.2;
  let t = d.y < 0 && o.y > top ? (o.y - top) / -d.y : 0;
  let prevT = t;
  let prevAbove = o.y + d.y * t - height(o.x + d.x * t, o.z + d.z * t);
  for (let i = 0; i < 20000 && t < maxDist; i++) {
    t += step * (1 + Math.min(20, Math.max(0, prevAbove) * 8));
    const x = o.x + d.x * t;
    const z = o.z + d.z * t;
    const above = o.y + d.y * t - height(x, z);
    if (above <= 0) {
      // Refine between the last point above and this one.
      let lo = prevT;
      let hi = t;
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        const a = o.y + d.y * mid - height(o.x + d.x * mid, o.z + d.z * mid);
        if (a > 0) lo = mid;
        else hi = mid;
      }
      const x1 = o.x + d.x * hi;
      const z1 = o.z + d.z * hi;
      return new Vector3(x1, height(x1, z1), z1);
    }
    if (d.y >= 0 && above > 5) return null;
    prevT = t;
    prevAbove = above;
  }
  return null;
}

/**
 * The hex a ray picks: the one under its ground point, or the nearest one on the map just off its rim.
 * -1 for none. With `pieces`, a point on a field's piece gives the field's hex, also where the piece
 * reaches a little into plain beside it (art/plots.ts).
 */
export function pickHex(map: Pick<GameMap, 'cols' | 'rows'>, ray: Ray, height: (x: number, z: number) => number, flatY: number | null = null, pieces: GameMap | null = null): number {
  const hit = groundHit(ray, height, 400, flatY);
  if (!hit) return -1;
  if (pieces && plotAt(pieces, hit.x, hit.z, piece)) return piece.owner;
  return nearestHex(map, hit.x, hit.z);
}

const piece = newPlotPoint();
