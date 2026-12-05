/**
 * The one condition for drawing anything that stands on a hex (rocks, stones, shrubs, trees,
 * animals, settlement pieces, ford stones, figures): the hex is explored in the player's view, or
 * it is home or on the ark's footprint (the building ground). Under the mist nothing of an unexplored hex is drawn.
 */

import type { GameMap, PlayerView } from '../sim/index.ts';
import { hexAtPoint } from './coords.ts';

/** Whether things on hex `hex` are drawn for this view (no view yet: only home and the building ground). */
export function shownHex(map: GameMap, view: PlayerView | null, hex: number): boolean {
  // Home and the ark's whole footprint are explored from the start (tier1-rules section 2).
  if (hex === map.home || hex === map.ark || footprint(map).has(hex)) return true;
  return hex >= 0 && (view?.explored[hex] ?? 0) > 0;
}

/** The same for a ground point (scene x, z). */
export function shownAt(map: GameMap, view: PlayerView | null, x: number, z: number): boolean {
  return shownHex(map, view, hexAtPoint(map, x, z));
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
