import { describe, expect, it } from 'vitest';
import { cardFacing, coverAt } from '../../../src/art/placement.ts';
import type { CoverPlace } from '../../../src/art/placement.ts';
import { getMap } from '../../../src/sim/index.ts';
import { readGlb } from '../glb.ts';

/**
 * The plants made of cards face all round (step 26b; decision 162: the camera turns). A model's cards face south within about
 * 40 degrees (tools/blender/models_plants.py): with every plant turned only a little, as before, nearly every card was seen
 * edge-on, as a line, from the east and from the west at once. Now each plant's facing comes from its place's own draw.
 */

const map = getMap();
const all = map.hexes.flatMap((h) => coverAt(map, h.index));
const CARD_KINDS = ['grass', 'scrub', 'reeds'] as const;
const cards = all.filter((p) => (CARD_KINDS as readonly string[]).includes(p.kind));

/** Within this many degrees of a card's own plane, a view sees the card as a line. */
const EDGE_ON = 10;
/** The most of the cards any one of the eight directions may see edge-on (an even spread gives 10/90, about 11 %). */
const MOST_EDGE_ON = 0.15;

type Card = { readonly nx: number; readonly nz: number; readonly area: number };

/** The upright cards of a model file: each triangle's face, across the ground (x east, z south), with its area. Lying cards are never seen edge-on from above. */
function cardsOf(file: string): Card[] {
  const out: Card[] = [];
  for (const p of readGlb(file)) {
    if (!p.material.endsWith('_card')) continue;
    const at = (i: number): [number, number, number] => [p.position[i * 3] as number, p.position[i * 3 + 1] as number, p.position[i * 3 + 2] as number];
    for (let t = 0; t < p.index.length; t += 3) {
      const a = at(p.index[t] as number);
      const b = at(p.index[t + 1] as number);
      const c = at(p.index[t + 2] as number);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [(u[1] as number) * (w[2] as number) - (u[2] as number) * (w[1] as number), (u[2] as number) * (w[0] as number) - (u[0] as number) * (w[2] as number), (u[0] as number) * (w[1] as number) - (u[1] as number) * (w[0] as number)] as const;
      const len = Math.hypot(...n);
      if (len < 1e-12 || Math.abs(n[1]) / len > 0.7) continue;
      const h = Math.hypot(n[0], n[2]);
      out.push({ nx: n[0] / h, nz: n[2] / h, area: len / 2 });
    }
  }
  return out;
}

const FILES: Record<(typeof CARD_KINDS)[number], string[]> = {
  grass: ['grass_patch_a', 'grass_patch_b', 'grass_patch_c'],
  scrub: ['scrub_a', 'scrub_b', 'scrub_c'],
  reeds: ['reeds_a', 'reeds_b'],
};
const MODELS = new Map(Object.values(FILES).flatMap((files) => files.map((f) => [f, cardsOf(f)] as const)));

/** The model a place shows, as objects.ts coverOne picks it (the dry patch on hills; else by the place's variation). */
function modelOf(p: CoverPlace): Card[] {
  if (p.kind === 'grass') {
    const fitting = p.dry ? ['grass_patch_c'] : ['grass_patch_a', 'grass_patch_b'];
    return MODELS.get(fitting[Math.floor(p.variation * fitting.length) % fitting.length] as string) ?? [];
  }
  const files = FILES[p.kind as 'scrub' | 'reeds'];
  return MODELS.get(files[Math.floor(p.variation * 997) % files.length] as string) ?? [];
}

/**
 * From a yaw (the way the camera looks, 0 north), with a facing for every place: the share of the card area seen within EDGE_ON
 * degrees of edge-on, and how wide the cards are seen across the view on average (1 all face on, 0 all edge-on).
 */
function seen(places: readonly CoverPlace[], yaw: number, facing: (p: CoverPlace) => number): { edgeOn: number; width: number } {
  const a = (yaw * Math.PI) / 180;
  // The view across the ground (x east, z south).
  const fx = Math.sin(a);
  const fz = -Math.cos(a);
  const limit = Math.sin((EDGE_ON * Math.PI) / 180);
  let edge = 0;
  let total = 0;
  let width = 0;
  for (const p of places) {
    // objects.ts turns a model by -rotation about the vertical (three.js: x' = x cos + z sin, z' = -x sin + z cos).
    const r = -facing(p);
    const cr = Math.cos(r);
    const sr = Math.sin(r);
    for (const c of modelOf(p)) {
      const nx = c.nx * cr + c.nz * sr;
      const nz = -c.nx * sr + c.nz * cr;
      if (Math.abs(nx * fx + nz * fz) < limit) edge += c.area;
      width += Math.abs(nx * fx + nz * fz) * c.area;
      total += c.area;
    }
  }
  return { edgeOn: edge / total, width: width / total };
}

const YAWS = [0, 45, 90, 135, 180, 225, 270, 315];

describe('the plants made of cards face all round (step 26b)', () => {
  it('turns them evenly all round from the place’s own draw', () => {
    expect(cardFacing(0)).toBeCloseTo(-Math.PI, 12);
    expect(cardFacing(0.5)).toBeCloseTo(0, 12);
    expect(cardFacing(1)).toBeCloseTo(Math.PI, 12);
    expect(cards.length).toBeGreaterThan(1000);
    // Each eighth of the circle holds its share, within a fifth of it.
    const bins = new Array<number>(8).fill(0);
    for (const p of cards) {
      expect(Math.abs(p.rotation)).toBeLessThanOrEqual(Math.PI);
      const bin = Math.min(7, Math.floor(((p.rotation + Math.PI) / (2 * Math.PI)) * 8));
      bins[bin] = (bins[bin] as number) + 1;
    }
    for (const b of bins) expect(Math.abs(b / cards.length - 1 / 8)).toBeLessThan(1 / 40);
  });

  it('depends on the seed and the place alone: what the player has explored changes no facing', () => {
    const none = (): boolean => false;
    const every = (): boolean => true;
    for (const h of map.hexes) {
      const key = (p: CoverPlace): string => `${p.kind} ${p.x} ${p.y} ${p.rotation}`;
      const plants = (list: CoverPlace[]): string[] => list.filter((p) => (CARD_KINDS as readonly string[]).includes(p.kind)).map(key);
      const plain = plants(coverAt(map, h.index));
      expect(plants(coverAt(map, h.index, none))).toEqual(plain);
      expect(plants(coverAt(map, h.index, every))).toEqual(plain);
    }
  });

  it(`shows no more than ${MOST_EDGE_ON * 100} % of the cards edge-on from any of the eight directions, and the cards as wide from each`, () => {
    const now = YAWS.map((yaw) => seen(cards, yaw, (p) => p.rotation));
    for (const s of now) {
      expect(s.edgeOn).toBeLessThanOrEqual(MOST_EDGE_ON);
      // An even spread shows a card at 2/π of its width on average (and a model's own spread a little less).
      expect(s.width).toBeGreaterThan(0.6);
    }
    expect(Math.max(...now.map((s) => s.width)) / Math.min(...now.map((s) => s.width))).toBeLessThan(1.05);
    expect(Math.max(...now.map((s) => s.edgeOn)) / Math.min(...now.map((s) => s.edgeOn))).toBeLessThan(1.3);
    // The models alone have a body from every side now (step 26g: grass tufts and reed clumps fan three ways round the half
    // circle). With the facing of before step 26b, a little either side of south, step 13b's models were seen from the east and
    // the west at 40 % of their width with more than a quarter of the cards edge-on; today's are seen at more than 60 % with no
    // more than 15 % edge-on from every direction, as with the facing all round.
    const before = YAWS.map((yaw) => seen(cards, yaw, (p) => (p.rotation / Math.PI) * (p.kind === 'reeds' ? 0.3 : 0.25)));
    for (const s of before) {
      expect(s.edgeOn).toBeLessThanOrEqual(MOST_EDGE_ON);
      expect(s.width).toBeGreaterThan(0.6);
    }
  });
});
