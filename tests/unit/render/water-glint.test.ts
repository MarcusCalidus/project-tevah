/**
 * The river never turns white (step 26l). Looking towards the sun (yaw 135) the sun's glint on the smooth water had made the whole
 * river white with blue blobs, like ice (the sweep of 2026-12-15; CONTRIBUTING section 3: no cold, snow or frost). The river's
 * material now eases the glint under a ceiling, `WATER_GLINT`, which pictures from the eight directions chose: 0.08 keeps the water
 * blue with a shine (no water pixel above L* 70 at any of them), 0.2 already shows pale patches. A faint glint is left as it was.
 */
import { describe, expect, it } from 'vitest';
import { ShaderLib } from 'three';
import type { MeshStandardMaterial, WebGLProgramParametersWithUniforms } from 'three';
import { getMap } from '../../../src/sim/index.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { shineCap, waterGlintGlsl } from '../../../src/render/shaders.ts';
import { riverMesh, WATER_GLINT } from '../../../src/render/water.ts';

/** The river's fragment shader as the map compiles it. */
function riverFragment(): string {
  const mesh = riverMesh(getMap(), new HeightGrid({ x0: -2, z0: -2, x1: 30, z1: 20 }, 0.5), null);
  const material = mesh.material as MeshStandardMaterial;
  const shader = { vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader, uniforms: {}, defines: {} } as unknown as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, undefined as never);
  mesh.geometry.dispose();
  material.dispose();
  return shader.fragmentShader;
}

describe("the sun's glint on the river", () => {
  it('is eased under its ceiling right after the lights, before the light is summed', () => {
    const fragment = riverFragment();
    const cap = fragment.indexOf(waterGlintGlsl(WATER_GLINT));
    expect(cap, 'the river eases the glint').toBeGreaterThan(0);
    expect(cap).toBeGreaterThan(fragment.indexOf('#include <lights_fragment_end>'));
    expect(cap).toBeLessThan(fragment.indexOf('vec3 totalSpecular'));
    expect(waterGlintGlsl(WATER_GLINT)).toContain('reflectedLight.directSpecular = 0.0800 *');
  });

  it('has the ceiling the pictures chose: a shine, never a white sheet', () => {
    expect(WATER_GLINT).toBeGreaterThan(0.04);
    expect(WATER_GLINT).toBeLessThanOrEqual(0.1);
  });

  it('leaves a faint glint nearly as it was and never passes the ceiling', () => {
    for (const s of [0, 0.002, 0.005, 0.01]) expect(Math.abs(shineCap(s, WATER_GLINT) - s)).toBeLessThanOrEqual(0.07 * s + 1e-12);
    let last = 0;
    for (const s of [0.05, 0.1, 0.2, 0.5]) {
      const v = shineCap(s, WATER_GLINT);
      expect(v).toBeGreaterThan(last);
      last = v;
    }
    for (const s of [0.05, 0.5, 5, 50, 5000]) expect(shineCap(s, WATER_GLINT)).toBeLessThanOrEqual(WATER_GLINT);
  });
});
