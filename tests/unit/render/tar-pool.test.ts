/**
 * A tar pit is a dark pool of tar in an uneven hollow, from every side (step 26l). The sweep of 2026-12-15 read a pale or orange
 * crescent in a dark almond hollow, and from the south-east (yaw 135) a white glint in it: a crescent or an eye (CONTRIBUTING section
 * 3). Both came from the seep's model (tar_seep.glb): its raised, crusted rim, lit on one side, and its glossy skin of tar, which sat
 * in the ground's hollow with most of it under the ground. The map now draws the ground's own pool only (art/ground.ts seepAt: a main
 * oval, a lobe and a ragged edge), and its tar is dull enough that it throws no white glint of the sun.
 */
import { BufferGeometry, Float32BufferAttribute, MeshBasicMaterial, MeshStandardMaterial, ShaderLib } from 'three';
import type { BatchedMesh, DataTexture, WebGLProgramParametersWithUniforms } from 'three';
import type { Sample } from '../../../src/art/ground.ts';
import { describe, expect, it } from 'vitest';
import { colourOf, groundModel, MAT, newSample, roughnessOf, sampleGround, SEEP, TAR_ROUGHNESS } from '../../../src/art/ground.ts';
import { patchGround, shared } from '../../../src/render/shaders.ts';
import { worldCentre } from '../../../src/art/hex.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { boxOf, standInLibrary } from '../../../src/render/models.ts';
import type { Model } from '../../../src/render/models.ts';
import { ObjectLayer } from '../../../src/render/objects.ts';
import { QUALITIES } from '../../../src/render/quality.ts';
import { FIXTURES, getMap, playerView } from '../../../src/sim/index.ts';
import { readGlb } from '../glb.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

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

/**
 * render/terrain.ts, loaded by a path (as tests/unit/render/hidden-land.test.ts does): it speaks of
 * canvases, which the unit tests' type check (tsconfig.node.json) does not know.
 */
const terrainPath = '../../../src/render/terrain.ts';
interface TerrainModule {
  groundWeightsAt: (model: ReturnType<typeof groundModel>, x: number, z: number, s: Sample, out: number[]) => void;
  Terrain: new (map: ReturnType<typeof getMap>, heights: HeightGrid, quality: (typeof QUALITIES)['high'], queue: unknown, rect: ReturnType<typeof mapRect>, changed: () => void) => object;
}
const terrainModule = async (): Promise<TerrainModule> => (await import(/* @vite-ignore */ terrainPath)) as TerrainModule;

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

  /**
   * Round 2 of step 26l: after the seep's model was gone, the pools read as bare earth (dark brown hollows with the grass's photo
   * detail over them). The pool is tar black from the one palette (its deepest tar, nearly neutral), clearly darker and more neutral
   * than the earth of the hollow round it; and the ground's photo detail of grass, its small bumps and its photo roughness stay off it.
   */
  it('is a tar-black pool, darker and more neutral than the earth of its hollow, as painted', () => {
    const model = groundModel(map);
    const s = newSample();
    const out = new Uint8ClampedArray(4);
    const lin = (c: number): number => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
    const lab = (r: number, g: number, b: number): [number, number] => {
      const [R, G, B] = [lin(r), lin(g), lin(b)];
      const f = (v: number): number => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
      const X = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
      const Y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
      const Z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
      return [116 * Y - 16, Math.hypot(500 * (X - Y), 200 * (Y - Z))];
    };
    const pool: [number, number][] = [];
    const earth: [number, number][] = [];
    for (const h of pits) {
      const c = worldCentre(h.col, h.row);
      for (let i = 0; i <= 60; i++) {
        for (let j = 0; j <= 60; j++) {
          const x = c.x + (i / 60 - 0.5) * 0.9;
          const y = c.y + (j / 60 - 0.5) * 0.9;
          sampleGround(model, x, y, 256, s);
          // The pool, and the inner half of the hollow's margin round it.
          if (s.mat !== MAT.tar && !(s.mat === MAT.stain && s.aux > 0.5)) continue;
          colourOf(s, x, y, 256, () => 'bare', out, 0);
          (s.mat === MAT.tar ? pool : earth).push(lab(out[0] as number, out[1] as number, out[2] as number));
        }
      }
    }
    const mean = (v: [number, number][], k: 0 | 1): number => v.reduce((a, q) => a + q[k], 0) / v.length;
    expect(pool.length).toBeGreaterThan(pits.length * 100);
    expect(earth.length).toBeGreaterThan(pits.length * 50);
    // Every point of the pool dark (L* 16 at most; before, its skin's wrinkles reached 23) and nearly neutral.
    for (const [L, C] of pool) {
      expect(L).toBeLessThanOrEqual(16);
      expect(C).toBeLessThanOrEqual(6);
    }
    expect(mean(earth, 0) - mean(pool, 0)).toBeGreaterThan(25);
    expect(mean(earth, 1) - mean(pool, 1)).toBeGreaterThan(12);
  });

  it('takes no photo detail of the ground: the shader leaves the pool as painted', () => {
    const material = new MeshStandardMaterial();
    material.defines = { TEVAH_RICH: '' };
    patchGround(material);
    const shader = { vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader, uniforms: {}, defines: {} } as unknown as WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, undefined as never);
    const f = shader.fragmentShader;
    // The pool's share is the second weight picture's green (render/terrain.ts groundWeights), and it takes out the photo
    // detail (colour, normal, roughness: all through gDetailFade) and the small bumps of the sward.
    expect(f).toMatch(/float gTar = texture2D\(uGWeights2, [^;]*\)\.g/);
    expect(f).toMatch(/gDetailFade = [^;]*\* \(1\.0 - gTar\);/);
    expect(f).toMatch(/gDetailN \+= vec3\(hb - hx, hb - hz, 0\.0\)[^;]*\* \(1\.0 - gTar\);/);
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

  /**
   * Round 3 of step 26l: the pool's share reaches the shader as the second weight picture's green
   * (render/terrain.ts groundWeightsAt, its sixth entry, written by weighIn), which the test above
   * only finds named in the shader's text. Here the share itself: full on every point of every pit's
   * pool, none on the hollow's earth round it nor on the meadow; and carried into the picture the
   * terrain hands the shader, on its first paint and when a hex's weights are worked out again.
   */
  it('is marked in the weights the ground shader reads: full on the pool, none on the hollow round it or on the meadow', async () => {
    const { groundWeightsAt } = await terrainModule();
    const model = groundModel(map);
    const s = newSample();
    const out = [0, 0, 0, 0, 0, 0];
    const seen = { tar: 0, stain: 0, meadow: 0 };
    for (const h of pits) {
      const c = worldCentre(h.col, h.row);
      for (let i = 0; i <= 40; i++) {
        for (let j = 0; j <= 40; j++) {
          const x = c.x + (i / 40 - 0.5) * 0.9;
          const y = c.y + (j / 40 - 0.5) * 0.9;
          groundWeightsAt(model, x, y, s, out);
          const at = `${h.index} at (${x.toFixed(3)}, ${y.toFixed(3)})`;
          if (s.mat === MAT.tar) {
            seen.tar++;
            expect(out[5], at).toBe(255);
          } else if (s.mat === MAT.stain || s.mat === MAT.meadow) {
            seen[s.mat === MAT.stain ? 'stain' : 'meadow']++;
            expect(out[5], at).toBe(0);
          }
        }
      }
    }
    expect(seen.tar).toBeGreaterThan(pits.length * 50);
    expect(seen.stain).toBeGreaterThan(pits.length * 20);
    expect(seen.meadow).toBeGreaterThan(pits.length * 20);
  });

  it('carries that mark into the second weight picture’s green, on the first paint and when a hex is weighed again', async () => {
    const { Terrain } = await terrainModule();
    const rect = mapRect(map);
    const heights = HeightGrid.forMap(map, { x0: rect.x0 - 1, z0: rect.z0 - 1, x1: rect.x1 + 1, z1: rect.z1 + 1 }, 0.2);
    const terrain = new Terrain(map, heights, QUALITIES.high, {}, rect, () => {});
    const picture = shared.uGWeights2.value as DataTexture;
    const { data, width: w, height: hgt } = picture.image as { data: Uint8Array; width: number; height: number };
    const model = groundModel(map);
    const s = newSample();
    // The green of every pixel round each pit, against the ground at the pixel's middle.
    const check = (when: string): { tar: number; other: number } => {
      const n = { tar: 0, other: 0 };
      for (const h of pits) {
        const c = worldCentre(h.col, h.row);
        const i0 = Math.floor(((c.x - 0.45 - rect.x0) / (rect.x1 - rect.x0)) * w);
        const i1 = Math.ceil(((c.x + 0.45 - rect.x0) / (rect.x1 - rect.x0)) * w);
        const j0 = Math.floor(((c.y - 0.45 - rect.z0) / (rect.z1 - rect.z0)) * hgt);
        const j1 = Math.ceil(((c.y + 0.45 - rect.z0) / (rect.z1 - rect.z0)) * hgt);
        for (let j = Math.max(0, j0); j <= Math.min(hgt - 1, j1); j++) {
          for (let i = Math.max(0, i0); i <= Math.min(w - 1, i1); i++) {
            const x = rect.x0 + ((i + 0.5) / w) * (rect.x1 - rect.x0);
            const z = rect.z0 + ((j + 0.5) / hgt) * (rect.z1 - rect.z0);
            sampleGround(model, x, z, 64, s);
            const g = data[(j * w + i) * 4 + 1];
            const pool = s.mat === MAT.tar;
            expect(g, `${when}: pit ${h.index}, pixel ${i}, ${j}`).toBe(pool ? 255 : 0);
            n[pool ? 'tar' : 'other']++;
          }
        }
      }
      return n;
    };
    const first = check('first paint');
    expect(first.tar).toBeGreaterThan(pits.length * 20);
    expect(first.other).toBeGreaterThan(pits.length * 20);
    // Wipe the green and work each pit's hex out again (as a change of the land told does: Terrain.setShown).
    for (let k = 1; k < data.length; k += 4) data[k] = 0;
    const reweigh = (terrain as unknown as { reweigh: (index: number, reach: number) => void }).reweigh.bind(terrain);
    for (const h of pits) reweigh(h.index, 0);
    expect(check('weighed again')).toEqual(first);
  });
});
