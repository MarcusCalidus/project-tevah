import { describe, expect, it } from 'vitest';
import { catalogFrom } from '../../../src/render/catalog.ts';
import { kindOfFile, MODEL_KINDS, standInLibrary } from '../../../src/render/models.ts';
import { STAND_IN_VARIANTS } from '../../../src/render/standins.ts';
import { pathShape } from '../../../src/render/marks.ts';
import { guessQuality, QUALITIES } from '../../../src/render/quality.ts';
import { doorVariant, DOOR_SLOTS } from '../../../src/render/standins.ts';
import { hexAtPoint, hexCentre } from '../../../src/render/coords.ts';
import { getMap } from '../../../src/sim/index.ts';

const lib = standInLibrary();

/** Vertices of a model's parts as [x, y, z] triples. */
function vertices(kind: (typeof MODEL_KINDS)[number], variant: number, detail: 'near' | 'far' = 'near', part?: number): number[][] {
  const out: number[][] = [];
  lib.get(kind, variant, detail)?.parts.forEach((p, i) => {
    if (part !== undefined && i !== part) return;
    const pos = p.geometry.getAttribute('position');
    for (let k = 0; k < pos.count; k++) out.push([pos.getX(k), pos.getY(k), pos.getZ(k)]);
  });
  return out;
}

describe('the model library', () => {
  it('has a batchable stand-in (position, normal, colour; not indexed) for every kind that the layouts need before the model set loads', () => {
    for (const kind of ['pine', 'cypress', 'stump', 'dwelling', 'store', 'house', 'wall', 'logStack', 'choppingBlock', 'peg', 'line', 'trestle', 'beam', 'tarLump', 'stone'] as const) {
      expect(lib.variants(kind)).toBeGreaterThan(0);
    }
    for (const kind of MODEL_KINDS) {
      for (let v = 0; v < (STAND_IN_VARIANTS[kind] ?? 0); v++) {
        for (const detail of ['near', 'far'] as const) {
          const model = lib.get(kind, v, detail);
          expect(model).not.toBeNull();
          if (!model) continue;
          expect(model.metric).toBe(false);
          expect(model.parts.length).toBeGreaterThan(0);
          for (const p of model.parts) {
            expect(p.geometry.index).toBeNull();
            expect(Object.keys(p.geometry.attributes).sort()).toEqual(['color', 'normal', 'position']);
          }
        }
      }
    }
  });

  it('builds conifers that are never a pointed cone: the crown stays wide near the top and the trunk shows', () => {
    for (const kind of ['pine', 'cypress'] as const) {
      for (let v = 0; v < lib.variants(kind); v++) {
        const crown = vertices(kind, v, 'near', 1);
        const top = Math.max(...crown.map((p) => p[1] as number));
        const low = Math.min(...crown.map((p) => p[1] as number));
        const reach = (y0: number, y1: number): number => Math.max(0, ...crown.filter((p) => (p[1] as number) >= y0 && (p[1] as number) <= y1).map((p) => Math.hypot(p[0] as number, p[2] as number)));
        const widest = reach(low, top);
        // Within the top tenth of the crown it is still a blunt, wide mass, not a spike.
        expect(reach(top - (top - low) * 0.1, top)).toBeGreaterThan(widest * 0.25);
        // The trunk is visible below the crown.
        expect(low).toBeGreaterThan(0.05);
        expect(widest).toBeLessThan(0.2 * Math.SQRT2 + 0.01);
      }
    }
  });

  it('builds flat-roofed mud houses: no gable, the roof flat within its rim', () => {
    for (const kind of ['dwelling', 'store', 'house'] as const) {
      for (let v = 0; v < lib.variants(kind); v++) {
        const pts = vertices(kind, v);
        const top = Math.max(...pts.map((p) => p[1] as number));
        expect(top).toBeLessThan(1.05);
        // Everything well inside the footprint is low and flat: the roof, not a ridge.
        const inner = pts.filter((p) => Math.abs(p[0] as number) < 0.3 && Math.abs(p[2] as number) < 0.3 && (p[1] as number) > 0.5);
        expect(inner.length).toBeGreaterThan(0);
        for (const p of inner) expect(p[1]).toBeLessThan(0.96);
      }
    }
  });

  it('chooses the house variant whose doorway is nearest, the last one with no doorway in front', () => {
    expect(doorVariant(null)).toBe(DOOR_SLOTS.length);
    expect(doorVariant(-0.35)).toBe(1);
    expect(doorVariant(0.7)).toBe(4);
  });

  it('reads the model set from the manifest, by its file names, and loads only files of the game itself', () => {
    const manifest = {
      files: [
        { path: 'assets/models/conifer_pine_a.glb' },
        { path: 'assets/models/conifer_cypress_young_b.glb' },
        { path: 'assets/textures/grass/grass_color.webp' },
        { path: 'assets/textures/grass/grass_normal.webp' },
        { path: 'assets/textures/sky/sky_day_1k.hdr' },
        { path: 'assets/textures/needle_cards/needle_twig.png' },
        { path: 'https://example.invalid/x.glb' },
        { path: 'assets/../secret.glb' },
      ],
    };
    const c = catalogFrom(manifest);
    expect([...c.models]).toEqual([
      ['conifer_cypress_young_b', './models/conifer_cypress_young_b.glb'],
      ['conifer_pine_a', './models/conifer_pine_a.glb'],
    ]);
    expect(c.textures.get('grass')).toEqual({ colour: './textures/grass/grass_color.webp', normal: './textures/grass/grass_normal.webp' });
    expect(c.sky).toBe('./textures/sky/sky_day_1k.hdr');
    expect(c.pictures.get('needle_cards/needle_twig')).toBe('./textures/needle_cards/needle_twig.png');
    expect(catalogFrom(null).models.size).toBe(0);
    expect(kindOfFile('conifer_pine_young_a')).toBe('pineYoung');
    expect(kindOfFile('conifer_pine_c')).toBe('pine');
    expect(kindOfFile('home_courtyard')).toBe('dwelling');
    expect(kindOfFile('dwelling_b')).toBe('house');
    expect(kindOfFile('sheep_grazing')).toBe('animal');
    expect(kindOfFile('unknown_thing')).toBeNull();
  });
});

describe('the path preview', () => {
  const map = getMap();
  const path = [map.home, map.ark, map.ark + 1, map.ark + 1 + map.cols];

  it('puts no dot on a hex edge, and ends in a hollow diamond at the last hex', () => {
    const shape = pathShape(map, path, 0.022);
    const t = shape.tris;
    expect(t.length).toBeGreaterThan(0);
    // Every triangle of a dot lies within one hex: no dot straddles a grid line.
    const dots = t.length / 2 / 3;
    let straddle = 0;
    for (let i = 0; i < dots; i++) {
      const hexes = new Set([0, 1, 2].map((k) => hexAtPoint(map, t[(i * 3 + k) * 2] as number, t[(i * 3 + k) * 2 + 1] as number)));
      if (hexes.size > 1) straddle++;
    }
    expect(straddle).toBe(0);
    // The diamond is hollow: nothing is drawn at the very end point.
    const end = hexCentre(map, path[path.length - 1] as number);
    let near = 0;
    for (let i = 0; i < t.length; i += 2) if (Math.hypot((t[i] as number) - end.x, (t[i + 1] as number) - end.z) < 0.03) near++;
    expect(near).toBe(0);
  });
});

describe('quality levels', () => {
  const desktop = { renderer: 'Apple M2', coarsePointer: false, shortSide: 900, cores: 8, memory: 8, maxTexture: 16384 };

  it('guesses cautiously: phones low, tablets medium, software renderers low', () => {
    expect(guessQuality(desktop)).toBe('high');
    expect(guessQuality({ ...desktop, coarsePointer: true, shortSide: 390 })).toBe('low');
    expect(guessQuality({ ...desktop, coarsePointer: true, shortSide: 820 })).toBe('medium');
    expect(guessQuality({ ...desktop, renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))' })).toBe('low');
    expect(guessQuality({ ...desktop, cores: 4 })).toBe('medium');
  });

  it('has three levels that differ in shadows, trees, pixel ratio and shimmer', () => {
    expect(QUALITIES.low.shadowMap).toBe(0);
    expect(QUALITIES.low.shimmer).toBe(false);
    expect(QUALITIES.high.shadowMap).toBeGreaterThan(QUALITIES.medium.shadowMap);
    expect(QUALITIES.low.treeShare).toBeLessThan(QUALITIES.high.treeShare);
    expect(QUALITIES.low.pixelRatioCap).toBeLessThan(QUALITIES.high.pixelRatioCap);
  });
});
