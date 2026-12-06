/**
 * The one light of the map: the morning sun in the south-east, fairly low (about 38 degrees, low
 * enough to model the hills and give things a shadow that grounds them). The 3D
 * scene's sun (render/index.ts) and everything the art paints with a lit and a shaded side (pen.ts:
 * the planning view's marks, the sheet's icons) take their direction from here, so every shadow on
 * the map falls the same way: to the north-west, up and to the left on the screen.
 *
 * Why the south-east: the camera looks north, so the sides that face it (the ark's long south wall,
 * the house fronts) and the ark's east end, which the home looks at, are lit; the ark's long shadow
 * falls away from the home.
 */

import { mix, PALETTE } from './palette.ts';
import type { Rgb } from './palette.ts';

/** Direction towards the sun, world axes (x east, y up, z south), not normalized. */
export const SUN_FROM = Object.freeze({ east: 0.62, up: 0.66, south: 0.55 });

/** Direction towards the sun on the flat map (screen space: x right = east, y down = south), a unit vector. */
export const LIGHT_ON_MAP = Object.freeze(
  ((): { x: number; y: number } => {
    const l = Math.hypot(SUN_FROM.east, SUN_FROM.south);
    return { x: SUN_FROM.east / l, y: SUN_FROM.south / l };
  })(),
);

/**
 * The light's colours, all from the palette. A morning sun, warm: the palette's paper about a third
 * of the way to the pale tone of ripe grain. The open sky that lights the shade, cool: the sky's
 * light tone itself. And the light the sunlit land throws back up from below: the clay's shaded tone.
 * Lit faces read warm and shaded ones cool, so the two separate by their colour as well as by how
 * light they are, also where no shadow is cast (the low level).
 */
export const SUN_TONE: Rgb = mix(PALETTE.paper.base, PALETTE.grain.pale, 0.35);
export const SKY_SHADE_TONE: Rgb = PALETTE.sky.light;
export const BOUNCE_TONE: Rgb = PALETTE.clay.shade;
