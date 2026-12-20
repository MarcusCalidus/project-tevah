import { BufferGeometry, Float32BufferAttribute, Frustum, Matrix4, MeshBasicMaterial } from 'three';
import type { BatchedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../../../src/render/camera.ts';
import { hexCentre, mapRect } from '../../../src/render/coords.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { boxOf, standInLibrary } from '../../../src/render/models.ts';
import type { Model } from '../../../src/render/models.ts';
import { ObjectLayer, STUMP_FADE, stumpFade, STUMPS } from '../../../src/render/objects.ts';
import { QUALITIES } from '../../../src/render/quality.ts';
import { getMap, playerView } from '../../../src/sim/index.ts';
import type { PlayerView } from '../../../src/sim/index.ts';
import { readGlb } from '../glb.ts';
import type { GlbPart } from '../glb.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

/** A pale cut face of a few pixels is drawn as a plus sign (CONTRIBUTING section 3): stumps are square blocks before that. */

const map = getMap();
const VIEWS = [[1440, 900], [1180, 820], [820, 1180], [844, 390], [2560, 1440]] as const;

describe('the stumps give way to square blocks as their cut faces get small (objects.ts stumpFade)', () => {
  it('stands above the band, is gone below it, and falls without a step between', () => {
    expect(STUMP_FADE.to).toBeGreaterThanOrEqual(4);
    expect(stumpFade(STUMP_FADE.from)).toBe(1);
    expect(stumpFade(Infinity)).toBe(1);
    expect(stumpFade(STUMP_FADE.to)).toBe(0);
    expect(stumpFade(0)).toBe(0);
    const steps = 1000;
    const width = STUMP_FADE.from - STUMP_FADE.to;
    for (let i = 1; i <= steps; i++) {
      const d = stumpFade(STUMP_FADE.to + (width * i) / steps) - stumpFade(STUMP_FADE.to + (width * (i - 1)) / steps);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThan((1.5 / steps) * 1.01);
    }
  });

  it('measures the screen as the camera projects it', () => {
    const rig = new CameraRig(mapRect(map));
    rig.resize(1440, 900);
    const s = { x: 5, z: 5, dist: rig.distOf(0.3) };
    const at = rig.target(s);
    const a = rig.project(at, s);
    at.x += 0.01;
    expect((rig.project(at, s).x - a.x) / 0.01).toBeCloseTo(rig.pxPerUnit(s.dist), 0);
  });

  it('builds the stand-in as a square block with a flat top, its sides along the axes', () => {
    const model = standInLibrary().get('stumpBlock', 0);
    expect(model?.parts.length).toBe(1);
    const pos = model?.parts[0]?.geometry.getAttribute('position');
    if (!pos) throw new Error('no block');
    for (let i = 0; i < pos.count; i++) {
      expect(Math.abs(pos.getX(i))).toBeCloseTo(0.5, 6);
      expect(Math.abs(pos.getZ(i))).toBeCloseTo(0.5, 6);
      expect([0, 1]).toContain(pos.getY(i));
    }
  });

  it('makes the old stumps’ block darker on top than the felled trees’', () => {
    const top = (variant: number): number => topTone(standInLibrary().get('stumpBlock', variant)?.parts[0]?.geometry);
    expect(top(1)).toBeLessThan(top(0) * 0.6);
  });
});

/** How light a block's top is: the sum of its colour's three channels (for a batch, its first block's). */
function topTone(g: BufferGeometry | undefined): number {
  if (!g) throw new Error('no block');
  const [normal, colour] = [g.getAttribute('normal'), g.getAttribute('color')];
  for (let i = 0; i < normal.count; i++) if (normal.getY(i) > 0.5) return colour.getX(i) + colour.getY(i) + colour.getZ(i);
  throw new Error('no top');
}

// ----- The shipped models in the layer, as the game places them -----

/** Each stump kind's model file. The cut face is its part in the wood_end material. */
const FILES = { stump: 'tree_stump', oldStump: 'stump_old_a' } as const;
type Kind = keyof typeof FILES;
const KINDS = ['stump', 'oldStump'] as const;

const geometryOf = (p: GlbPart): BufferGeometry => {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p.position, 3));
  g.setIndex(p.index);
  return g;
};

/** The library with the shipped stump models, and a fern: the forest's floor is dressed only where plant files are loaded. */
function library(): ReturnType<typeof standInLibrary> {
  const lib = standInLibrary();
  const materials = new Map<string, MeshBasicMaterial>();
  const material = (name: string): MeshBasicMaterial => {
    const m = materials.get(name) ?? new MeshBasicMaterial({ name });
    materials.set(name, m);
    return m;
  };
  const model = (name: string, source: GlbPart[]): Model => {
    const parts = source.map((p) => ({ geometry: geometryOf(p), material: material(p.material) }));
    return { parts, metric: true, name, ...boxOf(parts) };
  };
  lib.useFiles(
    [
      ...KINDS.map((kind) => ({ kind, model: model(FILES[kind], readGlb(FILES[kind])) })),
      { kind: 'fern', model: model('fern_a', [{ material: 'fern', position: [0, 0, 0, 1, 0, 0, 0, 1, 0], normal: [], index: [0, 1, 2] }]) },
    ],
    [...materials.values()],
  );
  return lib;
}

const r = mapRect(map);
const heights = HeightGrid.forMap(map, { x0: r.x0 - 1, z0: r.z0 - 1, x1: r.x1 + 1, z1: r.z1 + 1 }, 0.2);
const late = playerView(fixtureState('late'));

/** The batches of one stump kind: its models' (one per material) and its block's. */
function batches(layer: ObjectLayer, kind: Kind): { models: BatchedMesh[]; block: BatchedMesh } {
  const named = (start: string): BatchedMesh[] => layer.group.children.filter((c) => c.name.startsWith(start)) as BatchedMesh[];
  const blocks = named(`batch-${kind}Block-`);
  expect(blocks.length).toBe(1);
  const models = named(`batch-${kind}-`);
  expect(models.length).toBe(readGlb(FILES[kind]).length);
  return { models, block: blocks[0] as BatchedMesh };
}

/** Every instance's place and scale (across, up). */
function placed(b: BatchedMesh): { x: number; y: number; z: number; across: number; up: number }[] {
  const m = new Matrix4();
  const out = [];
  for (let id = 0; id < b.instanceCount; id++) {
    b.getMatrixAt(id, m);
    const e = m.elements;
    out.push({ x: e[12] as number, y: e[13] as number, z: e[14] as number, across: Math.hypot(e[0] as number, e[2] as number), up: e[5] as number });
  }
  return out;
}

/** In the file's metres: the cut face's narrower width and its lowest and highest point, and the model's top. */
function shape(kind: Kind): { face: number; low: number; top: number } {
  const parts = readGlb(FILES[kind]);
  const along = (p: GlbPart, k: number): number[] => p.position.filter((_, i) => i % 3 === k);
  const cut = parts.find((p) => p.material === 'wood_end');
  if (!cut) throw new Error(`${kind}: no cut face`);
  const width = (k: number): number => Math.max(...along(cut, k)) - Math.min(...along(cut, k));
  return { face: Math.min(width(0), width(2)), low: Math.min(...along(cut, 1)), top: Math.max(...parts.flatMap((p) => along(p, 1))) };
}

describe('the shipped stumps and their blocks (objects.ts STUMPS)', () => {
  it('old stumps get the darker block, felled trees the lighter one', () => {
    const layer = new ObjectLayer(map, library(), heights, QUALITIES.high);
    layer.update(late);
    expect(topTone(batches(layer, 'oldStump').block.geometry)).toBeLessThan(topTone(batches(layer, 'stump').block.geometry) * 0.6);
    layer.dispose();
  });

  for (const kind of KINDS) {
    it(`${kind}: the numbers are those of the model file at the sizes it is placed at`, () => {
      const layer = new ObjectLayer(map, library(), heights, QUALITIES.high);
      layer.update(late);
      const { models, block } = batches(layer, kind);
      const all = placed(models[0] as BatchedMesh);
      const s = shape(kind);
      const numbers = STUMPS[kind];
      const smallest = s.face * Math.min(...all.map((p) => p.across));
      expect(numbers.face / smallest).toBeGreaterThan(0.95);
      expect(numbers.face / smallest).toBeLessThan(1.05);
      // Sunk by `sink`, the tallest stump and the tallest block lie under the ground they stand on, and not needlessly deep.
      const tallest = Math.max(...all.map((p) => p.y + s.top * p.up - heights.at(p.x, p.z)));
      expect(numbers.sink).toBeGreaterThan(tallest);
      expect(numbers.sink).toBeLessThan(tallest * 2);
      for (const p of placed(block)) expect(p.y + p.up - heights.at(p.x, p.z)).toBeLessThan(numbers.sink);
      // The block is as wide as the cut face, and as high as the stump (an old one's broken rim: between its lowest and highest point).
      expect(numbers.side / s.face).toBeGreaterThan(0.95);
      expect(numbers.side / s.face).toBeLessThan(1.05);
      expect(numbers.top).toBeGreaterThan(s.low * 0.95);
      expect(numbers.top).toBeLessThan(s.top);
      layer.dispose();
    });

    it(`${kind}: one block to a stump, in its place and of its size, never turned`, () => {
      for (const quality of [QUALITIES.high, QUALITIES.low]) {
        const layer = new ObjectLayer(map, library(), heights, quality);
        layer.update(late);
        const { models, block } = batches(layer, kind);
        const blocks = placed(block);
        for (const b of models) {
          const stumps = placed(b);
          expect(stumps.length).toBeGreaterThan(10);
          expect(blocks.length).toBe(stumps.length);
          stumps.forEach((p, i) => {
            const q = blocks[i] as (typeof blocks)[number];
            expect([q.x, q.y, q.z]).toEqual([p.x, p.y, p.z]);
            expect(q.across).toBeCloseTo(p.across * STUMPS[kind].side, 6);
            expect(q.up).toBeCloseTo(p.up * STUMPS[kind].top, 6);
          });
        }
        const m = new Matrix4();
        for (let id = 0; id < block.instanceCount; id++) {
          block.getMatrixAt(id, m);
          const e = m.elements;
          // No turn and no tilt: only the sizes stand on the diagonal, and the two sides are equal.
          for (const k of [1, 2, 4, 6, 8, 9]) expect(Math.abs(e[k] as number)).toBeLessThan(1e-9);
          expect(e[0]).toBeGreaterThan(0);
          expect(e[0]).toBeCloseTo(e[10] as number, 9);
        }
        layer.dispose();
      }
    });

    it(`${kind}: sinks as the blocks rise, and nothing else moves`, () => {
      const layer = new ObjectLayer(map, library(), heights, QUALITIES.high);
      layer.update(late);
      const { models, block } = batches(layer, kind);
      const { face, sink } = STUMPS[kind];
      const px = (width: number): void => layer.setStumpFade(width / face);
      const shown = (b: BatchedMesh): [boolean, number] => [b.visible, b.position.y];
      px(STUMP_FADE.from + 1);
      for (const b of models) expect(shown(b)).toEqual([true, 0]);
      expect(block.visible).toBe(false);
      px((STUMP_FADE.from + STUMP_FADE.to) / 2);
      for (const b of [...models, block]) {
        expect(b.visible).toBe(true);
        expect(b.position.y).toBeCloseTo(-sink / 2, 6);
      }
      // Beyond the band the block stands, however far out.
      for (const width of [STUMP_FADE.to - 0.01, 2, 0.5]) {
        px(width);
        for (const b of models) expect(b.visible).toBe(false);
        expect(shown(block)).toEqual([true, 0]);
      }
      for (const c of layer.group.children) if (c.name.startsWith('batch-') && !/^batch-(stump|oldStump)/.test(c.name)) expect([c.visible, c.position.y]).toEqual([true, 0]);
      layer.dispose();
    });
  }

  it('stand together before the model files are loaded, too (the code-built stand-ins)', () => {
    const layer = new ObjectLayer(map, standInLibrary(), heights, QUALITIES.low);
    layer.update(late);
    const count = (start: string): number => (layer.group.children.find((c) => c.name.startsWith(start)) as BatchedMesh | undefined)?.instanceCount ?? 0;
    expect(count('batch-stump-')).toBeGreaterThan(50);
    expect(count('batch-stumpBlock-')).toBe(count('batch-stump-'));
    layer.dispose();
  });

  for (const [w, h] of VIEWS) {
    it(`${w} x ${h}: the round models at the closest zoom, none with a cut face under 4 pixels, and no block where one would be over 7`, () => {
      const layer = new ObjectLayer(map, library(), heights, QUALITIES.high);
      layer.update(late);
      const rig = new CameraRig(mapRect(map));
      rig.resize(w, h);
      for (const kind of KINDS) {
        const { models, block } = batches(layer, kind);
        // The smallest cut face as the file and the placement have it, not as STUMPS says.
        const face = shape(kind).face * Math.min(...placed(models[0] as BatchedMesh).map((p) => p.across));
        layer.setStumpFade(rig.pxPerUnit(rig.distOf(0)));
        for (const b of models) expect(b.visible).toBe(true);
        for (let z = 0; z <= 1; z += 0.01) {
          const dist = rig.distOf(z);
          layer.setStumpFade(rig.pxPerUnit(dist));
          const s = { x: 5, z: 5, dist };
          const at = rig.target(s);
          const a = rig.project(at, s).x;
          at.x += face;
          const px = rig.project(at, s).x - a;
          if (px < 4) for (const b of models) expect(b.visible, `${kind} at zoom ${z.toFixed(2)}: ${px.toFixed(1)} px`).toBe(false);
          if (px > 7.5) expect(block.visible, `${kind}'s block at zoom ${z.toFixed(2)}: ${px.toFixed(1)} px`).toBe(false);
        }
      }
      layer.dispose();
    });
  }
});

describe('stumps that come later in a session (bounds.ts)', () => {
  /** A view in which only the ground round the chosen hexes is explored and only they are felled. */
  const viewOf = (felled: readonly number[]): PlayerView => {
    const near = (hex: number): boolean => felled.some((f) => Math.hypot(hexCentre(map, f).x - hexCentre(map, hex).x, hexCentre(map, f).z - hexCentre(map, hex).z) < 1.5);
    return {
      ...late,
      explored: map.hexes.map((h) => (near(h.index) ? 1 : 0)),
      timber: map.hexes.filter((h) => h.terrain === 'forest').map((h) => ({ hex: h.index, logs: felled.includes(h.index) ? 0 : h.fullTimber })),
    };
  };

  it('are not culled when the camera looks at a hex felled after the first was drawn, close up and far out', () => {
    const layer = new ObjectLayer(map, library(), heights, QUALITIES.high);
    const rig = new CameraRig(mapRect(map));
    rig.resize(1440, 900);
    const forests = map.hexes.filter((h) => h.terrain === 'forest').map((h) => h.index);
    // The two forest hexes that lie furthest apart.
    let [a, b, best] = [0, 0, -1];
    for (const p of forests) {
      for (const q of forests) {
        const [c, d] = [hexCentre(map, p), hexCentre(map, q)];
        const apart = Math.hypot(c.x - d.x, c.z - d.z);
        if (apart > best) [a, b, best] = [p, q, apart];
      }
    }
    /** The stump batches that three would leave out of a frame looking at a hex, as its renderer decides it; a frame also makes missing bounds. */
    const frame = (hex: number, zoom: number): string[] => {
      const c = hexCentre(map, hex);
      const state = { x: c.x, z: c.z, dist: rig.distOf(zoom) };
      layer.setStumpFade(rig.pxPerUnit(state.dist));
      rig.place(state);
      layer.group.updateMatrixWorld(true);
      const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(rig.camera.projectionMatrix, rig.camera.matrixWorldInverse));
      const stumps = layer.group.children.filter((o) => /^batch-(stump|oldStump)/.test(o.name)) as BatchedMesh[];
      return stumps.filter((m) => m.visible && !frustum.intersectsObject(m)).map((m) => m.name);
    };
    // Within one zoom: the middle of the band, where the models and the blocks both stand.
    const both = (kind: Kind): number => {
      for (let z = 0; z < 1; z += 0.002) {
        const px = STUMPS[kind].face * rig.pxPerUnit(rig.distOf(z));
        if (px < 6) return z;
      }
      throw new Error('no band');
    };
    const zooms = [0, both('stump'), both('oldStump'), 0.5];
    layer.update(viewOf([a]));
    for (const z of zooms) expect(frame(a, z)).toEqual([]);
    // Far from A, what stands at A is culled: this is what makes the check below a check.
    expect(frame(b, 0).length).toBeGreaterThan(0);
    layer.update(viewOf([a, b]));
    const c = hexCentre(map, b);
    for (const kind of KINDS) {
      const { models, block } = batches(layer, kind);
      for (const m of [...models, block]) expect(placed(m).some((p) => Math.hypot(p.x - c.x, p.z - c.z) < 1.5), `${m.name} at the second hex`).toBe(true);
    }
    for (const z of zooms) expect(frame(b, z), `zoom ${z}`).toEqual([]);
    layer.dispose();
  });
});
