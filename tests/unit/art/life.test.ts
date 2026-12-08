import { describe, expect, it } from 'vitest';
import { features } from '../../../src/art/features.ts';
import { buildingGround, groundModel, hexDistance, MAT, newSample, onBuildingGround, riverHalfWidth, sampleGround } from '../../../src/art/ground.ts';
import { BOUND_OUTER, BOUND_SHARED, onSoil, pieceSigned, plotClearance } from '../../../src/art/plots.ts';
import { worldCentre } from '../../../src/art/hex.ts';
import type { EdgePiece } from '../../../src/art/placement.ts';
import { coverAt, fieldEdgeLayout, reapedFrom, scatterAt, settlementLayout, sheafLayout, siteLayout, standAt, STAND_STEP, TIMBER_LEVELS } from '../../../src/art/placement.ts';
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
      // Clear of field land, whichever hex it lies in: a piece may reach a little into plain beside it.
      expect(plotClearance(map, p.x, p.y)).toBeGreaterThanOrEqual(0.06);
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

describe("the ground's dressing (coverAt)", () => {
  const all = map.hexes.flatMap((h) => coverAt(map, h.index).map((p) => ({ ...p, hex: h.index })));
  const of = (kind: string) => all.filter((p) => p.kind === kind);

  it('is the same every time, and every kind is placed', () => {
    for (const h of map.hexes.slice(0, 80)) expect(coverAt(map, h.index)).toEqual(coverAt(map, h.index));
    for (const kind of ['grass', 'scrub', 'fern', 'forestRock', 'oldStump', 'reeds', 'pebbles']) expect(of(kind).length).toBeGreaterThan(10);
  });

  it('lies in its own hex, never at its middle, on a path, a yard, the building ground, a field, or in the water', () => {
    const s = newSample();
    const site = buildingGround(map);
    for (const p of all) {
      const hex = map.hexes[p.hex] as { col: number; row: number; terrain: string };
      const c = worldCentre(hex.col, hex.row);
      expect(hexDistance(p.x - c.x, p.y - c.y)).toBeLessThanOrEqual(0.5 + 1e-9);
      expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeGreaterThanOrEqual(0.1);
      sampleGround(model, p.x, p.y, 64, s);
      expect(s.wear).toBeLessThanOrEqual(0.02);
      expect([MAT.bed, MAT.soil, MAT.bank, MAT.clay, MAT.site, MAT.tar, MAT.stain, MAT.cut]).not.toContain(s.mat);
      if (site) expect(onBuildingGround(site, p.x, p.y)).toBe(false);
      // Clear of field land, whichever hex it lies in: a piece may reach a little into plain beside it.
      expect(plotClearance(map, p.x, p.y)).toBeGreaterThanOrEqual(0.06);
      expect(['home', 'ark', 'settlement', 'ford']).not.toContain(hex.terrain);
    }
  });

  it('puts grass and scrub on open meadow and hill, the forest floor on forest hexes clear of every tree, reeds and pebbles by the water', () => {
    const s = newSample();
    for (const p of [...of('grass'), ...of('scrub')]) {
      sampleGround(model, p.x, p.y, 64, s);
      expect([MAT.meadow, MAT.hill]).toContain(s.mat);
      expect(['forest', 'water', 'ford']).not.toContain(map.hexes[p.hex]?.terrain);
    }
    for (const p of [...of('fern'), ...of('forestRock'), ...of('oldStump')]) {
      expect(map.hexes[p.hex]?.terrain).toBe('forest');
      // Clear of the trees of a full stand, at their trunks' foot.
      for (const t of standAt(map, p.hex, TIMBER_LEVELS - 1).trees) expect(Math.hypot(t.x - p.x, t.y - p.y)).toBeGreaterThan(STAND_STEP * 0.3);
    }
    const f = features(map);
    for (const p of [...of('reeds'), ...of('pebbles')]) {
      // Beside the river: within a little of its water's edge, outside the water.
      let best = Infinity;
      f.river.forEach((curve, ci) => {
        for (let i = 0; i < curve.xs.length; i++) best = Math.min(best, Math.hypot((curve.xs[i] as number) - p.x, (curve.ys[i] as number) - p.y) - riverHalfWidth(f, ci, curve.s[i] as number));
      });
      expect(best).toBeGreaterThan(-0.02);
      expect(best).toBeLessThan(0.09);
    }
  });

  it('turns the plant cards only a little, so they keep facing the camera', () => {
    for (const p of [...of('grass'), ...of('scrub'), ...of('reeds')]) expect(Math.abs(p.rotation)).toBeLessThanOrEqual(0.3);
  });
});

describe('fields', () => {
  it('lays low banks along each piece’s bound, as wide as the bound, never twice and none where a path comes in', () => {
    const s = newSample();
    const all: EdgePiece[] = [];
    for (const f of map.fields) {
      const pieces = fieldEdgeLayout(map, f);
      expect(pieces.length).toBeGreaterThan(2);
      for (const e of pieces) {
        sampleGround(model, e.x, e.y, 64, s);
        expect(s.wear).toBeLessThanOrEqual(0.05);
        // On the bound of its own piece: within the bound's width of the outline.
        expect(Math.abs(pieceSigned(map, f, e.x, e.y))).toBeLessThanOrEqual(BOUND_OUTER[1] + 0.012);
        expect(e.width).toBeLessThanOrEqual(2 * BOUND_SHARED[1] + 1e-9);
        // Lower than a knee: the model is 0.55 m high and drawn at 0.55 of that at most.
        expect(e.height).toBeLessThanOrEqual(1);
        all.push(e);
      }
    }
    // A shared line's bank is laid by one of its two pieces only.
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(Math.hypot((all[i] as EdgePiece).x - (all[j] as EdgePiece).x, (all[i] as EdgePiece).y - (all[j] as EdgePiece).y)).toBeGreaterThan(0.02);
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
        expect(onSoil(map, t.x, t.y, 0, f)).toBe(true);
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
