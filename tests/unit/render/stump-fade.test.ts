import type { BatchedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../../../src/render/camera.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { standInLibrary } from '../../../src/render/models.ts';
import { ObjectLayer, STUMP_FADE, stumpFade, STUMPS } from '../../../src/render/objects.ts';
import { QUALITIES } from '../../../src/render/quality.ts';
import { fixtureState, getMap, playerView } from '../../../src/sim/index.ts';

/** A pale cut face of a few pixels is drawn as a plus sign (CONTRIBUTING section 3): stumps are gone before that. */

const map = getMap();
const VIEWS = [[1440, 900], [1180, 820], [820, 1180], [844, 390], [2560, 1440]] as const;

describe('the stumps sink away as their cut faces get small (objects.ts stumpFade)', () => {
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
    it(`${w} x ${h}: stands at the closest zoom, gone wherever a face is under 4 pixels`, () => {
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

  it('lowers the stumps\' own batches as a whole and stops drawing them once they are gone', () => {
    const r = mapRect(map);
    const heights = HeightGrid.forMap(map, { x0: r.x0 - 1, z0: r.z0 - 1, x1: r.x1 + 1, z1: r.z1 + 1 }, 0.2);
    const layer = new ObjectLayer(map, standInLibrary(), heights, QUALITIES.high);
    layer.update(playerView(fixtureState('late')));
    const stumps = layer.group.children.filter((c) => c.name.startsWith('batch-stump-')) as BatchedMesh[];
    const others = layer.group.children.filter((c) => c.name.startsWith('batch-') && !stumps.includes(c as BatchedMesh));
    expect(stumps.length).toBeGreaterThan(0);
    expect(stumps.some((b) => b.instanceCount > 0)).toBe(true);
    const px = (face: number): void => layer.setStumpFade(face / STUMPS.stump.face);
    for (const b of stumps) expect([b.visible, b.position.y]).toEqual([true, 0]);
    px((STUMP_FADE.from + STUMP_FADE.to) / 2);
    for (const b of stumps) {
      expect(b.visible).toBe(true);
      expect(b.position.y).toBeCloseTo(-STUMPS.stump.sink / 2, 6);
    }
    px(STUMP_FADE.to - 0.01);
    for (const b of stumps) expect(b.visible).toBe(false);
    for (const b of others) expect([b.visible, b.position.y]).toEqual([true, 0]);
    px(STUMP_FADE.from + 1);
    for (const b of stumps) expect([b.visible, b.position.y]).toEqual([true, 0]);
    layer.dispose();
  });
});
