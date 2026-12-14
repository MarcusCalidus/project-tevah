import { DoubleSide, MeshStandardMaterial, ShaderChunk, ShaderLib, Texture } from 'three';
import type { WebGLProgramParametersWithUniforms, WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { SUN_FROM } from '../../../src/art/light.ts';
import { dressCard, ONE_NORMAL_CARDS } from '../../../src/render/cards.ts';
import { PITCH_CLOSE, pitchAtZoom } from '../../../src/render/camera.ts';
import { ENV, HEMI, SUN } from '../../../src/render/lighting.ts';
import { FACE_FLIP, ONE_NORMAL, oneNormalBegin, patchObject } from '../../../src/render/shaders.ts';
import { readGlb } from '../glb.ts';

/**
 * The ground's plants look right from every side (step 26b; decision 162: the camera turns). Their cards carry normals of
 * the model's own, tilted up (tools/blender/models_plants.py `finish`); three.js turned a double-sided face's normal round
 * on its back, which pointed it into the ground, and every tuft seen from behind (the camera turned past east or west) was
 * drawn near black. Both faces are now lit with the model's normal (cards.ts ONE_NORMAL_CARDS, shaders.ts ONE_NORMAL).
 */

/** A card material as the model files bring it (glTF `doubleSided`), dressed with its picture (assets.ts dressMaterial) and patched as the map does (index.ts loadModels). */
function cardMaterial(name: string): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ name, side: DoubleSide });
  dressCard(m, new Texture());
  patchObject(m, `file-${name}`, 0.25, 0.5);
  return m;
}

/** The fragment shader three.js would compile for the material: its own text after the map's additions, every include put in. */
function fragmentOf(m: MeshStandardMaterial): string {
  const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(shader, {} as WebGLRenderer);
  const chunks = ShaderChunk as unknown as Record<string, string>;
  const resolve = (text: string): string => text.replace(/^[ \t]*#include +<([\w./]+)>/gm, (_, name: string) => resolve(chunks[name] ?? ''));
  return resolve(shader.fragmentShader);
}

/**
 * Whether the line `line` of the shader is compiled with these defines: the preprocessor's #ifdef, #ifndef, #else and #endif
 * that enclose it, read in order. A line under an #if of an expression is not decided here: the test fails on it.
 */
function compiled(source: string, line: string, defines: ReadonlySet<string>): boolean {
  const stack: { on: boolean | null }[] = [];
  const now = (): boolean | null => (stack.some((s) => s.on === false) ? false : stack.some((s) => s.on === null) ? null : true);
  for (const raw of source.split('\n')) {
    const t = raw.trim();
    let m: RegExpMatchArray | null;
    if ((m = t.match(/^#ifdef\s+(\w+)/))) stack.push({ on: defines.has(m[1] as string) });
    else if ((m = t.match(/^#ifndef\s+(\w+)/))) stack.push({ on: !defines.has(m[1] as string) });
    else if (t.startsWith('#if')) stack.push({ on: null });
    else if (t.startsWith('#elif')) (stack[stack.length - 1] as { on: boolean | null }).on = null;
    else if (t.startsWith('#else')) {
      const top = stack[stack.length - 1] as { on: boolean | null };
      top.on = top.on === null ? null : !top.on;
    } else if (t.startsWith('#endif')) stack.pop();
    else if (t === line) {
      const on = now();
      if (on === null) throw new Error(`"${line}" lies under an #if this test does not read`);
      return on;
    }
  }
  throw new Error(`"${line}" is not in the shader`);
}

/** Whether the material's back faces are lit with the normal turned round (three.js's way for a double-sided material). */
function flipsBack(m: MeshStandardMaterial): boolean {
  const defines = new Set(Object.keys(m.defines ?? {}));
  if (m.side === DoubleSide) defines.add('DOUBLE_SIDED');
  return compiled(fragmentOf(m), FACE_FLIP, defines);
}

type V = [number, number, number];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V): V => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const SUN_DIR = norm([SUN_FROM.east, SUN_FROM.up, SUN_FROM.south]);
/** The light a face gets by its shading normal, as the map's lights give it (lighting.ts): the sun, the hemisphere and the sky. */
const lit = (n: V): number => SUN * Math.max(0, dot(n, SUN_DIR)) + HEMI * (0.5 + 0.5 * n[1]) + ENV;

/** The eight directions of the round (yaw: the way the camera looks, 0 north), and every tilt the camera reaches. */
const YAWS = [0, 45, 90, 135, 180, 225, 270, 315];
const PITCHES = [PITCH_CLOSE, ...Array.from({ length: 13 }, (_, i) => pitchAtZoom(i * 0.08))];
/** Toward the camera from the ground at a yaw and a tilt (world axes: x east, y up, z south). */
const toCamera = (yaw: number, pitch: number): V => {
  const a = (yaw * Math.PI) / 180;
  return [-Math.sin(a) * Math.cos(pitch), Math.sin(pitch), Math.cos(a) * Math.cos(pitch)];
};

/** The ground's plant models and the card material of each. */
const PLANTS: Record<string, string> = {
  grass_patch_a: 'grass_card',
  grass_patch_b: 'grass_card',
  grass_patch_c: 'grass_card',
  scrub_a: 'scrub_card',
  scrub_b: 'scrub_card',
  scrub_c: 'scrub_card',
  reeds_a: 'reed_card',
  reeds_b: 'reed_card',
  fern_a: 'fern_card',
  fern_b: 'fern_card',
};

/** The tolerance: from every side a card is lit within 2 % of the light it gets seen from its front. */
const TOLERANCE = 0.02;

describe('the plant cards are lit from every side as from the front (step 26b)', () => {
  it('lights both faces of the ground plants’ cards with the model’s own normal, and leaves the needle cards three.js’s way', () => {
    for (const name of ['grass_card', 'scrub_card', 'fern_card', 'reed_card']) {
      expect(ONE_NORMAL_CARDS.has(name)).toBe(true);
      const m = cardMaterial(name);
      expect(m.defines?.[ONE_NORMAL], name).toBe('');
      expect(flipsBack(m), name).toBe(false);
    }
    // The conifers' needle cards have the card's face as their normal: turned round on the back is right for them.
    for (const name of ['needle_card', 'cypress_card']) {
      const m = cardMaterial(name);
      expect(m.defines?.[ONE_NORMAL], name).toBeUndefined();
      expect(flipsBack(m), name).toBe(true);
    }
  });

  it('changes nothing in three.js’s beginning of the normal but the guard round its one flip', () => {
    const chunk = ShaderChunk.normal_fragment_begin;
    expect(chunk.split(FACE_FLIP).length).toBe(2);
    const guarded = oneNormalBegin(chunk);
    expect(guarded.replace(`#ifndef ${ONE_NORMAL}\n\t\t${FACE_FLIP}\n\t\t#endif`, FACE_FLIP)).toBe(chunk);
    expect(compiled(guarded, FACE_FLIP, new Set(['DOUBLE_SIDED']))).toBe(true);
    expect(compiled(guarded, FACE_FLIP, new Set(['DOUBLE_SIDED', ONE_NORMAL]))).toBe(false);
  });

  it('gives every card of every plant model the light of its front from all eight directions and at every tilt', () => {
    const flips = new Map<string, boolean>();
    for (const material of new Set(Object.values(PLANTS))) flips.set(material, flipsBack(cardMaterial(material)));
    let worst = 1;
    let checked = 0;
    for (const [file, material] of Object.entries(PLANTS)) {
      const parts = readGlb(file).filter((p) => p.material === material);
      expect(parts.length, file).toBeGreaterThan(0);
      for (const p of parts) {
        expect(p.normal.length, `${file}: the model's own normals`).toBe(p.position.length);
        const at = (i: number, a: number[]): V => [a[i * 3] as number, a[i * 3 + 1] as number, a[i * 3 + 2] as number];
        for (let t = 0; t < p.index.length; t += 3) {
          const [a, b, c] = [p.index[t] as number, p.index[t + 1] as number, p.index[t + 2] as number];
          const pa = at(a, p.position);
          const pb = at(b, p.position);
          const pc = at(c, p.position);
          const u: V = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
          const w: V = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
          // The face's front: glTF winds it counter-clockwise.
          const face: V = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
          if (Math.hypot(...face) < 1e-12) continue;
          for (const v of [a, b, c]) {
            const n = norm(at(v, p.normal));
            const front = lit(n);
            for (const yaw of YAWS) {
              for (const pitch of PITCHES) {
                const side = dot(face, toCamera(yaw, pitch)) >= 0 ? 1 : -1;
                const shading: V = flips.get(material) && side < 0 ? [-n[0], -n[1], -n[2]] : n;
                worst = Math.min(worst, lit(shading) / front);
                checked++;
              }
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(10_000);
    expect(worst).toBeGreaterThanOrEqual(1 - TOLERANCE);
  });
});
