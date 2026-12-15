/**
 * The ark's roof never washes out pale (step 26n). Looking towards the sun (the finished ark, yaw 135) the sun's glint on the
 * coat of tar made the whole roof pale grey (the sweep of 2026-12-15). The ark's tar and timber now ease the glint under the
 * river's ceiling (shaders.ts `capShine`, `waterGlintGlsl`), right after the lights; from the north (yaw 0, the sun behind the
 * camera) the glint stays far under it and the ark looks as before.
 */
import { describe, expect, it } from 'vitest';
import { MeshStandardMaterial, ShaderLib } from 'three';
import type { Material, WebGLProgramParametersWithUniforms } from 'three';
import { waterGlintGlsl } from '../../../src/render/shaders.ts';
import { patchTarCoat } from '../../../src/render/tarcoat.ts';
import { WATER_GLINT } from '../../../src/render/water.ts';
import { ark } from './ark-files.ts';

/** A material's fragment shader as the map compiles it. */
function fragment(material: Material): string {
  const shader = { vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader, uniforms: {}, defines: {} } as unknown as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, undefined as never);
  return shader.fragmentShader;
}

const named = (name: string): MeshStandardMaterial => Object.assign(new MeshStandardMaterial(), { name });

describe("the sun's glint on the ark", () => {
  it('is eased on the tar, the timber and the ends of beams, right after the lights', () => {
    for (const name of ['tar_coat', 'wood_adzed', 'wood_end']) {
      const m = named(name);
      if (name === 'tar_coat') patchTarCoat(m, true);
      const plain = m.customProgramCacheKey();
      ark.shineArk(m);
      const f = fragment(m);
      const cap = f.indexOf(waterGlintGlsl(ark.ARK_GLINT));
      expect(cap, `${name} eases the glint`).toBeGreaterThan(0);
      expect(cap).toBeGreaterThan(f.indexOf('#include <lights_fragment_end>'));
      expect(cap).toBeLessThan(f.indexOf('vec3 totalSpecular'));
      expect(m.customProgramCacheKey(), `${name}: a program of its own`).not.toBe(plain);
      m.dispose();
    }
  });

  it('keeps the tar coat what it was besides', () => {
    const m = named('tar_coat');
    patchTarCoat(m, true);
    const before = fragment(m);
    ark.shineArk(m);
    expect(fragment(m).replace(`\n${waterGlintGlsl(ark.ARK_GLINT)}`, '')).toBe(before);
  });

  it('leaves the ark’s other materials alone, and has the river’s ceiling', () => {
    for (const name of ['thatch', 'soil']) {
      const m = named(name);
      const key = m.customProgramCacheKey();
      ark.shineArk(m);
      expect(fragment(m)).not.toContain('reflectedLight.directSpecular =');
      expect(m.customProgramCacheKey()).toBe(key);
    }
    expect([...ark.ARK_SHINE].sort()).toEqual(['tar_coat', 'wood_adzed', 'wood_end']);
    expect(ark.ARK_GLINT).toBe(WATER_GLINT);
  });
});
