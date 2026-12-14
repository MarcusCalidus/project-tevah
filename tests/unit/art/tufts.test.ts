import { describe, expect, it } from 'vitest';
import { cardTris } from './plant-files.ts';
import type { CardTri, V3 } from './plant-files.ts';

/**
 * A grass tuft has a body from every side (step 26g; decision 162: the camera turns). Step 26b turned the patches all round,
 * and a tuft of two cards 20 to 30 degrees apart was then seen edge-on, as a thin line, from about a third of all
 * directions. Now each tuft is three cards fanned round its root (tools/blender/models_plants.py `tuft`, `fan_facings`):
 * - their facings span at least 100 degrees of the half circle, so that from no direction is every card of a tuft seen within
 *   15 degrees of edge-on;
 * - from above, no two cards of a tuft lie within 20 degrees of a right angle (a plus or an x, CONTRIBUTING section 3).
 * Read from the built files: a tuft is the cards whose feet lie together (tufts stand at least 0.45 m apart), a card the
 * triangles of one plane.
 */

const FILES = ['grass_patch_a', 'grass_patch_b', 'grass_patch_c'];
const SPAN = 100;
const EDGE_ON = 15;
const SQUARE_OFF = 20;
const deg = (r: number): number => (r * 180) / Math.PI;

type Card = { readonly foot: [number, number]; readonly facing: number };

/** A card's facing across the ground (degrees, 0 to 180) from one of its triangles. */
function facingOf(t: CardTri): number {
  const [a, b, c] = t.p;
  const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const w: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const nx = u[1] * w[2] - u[2] * w[1];
  const nz = u[0] * w[1] - u[1] * w[0];
  return ((deg(Math.atan2(nz, nx)) % 180) + 180) % 180;
}

const same = (p: V3, q: V3): boolean => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-5;

/** The cards of a grass file: triangles that share an edge make one card; its foot is the middle of its two lowest corners. */
function cardsOf(file: string): Card[] {
  const tris = cardTris(file, 'grass_card');
  const owner = tris.map((_, i) => i);
  for (let i = 0; i < tris.length; i++) {
    for (let j = i + 1; j < tris.length; j++) {
      const shared = (tris[i] as CardTri).p.filter((p) => (tris[j] as CardTri).p.some((q) => same(p, q))).length;
      if (shared >= 2) owner[j] = owner[i] as number;
    }
  }
  const cards: Card[] = [];
  for (const id of new Set(owner)) {
    const mine = tris.filter((_, i) => owner[i] === id);
    const corners: V3[] = [];
    for (const t of mine) for (const p of t.p) if (!corners.some((q) => same(p, q))) corners.push(p);
    const low = corners.sort((p, q) => p[1] - q[1]);
    const foot: [number, number] = [((low[0] as V3)[0] + (low[1] as V3)[0]) / 2, ((low[0] as V3)[2] + (low[1] as V3)[2]) / 2];
    cards.push({ foot, facing: facingOf(mine[0] as CardTri) });
  }
  return cards;
}

/** The tufts of a grass file: the cards whose feet lie within 0.2 m of one another, each tuft a list of its cards' facings. */
function tuftsOf(file: string): number[][] {
  const groups: Card[][] = [];
  for (const t of cardsOf(file)) {
    const near = groups.filter((g) => g.some((o) => Math.hypot(o.foot[0] - t.foot[0], o.foot[1] - t.foot[1]) < 0.2));
    const merged = near.flat().concat(t);
    for (const g of near) groups.splice(groups.indexOf(g), 1);
    groups.push(merged);
  }
  return groups.map((g) => g.map((c) => c.facing).sort((p, q) => p - q));
}

/** How far apart two facings are as lines (0 to 90 degrees). */
function lineApart(a: number, b: number): number {
  const d = Math.abs(a - b) % 180;
  return Math.min(d, 180 - d);
}

/** The facings' span round the half circle: 180 less the widest gap between neighbouring facings. */
function span(facings: readonly number[]): number {
  let gap = 0;
  for (let i = 0; i < facings.length; i++) {
    const next = i + 1 < facings.length ? (facings[i + 1] as number) : (facings[0] as number) + 180;
    gap = Math.max(gap, next - (facings[i] as number));
  }
  return 180 - gap;
}

describe('a grass tuft has a body from every side (step 26g)', () => {
  for (const file of FILES) {
    it(`fans the cards of every tuft of ${file} round its root`, () => {
      const tufts = tuftsOf(file);
      expect(tufts.length).toBeGreaterThanOrEqual(5);
      for (const facings of tufts) {
        const where = `${file}: a tuft facing ${facings.map((f) => f.toFixed(0)).join(', ')}`;
        expect(facings.length, where).toBe(3);
        expect(span(facings), where).toBeGreaterThanOrEqual(SPAN);
        // From every direction across the ground (each degree), some card of the tuft is more than EDGE_ON from edge-on.
        for (let view = 0; view < 180; view++) {
          expect(Math.max(...facings.map((f) => 90 - lineApart(f, view))), `${where}, seen from ${view}`).toBeGreaterThan(EDGE_ON);
        }
        // From above: no two cards near a right angle.
        for (let i = 0; i < facings.length; i++) {
          for (let j = i + 1; j < facings.length; j++) expect(Math.abs(90 - lineApart(facings[i] as number, facings[j] as number)), where).toBeGreaterThan(SQUARE_OFF);
        }
      }
    });
  }
});
