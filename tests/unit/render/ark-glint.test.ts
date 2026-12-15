/**
 * The ark's roof never washes out pale (step 26n). Looking towards the sun (the finished ark, yaw 135) the sun's glint on the
 * coat of tar made the whole roof pale grey (the sweep of 2026-12-15). The ark's tar and timber now ease the glint under the
 * river's ceiling (shaders.ts `capShine`, `waterGlintGlsl`), right after the lights; from the north (yaw 0, the sun behind the
 * camera) the glint stays far under it and the ark looks as before.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { MeshStandardMaterial, ShaderLib } from 'three';
import type { Material, WebGLProgramParametersWithUniforms } from 'three';
import { patchObject, waterGlintGlsl } from '../../../src/render/shaders.ts';
import { patchTarCoat } from '../../../src/render/tarcoat.ts';
import { WATER_GLINT } from '../../../src/render/water.ts';
import { ark, bareLayer } from './ark-files.ts';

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

  it('is eased on the materials the loaded kit draws with, after the map has prepared them, and nowhere else', async () => {
    // The kit's files as the catalog lists them (as data addresses: the loader reads them as the page would), no textures,
    // and the map's own preparation of each material (render/index.ts: patchObject) before the ark's own patches.
    const models = new Map<string, string>();
    for (const f of readdirSync(join('assets', 'models')).filter((n) => n.startsWith('ark_') && n.endsWith('.glb'))) {
      models.set(f.slice(0, -4), `data:model/gltf-binary;base64,${readFileSync(join('assets', 'models', f)).toString('base64')}`);
    }
    const store = { card: async () => null, set: () => null };
    // three.js's file loader reports progress with the browser's ProgressEvent, which node lacks.
    vi.stubGlobal(
      'ProgressEvent',
      class extends Event {
        readonly lengthComputable: boolean;
        readonly loaded: number;
        readonly total: number;
        constructor(type: string, init: { lengthComputable?: boolean; loaded?: number; total?: number } = {}) {
          super(type);
          this.lengthComputable = init.lengthComputable ?? false;
          this.loaded = init.loaded ?? 0;
          this.total = init.total ?? 0;
        }
      },
    );
    const layer = bareLayer('high');
    try {
      await layer.load({ models, textures: new Map(), pictures: new Map(), sky: null }, store, (m, mean) => patchObject(m, `file-${m.name}`, 0, mean));
    } finally {
      vi.unstubAllGlobals();
    }
    const drawnWith = new Map<string, Material>();
    for (const file of ['mid', 'end', 'mid~', 'mid_lod1']) {
      for (const node of ['frame_1', 'frame_2', 'frame_4', 'deck1_1', 'rooms_a_1', 'tar_out_1', 'roof_1', 'roof_2', 'roof_tar', 'rooms_b_1', 'door_side']) {
        for (const p of layer.kitNode(file, node)) drawnWith.set(p.material, p.drawnWith);
      }
    }
    for (const name of ark.ARK_SHINE) {
      const m = drawnWith.get(name);
      if (!m) throw new Error(`the kit draws nothing with ${name}`);
      const f = fragment(m);
      const cap = f.indexOf(waterGlintGlsl(ark.ARK_GLINT));
      expect(cap, `${name} eases the glint after loading`).toBeGreaterThan(f.indexOf('#include <lights_fragment_end>'));
      expect(cap).toBeLessThan(f.indexOf('vec3 totalSpecular'));
      // Capped and uncapped never share a program: the same material prepared alike but without the cap has another key.
      const plain = Object.assign(new MeshStandardMaterial(), { name, vertexColors: true });
      patchObject(plain, `file-${name}`, 0, null);
      if (name === 'tar_coat') patchTarCoat(plain, true);
      expect(m.customProgramCacheKey(), `${name}: a program of its own`).not.toBe(plain.customProgramCacheKey());
      expect(m.customProgramCacheKey()).toContain(`-glint-${ark.ARK_GLINT.toFixed(4)}`);
      plain.dispose();
    }
    const others = [...drawnWith.entries()].filter(([name]) => !ark.ARK_SHINE.has(name));
    expect(others.length, 'a material of the kit outside ARK_SHINE').toBeGreaterThan(0);
    for (const [name, m] of others) {
      expect(fragment(m), `${name} keeps its glint`).not.toContain(waterGlintGlsl(ark.ARK_GLINT));
      expect(m.customProgramCacheKey()).not.toContain('-glint-');
    }
  });
});
