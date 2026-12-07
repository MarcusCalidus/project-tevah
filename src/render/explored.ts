/**
 * The one condition for drawing anything that stands on a hex (rocks, stones, shrubs, trees,
 * animals, settlement pieces, ford stones, figures): the hex is explored in the player's view, or
 * it is home or on the ark's footprint (the building ground). Under the mist nothing of an unexplored hex is drawn.
 */

import type { GameMap, PlayerView } from '../sim/index.ts';
import { hexAtWorld } from '../art/hex.ts';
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
 * The hex whose exploration counts at a ground point: the hex under it, or beyond the map's rim the
 * rim hex nearest in rows and columns (as the land there goes with its rim hex, heights.ts). So the
 * mist over a hidden rim hex goes on beyond the rim, as the shader draws it (shaders.ts `hexInfo`).
 */
function sideHex(map: GameMap, x: number, z: number): number {
  const { col, row } = hexAtWorld(x, z);
  const r = Math.min(map.rows - 1, Math.max(0, row));
  const c = Math.min(map.cols - 1, Math.max(0, col));
  return r * map.cols + c;
}

/** The hidden sides of hex `hex` (bit k: the neighbour towards k × 60°, off the map its rim hex). */
function hiddenSides(map: GameMap, view: PlayerView | null, hex: number): number {
  const c = hexCentre(map, hex);
  let sides = 0;
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    if (!shownHex(map, view, sideHex(map, c.x + Math.cos(a), c.z + Math.sin(a)))) sides |= 1 << k;
  }
  return sides;
}

/**
 * The same for a ground point (scene x, z): its hex is shown, and the point lies clear of the mist
 * that spills over from every hidden hex beside it (beyond the rim: from a hidden rim hex, as in the shader).
 */
export function shownAt(map: GameMap, view: PlayerView | null, x: number, z: number): boolean {
  const hex = hexAtPoint(map, x, z);
  if (!shownHex(map, view, hex)) return false;
  const c = hexCentre(map, hex);
  const sides = hiddenSides(map, view, hex);
  for (let k = 0; k < 6; k++) {
    if ((sides & (1 << k)) === 0) continue;
    const a = (k * Math.PI) / 3;
    // Distance from the point to the border shared with that neighbour.
    if (0.5 - ((x - c.x) * Math.cos(a) + (z - c.z) * Math.sin(a)) < MIST_SPILL) return false;
  }
  return true;
}

/**
 * `shownAt` for one view, as a function that remembers each hex's hidden sides: for placing people,
 * who ask about many points of the same few hexes.
 */
export function shownAtFor(map: GameMap, view: PlayerView | null): (x: number, z: number) => boolean {
  const sides = new Map<number, number>();
  return (x: number, z: number): boolean => {
    const hex = hexAtPoint(map, x, z);
    if (!shownHex(map, view, hex)) return false;
    let s = sides.get(hex);
    if (s === undefined) sides.set(hex, (s = hiddenSides(map, view, hex)));
    if (s === 0) return true;
    const c = hexCentre(map, hex);
    for (let k = 0; k < 6; k++) {
      if ((s & (1 << k)) === 0) continue;
      const a = (k * Math.PI) / 3;
      if (0.5 - ((x - c.x) * Math.cos(a) + (z - c.z) * Math.sin(a)) < MIST_SPILL) return false;
    }
    return true;
  };
}

/**
 * What decides whether the things of hex `hex` may stand for this view: 'u' when the hex is hidden,
 * otherwise 'e' with the sides on which a hidden neighbour lies (the mist spills over those borders,
 * `shownAt`). Whatever was placed for a hex must be placed again when this changes, also when only a
 * neighbour changed: going back to an earlier year hides a neighbour again, and what stood near that
 * border would then stand in its mist; exploring a neighbour frees the strip along it.
 */
export function shownKey(map: GameMap, view: PlayerView | null, hex: number): string {
  return shownHex(map, view, hex) ? `e${hiddenSides(map, view, hex)}` : 'u';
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
