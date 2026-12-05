import { MAP_COLS, MAP_ROWS } from './data/map.ts';

/**
 * Hex geometry. Pointy-top hexes in a rectangle of MAP_COLS × MAP_ROWS, in "odd-r" offset
 * layout (odd rows are shifted half a hex to the right). A hex is identified by its index
 * `row × MAP_COLS + col`; axial coordinates are `q = col − (row − (row & 1)) / 2`, `r = row`.
 */

export const HEX_COUNT = MAP_COLS * MAP_ROWS;

/** Axial direction vectors, clockwise from east. */
const DIRECTIONS: readonly (readonly [number, number])[] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

export function hexIndex(col: number, row: number): number {
  return row * MAP_COLS + col;
}

export function colOf(index: number): number {
  return index % MAP_COLS;
}

export function rowOf(index: number): number {
  return Math.floor(index / MAP_COLS);
}

export function axialQ(index: number): number {
  const row = rowOf(index);
  return colOf(index) - (row - (row & 1)) / 2;
}

export function axialR(index: number): number {
  return rowOf(index);
}

function fromAxial(q: number, r: number): number {
  if (r < 0 || r >= MAP_ROWS) return -1;
  const col = q + (r - (r & 1)) / 2;
  if (col < 0 || col >= MAP_COLS) return -1;
  return hexIndex(col, r);
}

const NEIGHBOURS: readonly (readonly number[])[] = Array.from({ length: HEX_COUNT }, (_, i) => {
  const q = axialQ(i);
  const r = axialR(i);
  const list: number[] = [];
  for (const [dq, dr] of DIRECTIONS) {
    const n = fromAxial(q + dq, r + dr);
    if (n >= 0) list.push(n);
  }
  return list;
});

/** The neighbours of a hex inside the map. */
export function neighbours(index: number): readonly number[] {
  return NEIGHBOURS[index] ?? [];
}

/** Steps between two hexes, ignoring terrain. */
export function distance(a: number, b: number): number {
  const dq = axialQ(a) - axialQ(b);
  const dr = axialR(a) - axialR(b);
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

/** All hexes within `radius` steps of `centre` (including it). */
export function hexesWithin(centre: number, radius: number): number[] {
  const out: number[] = [];
  const q0 = axialQ(centre);
  const r0 = axialR(centre);
  for (let dr = -radius; dr <= radius; dr++) {
    const qMin = Math.max(-radius, -dr - radius);
    const qMax = Math.min(radius, -dr + radius);
    for (let dq = qMin; dq <= qMax; dq++) {
      const n = fromAxial(q0 + dq, r0 + dr);
      if (n >= 0) out.push(n);
    }
  }
  return out.sort((a, b) => a - b);
}
