/**
 * The sky's picture lights the shade as lighting.ts counts it (step 27). Before, `strength` counted the
 * picture at ENV 0.06 as equal to the even fill at 2.3 that stands in for it; measured, the picture gave a
 * wall turned from the sun about a fiftieth of the fill's light, and the shade went near black once the
 * picture had loaded. This reads the picture itself (assets/textures/sky, its sun tamed as assets.ts
 * tames it) and works out what it gives a wall turned from the sun, cosine-weighted over the sphere as
 * three.js's image-based light does (its irradiance, over π: the same measure as HEMI_WALL and FILL_WALL),
 * and holds ENV_WALL to it.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FloatType } from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { SUN_FROM } from '../../../src/art/light.ts';
import { ENV, ENV_WALL, FILL_WALL, HEMI, HEMI_WALL, SKY_FILL, strength } from '../../../src/render/lighting.ts';

// src/render/assets.ts is type-checked with the DOM's types (tsconfig.app.json); the unit tests' project has
// none, so the module is loaded from a computed address and the one function used is typed here (as ark-files.ts does).
const ASSETS_MODULE = new URL('../../../src/render/assets.ts', import.meta.url).href;
const { tameSun } = (await import(ASSETS_MODULE)) as { tameSun(data: Float32Array, channels?: number, cap?: number): void };

const FILE = new URL('../../../assets/textures/sky/sky_day_1k.hdr', import.meta.url);

/** The picture as three.js reads it: width, height, rgba floats, row 0 at the top (the zenith). */
function sky(): { width: number; height: number; data: Float32Array } {
  const bytes = readFileSync(FILE);
  const loader = new HDRLoader().setDataType(FloatType);
  const parsed = loader.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)) as { width: number; height: number; data: Float32Array };
  tameSun(parsed.data);
  return parsed;
}

/** The cosine-weighted mean of the picture's luminance round a normal (x east, y up, z south), over π. */
function onFace(s: { width: number; height: number; data: Float32Array }, n: readonly [number, number, number]): number {
  let acc = 0;
  let weight = 0;
  for (let y = 0; y < s.height; y += 2) {
    // three.js's equirectangular lookup: u = atan(z, x) / 2π + 0.5, the picture's top row straight up.
    const theta = ((y + 0.5) / s.height) * Math.PI;
    const st = Math.sin(theta);
    for (let x = 0; x < s.width; x += 2) {
      const phi = ((x + 0.5) / s.width - 0.5) * 2 * Math.PI;
      const d = [Math.cos(phi) * st, Math.cos(theta), Math.sin(phi) * st];
      const cos = Math.max(0, d[0]! * n[0] + d[1]! * n[1] + d[2]! * n[2]);
      const i = (y * s.width + x) * 4;
      const lum = 0.2126 * s.data[i]! + 0.7152 * s.data[i + 1]! + 0.0722 * s.data[i + 2]!;
      acc += lum * cos * st;
      weight += st;
    }
  }
  return (acc * 4) / weight;
}

describe('the sky’s picture lights the shade as lighting.ts counts it', () => {
  const picture = sky();
  const l = Math.hypot(SUN_FROM.east, SUN_FROM.south);
  const away: [number, number, number] = [-SUN_FROM.east / l, 0, -SUN_FROM.south / l];
  const toward: [number, number, number] = [SUN_FROM.east / l, 0, SUN_FROM.south / l];

  it('gives a wall turned from the sun what ENV_WALL says, within a sixth', () => {
    const measured = onFace(picture, away);
    expect(ENV_WALL / measured).toBeGreaterThan(5 / 6);
    expect(ENV_WALL / measured).toBeLessThan(6 / 5);
    // Brighter towards the sun, as a sky is.
    expect(onFace(picture, toward)).toBeGreaterThan(measured);
  });

  it('is a small part of the shade’s light: the hemisphere carries it, and the fill is as strong as the picture', () => {
    const picturePart = ENV * onFace(picture, away);
    expect(picturePart).toBeLessThan(HEMI * HEMI_WALL * 0.1);
    expect(SKY_FILL * FILL_WALL).toBeCloseTo(ENV * ENV_WALL, 9);
    expect(strength({ sun: 0, hemi: HEMI, fill: 0, env: ENV })).toBeCloseTo(HEMI * HEMI_WALL + picturePart, 2);
  });
});
