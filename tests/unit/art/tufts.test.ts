import { describe, expect, it } from 'vitest';
import { cardTris } from './plant-files.ts';
import type { CardTri, V3 } from './plant-files.ts';

/**
 * A grass tuft has a body from every side (step 26g; decision 162: the camera turns). Step 26b turned the patches all round,
 * and a tuft of two cards 20 to 30 degrees apart was then seen edge-on, as a thin line, from about a third of all
 * directions. Now each tuft is three cards fanned through its root (tools/blender/models_plants.py `tuft`, `tuft_facings`):
 * - their facings span at least 100 degrees of the half circle, so that from no direction is every card of a tuft seen within
 *   15 degrees of edge-on;
 * - from above, no two cards of a tuft lie within 20 degrees of a right angle (a plus or an x, CONTRIBUTING section 3);
 * - from above, the lines of the three cards' feet close round no triangle worth the name (under FEET_AREA): the feet run
 *   through the root, so a tuft is three strokes through a point and never a small hollow triangle (step 26g, round 2; the
 *   cards stood 4 to 7 cm out round the root before, and the feet closed round triangles of about 140 to 170 square centimetres);
 * - the three ways the cards lean are no even three-armed star: some gap between them is at least STAR_OFF from 120 degrees.
 * Read from the built files: a tuft is the cards whose feet lie together (tufts stand at least 0.45 m apart), a card the
 * triangles of one plane.
 */

const FILES = ['grass_patch_a', 'grass_patch_b', 'grass_patch_c'];
const SPAN = 100;
const EDGE_ON = 15;
const SQUARE_OFF = 20;
/** Square metres: 2 square centimetres (the cured files close round at most 0.3; the old ones round 140 or more). */
const FEET_AREA = 2e-4;
const STAR_OFF = 8;
const deg = (r: number): number => (r * 180) / Math.PI;

/** A card: the middle of its foot and the foot's direction across the ground, its facing, and the way it leans (degrees, 0 to 360). */
type Card = { readonly foot: [number, number]; readonly along: [number, number]; readonly facing: number; readonly lean: number };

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
    const [a, b] = [low[0] as V3, low[1] as V3];
    const foot: [number, number] = [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2];
    const top = low.slice(-2);
    const head: [number, number] = [top.reduce((n, p) => n + p[0], 0) / top.length, top.reduce((n, p) => n + p[2], 0) / top.length];
    const lean = ((deg(Math.atan2(head[1] - foot[1], head[0] - foot[0])) % 360) + 360) % 360;
    cards.push({ foot, along: [b[0] - a[0], b[2] - a[2]], facing: facingOf(mine[0] as CardTri), lean });
  }
  return cards;
}

/** The tufts of a grass file: the cards whose feet lie within 0.2 m of one another. */
function tuftCards(file: string): Card[][] {
  const groups: Card[][] = [];
  for (const t of cardsOf(file)) {
    const near = groups.filter((g) => g.some((o) => Math.hypot(o.foot[0] - t.foot[0], o.foot[1] - t.foot[1]) < 0.2));
    const merged = near.flat().concat(t);
    for (const g of near) groups.splice(groups.indexOf(g), 1);
    groups.push(merged);
  }
  return groups;
}

/** The tufts of a grass file, each a list of its cards' facings. */
const tuftsOf = (file: string): number[][] => tuftCards(file).map((g) => g.map((c) => c.facing).sort((p, q) => p - q));

/** Where the lines of two cards' feet cross, seen from above; null if they run (nearly) side by side. */
function crossing(p: Card, q: Card): [number, number] | null {
  const det = p.along[0] * q.along[1] - p.along[1] * q.along[0];
  if (Math.abs(det) < 1e-9) return null;
  const dx = q.foot[0] - p.foot[0];
  const dz = q.foot[1] - p.foot[1];
  const t = (dx * q.along[1] - dz * q.along[0]) / det;
  return [p.foot[0] + t * p.along[0], p.foot[1] + t * p.along[1]];
}

/** The area (square metres) of the triangle the lines of a tuft's three feet close round, seen from above. */
function feetArea(cards: readonly Card[]): number {
  const [a, b, c] = [crossing(cards[0] as Card, cards[1] as Card), crossing(cards[1] as Card, cards[2] as Card), crossing(cards[2] as Card, cards[0] as Card)];
  if (!a || !b || !c) return Infinity;
  return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
}

/** How far the three arms of a tuft (the ways its cards lean, seen from above) are from an even star: the largest gap's distance from 120 degrees. */
function offStar(cards: readonly Card[]): number {
  const leans = cards.map((c) => c.lean).sort((p, q) => p - q);
  const gaps = leans.map((l, i) => (i + 1 < leans.length ? (leans[i + 1] as number) : (leans[0] as number) + 360) - l);
  return Math.max(...gaps.map((g) => Math.abs(g - 120)));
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
    it(`fans the cards of every tuft of ${file} through its root`, () => {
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

    it(`draws every tuft of ${file} from above as three strokes through its root, no hollow triangle and no even star`, () => {
      for (const cards of tuftCards(file)) {
        const where = `${file}: a tuft at ${(cards[0] as Card).foot.map((v) => v.toFixed(2)).join(', ')}`;
        expect(cards.length, where).toBe(3);
        expect(feetArea(cards), where).toBeLessThan(FEET_AREA);
        expect(offStar(cards), where).toBeGreaterThanOrEqual(STAR_OFF);
      }
    });
  }
});
