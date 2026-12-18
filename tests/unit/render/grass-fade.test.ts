import { BufferAttribute, BufferGeometry, MeshStandardMaterial } from 'three';
import type { BatchedMesh, WebGLProgramParametersWithUniforms, WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { HeightGrid } from '../../../src/render/heights.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { boxOf, standInLibrary } from '../../../src/render/models.ts';
import { GRASS_FADE, grassFade, ObjectLayer } from '../../../src/render/objects.ts';
import { QUALITIES } from '../../../src/render/quality.ts';
import { getMap, playerView } from '../../../src/sim/index.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

describe('the grass tufts sink away over a band of zoom (objects.ts grassFade)', () => {
  it('stands fully before the band and is gone beyond it', () => {
    for (const z of [0, 0.1, 0.3, GRASS_FADE.from]) expect(grassFade(z)).toBe(1);
    for (const z of [GRASS_FADE.to, 0.5, 0.8, 1]) expect(grassFade(z)).toBe(0);
    // The band lies round the zoom where the grass used to switch off in one frame (0.42).
    expect(GRASS_FADE.from).toBeLessThan(0.42);
    expect(GRASS_FADE.to).toBeGreaterThan(0.42);
    expect(grassFade(0.42)).toBeGreaterThan(0);
    expect(grassFade(0.42)).toBeLessThan(1);
  });

  it('falls monotonically and without a step anywhere across the band', () => {
    const steps = 2000;
    const width = GRASS_FADE.to - GRASS_FADE.from;
    let last = grassFade(GRASS_FADE.from - 0.05);
    let largest = 0;
    for (let i = 1; i <= steps; i++) {
      const z = GRASS_FADE.from - 0.05 + ((width + 0.1) * i) / steps;
      const v = grassFade(z);
      expect(v).toBeLessThanOrEqual(last);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      largest = Math.max(largest, last - v);
      last = v;
    }
    // A zoom step of (band + 0.1) / 2000 never moves the grass by more than the steepest part of a
    // smooth step over the band allows (1.5 / width per unit of zoom), with a little room.
    expect(largest).toBeLessThan((1.5 / width) * ((width + 0.1) / steps) * 1.01);
    // Flat at both ends: the fade sets in and ends gently.
    expect(1 - grassFade(GRASS_FADE.from + width * 0.02)).toBeLessThan(0.002);
    expect(grassFade(GRASS_FADE.to - width * 0.02)).toBeLessThan(0.002);
  });

  it('shrinks the grass batch into the ground by one uniform and stops drawing it once it is gone', () => {
    const map = getMap();
    const r = mapRect(map);
    const heights = HeightGrid.forMap(map, { x0: r.x0 - 1, z0: r.z0 - 1, x1: r.x1 + 1, z1: r.z1 + 1 }, 0.2);
    const lib = standInLibrary();
    const material = new MeshStandardMaterial({ name: 'grass_card' });
    const geometry = new BufferGeometry();
    // A tuft 1 m high in the model's own units.
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0, 1, 0]), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
    const parts = [{ geometry, material }];
    lib.useFiles([{ kind: 'grass', model: { parts, metric: true, name: 'grass_patch_a', ...boxOf(parts) } }], [material]);
    const layer = new ObjectLayer(map, lib, heights, QUALITIES.high);
    layer.update(playerView(fixtureState('late')));
    const batch = layer.group.children.find((c) => c.name === 'batch-grass_card') as BatchedMesh | undefined;
    expect(batch).toBeDefined();
    // The material's shader scales each vertex's height by the uniform and lowers it under the ground.
    const shader = { uniforms: {}, vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}', fragmentShader: '' } as unknown as WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, undefined as unknown as WebGLRenderer);
    expect(shader.vertexShader).toContain('transformed.y = transformed.y * uGrassUp');
    const up = shader.uniforms['uGrassUp'] as { value: number };
    expect(material.customProgramCacheKey()).toContain('squash');

    layer.setGrassFade(1);
    expect(batch?.visible).toBe(true);
    expect(up.value).toBe(1);
    layer.setGrassFade(0.5);
    expect(batch?.visible).toBe(true);
    expect(up.value).toBe(0.5);
    layer.setGrassFade(0);
    expect(batch?.visible).toBe(false);
    expect(up.value).toBe(0);
    layer.setGrassFade(0.2);
    expect(batch?.visible).toBe(true);
    // A fresh layer (a change of quality) starts with its grass standing, whatever the last one left.
    const fresh = new ObjectLayer(map, lib, heights, QUALITIES.low);
    expect(up.value).toBe(1);
    fresh.dispose();
    layer.dispose();
  });
});
