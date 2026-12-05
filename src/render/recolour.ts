/**
 * Bringing the model set's colours to the game's palette (used by modelfiles.ts when it loads the
 * set). Pure: no browser needed.
 */

import { sceneColours } from '../art/palette.ts';
import type { ColourName, ToneName } from '../art/palette.ts';
import type { ModelPart } from './models.ts';

/**
 * The model set still carries the colours of its own temporary palette (tools/blender/palette.py),
 * much darker for the needles than the game's palette. Until the set takes its colours from
 * src/art/palette.ts, the parts of these materials are brought to the game's tones: every vertex
 * colour of the material is scaled, channel by channel, so that their mean becomes the palette's
 * tone; the baked shading (darker inside, lighter at the tips) stays as it was.
 */
const PALETTE_OF: Readonly<Record<string, readonly [ColourName, ToneName, ColourName, ToneName, number]>> = {
  // The needles' own tone, mixed a little towards the forest floor's olive so a crown does not turn
  // blue in the sky's light.
  needles: ['needle', 'deep', 'forestFloor', 'deep', 0.35],
  needle_card: ['needle', 'shade', 'forestFloor', 'shade', 0.35],
  cypress_card: ['needle', 'shade', 'forestFloor', 'shade', 0.35],
};

export function toPalette(parts: readonly ModelPart[]): void {
  const colours = sceneColours();
  const byMaterial = new Map<string, ModelPart[]>();
  for (const p of parts) {
    const name = p.material.name;
    if (!PALETTE_OF[name]) continue;
    const list = byMaterial.get(name) ?? [];
    list.push(p);
    byMaterial.set(name, list);
  }
  for (const [name, list] of byMaterial) {
    const [colour, tone, other, otherTone, t] = PALETTE_OF[name] as readonly [ColourName, ToneName, ColourName, ToneName, number];
    const a = colours[colour][tone].linear;
    const o = colours[other][otherTone].linear;
    const target = [0, 1, 2].map((ch) => (a[ch] as number) + ((o[ch] as number) - (a[ch] as number)) * t);
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (const p of list) {
      const c = p.geometry.getAttribute('color');
      for (let i = 0; i < c.count; i++) {
        r += c.getX(i);
        g += c.getY(i);
        b += c.getZ(i);
        n++;
      }
    }
    if (n === 0) continue;
    const k = [r, g, b].map((sum, ch) => (sum > 1e-4 * n ? (target[ch] as number) / (sum / n) : 1));
    for (const p of list) {
      const c = p.geometry.getAttribute('color');
      for (let i = 0; i < c.count; i++) {
        c.setXYZ(i, Math.min(1, c.getX(i) * (k[0] as number)), Math.min(1, c.getY(i) * (k[1] as number)), Math.min(1, c.getZ(i) * (k[2] as number)));
      }
      c.needsUpdate = true;
    }
  }
}
