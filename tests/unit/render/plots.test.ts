// The fields as joined, uneven plots (art/plots.ts): one piece per field hex, lines shared by both
// neighbours, no outline along a hex border, no four plots in one point, about a hex's area each.

import { describe, expect, it } from 'vitest';
import { features, FURROW_ANGLE_APART } from '../../../src/art/features.ts';
import { groundModel, MAT, newSample, samplePlanning } from '../../../src/art/ground.ts';
import { HEX_RADIUS, hexAtWorld, worldCentre } from '../../../src/art/hex.ts';
import { boundProfile, BOUND_FAR, BOUND_OUTER, BOUND_RISE, BOUND_SHARED, boundWidth, newPlotPoint, PIECE_PAST_HEX, pieceArea, pieceBox, pieceSigned, plotAt } from '../../../src/art/plots.ts';
import { neighbourList } from '../../../src/art/features.ts';
import { Ray, Vector3 } from 'three';
import { pickHex } from '../../../src/render/pick.ts';
import { FIXTURES, fixtureState, getMap, playerView } from '../../../src/sim/index.ts';
import { fieldsFor, shownHex } from '../../../src/render/explored.ts';
import { mistCover, mistValue, MIST_DRIFT, plainAt } from '../../../src/render/fields.ts';
import type { GameMap } from '../../../src/sim/index.ts';
import { measure } from './outline-measure.ts';

const map = getMap();
const fields = map.hexes.filter((h) => h.terrain === 'field');
const HEX_AREA = Math.sqrt(3) / 2;

/** Points on a grid round every field, `step` apart, each once. */
function fieldLand(step: number): [number, number][] {
  const out = new Map<string, [number, number]>();
  for (const h of fields) {
    const c = worldCentre(h.col, h.row);
    for (let i = Math.floor((c.x - 0.9) / step); i <= Math.ceil((c.x + 0.9) / step); i++) {
      for (let j = Math.floor((c.y - 0.9) / step); j <= Math.ceil((c.y + 0.9) / step); j++) out.set(`${i},${j}`, [i * step, j * step]);
    }
  }
  return [...out.values()];
}

describe('a field is one piece of land per field hex', () => {
  it('every point of field land lies in exactly one piece, on its soil or its bound', () => {
    const p = newPlotPoint();
    let inLand = 0;
    let onBound = 0;
    for (const [x, z] of fieldLand(0.013)) {
      const inside = fields.filter((h) => pieceSigned(map, h.index, x, z) > 0);
      const held = plotAt(map, x, z, p);
      expect(inside.length, `at ${x}, ${z}`).toBeLessThanOrEqual(1);
      expect(held, `at ${x}, ${z}`).toBe(inside.length === 1);
      if (!held) continue;
      inLand++;
      expect(p.owner).toBe(inside[0]?.index);
      // Soil or bound, one or the other: the bound is the outer strip of its own piece.
      expect(p.edge).toBeGreaterThan(0);
      if (p.edge < p.bound) onBound++;
    }
    expect(inLand).toBeGreaterThan(fields.length * 4000);
    // The bounds are a strip, not the plots: between a twentieth and a fifth of the land.
    expect(onBound / inLand).toBeGreaterThan(0.05);
    expect(onBound / inLand).toBeLessThan(0.2);
  });

  it('keeps about a hex’s area in each piece (within 10%)', () => {
    for (const h of fields) {
      const a = pieceArea(map, h.index) / HEX_AREA;
      expect(a, `piece ${h.index}`).toBeGreaterThan(0.9);
      expect(a, `piece ${h.index}`).toBeLessThan(1.1);
    }
    // Counted on a grid as well (a piece need not be star-shaped round its middle for this one).
    const p = newPlotPoint();
    const area = new Map<number, number>();
    const step = 0.012;
    for (const [x, z] of fieldLand(step)) if (plotAt(map, x, z, p)) area.set(p.owner, (area.get(p.owner) ?? 0) + step * step);
    for (const h of fields) expect(Math.abs((area.get(h.index) ?? 0) / HEX_AREA - 1), `piece ${h.index}`).toBeLessThan(0.1);
  });

  it('shares one line between two neighbouring pieces: the same from both sides', () => {
    // Across each pair of neighbouring fields, on parallel stretches: where piece a ends at a line it
    // shares with b, piece b begins at the same point.
    const p = newPlotPoint();
    let checked = 0;
    for (const a of fields) {
      for (const bi of neighbourList(map, a.index)) {
        const b = map.hexes[bi];
        if (b?.terrain !== 'field' || b.index < a.index) continue;
        const ca = worldCentre(a.col, a.row);
        const cb = worldCentre(b.col, b.row);
        for (let k = -4; k <= 4; k++) {
          const ox = -(cb.y - ca.y) * k * 0.05;
          const oy = (cb.x - ca.x) * k * 0.05;
          const at = (t: number): [number, number] => [ca.x + ox + (cb.x - ca.x) * t, ca.y + oy + (cb.y - ca.y) * t];
          let lo = 0.2;
          let hi = 0.8;
          const inA = (t: number): boolean => plotAt(map, ...at(t), p) && p.owner === a.index;
          if (!inA(lo) || inA(hi)) continue;
          for (let i = 0; i < 40; i++) {
            const mid = (lo + hi) / 2;
            if (inA(mid)) lo = mid;
            else hi = mid;
          }
          plotAt(map, ...at(lo), p);
          if (!p.shared) continue;
          plotAt(map, ...at(hi), p);
          if (p.owner !== b.index) continue;
          expect(Math.abs(pieceSigned(map, a.index, ...at(lo))), `${a.index}|${b.index}`).toBeLessThan(1e-6);
          expect(Math.abs(pieceSigned(map, b.index, ...at(hi))), `${a.index}|${b.index}`).toBeLessThan(1e-6);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(60);
  });

  it('lets three pieces meet in a point, never four', () => {
    const p = newPlotPoint();
    let triples = 0;
    for (const [x, z] of fieldLand(0.02)) {
      const owners = new Set<number>();
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        if (plotAt(map, x + Math.cos(a) * 0.035, z + Math.sin(a) * 0.035, p)) owners.add(p.owner);
      }
      expect(owners.size, `at ${x}, ${z}`).toBeLessThanOrEqual(3);
      if (owners.size === 3) triples++;
    }
    expect(triples).toBeGreaterThan(0);
  });

  it('draws no outline along a hex border: no run of half a side within 0.06 of one and parallel to it', () => {
    for (const h of fields) {
      const c = worldCentre(h.col, h.row);
      const rect = { x0: c.x - 0.85, z0: c.y - 0.85, x1: c.x + 0.85, z1: c.y + 0.85 };
      const m = measure(rect, (x, z) => pieceSigned(map, h.index, x, z), 0, () => 0);
      expect(m.longestRun, `piece ${h.index}`).toBeLessThan(HEX_RADIUS / 2);
    }
  });

  it('the measure sees a hex: a piece without its wander would run along its borders', () => {
    const h = fields[0] as (typeof fields)[number];
    const c = worldCentre(h.col, h.row);
    const rect = { x0: c.x - 0.85, z0: c.y - 0.85, x1: c.x + 0.85, z1: c.y + 0.85 };
    const hexD = (x: number, z: number): number => {
      const lx = x - c.x;
      const ly = z - c.y;
      return 0.47 - Math.max(Math.abs(lx), Math.abs(lx * 0.5 + ly * 0.8660254), Math.abs(-lx * 0.5 + ly * 0.8660254));
    };
    expect(measure(rect, hexD, 0, () => 0).longestRun).toBeGreaterThan(HEX_RADIUS * 0.9);
  });

  it('keeps out of the river, the yards, settlements, tar pits and the building ground, and reaches only a little into open land', () => {
    const p = newPlotPoint();
    for (const [x, z] of fieldLand(0.015)) {
      if (!plotAt(map, x, z, p)) continue;
      const { col, row } = hexAtWorld(x, z);
      const under = map.hexes[row * map.cols + col];
      expect(['field', 'plain', 'hill', 'forest'], `at ${x}, ${z}`).toContain(under?.terrain);
      const o = map.hexes[p.owner] as { col: number; row: number };
      const c = worldCentre(o.col, o.row);
      const lx = x - c.x;
      const ly = z - c.y;
      const hexD = Math.max(Math.abs(lx), Math.abs(lx * 0.5 + ly * 0.8660254), Math.abs(-lx * 0.5 + ly * 0.8660254));
      expect(hexD).toBeLessThan(0.5 + PIECE_PAST_HEX);
    }
  });

  it('is the same every time and for a fresh copy of the map: a fixed wander, from the hexes alone', () => {
    const copy = JSON.parse(JSON.stringify(map)) as GameMap;
    const p = newPlotPoint();
    const q = newPlotPoint();
    for (const [x, z] of fieldLand(0.05)) {
      plotAt(map, x, z, p);
      plotAt(copy, x, z, q);
      expect(q).toEqual(p);
    }
  });
});

describe('the bound far inside a piece', () => {
  it('is worked out further in than any use looks past it (the furrows fade over 0.07, the crops and sheaves keep 0.06 in, the headland is 0.025)', () => {
    expect(BOUND_FAR - Math.max(BOUND_OUTER[1], BOUND_SHARED[1])).toBeGreaterThanOrEqual(0.1);
    // And nearer the outline than that, the bound is its true width.
    const p = newPlotPoint();
    let near = 0;
    for (const [x, z] of fieldLand(0.02)) {
      if (!plotAt(map, x, z, p) || p.edge >= BOUND_FAR) continue;
      near++;
      expect(p.bound).toBe(boundWidth(x, z, p.shared));
    }
    expect(near).toBeGreaterThan(1000);
  });
});

describe('a piece’s box', () => {
  it('holds every point of its piece, so a field painted again over its box is painted whole', () => {
    const p = newPlotPoint();
    let checked = 0;
    for (const [x, z] of fieldLand(0.01)) {
      if (!plotAt(map, x, z, p)) continue;
      const b = pieceBox(map, p.owner);
      checked++;
      expect(x >= b.x0 && x <= b.x1 && z >= b.y0 && z <= b.y1, `${p.owner} at ${x}, ${z}`).toBe(true);
    }
    expect(checked).toBeGreaterThan(10_000);
  });
});

describe('hidden land', () => {
  it('shows nothing of a hidden field where its piece reaches onto shown land: the plain or the mist lies over it fully', () => {
    const p = newPlotPoint();
    let checked = 0;
    for (const fixture of FIXTURES) {
      const view = playerView(fixtureState(fixture));
      const f = fieldsFor(map, view);
      for (const [x, z] of fieldLand(0.015)) {
        if (!plotAt(map, x, z, p)) continue;
        const { col, row } = hexAtWorld(x, z);
        if (!shownHex(map, view, row * map.cols + col) || shownHex(map, view, p.owner)) continue;
        checked++;
        expect(Math.max(plainAt(f, x, z), mistCover(mistValue(f, x, z) + MIST_DRIFT)), `${fixture} at ${x}, ${z}`).toBeGreaterThanOrEqual(0.99);
      }
    }
    expect(checked).toBeGreaterThan(100);
  });
});

describe('a piece’s bound and its furrows', () => {
  it('is uneven in width and has gaps, and stays lower than a knee', () => {
    const p = newPlotPoint();
    const widths: number[] = [];
    let gaps = 0;
    let rim = 0;
    for (const [x, z] of fieldLand(0.01)) {
      if (!plotAt(map, x, z, p) || p.edge > 0.006) continue;
      rim++;
      if (p.bound === 0) gaps++;
      else widths.push(p.bound / (p.shared ? BOUND_SHARED[1] : BOUND_OUTER[1]));
      expect(BOUND_RISE * boundProfile(p)).toBeLessThanOrEqual(BOUND_RISE);
    }
    // One world unit is about 20 m: the rise is a quarter of a metre at most.
    expect(BOUND_RISE * 20).toBeLessThan(0.3);
    expect(gaps / rim).toBeGreaterThan(0.04);
    expect(gaps / rim).toBeLessThan(0.3);
    expect(Math.max(...widths) / Math.min(...widths)).toBeGreaterThan(1.6);
  });

  it('turns the furrows of neighbouring plots at least 15 degrees apart, so their rows never line up', () => {
    const plots = features(map).plots;
    for (const h of fields) {
      for (const n of neighbourList(map, h.index)) {
        const a = plots[h.index];
        const b = plots[n];
        if (a && b) expect(Math.abs(a.angle - b.angle)).toBeGreaterThanOrEqual(FURROW_ANGLE_APART - 1e-12);
      }
    }
  });
});

describe('the planning view and picking', () => {
  it('shows the same pieces as flat fills: soil where the land has soil, grass on the bound', () => {
    const model = groundModel(map);
    const s = newSample();
    const p = newPlotPoint();
    for (const [x, z] of fieldLand(0.02)) {
      samplePlanning(model, x, z, s);
      const soil = plotAt(map, x, z, p) && p.edge >= p.bound;
      expect(s.mat === MAT.soil, `at ${x}, ${z}`).toBe(soil);
      if (soil) expect(s.field).toBe(p.owner);
    }
  });

  it('picks the piece’s own hex for a tap on any part of it, also where it reaches into plain', () => {
    const p = newPlotPoint();
    let spilled = 0;
    for (const [x, z] of fieldLand(0.03)) {
      if (!plotAt(map, x, z, p)) continue;
      const ray = new Ray(new Vector3(x, 5, z), new Vector3(0, -1, 0));
      const hex = pickHex(map, ray, () => 0, null, map);
      expect(hex, `at ${x}, ${z}`).toBe(p.owner);
      const { col, row } = hexAtWorld(x, z);
      if (row * map.cols + col !== p.owner) spilled++;
    }
    expect(spilled).toBeGreaterThan(50);
  });
});
