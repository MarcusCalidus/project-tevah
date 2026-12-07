import { Matrix4 } from 'three';
import type { BatchedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../../../src/render/camera.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { standInLibrary } from '../../../src/render/models.ts';
import { ObjectLayer, STUMP_FADE, stumpFade, STUMPS } from '../../../src/render/objects.ts';
import { QUALITIES } from '../../../src/render/quality.ts';
import { fixtureState, getMap, playerView } from '../../../src/sim/index.ts';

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

  for (const [w, h] of VIEWS) {
    it(`${w} x ${h}: stands at the closest zoom, no round one wherever a face is under 4 pixels`, () => {
      const rig = new CameraRig(mapRect(map));
      rig.resize(w, h);
      for (const { face } of Object.values(STUMPS)) {
        expect(stumpFade(face * rig.pxPerUnit(rig.distOf(0)))).toBeGreaterThan(0.9);
        for (let z = 0; z <= 1; z += 0.005) {
          const px = face * rig.pxPerUnit(rig.distOf(z));
          if (px < 4) expect(stumpFade(px)).toBe(0);
        }
      }
    });
  }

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

  it('changes the models for the blocks by the band, one block to a stump, never turned, and hides nothing else', () => {
    const r = mapRect(map);
    const heights = HeightGrid.forMap(map, { x0: r.x0 - 1, z0: r.z0 - 1, x1: r.x1 + 1, z1: r.z1 + 1 }, 0.2);
    for (const quality of [QUALITIES.high, QUALITIES.low]) {
      const layer = new ObjectLayer(map, standInLibrary(), heights, quality);
      layer.update(playerView(fixtureState('late')));
      const named = (start: string): BatchedMesh[] => layer.group.children.filter((c) => c.name.startsWith(start)) as BatchedMesh[];
      const stumps = named('batch-stump-');
      const blocks = named('batch-stumpBlock-');
      const others = named('batch-').filter((b) => !stumps.includes(b) && !blocks.includes(b));
      expect(stumps.length).toBe(1);
      expect(blocks.length).toBe(1);
      const [stump, block] = [stumps[0] as BatchedMesh, blocks[0] as BatchedMesh];
      expect(stump.instanceCount).toBeGreaterThan(50);
      expect(block.instanceCount).toBe(stump.instanceCount);
      const m = new Matrix4();
      for (let id = 0; id < block.instanceCount; id++) {
        block.getMatrixAt(id, m);
        const e = m.elements;
        // No turn and no tilt: only the sizes stand on the diagonal, and the two sides are equal.
        for (const k of [1, 2, 4, 6, 8, 9]) expect(Math.abs(e[k] as number)).toBeLessThan(1e-9);
        expect(e[0]).toBeGreaterThan(0);
        expect(e[0]).toBeCloseTo(e[10] as number, 9);
      }
      const px = (face: number): void => layer.setStumpFade(face / STUMPS.stump.face);
      const shown = (b: BatchedMesh): [boolean, number] => [b.visible, b.position.y];
      px(STUMP_FADE.from + 1);
      expect(shown(stump)).toEqual([true, 0]);
      expect(block.visible).toBe(false);
      px((STUMP_FADE.from + STUMP_FADE.to) / 2);
      for (const b of [stump, block]) {
        expect(b.visible).toBe(true);
        expect(b.position.y).toBeCloseTo(-STUMPS.stump.sink / 2, 6);
      }
      // Beyond the band the block stands, however far out.
      for (const face of [STUMP_FADE.to - 0.01, 2, 0.5]) {
        px(face);
        expect(stump.visible).toBe(false);
        expect(shown(block)).toEqual([true, 0]);
      }
      for (const b of others) expect(shown(b)).toEqual([true, 0]);
      layer.dispose();
    }
  });
});
