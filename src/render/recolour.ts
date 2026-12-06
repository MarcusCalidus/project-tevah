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
 * src/art/palette.ts, the needles of the conifers are brought to the game's tones: every vertex
 * colour of a material of one habit is scaled, channel by channel, so that their mean becomes the
 * palette's tone; the baked shading (darker inside, lighter at the tips) stays as it was. Trunks keep
 * their colours.
 */
type Mix = readonly (readonly [ColourName, ToneName, number])[];

/**
 * The needles of each habit, as mixes of palette tones (weights add up to 1): the cypress-like tree a
 * dark, slightly warm green (the needles' tone with the forest floor's olive), the pine-like tree a
 * duller grey-green (with some of the stone's grey). The core mass is a step darker than the cards.
 */
const PALETTE_OF: Readonly<Record<'cypress' | 'pine', Readonly<Record<string, Mix>>>> = {
  cypress: {
    needles: [
      ['needle', 'deep', 0.45],
      ['forestFloor', 'deep', 0.55],
    ],
    cypress_card: [
      ['needle', 'shade', 0.4],
      ['forestFloor', 'shade', 0.6],
    ],
  },
  pine: {
    needles: [
      ['needle', 'deep', 0.4],
      ['forestFloor', 'deep', 0.4],
      ['stone', 'deep', 0.2],
    ],
    needle_card: [
      ['needle', 'shade', 0.4],
      ['forestFloor', 'shade', 0.4],
      ['stone', 'shade', 0.2],
    ],
  },
};

/**
 * The ground's dressing (tools/blender/models_plants.py), by the start of its file name: its cards
 * brought to the tones of the ground they grow on, so a tuft of grass is the meadow's own green and
 * not a paler one: grass the meadow's tone, half a step darker (its blades shade one another), with
 * some of the hill's dry grass, and on the hills their own tone; scrub and its dark core
 * the forest floor's olive, ferns the forest floor a step lighter, reeds between meadow and hill.
 */
const DRESSING: Readonly<Record<string, Readonly<Record<string, Mix>>>> = {
  // The hills' dry grass (checked before the other patches): the hill's own tone, a step greener.
  grass_patch_c: {
    grass_card: [
      ['hill', 'shade', 0.6],
      ['meadow', 'shade', 0.4],
    ],
  },
  grass_patch_: {
    grass_card: [
      ['meadow', 'base', 0.45],
      ['meadow', 'shade', 0.3],
      ['hill', 'base', 0.25],
    ],
  },
  scrub_: {
    scrub_card: [
      ['forestFloor', 'base', 0.5],
      ['meadow', 'base', 0.5],
    ],
    shrub: [['forestFloor', 'shade', 1]],
  },
  fern_: {
    fern_card: [
      ['forestFloor', 'light', 0.6],
      ['meadow', 'base', 0.4],
    ],
  },
  reeds_: {
    reed_card: [
      ['meadow', 'base', 0.55],
      ['hill', 'base', 0.45],
    ],
  },
};

/** Which habit a model of the set is, by its file name (conifer_cypress_…, conifer_pine_…). */
function habitOf(name: string): 'cypress' | 'pine' | null {
  return name.includes('cypress') ? 'cypress' : name.includes('pine') ? 'pine' : null;
}

/** The tones a part of a model of the set is brought to, and the group it is measured in, or null. */
function mixOf(name: string, material: string): { mix: Mix; key: string } | null {
  const habit = habitOf(name);
  if (habit && name.startsWith('conifer_')) {
    const mix = PALETTE_OF[habit][material];
    return mix ? { mix, key: `${habit}:${material}` } : null;
  }
  for (const [prefix, table] of Object.entries(DRESSING)) {
    if (!name.startsWith(prefix)) continue;
    const mix = table[material];
    return mix ? { mix, key: `${prefix}:${material}` } : null;
  }
  return null;
}

export function toPalette(models: readonly { readonly name?: string; readonly parts: readonly ModelPart[] }[]): void {
  const colours = sceneColours();
  const groups = new Map<string, { mix: Mix; parts: ModelPart[] }>();
  for (const m of models) {
    for (const p of m.parts) {
      const found = mixOf(m.name ?? '', p.material.name);
      if (!found) continue;
      const { mix, key } = found;
      const g = groups.get(key) ?? { mix, parts: [] };
      g.parts.push(p);
      groups.set(key, g);
    }
  }
  for (const { mix, parts: list } of groups.values()) {
    const target = [0, 1, 2].map((ch) => mix.reduce((sum, [colour, tone, w]) => sum + (colours[colour][tone].linear[ch] as number) * w, 0));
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
