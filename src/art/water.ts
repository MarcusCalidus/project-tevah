/**
 * Which edges the river crosses. The ground model (ground.ts) runs the river's centre line from
 * each `water` or `ford` hex's middle to these edges, so the river hexes join up into one band
 * that leaves the map at its rim.
 */

import type { GameMap } from '../sim/index.ts';

/** Axial direction vectors in the simulation's order: E, NE, NW, W, SW, SE. */
const AXIAL: readonly (readonly [number, number])[] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

const isRiver = (t: string | undefined): boolean => t === 'water' || t === 'ford';

/**
 * Which of the six edges of hex `index` the river crosses (E, NE, NW, W, SW, SE). A river hex on
 * the map's rim with fewer than two river neighbours also runs out of the map, on the side facing
 * away from its neighbour, so the band leaves the map at its edge.
 */
export function riverLinks(map: GameMap, index: number): boolean[] {
  const links = [false, false, false, false, false, false];
  const hex = map.hexes[index];
  if (!hex || !isRiver(hex.terrain)) return links;
  const outside: number[] = [];
  AXIAL.forEach(([dq, dr], d) => {
    const r = hex.r + dr;
    const q = hex.q + dq;
    const col = q + (r - (r & 1)) / 2;
    if (r < 0 || r >= map.rows || col < 0 || col >= map.cols) {
      outside.push(d);
      return;
    }
    if (isRiver(map.hexes[r * map.cols + col]?.terrain)) links[d] = true;
  });
  const count = links.filter(Boolean).length;
  if (count < 2 && outside.length > 0) {
    const from = links.indexOf(true);
    // The way out most nearly opposite the way in.
    const opposite = from < 0 ? (outside[0] as number) : (from + 3) % 6;
    const best = [...outside].sort((a, b) => turnBetween(a, opposite) - turnBetween(b, opposite))[0] as number;
    links[best] = true;
  }
  return links;
}

function turnBetween(a: number, b: number): number {
  const d = Math.abs(a - b) % 6;
  return Math.min(d, 6 - d);
}
