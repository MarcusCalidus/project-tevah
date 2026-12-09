import { MAP_COLS, MAP_ROWS } from '../data/map.ts';
import { HEX_MM, HEX_RADIUS_MM, ROW_MM } from '../data/rt.ts';
import { colOf, hexIndex, rowOf } from '../hex.ts';

/*
 * Rules section 2: the ground under the map in whole millimetres. Only addition, subtraction,
 * multiplication, division and the square root are used (rules section 16), so every result is the
 * same on every machine.
 */

/** A point on the ground in whole millimetres: `x` east and `y` south of the map's north-west corner. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Half a hex's width: odd rows are shifted by it, and the west edge of an even row's first hex lies this far west of its centre. */
const HALF_HEX_MM = HEX_MM / 2;

/** The centre of the hex at a column and row, which may lie off the map (for `hexAt`). */
function centreAt(col: number, row: number): Point {
  return { x: HEX_MM * col + HALF_HEX_MM * (row & 1) + HALF_HEX_MM, y: ROW_MM * row + HEX_RADIUS_MM };
}

/**
 * The centre of a hex, in the "odd-r" layout of `hex.ts` (pointy-top, odd rows shifted half a hex
 * to the right): `x = HEX_MM × col + HEX_MM ÷ 2 × (row & 1) + HEX_MM ÷ 2` and
 * `y = ROW_MM × row + HEX_RADIUS_MM`. The two constant offsets (10,000 and 11,547 mm) put the point
 * (0, 0) at the north-west corner of the map's bounding box: the west edge of the even rows and the
 * top corner of the first row. Every centre is a whole number of millimetres.
 */
export function centreOf(hex: number): Point {
  return centreAt(colOf(hex), rowOf(hex));
}

/**
 * The hex whose centre is nearest to a point, by whole squared distances: the hex the point lies
 * in. A tie between two hexes of the map goes to the lower index; a tie between a hex of the map and
 * a position off it goes to the hex of the map (a point on the map's border is on the map). −1 when
 * the point lies off the map.
 */
export function hexAt(point: Point): number {
  const row0 = Math.floor((point.y - HEX_RADIUS_MM) / ROW_MM);
  let best = -1;
  let bestOnMap = false;
  let bestD2 = Infinity;
  for (let row = row0 - 1; row <= row0 + 2; row++) {
    const col0 = Math.floor((point.x - HALF_HEX_MM * (row & 1) - HALF_HEX_MM) / HEX_MM);
    for (let col = col0 - 1; col <= col0 + 2; col++) {
      const c = centreAt(col, row);
      const dx = point.x - c.x;
      const dy = point.y - c.y;
      const d2 = dx * dx + dy * dy;
      const onMap = row >= 0 && row < MAP_ROWS && col >= 0 && col < MAP_COLS;
      const index = onMap ? hexIndex(col, row) : -1;
      const better = d2 < bestD2 || (d2 === bestD2 && ((onMap && !bestOnMap) || (onMap && bestOnMap && index < best)));
      if (better) {
        best = index;
        bestOnMap = onMap;
        bestD2 = d2;
      }
    }
  }
  return bestOnMap ? best : -1;
}

/** The distance between two points, in whole millimetres. */
export function distanceMm(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.round(Math.sqrt(dx * dx + dy * dy));
}
