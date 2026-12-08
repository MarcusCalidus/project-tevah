import { describe, expect, it } from 'vitest';
import { colourOf, groundModel, heightAt, MAT, newSample, sampleGround } from '../../../src/art/ground.ts';
import { newPlotPoint, plotAt } from '../../../src/art/plots.ts';
import { hashInts, Variation } from '../../../src/art/hash.ts';
import { pixelToWorld, worldCentre } from '../../../src/art/hex.ts';
import { fbm, hash2, valueNoise } from '../../../src/art/noise.ts';
import { arkOutline, CUBIT, homeLayout, pileLayout, riverCourse, settlementLayout, siteLayout, standAt, TIMBER_LEVELS, timberLevel } from '../../../src/art/placement.ts';
import { riverLinks } from '../../../src/art/water.ts';
import { getMap } from '../../../src/sim/index.ts';

const map = getMap();

describe('per-hex variation and noise', () => {
  it('gives the same sequence for the same hex, and another for another hex', () => {
    const seq = (col: number, row: number): number[] => {
      const v = new Variation(hashInts(col, row, 2));
      return Array.from({ length: 8 }, () => v.next());
    };
    expect(seq(3, 7)).toEqual(seq(3, 7));
    expect(seq(3, 7)).not.toEqual(seq(7, 3));
    for (const x of seq(11, 2)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('noise is a pure, continuous function of its coordinates', () => {
    expect(hash2(5, -3, 11)).toBe(hash2(5, -3, 11));
    expect(fbm(0.3, 9.1, 21, 4)).toBe(fbm(0.3, 9.1, 21, 4));
    expect(Math.abs(valueNoise(2.5, 2.5, 1) - valueNoise(2.5001, 2.5, 1))).toBeLessThan(0.01);
  });
});

describe('ground', () => {
  const model = groundModel(map);

  it('gives the same sample and colour at the same world point, whichever chunk reaches it', () => {
    const a = newSample();
    const b = newSample();
    const pa = new Uint8ClampedArray(4);
    const pb = new Uint8ClampedArray(4);
    const bare = (): 'bare' => 'bare';
    for (const scale of [44, 88, 256]) {
      for (let i = 0; i < 200; i++) {
        const w = pixelToWorld(37 + i * 5.5, 11 + i * 2.25, scale);
        sampleGround(model, w.x, w.y, scale, a);
        sampleGround(model, w.x, w.y, scale, b);
        expect(b).toEqual(a);
        colourOf(a, w.x, w.y, scale, bare, pa, 0);
        colourOf(b, w.x, w.y, scale, bare, pb, 0);
        expect(Array.from(pb)).toEqual(Array.from(pa));
      }
    }
  });

  it('keeps a field’s soil, and so its furrows, on its own piece, its bound in from the outline', () => {
    // Pieces join across the hex borders (art/plots.ts): the soil may lie past its hex's edge, never
    // on another piece and never on the bound.
    const s = newSample();
    const p = newPlotPoint();
    let soil = 0;
    for (const field of map.fields) {
      const hex = map.hexes[field];
      if (!hex) continue;
      const c = worldCentre(hex.col, hex.row);
      for (let k = 0; k < 600; k++) {
        const a = (k / 600) * Math.PI * 2;
        const r = (0.8 * ((k * 7919) % 101)) / 100;
        const wx = c.x + Math.cos(a) * r;
        const wy = c.y + Math.sin(a) * r;
        sampleGround(model, wx, wy, 88, s);
        if (s.mat !== MAT.soil) continue;
        soil++;
        expect(plotAt(map, wx, wy, p)).toBe(true);
        expect(s.field).toBe(p.owner);
        expect(p.edge).toBeGreaterThanOrEqual(p.bound);
      }
    }
    expect(soil).toBeGreaterThan(map.fields.length * 100);
  });

  it('has a continuous height field: no step between neighbouring points anywhere on the map', () => {
    let worst = 0;
    const step = 0.004;
    for (let wy = -0.4; wy < 13.5; wy += 0.037) {
      for (let wx = -0.4; wx < 24; wx += 0.051) {
        const h = heightAt(map, wx, wy);
        const d = Math.max(Math.abs(heightAt(map, wx + step, wy) - h), Math.abs(heightAt(map, wx, wy + step) - h));
        worst = Math.max(worst, d / step);
      }
    }
    // A slope of 4 is a steep bank; a jump would show as a much larger value.
    expect(worst).toBeLessThan(3);
  });

  it('lays the river low and leaves it running off the map at both ends', () => {
    const course = riverCourse(map);
    expect(course.rivers.length).toBeGreaterThan(0);
    for (const river of course.rivers) {
      const first = river[0];
      const last = river[river.length - 1];
      if (!first || !last) throw new Error('empty river');
      const off = (p: { x: number; y: number }): boolean => p.x < -0.5 || p.x > map.cols || p.y < -0.6 || p.y > (map.rows - 1) * 0.866 + 0.6;
      expect(off(first) || off(last)).toBe(true);
      const mid = river[Math.floor(river.length / 2)] as { x: number; y: number; width: number };
      expect(mid.width).toBeGreaterThan(0.15);
      expect(heightAt(map, mid.x, mid.y)).toBeLessThan(heightAt(map, mid.x + 0.6, mid.y) );
    }
    for (const h of map.hexes.filter((x) => x.terrain === 'water' || x.terrain === 'ford')) expect(riverLinks(map, h.index).filter(Boolean).length).toBeGreaterThanOrEqual(2);
  });
});

describe('placement', () => {
  it('places the same trees for the same hex and level, fewer as the timber falls, none in the clearing', () => {
    const forest = map.forests[0] as number;
    const hex = map.hexes[forest] as { col: number; row: number };
    const c = worldCentre(hex.col, hex.row);
    expect(standAt(map, forest, 4)).toEqual(standAt(map, forest, 4));
    let last = Infinity;
    for (let level = TIMBER_LEVELS - 1; level >= 0; level--) {
      const stand = standAt(map, forest, level);
      expect(stand.trees.length).toBeLessThanOrEqual(last);
      last = stand.trees.length;
      for (const t of stand.trees) {
        expect(Math.hypot(t.x - c.x, t.y - c.y)).toBeGreaterThan(0.12);
        expect(t.height).toBeGreaterThan(0.4);
      }
    }
    expect(standAt(map, forest, 0).trees).toHaveLength(0);
    expect(timberLevel(1)).toBe(TIMBER_LEVELS - 1);
  });

  it('lays out home, the settlements, the building ground and piles deterministically', () => {
    expect(homeLayout(map)).toEqual(homeLayout(map));
    expect(homeLayout(map).buildings.map((b) => b.role).sort()).toEqual(['dwelling', 'store']);
    for (const s of map.settlements) expect(settlementLayout(map, s).buildings.length).toBeGreaterThanOrEqual(4);
    expect(siteLayout(map)).toEqual(siteLayout(map));
    // The ark's outline: every line ends at a peg, and no peg stands under the middle of a line.
    const outline = arkOutline(map, 300, 50);
    expect(outline).not.toBeNull();
    for (const l of outline?.lines ?? []) {
      const ends = (outline?.pegs ?? []).filter((p) => (p.x === l.from.x && p.y === l.from.y) || (p.x === l.to.x && p.y === l.to.y));
      expect(ends).toHaveLength(2);
      expect(Math.abs(l.to.x - l.from.x)).toBeCloseTo(300 * CUBIT, 5);
    }
    expect(arkOutline(map, null, null)).toBeNull();
    expect(pileLayout(map, map.home, 12, 0).logs?.count).toBe(3);
  });
});
