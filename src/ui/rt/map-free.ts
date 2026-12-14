/**
 * Whether the map lies free beside an open list of places, so that a place can be chosen on it (step 29b): measured on the screen as
 * it is, with the list open, on a grid of points where the map itself takes a tap (no part of the interface over it). The list offers
 * "Choose on the map" where the largest free square is at least 240 CSS pixels a side; elsewhere the list is the only way. Only the
 * square counts (the lead's decision, round 4): the player needs a place to tap, and the camera can be dragged to bring any land under
 * it; how much of the stage is covered elsewhere says nothing about that. The share free is still worked out, for tests and reports.
 * Measured in every layout in English and German, no layout comes within 48 px of the line (step 29b, round 4). The measuring itself is
 * the screen's (it needs the DOM); what it means is worked out here, without one.
 */

/** The side of the free square the map must keep beside the open list, CSS pixels. */
export const MAP_FREE_SIDE_PX = 240;
/** How far apart the points are that the screen tries, CSS pixels. */
export const MAP_FREE_GRID_PX = 16;
/** How long after the last change of the window's size the screen measures again, milliseconds (one measure for a drag of its edge). */
export const MAP_FREE_SETTLE_MS = 150;

/** How much of the map is free: the share of the points tried, and the side of the largest free square (CSS pixels). */
export interface MapFree {
  readonly share: number;
  readonly side: number;
}

/**
 * The share free and the largest free square, from a grid of points row by row (`free[row * cols + col]`: the map takes a tap there),
 * `cell` CSS pixels apart. An empty grid has nothing free.
 */
export function mapFreeOf(free: readonly boolean[], cols: number, rows: number, cell: number): MapFree {
  if (cols <= 0 || rows <= 0) return { share: 0, side: 0 };
  let count = 0;
  let best = 0;
  // The side of the largest free square that ends at each point of the row above, and of this row.
  let above = new Array<number>(cols).fill(0);
  for (let r = 0; r < rows; r++) {
    const row = new Array<number>(cols).fill(0);
    for (let c = 0; c < cols; c++) {
      if (!free[r * cols + c]) continue;
      count++;
      row[c] = 1 + Math.min(above[c] ?? 0, c > 0 ? (row[c - 1] ?? 0) : 0, c > 0 ? (above[c - 1] ?? 0) : 0);
      best = Math.max(best, row[c] ?? 0);
    }
    above = row;
  }
  return { share: count / (cols * rows), side: best * cell };
}

/** Whether a list may offer choosing on the map, by what is free beside it. */
export const mapFreeEnough = (free: MapFree): boolean => free.side >= MAP_FREE_SIDE_PX;
