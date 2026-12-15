/**
 * The ark's floors as the open hull shows them (step 26n): the hull's bottom (frame_1) and the decks
 * (`deck<k>_1` with `deck<k>_2`). The kit (tools/blender/models_ark.py `frame_bottom`, `deck_planks`)
 * lays a floor in courses, each cut into pieces at its joints with the joints staggered, and gives
 * every piece a tone of its own from a wide spread (from about 48 % darker to 18 % paler than the
 * floor's mean). The files repeat bay after bay, so the same pattern of light and dark pieces stood out
 * along the whole open hull (the sweep of 2026-12-15). The kit is not built again for it: when the kit
 * loads, each piece's tone is set anew, close round the floor's mean, never the tone of a piece it
 * shares an edge with, in a bay or across a bay's end. The variation within a piece (its grain, the
 * shade baked into its corners) stays as the kit has it, and so does the floor's mean tone, which the
 * low-detail files draw as one.
 *
 * Its grain (step 27): the kit lays the texture in metres, one tile of about a metre (assets.ts
 * TILE_METRES), running on from piece to piece, so once the tones were even the same tile of grain
 * showed every metre along a course and in step from course to course. `shiftGrain` slides each piece's
 * texture by a length of its own along the grain and across it, so the tile no longer lines up from
 * piece to piece; a piece ends at a joint or at its course's edge, where the grain changes anyway.
 */

import type { BufferAttribute, BufferGeometry } from 'three';
import { BAY_M } from '../art/ark.ts';

/** The tone steps a piece may take, as shares of the floor's mean: no two pieces that share an edge take one step. */
export const FLOOR_STEPS = [-0.06, -0.03, 0, 0.03, 0.06] as const;
/**
 * The steps a piece at a bay's west end may take, and those at its east end: never one of the other
 * set, so that two pieces that meet over a bay's end differ whichever bays meet there (the files
 * repeat bay after bay, the end bay meets a middle one, and east of the entrance's bay they are
 * mirrored, which turns the two ends round).
 */
const WEST_STEPS: readonly number[] = [0, 2, 4];
const EAST_STEPS: readonly number[] = [1, 3];

/** One piece of a floor's planking: its geometry, its extent in the node's frame and the vertices of its top. */
export interface FloorPiece {
  readonly geo: BufferGeometry;
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  readonly vertices: readonly number[];
}

/** The level of a floor's top in a geometry: the height with the most area of level faces facing up (null when it has none). */
export function floorTop(geo: BufferGeometry): number | null {
  const pos = geo.getAttribute('position');
  const area = new Map<number, number>();
  eachUp(geo, (v, y) => {
    const [a, b, c] = v as [number, number, number];
    const s = Math.abs((pos.getX(b) - pos.getX(a)) * (pos.getZ(c) - pos.getZ(a)) - (pos.getX(c) - pos.getX(a)) * (pos.getZ(b) - pos.getZ(a))) / 2;
    const key = Math.round(y * 200);
    area.set(key, (area.get(key) ?? 0) + s);
  });
  let best: [number, number] | null = null;
  for (const [key, s] of area) if (!best || s > best[1]) best = [key, s];
  return best ? best[0] / 200 : null;
}

/** Calls `fn` for each level triangle facing up, with its vertices and its height. */
function eachUp(geo: BufferGeometry, fn: (v: number[], y: number) => void): void {
  const pos = geo.getAttribute('position');
  const index = geo.index;
  const count = index ? index.count : pos.count;
  const at = (k: number): number => (index ? index.getX(k) : k);
  for (let t = 0; t + 2 < count; t += 3) {
    const v = [at(t), at(t + 1), at(t + 2)];
    const ys = v.map((i) => pos.getY(i));
    if (Math.max(...ys) - Math.min(...ys) > 1e-4) continue;
    // Facing up: the winding seen from above (a face under the floor faces down).
    const [a, b, c] = v as [number, number, number];
    const ux = pos.getX(b) - pos.getX(a);
    const uz = pos.getZ(b) - pos.getZ(a);
    const wx = pos.getX(c) - pos.getX(a);
    const wz = pos.getZ(c) - pos.getZ(a);
    if (uz * wx - ux * wz <= 0) continue;
    fn(v, ys[0] as number);
  }
}

/** The pieces of a floor's top in a geometry (indexed, as the kit loads): level faces facing up at the height `top`, grouped by their extent. */
export function floorPieces(geo: BufferGeometry, top: number): FloorPiece[] {
  const pos = geo.getAttribute('position');
  const byBox = new Map<string, { x0: number; x1: number; z0: number; z1: number; vertices: Set<number> }>();
  eachUp(geo, (v, y) => {
    if (Math.abs(y - top) > 0.005) return;
    const xs = v.map((i) => pos.getX(i));
    const zs = v.map((i) => pos.getZ(i));
    const box = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
    const key = [box.x0, box.x1, box.z0, box.z1].map((q) => Math.round(q * 1000)).join(',');
    const hit = byBox.get(key) ?? { ...box, vertices: new Set<number>() };
    for (const i of v) hit.vertices.add(i);
    byBox.set(key, hit);
  });
  return [...byBox.values()].map((p) => ({ geo, x0: p.x0, x1: p.x1, z0: p.z0, z1: p.z1, vertices: [...p.vertices] }));
}

/** Whether two pieces share an edge of some length (side by side, or one after the other). */
export function floorNeighbours(a: { x0: number; x1: number; z0: number; z1: number }, b: { x0: number; x1: number; z0: number; z1: number }): boolean {
  const near = (p: number, q: number): boolean => Math.abs(p - q) < 0.03;
  const overlap = (p0: number, p1: number, q0: number, q1: number): number => Math.min(p1, q1) - Math.max(p0, q0);
  if ((near(a.x1, b.x0) || near(b.x1, a.x0)) && overlap(a.z0, a.z1, b.z0, b.z1) > 0.01) return true;
  return (near(a.z1, b.z0) || near(b.z1, a.z0)) && overlap(a.x0, a.x1, b.x0, b.x1) > 0.01;
}

/** A piece's mean colour (linear rgb) from its geometry's vertex colours. */
export function pieceTone(piece: FloorPiece): [number, number, number] {
  const col = piece.geo.getAttribute('color') as BufferAttribute;
  const sum = [0, 0, 0];
  for (const i of piece.vertices) for (let k = 0; k < 3; k++) sum[k] = (sum[k] as number) + col.getComponent(i, k);
  return sum.map((s) => s / piece.vertices.length) as [number, number, number];
}

/** A small whole number from a piece's place (the same for the piece in every load). */
function placeHash(p: FloorPiece): number {
  let h = 2166136261;
  for (const q of [p.x0, p.z0, p.x1, p.z1]) {
    h ^= Math.round(q * 100) & 0xffff;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

/**
 * Sets each piece of a floor (its top in the given geometries, at the first one's floor level; they
 * make one floor: a deck's two steps) to a tone of its own close round the floor's mean (one of FLOOR_STEPS): no two pieces that
 * share an edge take one step, two steps apart where the neighbours allow; a piece at the bay's west
 * end takes one of WEST_STEPS and one at its east end one of EAST_STEPS. A piece keeps its own
 * variation: its vertex colours are scaled from the piece's mean to its new tone. Returns the pieces
 * (for the tests).
 */
export function evenFloor(geos: readonly BufferGeometry[]): FloorPiece[] {
  const top = geos.length > 0 ? floorTop(geos[0] as BufferGeometry) : null;
  if (top === null) return [];
  const pieces = geos.flatMap((g) => floorPieces(g, top));
  if (pieces.length === 0) return pieces;
  const tones = pieces.map((p) => pieceTone(p));
  let area = 0;
  const mean = [0, 0, 0];
  pieces.forEach((p, i) => {
    const a = (p.x1 - p.x0) * (p.z1 - p.z0);
    area += a;
    for (let k = 0; k < 3; k++) mean[k] = (mean[k] as number) + (tones[i]?.[k] as number) * a;
  });
  for (let k = 0; k < 3; k++) mean[k] = (mean[k] as number) / area;
  // Neighbours through an index of the pieces by where they start (a piece's end meets the next's start).
  const near: number[][] = pieces.map(() => []);
  const cell = (q: number): number => Math.round(q * 20);
  const starts = new Map<string, number[]>();
  pieces.forEach((p, i) => {
    for (const k of [`x${cell(p.x0)}`, `z${cell(p.z0)}`]) starts.set(k, [...(starts.get(k) ?? []), i]);
  });
  pieces.forEach((p, i) => {
    for (const [axis, at] of [['x', cell(p.x1)], ['z', cell(p.z1)]] as const) {
      for (let d = -1; d <= 1; d++) {
        for (const j of starts.get(`${axis}${at + d}`) ?? []) {
          if (j === i || (near[i] as number[]).includes(j) || !floorNeighbours(p, pieces[j] as FloorPiece)) continue;
          near[i]?.push(j);
          near[j]?.push(i);
        }
      }
    }
  });
  const half = BAY_M / 2;
  const allowed = (p: FloorPiece): readonly number[] => {
    if (p.x0 <= -half + 0.02) return WEST_STEPS;
    if (p.x1 >= half - 0.02) return EAST_STEPS;
    return FLOOR_STEPS.map((_, s) => s);
  };
  // Those with the fewest steps open first (the bay's ends), then along the bay and across it: each the
  // step nearest its own wish (a hash of its place) that keeps two steps from every neighbour already
  // set, else one.
  const order = pieces
    .map((_, i) => i)
    .sort((i, j) => allowed(pieces[i] as FloorPiece).length - allowed(pieces[j] as FloorPiece).length || (pieces[i] as FloorPiece).x0 - (pieces[j] as FloorPiece).x0 || (pieces[i] as FloorPiece).z0 - (pieces[j] as FloorPiece).z0);
  const step = new Int32Array(pieces.length).fill(-99);
  const n = FLOOR_STEPS.length;
  for (const i of order) {
    const p = pieces[i] as FloorPiece;
    const wish = placeHash(p) % n;
    const set = (near[i] ?? []).map((j) => step[j] as number).filter((s) => s > -99);
    let best = -1;
    let bestScore = Infinity;
    for (const s of allowed(p)) {
      const gap = set.length > 0 ? Math.min(...set.map((t) => Math.abs(t - s))) : n;
      const score = (gap === 0 ? 1e4 : gap >= 2 ? 0 : 100) + Math.abs(s - wish);
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    step[i] = best;
  }
  pieces.forEach((p, i) => {
    const own = tones[i] as [number, number, number];
    const f = 1 + (FLOOR_STEPS[step[i] as number] as number);
    const col = p.geo.getAttribute('color') as BufferAttribute;
    for (const v of p.vertices) {
      for (let k = 0; k < 3; k++) {
        const o = own[k] as number;
        const scale = o > 1e-6 ? ((mean[k] as number) * f) / o : 1;
        col.setComponent(v, k, Math.min(1, col.getComponent(v, k) * scale));
      }
    }
    col.needsUpdate = true;
  });
  return pieces;
}

/** How far a piece's texture may slide, metres (more than a tile of the grain each way: it wraps). */
export const GRAIN_SHIFT = 2.5;

/**
 * Slides the texture of each piece's top by a length of its own (from a hash of its place, the same in
 * every load), along the grain and across it, up to GRAIN_SHIFT metres. Returns the shifts (u, v) by
 * piece (for the tests).
 */
export function shiftGrain(pieces: readonly FloorPiece[]): [number, number][] {
  const touched = new Set<BufferGeometry>();
  const out = pieces.map((p) => {
    const h = placeHash(p);
    const a = Math.imul(h ^ 0x9e3779b9, 2246822519) >>> 0;
    const b = Math.imul(a ^ (a >>> 15), 3266489917) >>> 0;
    const shift: [number, number] = [((a >>> 8) / 0x1000000) * GRAIN_SHIFT, ((b >>> 8) / 0x1000000) * GRAIN_SHIFT];
    const uv = p.geo.getAttribute('uv') as BufferAttribute | undefined;
    if (!uv) return shift;
    for (const v of p.vertices) uv.setXY(v, uv.getX(v) + shift[0], uv.getY(v) + shift[1]);
    touched.add(p.geo);
    return shift;
  });
  for (const g of touched) (g.getAttribute('uv') as BufferAttribute).needsUpdate = true;
  return out;
}
