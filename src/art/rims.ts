/**
 * The rims of the two region states, as one rule for every place they are drawn (the overlay picture
 * of the 3D map, art/overlays.ts, and the planning view's rims, render/shaders.ts `PLANNING_RIMS`).
 *
 * The two states differ in pattern and in lightness, not only in hue, so that a player who does not
 * tell red from green still tells them apart:
 *   - threatened: one dash in the middle of every edge of the outline, light (the threat tone mixed far
 *     towards paper), on the amber glow of the wash; the dashes stop short of every corner, so no two
 *     meet and none crosses another;
 *   - unsafe: a solid line along the whole outline, dark (the unsafe tone's deepest shade).
 *
 * No DOM here: the unit tests read it.
 */

import { HEX_RADIUS } from './hex.ts';
import { PALETTE, toneOf } from './palette.ts';
import type { Rgb } from './palette.ts';

/** The share of each outline edge that a threatened rim's one dash covers (the rest is the gap round the corners). */
export const DASH_SHARE = 0.52;

/** Half the length of a dash, world units (an edge is HEX_RADIUS long). */
export const DASH_HALF = (HEX_RADIUS * DASH_SHARE) / 2;

/** The colour of a threatened rim's dashes: light, against the amber glow and the land. */
export const THREAT_DASH: Rgb = toneOf(PALETTE.threat.base, 0.72);

/** The colour of an unsafe rim: dark. */
export const UNSAFE_LINE: Rgb = PALETTE.unsafe.deep;

/** Width of the planning view's rims in CSS pixels, whatever the screen: held in screen pixels so they read on a phone too. */
export const PLANNING_RIM_PX = 3;

/**
 * Whether the rim of a region in state `status` covers a point that lies `along` world units from the
 * middle of an outline edge, measured along the edge (−HEX_RADIUS/2 to HEX_RADIUS/2).
 */
export function rimCovers(status: 'threatened' | 'unsafe', along: number): boolean {
  return status === 'unsafe' || Math.abs(along) <= DASH_HALF;
}
