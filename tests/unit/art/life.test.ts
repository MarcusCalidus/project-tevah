import { describe, expect, it } from 'vitest';
import { features } from '../../../src/art/features.ts';
import { FIELD_EDGE, groundModel, hexDistance, MAT, newSample, plotDistance, sampleGround } from '../../../src/art/ground.ts';
import { worldCentre } from '../../../src/art/hex.ts';
import { fieldEdgeLayout, reapedFrom, scatterAt, settlementLayout, sheafLayout, siteLayout } from '../../../src/art/placement.ts';
import { getMap } from '../../../src/sim/index.ts';

const map = getMap();
const model = groundModel(map);

describe('life on open ground (scatterAt)', () => {
  const all = map.hexes.flatMap((h) => scatterAt(map, h.index).map((p) => ({ ...p, hex: h.index })));

  it('is the same every time', () => {
    for (const h of map.hexes.slice(0, 60)) expect(scatterAt(map, h.index)).toEqual(scatterAt(map, h.index));
    expect(all.length).toBeGreaterThan(100);
  });

  it('stands on open meadow or hill only: never on a plot, a path, a yard, the building ground, the river or a seep, nor at a hex middle', () => {
    const s = newSample();
    for (const p of all) {
      sampleGround(model, p.x, p.y, 64, s);
      expect([MAT.meadow, MAT.hill]).toContain(s.mat);
      expect(s.wear).toBeLessThanOrEqual(0.02);
      const hex = map.hexes[p.hex] as { col: number; row: number; terrain: string };
      expect(['forest', 'water', 'ford', 'home', 'ark', 'settlement']).not.toContain(hex.terrain);
      const c = worldCentre(hex.col, hex.row);
      expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeGreaterThanOrEqual(0.11);
      if (hex.terrain === 'field') expect(plotDistance(p.x - c.x, p.y - c.y, features(map).plots[p.hex])).toBeGreaterThanOrEqual(FIELD_EDGE + 0.1);
    }
  });

  it('is denser on hills than on plain meadow', () => {
    const per = (terrain: string): number => {
      const hexes = map.hexes.filter((h) => h.terrain === terrain);
      return all.filter((p) => map.hexes[p.hex]?.terrain === terrain).length / Math.max(1, hexes.length);
    };
    expect(per('hill')).toBeGreaterThan(per('plain'));
  });
});

describe('fields', () => {
  it('lays banks and hedges along each plot, none where a path comes in', () => {
    const s = newSample();
    for (const f of map.fields) {
      const pieces = fieldEdgeLayout(map, f);
      expect(pieces.length).toBeGreaterThan(4);
      const hex = map.hexes[f] as { col: number; row: number };
      const c = worldCentre(hex.col, hex.row);
      for (const e of pieces) {
        sampleGround(model, e.x, e.y, 64, s);
        expect(s.wear).toBeLessThanOrEqual(0.05);
        // On the plot's rim, inside the hex.
        expect(Math.abs(plotDistance(e.x - c.x, e.y - c.y, features(map).plots[f]) - FIELD_EDGE - 0.028)).toBeLessThan(0.01);
        expect(hexDistance(e.x - c.x, e.y - c.y)).toBeLessThan(0.5);
      }
    }
  });

  it('lays the sheaves of a ripe field on its reaped part, on the plot', () => {
    for (const f of map.fields) {
      const plot = features(map).plots[f];
      if (!plot) continue;
      const hex = map.hexes[f] as { col: number; row: number };
      const c = worldCentre(hex.col, hex.row);
      const reap = reapedFrom(map, f);
      for (const t of sheafLayout(map, f)) {
        const lx = t.x - c.x;
        const ly = t.y - c.y;
        const u = Math.cos(plot.angle) * lx + Math.sin(plot.angle) * ly;
        expect(reap >= 0 ? u > reap : u < reap).toBe(true);
        expect(plotDistance(lx, ly, plot)).toBeLessThan(FIELD_EDGE);
      }
    }
  });
});

describe('settlements and the building ground', () => {
  it('places a smithy only where the map names a smith, tents and a pen only where it names tents, and keeps the middle open', () => {
    for (const s of map.settlements) {
      const l = settlementLayout(map, s);
      expect(l.smithy !== null).toBe(map.smiths.includes(s));
      expect(l.wares !== null).toBe(map.smiths.includes(s));
      expect(l.tents.length > 0).toBe(map.tents.includes(s));
      expect(l.pen !== null).toBe(map.tents.includes(s));
      expect(l.clusters.length).toBeGreaterThan(0);
      const hex = map.hexes[s] as { col: number; row: number };
      const c = worldCentre(hex.col, hex.row);
      for (const t of [...l.dwellings, ...l.tents, ...(l.smithy ? [l.smithy] : []), ...(l.pen ? [l.pen] : [])]) expect(Math.hypot(t.x - c.x, t.y - c.y)).toBeGreaterThan(0.2);
      expect(settlementLayout(map, s)).toEqual(l);
    }
  });

  it('sets out tools, planks and the tar pot on the building ground, the tools never turned far', () => {
    const site = siteLayout(map);
    expect(site.tools.map((t) => t.kind).sort()).toEqual(['adze', 'axe', 'mallet']);
    for (const t of site.tools) expect(Math.abs(t.rotation)).toBeLessThanOrEqual(0.15);
    for (const p of [site.planks, site.tarPot, ...site.tools]) {
      expect(Math.abs(p.x - site.ground.x)).toBeLessThan(site.ground.halfLength);
      expect(Math.abs(p.y - site.ground.y)).toBeLessThan(site.ground.halfDepth);
    }
  });
});
