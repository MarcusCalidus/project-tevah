/** The smith's coals' material (assets.ts dresses them with it when the model set loads). No DOM here. */

import { LinearSRGBColorSpace } from 'three';
import type { Material, MeshStandardMaterial } from 'three';
import { sceneColours } from '../art/palette.ts';

const COLOURS = sceneColours();

/** How strongly the coals' warm tone shows (of the palette's dark red), and how rough their bed is. */
export const COALS_GLOW = 0.18;

/**
 * The smith's coals: a dull, dark red-brown bed with a faint warm tone, never white and never a lamp
 * (CONTRIBUTING sections 3 and 4). The model file gives them a white emissive at 1.5, which reads as
 * a light at every quality level: its colour is replaced by the palette's dark soil and a faint warm
 * red, well below the sunlit ground's brightness, with no glow round them.
 */
export function tameCoals(material: Material): void {
  const m = material as MeshStandardMaterial;
  if (!('emissive' in m)) return;
  const bed = COLOURS.soil.deep.linear;
  const warm = COLOURS.household.deep.linear;
  m.vertexColors = false;
  m.color.setRGB(bed[0], bed[1], bed[2], LinearSRGBColorSpace);
  m.emissive.setRGB(warm[0], warm[1], warm[2], LinearSRGBColorSpace);
  m.emissiveIntensity = COALS_GLOW;
  m.emissiveMap = null;
  m.roughness = 0.95;
  m.metalness = 0;
  m.toneMapped = true;
}
