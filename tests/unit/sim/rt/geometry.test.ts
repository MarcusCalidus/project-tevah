import { describe, expect, it } from 'vitest';
import { MAP_COLS, MAP_ROWS } from '../../../../src/sim/data/map.ts';
import { HEX_MM, HEX_RADIUS_MM, ROW_MM } from '../../../../src/sim/data/rt.ts';
import { HEX_COUNT, hexIndex, neighbours } from '../../../../src/sim/hex.ts';
import { centreOf, distanceMm, hexAt } from '../../../../src/sim/rt/geometry.ts';

const ALL = Array.from({ length: HEX_COUNT }, (_, i) => i);

describe('rules section 2: the ground in whole millimetres', () => {
  it('rounds the row distance and the radius of a 20 m hex to whole millimetres', () => {
    expect(HEX_MM).toBe(20000);
    expect(ROW_MM).toBe(Math.round((HEX_MM * Math.sqrt(3)) / 2));
    expect(HEX_RADIUS_MM).toBe(Math.round(HEX_MM / Math.sqrt(3)));
  });

  it('puts every hex centre on whole millimetres, inside the map, in the odd-r layout', () => {
    expect(ALL).toHaveLength(384);
    for (const h of ALL) {
      const c = centreOf(h);
      expect(Number.isInteger(c.x) && Number.isInteger(c.y), `${h}`).toBe(true);
      expect(c.x).toBeGreaterThan(0);
      expect(c.y).toBeGreaterThan(0);
    }
    expect(centreOf(hexIndex(0, 0))).toEqual({ x: 10000, y: 11547 });
    expect(centreOf(hexIndex(0, 1))).toEqual({ x: 20000, y: 11547 + 17321 });
    expect(centreOf(hexIndex(MAP_COLS - 1, 0)).x).toBe(HEX_MM * (MAP_COLS - 1) + HEX_MM / 2);
  });

  it('finds every hex at its own centre', () => {
    for (const h of ALL) expect(hexAt(centreOf(h)), `${h}`).toBe(h);
  });

  it('finds a hex near its centre, and the nearer of two neighbours between them', () => {
    for (const h of ALL) {
      const c = centreOf(h);
      expect(hexAt({ x: c.x + 9000, y: c.y }), `${h} east`).toBe(h);
      expect(hexAt({ x: c.x - 4000, y: c.y + 6000 }), `${h} south-west`).toBe(h);
      for (const n of neighbours(h)) {
        const d = centreOf(n);
        // A point a third of the way from h to n lies in h, two thirds of the way in n.
        expect(hexAt({ x: Math.round(c.x + (d.x - c.x) / 3), y: Math.round(c.y + (d.y - c.y) / 3) })).toBe(h);
        expect(hexAt({ x: Math.round(c.x + ((d.x - c.x) * 2) / 3), y: Math.round(c.y + ((d.y - c.y) * 2) / 3) })).toBe(n);
      }
    }
  });

  it('gives a tie between two hexes to the lower index', () => {
    const a = hexIndex(5, 4);
    const b = hexIndex(6, 4);
    const midway = { x: centreOf(a).x + HEX_MM / 2, y: centreOf(a).y };
    expect(distanceMm(midway, centreOf(a))).toBe(distanceMm(midway, centreOf(b)));
    expect(hexAt(midway)).toBe(a);
  });

  it('puts neighbours 20 m apart, within a millimetre', () => {
    for (const h of ALL) {
      for (const n of neighbours(h)) {
        const d = distanceMm(centreOf(h), centreOf(n));
        expect(Math.abs(d - HEX_MM), `${h}-${n}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('measures distances in whole millimetres', () => {
    expect(distanceMm({ x: 0, y: 0 }, { x: 3000, y: 4000 })).toBe(5000);
    expect(distanceMm({ x: 0, y: 0 }, { x: 1, y: 1 })).toBe(1);
    expect(distanceMm({ x: 10, y: 10 }, { x: 10, y: 10 })).toBe(0);
  });

  it('gives −1 for a point off the map', () => {
    const last = centreOf(HEX_COUNT - 1);
    for (const p of [
      { x: -1, y: -1 },
      { x: -5000, y: 20000 },
      { x: 2000, y: 1000 },
      { x: 1000000, y: 50000 },
      { x: 50000, y: -30000 },
      { x: 50000, y: ROW_MM * MAP_ROWS + 30000 },
      { x: last.x + HEX_MM, y: last.y },
    ]) {
      expect(hexAt(p), JSON.stringify(p)).toBe(-1);
    }
    // The north-west corner of the box lies in no hex (pointy tops leave a gap there), and the first hex's top corner is on the map.
    expect(hexAt({ x: 0, y: 0 })).toBe(-1);
    expect(hexAt({ x: 10000, y: 1 })).toBe(0);
  });
});
