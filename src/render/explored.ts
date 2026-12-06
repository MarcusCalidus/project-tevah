/**
 * The one condition for drawing anything that stands on a hex (rocks, stones, shrubs, trees,
 * animals, settlement pieces, ford stones, figures): the hex is explored in the player's view, or
 * it is home or on the ark's footprint (the building ground). Under the mist nothing of an unexplored hex is drawn.
 */

import type { GameMap, PlayerView } from '../sim/index.ts';
import { hexAtPoint, hexCentre } from './coords.ts';

/** Whether things on hex `hex` are drawn for this view (no view yet: only home and the building ground). */
export function shownHex(map: GameMap, view: PlayerView | null, hex: number): boolean {
  // Home and the ark's whole footprint are explored from the start (tier1-rules section 2).
  if (hex === map.home || hex === map.ark || footprint(map).has(hex)) return true;
  return hex >= 0 && (view?.explored[hex] ?? 0) > 0;
}

/**
 * How far the mist's soft edge reaches onto shown land (world units; shaders.ts: half opaque about
 * 0.06 in, with its wobble up to 0.08 more). Nothing stands that close to a hidden hex: it would
 * stand in the mist.
 */
export const MIST_SPILL = 0.15;

/**
 * The same for a ground point (scene x, z): its hex is shown, and the point lies clear of the mist
 * that spills over from every hidden hex beside it. Off the map counts as shown, as in the shader.
 */
export function shownAt(map: GameMap, view: PlayerView | null, x: number, z: number): boolean {
  const hex = hexAtPoint(map, x, z);
  if (!shownHex(map, view, hex)) return false;
  const c = hexCentre(map, hex);
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    const wx = Math.cos(a);
    const wz = Math.sin(a);
    const n = hexAtPoint(map, c.x + wx, c.z + wz);
    if (n < 0 || shownHex(map, view, n)) continue;
    // Distance from the point to the border shared with that neighbour.
    if (0.5 - ((x - c.x) * wx + (z - c.z) * wz) < MIST_SPILL) return false;
  }
  return true;
}

const footprints = new WeakMap<GameMap, ReadonlySet<number>>();

function footprint(map: GameMap): ReadonlySet<number> {
  let f = footprints.get(map);
  if (!f) {
    f = new Set(map.arkFootprint ?? []);
    footprints.set(map, f);
  }
  return f;
}
