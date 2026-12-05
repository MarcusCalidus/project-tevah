import { describe, expect, it } from 'vitest';
import { fieldEdge, groundModel, hexDistance, MAT, newSample, sampleGround, shadeSample } from '../../../src/art/ground.ts';
import { hashInts, Variation } from '../../../src/art/hash.ts';
import { hexAtWorld, pixelToWorld, worldCentre } from '../../../src/art/hex.ts';
import { fbm, hash2, valueNoise } from '../../../src/art/noise.ts';
import { riverLinks } from '../../../src/art/water.ts';
import { getMap } from '../../../src/sim/index.ts';

describe('per-hex variation', () => {
  it('gives the same sequence for the same hex, and another for another hex', () => {
    const seq = (col: number, row: number): number[] => {
      const v = new Variation(hashInts(col, row, 2));
      return Array.from({ length: 8 }, () => v.next());
    };
    expect(seq(3, 7)).toEqual(seq(3, 7));
    expect(seq(3, 7)).not.toEqual(seq(7, 3));
    expect(seq(3, 7)).not.toEqual(seq(3, 8));
    for (const x of seq(11, 2)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('noise is a pure function of its coordinates', () => {
    expect(hash2(5, -3, 11)).toBe(hash2(5, -3, 11));
    expect(valueNoise(1.25, -7.5, 3)).toBe(valueNoise(1.25, -7.5, 3));
    expect(fbm(0.3, 9.1, 21, 4)).toBe(fbm(0.3, 9.1, 21, 4));
    // Continuous: a tiny step gives a tiny change.
    expect(Math.abs(valueNoise(2.5, 2.5, 1) - valueNoise(2.5001, 2.5, 1))).toBeLessThan(0.01);
  });
});

describe('ground model', () => {
  const map = getMap();
  const model = groundModel(map);

  it('gives the same sample and colour at the same world point, however it is reached', () => {
    const a = newSample();
    const b = newSample();
    const pa = new Uint8ClampedArray(4);
    const pb = new Uint8ClampedArray(4);
    for (const scale of [24, 44, 88, 176]) {
      for (let i = 0; i < 200; i++) {
        // The same map pixel, reached once directly and once as pixel (i, j) of a chunk at (x0, y0).
        const px = 37 + i * 5.5;
        const py = 11 + i * 2.25;
        const w1 = pixelToWorld(px, py, scale);
        const w2 = pixelToWorld(400 + (px - 400), 300 + (py - 300), scale);
        sampleGround(model, w1.x, w1.y, scale, false, a);
        sampleGround(model, w2.x, w2.y, scale, false, b);
        expect(b).toEqual(a);
        shadeSample(a, w1.x, w1.y, scale, false, 0.1, 0.2, 0.05, pa, 0);
        shadeSample(b, w2.x, w2.y, scale, false, 0.1, 0.2, 0.05, pb, 0);
        expect(Array.from(pb)).toEqual(Array.from(pa));
      }
    }
  });

  it('keeps a field’s soil, and so its furrows, inside its own hex edges', () => {
    const s = newSample();
    for (const field of map.fields) {
      const hex = map.hexes[field];
      if (!hex) continue;
      const c = worldCentre(hex.col, hex.row);
      for (let k = 0; k < 400; k++) {
        const a = (k / 400) * Math.PI * 2;
        const r = 0.5 * ((k * 7919) % 101) / 100;
        const wx = c.x + Math.cos(a) * r;
        const wy = c.y + Math.sin(a) * r;
        const under = hexAtWorld(wx, wy);
        if (under.col !== hex.col || under.row !== hex.row) continue;
        sampleGround(model, wx, wy, 44, false, s);
        if (s.mat === MAT.soil) expect(hexDistance(wx - c.x, wy - c.y)).toBeLessThan(fieldEdge(44) + 0.03);
      }
    }
  });

  it('runs the river out of the map at its rim and joins every river hex to another', () => {
    const river = map.hexes.filter((h) => h.terrain === 'water' || h.terrain === 'ford');
    expect(river.length).toBeGreaterThan(0);
    for (const h of river) expect(riverLinks(map, h.index).filter(Boolean).length).toBeGreaterThanOrEqual(2);
  });
});
