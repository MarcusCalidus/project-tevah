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
import { getMap, rt } from '../sim/index.ts';
import type { GameMap, RtPoint } from '../sim/index.ts';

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

// ----- The simulation's measure: whole millimetres -----
//
// The engine in real time (src/sim/rt/geometry.ts) places a point in whole millimetres, `x` east and
// `y` south of the map's north-west corner, with a hex 20 m across. The scene's unit is one hex
// width. The frame between the two is read from the simulation's own hex centres (`rt.centreOf`), so
// no measure is written twice: the scene x is the millimetres from hex 0's centre over the width of
// a hex, the scene z the millimetres over the distance between two rows, times the rows' distance
// in the scene. Every hex centre goes over exactly; between them the two measures differ by less
// than a millimetre in a metre (the simulation rounds a row's distance to a whole millimetre).

/** A point on the ground in the simulation's whole millimetres (src/sim/rt/geometry.ts `Point`). */
export type MmPoint = RtPoint;

let mmFrame: { readonly x0: number; readonly y0: number; readonly hex: number; readonly row: number } | null = null;

function frameMm(): { readonly x0: number; readonly y0: number; readonly hex: number; readonly row: number } {
  if (!mmFrame) {
    const a = rt.centreOf(0);
    const b = rt.centreOf(1);
    // The first hex of the second row lies straight south of the first hex's centre plus half a hex.
    const c = rt.centreOf(getMap().cols);
    mmFrame = { x0: a.x, y0: a.y, hex: b.x - a.x, row: c.y - a.y };
  }
  return mmFrame;
}

/** The distance between two rows of hexes in the scene (world units). */
const ROW_UNITS = 1.5 * HEX_RADIUS;

/** Scene x and z of a point in the simulation's millimetres. */
export function sceneOfMm(p: MmPoint): { x: number; z: number } {
  const f = frameMm();
  return { x: (p.x - f.x0) / f.hex, z: ((p.y - f.y0) / f.row) * ROW_UNITS };
}

/** The point in whole millimetres of a scene point (x, z): the inverse of sceneOfMm, rounded to the millimetre. */
export function mmOfScene(x: number, z: number): MmPoint {
  const f = frameMm();
  return { x: Math.round(f.x0 + x * f.hex), y: Math.round(f.y0 + (z / ROW_UNITS) * f.row) };
}

/** A length in millimetres (a zone's reach) in scene units: over the width of a hex. */
export function unitsOfMm(mm: number): number {
  return mm / frameMm().hex;
}
