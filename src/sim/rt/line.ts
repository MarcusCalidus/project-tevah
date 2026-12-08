import { HEX_COUNT, neighbours } from '../hex.ts';
import { centreOf, distanceMm } from './geometry.ts';
import type { Point } from './geometry.ts';

/*
 * Decision 193 (rules sections 3 and 5): straight across inside the zone. A line is the straight walk
 * from one hex's centre to another's; a member on it is `mm` along it, as on a way's stretch. This
 * module holds the line's geometry only: the hexes it passes over, in order, and the one a point of it
 * lies in. Who may walk a line, and how fast, is walk.ts's and loops.ts's.
 *
 * A point lies in the hex whose centre is nearest (as `hexAt`). Along a line the hexes follow one
 * another where the point comes as near to the next centre as to the one it is in: the walk from cell
 * to cell below finds each such crossing. The values it works with are whole numbers of millimetres
 * and their products, far below 2⁵³, and one division for each crossing, so the result is the same on
 * every machine (rules section 16).
 */

/** One hex a line passes through: the hex, and the millimetres along the line at which the line enters it (0 for the first). */
export interface LineCell {
  readonly hex: number;
  readonly at: number;
}

/** What a line passes over, in the direction from the lower hex to the higher (`canonical`). */
interface LineShape {
  readonly length: number;
  /** The hexes the line runs through, in order, each with where it enters. */
  readonly cells: readonly LineCell[];
  /** Every hex the line touches: those it runs through and those it only meets at a corner or along an edge. Sorted. */
  readonly touched: readonly number[];
}

const shapes = new Map<number, LineShape>();

/** The length of the line between two hexes' centres, in whole millimetres (as a way's stretch: `stretchLength`). */
export function lineLength(a: number, b: number): number {
  return distanceMm(centreOf(a), centreOf(b));
}

/** The line from the lower of the two hexes to the higher, worked out once. */
function shapeOf(a: number, b: number): LineShape {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const key = lo * HEX_COUNT + hi;
  const known = shapes.get(key);
  if (known) return known;
  const A = centreOf(lo);
  const B = centreOf(hi);
  const dx = B.x - A.x;
  const dy = B.y - A.y;
  const length = lineLength(lo, hi);
  const cells: LineCell[] = [{ hex: lo, at: 0 }];
  const touched = new Set<number>([lo]);
  let cur = lo;
  let t = 0;
  // From cell to cell: the next crossing is the least t beyond the present at which the point is as
  // near a neighbour's centre as the present cell's: 2 P(t)·d = |c_n|² − |c_cur|², with d = c_n − c_cur.
  for (let guard = 0; cur !== hi && guard < HEX_COUNT; guard++) {
    const c = centreOf(cur);
    let best = Infinity;
    let tied: number[] = [];
    for (const n of neighbours(cur)) {
      const cn = centreOf(n);
      const ddx = cn.x - c.x;
      const ddy = cn.y - c.y;
      const den = 2 * (dx * ddx + dy * ddy);
      if (den <= 0) continue;
      const num = cn.x * cn.x + cn.y * cn.y - (c.x * c.x + c.y * c.y) - 2 * (A.x * ddx + A.y * ddy);
      const tn = num / den;
      if (tn <= t) continue;
      if (tn < best) {
        best = tn;
        tied = [n];
      } else if (tn === best) {
        tied.push(n);
      }
    }
    if (tied.length === 0) break;
    // Through a corner, or along an edge: the line runs on in the tied hex nearest to a point just past
    // the crossing (on equal distance, the lower hex, as `hexAt`); the others are touched.
    let next = tied[0] as number;
    if (tied.length > 1) {
      const p = Math.min(1, best + 1e-6);
      const px = A.x + dx * p;
      const py = A.y + dy * p;
      const d2 = (h: number): number => {
        const ch = centreOf(h);
        return (ch.x - px) * (ch.x - px) + (ch.y - py) * (ch.y - py);
      };
      for (const n of tied) if (d2(n) < d2(next) || (d2(n) === d2(next) && n < next)) next = n;
    }
    for (const n of tied) touched.add(n);
    cells.push({ hex: next, at: Math.min(length, Math.max(1, Math.round(best * length))) });
    cur = next;
    t = best;
  }
  if (cur !== hi) throw new Error('line_not_closed');
  const shape: LineShape = Object.freeze({ length, cells: Object.freeze(cells), touched: Object.freeze([...touched].sort((x, y) => x - y)) });
  shapes.set(key, shape);
  return shape;
}

/** Every hex a line between two hexes touches (both ends included), sorted: what is checked before a member walks it. */
export function lineHexes(a: number, b: number): readonly number[] {
  return shapeOf(a, b).touched;
}

/**
 * The hex of the point `mm` along the line from `from` to `to` (rules section 2: the hex a member is
 * in). The same point in either direction lies in the same hex: a crossing's own millimetre belongs to
 * the hex the line enters there when walked from the lower hex.
 */
export function lineHexAt(from: number, to: number, mm: number): number {
  const shape = shapeOf(from, to);
  const pos = from < to ? mm : shape.length - mm;
  let hex = shape.cells[0]?.hex as number;
  for (const c of shape.cells) {
    if (c.at > pos) break;
    hex = c.hex;
  }
  return hex;
}

/**
 * The millimetres along the line from `from` to `to`, beyond `mm`, at which the point first lies in
 * another hex than at `mm`; the line's length where it stays in that hex to the end.
 */
export function nextCrossing(from: number, to: number, mm: number): number {
  const shape = shapeOf(from, to);
  const pos = from < to ? mm : shape.length - mm;
  let k = 0;
  while (k + 1 < shape.cells.length && (shape.cells[k + 1] as LineCell).at <= pos) k++;
  if (from < to) return k + 1 < shape.cells.length ? (shape.cells[k + 1] as LineCell).at : shape.length;
  // Walked from the higher hex, the point leaves the hex it is in once it lies before where that hex begins.
  return k === 0 ? shape.length : Math.min(shape.length, shape.length - (shape.cells[k] as LineCell).at + 1);
}

/**
 * The point `mm` along the line from `from` to `to` in whole millimetres, rounded to the nearest (as the
 * view draws a member there). Also a way's stretch, which is the line between two neighbours.
 */
export function linePoint(from: number, to: number, mm: number): Point {
  const a = centreOf(from);
  const b = centreOf(to);
  const length = lineLength(from, to);
  return { x: a.x + Math.round(((b.x - a.x) * mm) / length), y: a.y + Math.round(((b.y - a.y) * mm) / length) };
}

/**
 * Step 22e (the second review of step 22b, points 2 and 3): the length of the straight walk from the
 * point `at` millimetres along the line from `from` to `to` (`linePoint`) to the centre of the hex that
 * point lies in (`lineHexAt`), in whole millimetres: how far a recalled member who leaves a line where
 * they stand walks to that land's middle. 0 where the point is that centre.
 */
export function offLength(from: number, to: number, at: number): number {
  return distanceMm(linePoint(from, to, at), centreOf(lineHexAt(from, to, at)));
}

/** The point `gone` millimetres along the walk from a line's point to the middle of the land under it (`offLength`), in whole millimetres. */
export function offPoint(from: number, to: number, at: number, gone: number): Point {
  const p = linePoint(from, to, at);
  const c = centreOf(lineHexAt(from, to, at));
  const length = offLength(from, to, at);
  if (length === 0) return p;
  return { x: p.x + Math.round(((c.x - p.x) * gone) / length), y: p.y + Math.round(((c.y - p.y) * gone) / length) };
}

/** The hexes the line from `from` to `to` runs through after the point `mm` along it, in the order walked, down to `to`; the hex at `mm` first. */
export function lineAhead(from: number, to: number, mm: number): number[] {
  const shape = shapeOf(from, to);
  const here = lineHexAt(from, to, mm);
  const order = from < to ? shape.cells.map((c) => c.hex) : shape.cells.map((c) => c.hex).reverse();
  return order.slice(order.indexOf(here));
}
