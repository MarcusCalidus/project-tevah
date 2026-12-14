/**
 * How a foliage card's material is set up once its picture has loaded (assets.ts `dressMaterial`): the
 * picture, its alpha test, and for the ground's plants one normal for both faces. Kept apart from
 * assets.ts, which needs the browser, so that the unit tests read the same settings the map uses.
 */

import type { MeshStandardMaterial, Texture } from 'three';
import { ONE_NORMAL, STILL_NORMAL } from './shaders.ts';

/**
 * Alpha test of a card material where it differs from 0.5: the grass tufts are a few pixels high
 * on screen, where the picture's small copies average their thin blades away; a lower threshold
 * keeps the blades' tips. The cypress's sprays likewise, so the column stays dense out to the
 * middle zooms and its dark core never shows through.
 */
const CARD_ALPHA_TEST: Readonly<Record<string, number>> = { grass_card: 0.3, reed_card: 0.35, cypress_card: 0.25 };

/**
 * The cards of the ground's plants (tools/blender/models_plants.py `finish`): their normals are the
 * model's own, tilted up like the ground they grow from (and out of the bush's middle for scrub), not
 * the card's face. Both faces are lit with that one normal (shaders.ts `ONE_NORMAL`): three.js turns a
 * double-sided face's normal round on its back, which here points it down into the ground, and a
 * tuft seen from behind (the camera turned past east or west) was drawn near black (step 26b). The
 * conifers' needle and cypress cards keep three.js's way: their normals are their faces.
 */
export const ONE_NORMAL_CARDS: ReadonlySet<string> = new Set(['grass_card', 'scrub_card', 'fern_card', 'reed_card']);

/**
 * The cards among those whose normal is up and a little toward the model's south, the side of the map's first camera
 * and of the sun (grass, reeds, ferns): the normal does not turn with a plant (shaders.ts `STILL_NORMAL`), so a plant
 * turned all round (art/placement.ts `cardFacing`) is lit as one facing south, as they were drawn before the camera
 * turned. Turned with the plant, half of them would lean their light away from the sun and the grass would go about a
 * fifth darker. The scrub's normals point out of the bush's middle, so they turn with the bush and its sunny side stays
 * the sunny side.
 */
export const STILL_NORMAL_CARDS: ReadonlySet<string> = new Set(['grass_card', 'fern_card', 'reed_card']);

/** Sets up a card material with its picture: drawn with an alpha test, never blended; the ground's plants lit alike on both faces. */
export function dressCard(m: MeshStandardMaterial, picture: Texture): void {
  m.map = picture;
  m.alphaTest = CARD_ALPHA_TEST[m.name] ?? 0.5;
  m.transparent = false;
  if (ONE_NORMAL_CARDS.has(m.name)) m.defines = { ...m.defines, [ONE_NORMAL]: '' };
  if (STILL_NORMAL_CARDS.has(m.name)) m.defines = { ...m.defines, [STILL_NORMAL]: '' };
}
