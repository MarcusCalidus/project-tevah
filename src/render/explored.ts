/**
 * The one condition for drawing anything that stands on a hex (rocks, stones, shrubs, trees,
 * animals, settlement pieces, ford stones, figures): the hex is explored in the player's view, or
 * it is home or the building ground. Under the mist nothing of an unexplored hex is drawn.
 */

import type { GameMap, PlayerView } from '../sim/index.ts';
import { hexAtPoint } from './coords.ts';

/** Whether things on hex `hex` are drawn for this view (no view yet: only home and the building ground). */
export function shownHex(map: GameMap, view: PlayerView | null, hex: number): boolean {
  if (hex === map.home || hex === map.ark) return true;
  return hex >= 0 && (view?.explored[hex] ?? 0) > 0;
}

/** The same for a ground point (scene x, z). */
export function shownAt(map: GameMap, view: PlayerView | null, x: number, z: number): boolean {
  return shownHex(map, view, hexAtPoint(map, x, z));
}
