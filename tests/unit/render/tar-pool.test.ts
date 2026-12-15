/**
 * A tar pit is a dark pool of tar in an uneven hollow, from every side (step 26l). The sweep of 2026-12-15 read a pale or orange
 * crescent in a dark almond hollow, and from the south-east (yaw 135) a white glint in it: a crescent or an eye (CONTRIBUTING section
 * 3). Both came from the seep's model (tar_seep.glb): its raised, crusted rim, lit on one side, and its glossy skin of tar, which sat
 * in the ground's hollow with most of it under the ground. The map now draws the ground's own pool only (art/ground.ts seepAt: a main
 * oval, a lobe and a ragged edge), and its tar is dull enough that it throws no white glint of the sun.
 */
import { BufferGeometry, Float32BufferAttribute, MeshBasicMaterial } from 'three';
import type { BatchedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { groundModel, MAT, newSample, roughnessOf, sampleGround, SEEP, TAR_ROUGHNESS } from '../../../src/art/ground.ts';
import { worldCentre } from '../../../src/art/hex.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { boxOf, standInLibrary } from '../../../src/render/models.ts';
import type { Model } from '../../../src/render/models.ts';
import { ObjectLayer } from '../../../src/render/objects.ts';
import { QUALITIES } from '../../../src/render/quality.ts';
import { FIXTURES, fixtureState, getMap, playerView } from '../../../src/sim/index.ts';
import { readGlb } from '../glb.ts';

const map = getMap();
const pits = map.hexes.filter((h) => h.terrain === 'tarpit');

/** The library with the shipped seep model, its materials named apart so that its batches can be found. */
function library(): ReturnType<typeof standInLibrary> {
  const lib = standInLibrary();
  const materials = new Map<string, MeshBasicMaterial>();
  const parts = readGlb('tar_seep').map((p) => {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(p.position, 3));
    g.setIndex(p.index);
    const name = `seepfile_${p.material}`;
    const material = materials.get(name) ?? new MeshBasicMaterial({ name });
    materials.set(name, material);
    return { geometry: g, material };
  });
  const model: Model = { parts, metric: true, name: 'tar_seep', ...boxOf(parts) };
  lib.useFiles([{ kind: 'tarSeep', model }], [...materials.values()]);
  return lib;
}

describe('a tar pit', () => {
  it('is drawn as the ground’s own pool: the seep’s model, with its rim and glossy skin, is placed nowhere', () => {
    expect(pits.length).toBeGreaterThan(0);
    const r = mapRect(map);
    const heights = HeightGrid.forMap(map, { x0: r.x0 - 1, z0: r.z0 - 1, x1: r.x1 + 1, z1: r.z1 + 1 }, 0.2);
    for (const fixture of FIXTURES) {
      const layer = new ObjectLayer(map, library(), heights, QUALITIES.high);
      layer.update(playerView(fixtureState(fixture)));
      const seeps = layer.group.children.filter((c) => c.name.startsWith('batch-seepfile_')) as BatchedMesh[];
      expect(seeps.reduce((n, b) => n + b.instanceCount, 0), fixture).toBe(0);
      layer.dispose();
    }
  });

  it('is dull: no point of its tar is smooth enough to throw the sun back as a white glint', () => {
    expect(TAR_ROUGHNESS).toBeGreaterThanOrEqual(0.55);
    const model = groundModel(map);
    const s = newSample();
    let tar = 0;
    for (const h of pits) {
      const c = worldCentre(h.col, h.row);
      for (let i = 0; i <= 60; i++) {
        for (let j = 0; j <= 60; j++) {
          const x = c.x + (i / 60 - 0.5) * 0.9;
          const y = c.y + (j / 60 - 0.5) * 0.9;
          sampleGround(model, x, y, 256, s);
          if (s.mat !== MAT.tar) continue;
          tar++;
          expect(roughnessOf(s, x, y), `${h.index} at (${x.toFixed(3)}, ${y.toFixed(3)})`).toBeGreaterThanOrEqual(TAR_ROUGHNESS);
        }
      }
    }
    expect(tar).toBeGreaterThan(pits.length * 100);
  });

  it('has an uneven outline: neither round nor an almond, seen as the oval it is closest to', () => {
    const model = groundModel(map);
    const s = newSample();
    for (const h of pits) {
      const c = worldCentre(h.col, h.row);
      const cx = c.x + SEEP.x;
      const cy = c.y + SEEP.y;
      // How far the pool reaches along 72 rays from the seep's middle, in the seep's own oval measure (1 on the oval).
      const reach: number[] = [];
      for (let k = 0; k < 72; k++) {
        const a = (k / 72) * Math.PI * 2;
        let r = 0;
        for (let t = 0.02; t < 2.2; t += 0.02) {
          sampleGround(model, cx + Math.cos(a) * SEEP.rx * t, cy + Math.sin(a) * SEEP.ry * t, 256, s);
          if (s.mat === MAT.tar) r = t;
        }
        reach.push(r);
      }
      // A round pool or a plain oval (an almond) would reach 1 all round; this one reaches out in a lobe and draws in elsewhere.
      expect(Math.max(...reach) / Math.min(...reach), `${h.index}`).toBeGreaterThan(1.4);
      // And its edge is ragged: neighbouring rays differ here and there by more than a smooth outline's would.
      const jumps = reach.map((r, k) => Math.abs(r - (reach[(k + 1) % 72] as number)));
      expect(Math.max(...jumps), `${h.index}`).toBeGreaterThan(0.08);
    }
  });
});
