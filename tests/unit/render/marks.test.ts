import type { Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { hexCentre, mapRect } from '../../../src/render/coords.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { Marks } from '../../../src/render/marks.ts';
import { getMap } from '../../../src/sim/index.ts';

const map = getMap();
const r = mapRect(map);
const heights = HeightGrid.forMap(map, { x0: r.x0 - 1, z0: r.z0 - 1, x1: r.x1 + 1, z1: r.z1 + 1 }, 0.25);

/** Hex distance (0.5 on the hex's edges) of a point from a hex's middle. */
function hexDistance(dx: number, dz: number): number {
  return Math.max(Math.abs(dx), Math.abs(dx * 0.5 + dz * 0.8660254), Math.abs(-dx * 0.5 + dz * 0.8660254));
}

describe('the selection mark', () => {
  it('is a hex outline: a band just inside the hex’s edge, nothing in its middle', () => {
    const marks = new Marks(map, heights, 0);
    marks.select(map.home);
    const c = hexCentre(map, map.home);
    const draped = marks.group.children[0] as Mesh;
    const pos = draped.geometry.getAttribute('position');
    expect(pos.count).toBeGreaterThan(100);
    for (let i = 0; i < pos.count; i++) {
      const d = hexDistance(pos.getX(i) - c.x, pos.getZ(i) - c.z);
      expect(d).toBeGreaterThan(0.38);
      expect(d).toBeLessThan(0.5);
    }
    marks.dispose();
  });

  it('fades in over 0.45 s, and at once for reduced motion', () => {
    const marks = new Marks(map, heights, 0);
    marks.select(map.home);
    expect(marks.fade).toBe(0);
    expect(marks.step(0.2, false)).toBe(true);
    expect(marks.fade).toBeCloseTo(0.2 / 0.45, 5);
    marks.step(0.2, false);
    expect(marks.step(0.1, false)).toBe(false);
    expect(marks.fade).toBe(1);
    marks.select(map.ark);
    expect(marks.step(0.016, true)).toBe(false);
    expect(marks.fade).toBe(1);
    marks.dispose();
  });
});
