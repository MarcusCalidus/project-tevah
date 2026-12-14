import { describe, expect, it } from 'vitest';
import { MAP_FREE_SHARE, MAP_FREE_SIDE_PX, mapFreeEnough, mapFreeOf } from '../../../src/ui/rt/map-free.ts';

/** A grid of `cols` by `rows` points, free where `free(col, row)` says so. */
function grid(cols: number, rows: number, free: (col: number, row: number) => boolean): boolean[] {
  const out: boolean[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push(free(c, r));
  return out;
}

describe('whether the map lies free beside an open list (step 29b)', () => {
  it('measures the share free and the side of the largest free square', () => {
    expect(mapFreeOf(grid(20, 10, () => true), 20, 10, 16)).toEqual({ share: 1, side: 160 });
    expect(mapFreeOf(grid(20, 10, () => false), 20, 10, 16)).toEqual({ share: 0, side: 0 });
    // A list over the left half: the right half is free, ten points high.
    expect(mapFreeOf(grid(20, 10, (c) => c >= 10), 20, 10, 16)).toEqual({ share: 0.5, side: 160 });
    // A thin strip free along the bottom: a large share, but no square to choose in.
    expect(mapFreeOf(grid(40, 10, (_c, r) => r >= 7), 40, 10, 16)).toEqual({ share: 0.3, side: 48 });
    // A gap in the middle of a free block cuts the square there.
    const holed = mapFreeOf(grid(10, 10, (c, r) => !(c === 5 && r === 5)), 10, 10, 10);
    expect(holed.side).toBe(50);
    expect(mapFreeOf([], 0, 0, 16)).toEqual({ share: 0, side: 0 });
  });

  it('offers choosing on the map only with three eighths of it free and a free square of 240 px a side', () => {
    expect(MAP_FREE_SHARE).toBe(3 / 8);
    expect(MAP_FREE_SIDE_PX).toBe(240);
    expect(mapFreeEnough({ share: 0.55, side: 496 })).toBe(true);
    expect(mapFreeEnough({ share: 3 / 8, side: 240 })).toBe(true);
    // An iPad's Slide Over with a list open: about a third free.
    expect(mapFreeEnough({ share: 0.337, side: 304 })).toBe(false);
    expect(mapFreeEnough({ share: 0.9, side: 224 })).toBe(false);
  });
});
