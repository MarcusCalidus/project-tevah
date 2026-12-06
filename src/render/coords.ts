/**
 * Hexes, world and scene coordinates. Pure functions, no three.js objects, no DOM.
 *
 * World units come from the art (src/art/hex.ts): one unit is one hex width, x runs east and y
 * runs south on the ground. The scene uses three.js axes: scene x = world x, scene z = world y
 * (south), scene y = height (up). Heights are the art's `heightAt`, in the same unit.
 *
 * A hex is named by its index `row × cols + col`, as in the simulation.
 */

import { HEX_RADIUS, hexAtWorld, worldCentre } from '../art/hex.ts';
import type { GameMap } from '../sim/index.ts';

export interface Rect {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
}

export interface HexCell {
  readonly col: number;
  readonly row: number;
}

export function indexOf(map: Pick<GameMap, 'cols' | 'rows'>, col: number, row: number): number {
  return row * map.cols + col;
}

export function cellOf(map: Pick<GameMap, 'cols'>, index: number): HexCell {
  return { col: index % map.cols, row: Math.floor(index / map.cols) };
}

export function inMap(map: Pick<GameMap, 'cols' | 'rows'>, col: number, row: number): boolean {
  return col >= 0 && row >= 0 && col < map.cols && row < map.rows;
}

/** Scene (x, z) of the centre of hex `index`. */
export function hexCentre(map: Pick<GameMap, 'cols'>, index: number): { x: number; z: number } {
  const { col, row } = cellOf(map, index);
  const c = worldCentre(col, row);
  return { x: c.x, z: c.y };
}

/** The rectangle the map's hexes cover, corner to corner, in scene x and z. */
export function mapRect(map: Pick<GameMap, 'cols' | 'rows'>): Rect {
  return { x0: -0.5, z0: -HEX_RADIUS, x1: map.cols, z1: (map.rows - 1) * 1.5 * HEX_RADIUS + HEX_RADIUS };
}

/** The hex index under a ground point, or -1 when the point lies off the map. */
export function hexAtPoint(map: Pick<GameMap, 'cols' | 'rows'>, x: number, z: number): number {
  const { col, row } = hexAtWorld(x, z);
  return inMap(map, col, row) ? indexOf(map, col, row) : -1;
}

/**
 * The hex nearest to a ground point: the hex under it, or, for a point just off the map, the map
 * hex whose centre is nearest, if that lies within `reach` world units. Otherwise -1.
 */
export function nearestHex(map: Pick<GameMap, 'cols' | 'rows'>, x: number, z: number, reach = 0.75): number {
  const under = hexAtPoint(map, x, z);
  if (under >= 0) return under;
  let best = -1;
  let bestD = reach;
  const { col, row } = hexAtWorld(x, z);
  for (let r = row - 2; r <= row + 2; r++) {
    for (let c = col - 2; c <= col + 2; c++) {
      if (!inMap(map, c, r)) continue;
      const p = worldCentre(c, r);
      const d = Math.hypot(p.x - x, p.y - z);
      if (d < bestD) {
        bestD = d;
        best = indexOf(map, c, r);
      }
    }
  }
  return best;
}

/** The six corners of hex `index` in scene x and z, clockwise from the top (north), `scale` 1 on the edge. */
export function hexCorners(map: Pick<GameMap, 'cols'>, index: number, scale = 1): { x: number; z: number }[] {
  const c = hexCentre(map, index);
  return [-90, -30, 30, 90, 150, 210].map((deg) => {
    const a = (deg * Math.PI) / 180;
    return { x: c.x + HEX_RADIUS * scale * Math.cos(a), z: c.z + HEX_RADIUS * scale * Math.sin(a) };
  });
}

/** Axial neighbour offsets in the simulation's order: E, NE, NW, W, SW, SE. */
const AXIAL: readonly (readonly [number, number])[] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

/** The neighbour of hex `index` in direction `d` (E, NE, NW, W, SW, SE), or -1 off the map. */
export function neighbourOf(map: Pick<GameMap, 'cols' | 'rows'>, index: number, d: number): number {
  const { col, row } = cellOf(map, index);
  const q = col - (row - (row & 1)) / 2;
  const [dq, dr] = AXIAL[((d % 6) + 6) % 6] as readonly [number, number];
  const r = row + dr;
  const c = q + dq + (r - (r & 1)) / 2;
  return inMap(map, c, r) ? indexOf(map, c, r) : -1;
}
