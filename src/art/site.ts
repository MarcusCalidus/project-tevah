/**
 * The building ground of the ark's footprint (decision 79): where it lies and where the ark stands
 * on it. A module of its own, so the worn paths (features.ts) can end at the ark without importing
 * the ground painter.
 */

import type { GameMap } from '../sim/index.ts';
import { worldCentre } from './hex.ts';

/**
 * The building ground (decision 79): the whole of the ark's footprint is one levelled, trodden
 * ground, not a little site per hex. It is a rectangle that lies inside every footprint hex's row,
 * at least BUILDING_FEATHER from the footprint's outline, so the land eases back to its own height
 * before it meets a hex that is not footprint and the land stays continuous.
 */
export interface BuildingGround {
  /** World rectangle: x west to east, y north to south. */
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  /** The middle of the ark's row (world y), and the east end next to home (world x). */
  readonly rowY: number;
  readonly eastX: number;
  /**
   * Where the ark stands (world x of its east end, next to home) and the strip along the ark's row
   * that is levelled for it too: the longest design (350 cubits) is longer than the rectangle, and
   * reaches as far as the ark's own row of hexes does.
   */
  readonly arkEast: number;
  readonly strip: { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number };
}

/** The longest hull of any design (cubits) and the widest (data/design.ts options), for the levelled strip. */
const LONGEST_HULL = 350;
const WIDEST_HULL = 60;
/** A cubit in world units (0.445 m; a hex is 20 m). */
const CUBIT_WORLD = 0.445 / 20;

/** How far the levelled ground eases back into the land round it (world units). */
export const BUILDING_FEATHER = 0.14;
/** How high the levelled ground lies (world units). */
export const BUILDING_LEVEL = 0.01;

const grounds = new WeakMap<GameMap, BuildingGround | null>();

/** The building ground of a map's ark footprint, or null if the map has none. */
export function buildingGround(map: GameMap): BuildingGround | null {
  const hit = grounds.get(map);
  if (hit !== undefined) return hit;
  const hexes = (map.arkFootprint ?? []).map((i) => map.hexes[i]).filter((h): h is NonNullable<typeof h> => h !== undefined);
  let out: BuildingGround | null = null;
  if (hexes.length > 0) {
    const rows = [...new Set(hexes.map((h) => h.row))].sort((a, b) => a - b);
    let x0 = -Infinity;
    let x1 = Infinity;
    for (const r of rows) {
      const xs = hexes.filter((h) => h.row === r).map((h) => worldCentre(h.col, h.row).x);
      x0 = Math.max(x0, Math.min(...xs) - 0.5);
      x1 = Math.min(x1, Math.max(...xs) + 0.5);
    }
    const top = worldCentre(0, rows[0] as number).y - HEX_SIDE_HALF;
    const bottom = worldCentre(0, rows[rows.length - 1] as number).y + HEX_SIDE_HALF;
    const ark = map.hexes[map.ark];
    const rowY = ark ? worldCentre(ark.col, ark.row).y : (top + bottom) / 2;
    // The ark's own row: its hexes' west and east sides, with the ark set in the middle of what is left.
    const own = ark ? hexes.filter((h) => h.row === ark.row).map((h) => worldCentre(h.col, h.row).x) : [];
    const rowW = own.length > 0 ? Math.min(...own) - 0.5 : x0;
    const rowE = own.length > 0 ? Math.max(...own) + 0.5 : x1;
    const longest = LONGEST_HULL * CUBIT_WORLD;
    const arkEast = Math.min(rowE, rowE - Math.max(0, rowE - rowW - longest) / 2);
    const half = (WIDEST_HULL * CUBIT_WORLD) / 2 + 0.06;
    const strip = { x0: Math.min(x0 + BUILDING_FEATHER, arkEast - longest - 0.04), x1: Math.max(x1 - BUILDING_FEATHER, arkEast + 0.04), y0: rowY - half, y1: rowY + half };
    out = { x0: x0 + BUILDING_FEATHER, x1: x1 - BUILDING_FEATHER, y0: top + BUILDING_FEATHER, y1: bottom - BUILDING_FEATHER, rowY, eastX: x1 - BUILDING_FEATHER - 0.02, arkEast, strip };
  }
  grounds.set(map, out);
  return out;
}

/** Half the height of a hex's flat side (from the middle of a row to where the hex's sides end), world units. */
const HEX_SIDE_HALF = 0.2887;
