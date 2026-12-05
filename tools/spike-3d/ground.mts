/**
 * The ground: one mesh with real relief over the whole ground rectangle, and its colour painted
 * pixel by pixel in code into a data texture (no image file). The shader adds the fine grain, the
 * grid and the overlays (mapshader.mts).
 */
import * as THREE from 'three';
import { PALETTE } from './palette.mts';
import type { Rgb } from './palette.mts';
import { fbm, hash2, noise, smoothstep, clamp01 } from './noise.mts';
import {
  FORDS,
  GROUND_RECT,
  T,
  TERRAIN_COUNT,
  WATER_Y,
  fieldStage,
  furrowAngle,
  hexAt,
  hexOf,
  sample,
  centre,
} from './world.mts';
import type { Field, FieldStage } from './world.mts';
import { patchGround } from './mapshader.mts';

export const TEXELS_PER_UNIT = 64;

export interface Shade {
  readonly x: number;
  readonly z: number;
  readonly r: number;
  readonly k: number;
}

type Col = [number, number, number];
const mix = (a: Rgb | Col, b: Rgb | Col, t: number): Col => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a: Col, k: number): Col => [a[0] * k, a[1] * k, a[2] * k];
const E = PALETTE.earth;
const F = PALETTE.forest;

/** Sun direction in the plan (from the upper left of the screen): used to paint the lit side of furrows. */
const SUN_PLAN: [number, number] = [-0.78, -0.62];

interface FieldInfo {
  readonly stage: FieldStage;
  readonly cos: number;
  readonly sin: number;
  readonly seed: number;
}
const fieldCache = new Map<string, FieldInfo>();
function fieldInfo(col: number, row: number): FieldInfo {
  const k = `${col},${row}`;
  let f = fieldCache.get(k);
  if (!f) {
    const a = furrowAngle(col, row);
    f = { stage: fieldStage(col, row), cos: Math.cos(a), sin: Math.sin(a), seed: col * 31 + row };
    fieldCache.set(k, f);
  }
  return f;
}

/** Furrow coordinate across the rows (one unit per row). Rows are FURROWS_PER_UNIT apart. */
export const FURROWS_PER_UNIT = 13;

function fieldColour(x: number, z: number, info: FieldInfo, patch: number): Col {
  // Across-row coordinate s; ridge tops at fract(s) = 0.25.
  const s = (-x * info.sin + z * info.cos) * FURROWS_PER_UNIT + noise(x * 2, z * 2, info.seed) * 0.4;
  const ph = s - Math.floor(s);
  const ridge = Math.sin(ph * Math.PI * 2); // 1 on the ridge, -1 in the trough
  // The side of a ridge that faces the sun is lighter.
  const slope = Math.cos(ph * Math.PI * 2);
  const facing = (-info.sin * SUN_PLAN[0] + info.cos * SUN_PLAN[1]) * -1;
  const lit = 1 + 0.16 * slope * facing + 0.06 * ridge;
  const along = x * info.cos + z * info.sin;
  const speck = noise(along * 26, s * 3.1, info.seed + 5);
  let c: Col = mix(E.soil, E.soilDark, clamp01(0.5 - 0.5 * ridge) * 0.7 + patch * 0.2);
  switch (info.stage) {
    case 'bare':
      break;
    case 'sown':
      if (ridge > 0.45 && speck > 0.55) c = mix(c, E.sprout, smoothstep(0.55, 0.75, speck) * 0.75);
      break;
    case 'growing': {
      const cover = smoothstep(-0.2, 0.5, ridge) * (0.75 + 0.25 * speck);
      c = mix(c, mix(E.crop, E.grassLush, patch * 0.5), cover);
      break;
    }
    case 'ripe': {
      const cover = smoothstep(-0.6, 0.2, ridge) * (0.85 + 0.15 * speck);
      c = mix(c, mix(E.ripe, E.ripeDark, patch * 0.6 + (1 - speck) * 0.25), cover);
      break;
    }
  }
  return mul(c, lit);
}

function grass(x: number, z: number, patch: number, fine: number): Col {
  let c = mix(E.grass, E.grassLush, smoothstep(0.35, 0.7, patch));
  const dry = fbm(x * 0.7 + 9, z * 0.7, 120, 3);
  c = mix(c, E.grassDry, smoothstep(0.55, 0.75, dry) * 0.6);
  // Tufts and flecks.
  c = mul(c, 0.9 + 0.2 * fine);
  if (fine > 0.86) c = mix(c, E.soil, 0.35);
  return c;
}

function terrainColour(t: number, x: number, z: number, patch: number, fine: number, wx: number, wz: number): Col {
  switch (t) {
    case T.field: {
      const [col, row] = hexAt(x + wx, z + wz);
      const h = hexOf(col, row);
      if (h.terrain !== 'field') return grass(x, z, patch, fine);
      return fieldColour(x, z, fieldInfo(h.col, h.row), patch);
    }
    case T.forest: {
      const litter = fbm(x * 1.6, z * 1.6, 130, 3);
      let c = mix(F.floor, F.needles, smoothstep(0.45, 0.7, litter) * 0.7);
      c = mul(c, 0.85 + 0.25 * fine);
      return c;
    }
    case T.hill: {
      let c = mix(E.hillGrass, E.grass, smoothstep(0.3, 0.6, patch) * 0.5);
      c = mul(c, 0.9 + 0.18 * fine);
      const rock = fbm(x * 1.3 + 4, z * 1.3, 140, 4);
      c = mix(c, mul([...E.rock] as Col, 0.85 + 0.3 * fine), smoothstep(0.6, 0.68, rock));
      return c;
    }
    case T.water:
    case T.ford:
      return mix(grass(x, z, patch, fine), E.grassLush, 0.4);
    case T.tarpit:
      return mix(grass(x, z, patch, fine), E.soilDark, 0.35);
    case T.settlement:
    case T.home:
      return mix(grass(x, z, patch, fine), E.grassDry, 0.25);
    case T.ark: {
      const c = mix(E.tamped, E.bareEarth, smoothstep(0.3, 0.7, patch));
      return mul(c, 0.95 + 0.1 * fine);
    }
    default:
      return grass(x, z, patch, fine);
  }
}

export interface PaintedGround {
  readonly texture: THREE.DataTexture;
  readonly width: number;
  readonly height: number;
  readonly millis: number;
}

/** Paints the ground colour. `shades` are soft contact shadows under trees and houses. */
export function paintGround(field: Field, shades: readonly Shade[]): PaintedGround {
  const started = performance.now();
  const W = Math.round((GROUND_RECT.x1 - GROUND_RECT.x0) * TEXELS_PER_UNIT);
  const H = Math.round((GROUND_RECT.z1 - GROUND_RECT.z0) * TEXELS_PER_UNIT);
  const data = new Uint8Array(W * H * 4);
  const w = new Float32Array(TERRAIN_COUNT);
  const tar = centre(7, 14);
  for (let j = 0; j < H; j++) {
    const z = GROUND_RECT.z0 + ((j + 0.5) / H) * (GROUND_RECT.z1 - GROUND_RECT.z0);
    for (let i = 0; i < W; i++) {
      const x = GROUND_RECT.x0 + ((i + 0.5) / W) * (GROUND_RECT.x1 - GROUND_RECT.x0);
      const patch = fbm(x * 1.2, z * 1.2, 101, 3);
      const fine = noise(x * 22, z * 22, 103);
      const wx = sample(field, field.warpX, x, z);
      const wz = sample(field, field.warpZ, x, z);
      // Terrain weights, sharpened by a per-terrain noise so that borders are ragged, not blurred.
      let sum = 0;
      for (let t = 0; t < TERRAIN_COUNT; t++) {
        let v = sample(field, field.weights, x, z, TERRAIN_COUNT, t);
        if (v > 0.01) {
          v = v * v * Math.exp(3.2 * (noise(x * 5 + t * 13.1, z * 5 - t * 7.7, 200 + t) - 0.5) + 1.6 * (fine - 0.5));
        } else v = 0;
        w[t] = v;
        sum += v;
      }
      let c: Col = [0, 0, 0];
      for (let t = 0; t < TERRAIN_COUNT; t++) {
        const v = (w[t] as number) / sum;
        if (v < 0.01) continue;
        const tc = terrainColour(t, x, z, patch, fine, wx, wz);
        c[0] += tc[0] * v;
        c[1] += tc[1] * v;
        c[2] += tc[2] * v;
      }
      const h = sample(field, field.height, x, z);
      const dr = sample(field, field.river, x, z);
      // Wet bank, then the river bed (the water surface tints it further).
      const wet = smoothstep(WATER_Y + 0.07, WATER_Y + 0.005, h) * smoothstep(1.2, 0.5, dr);
      c = mix(c, E.wetEarth, wet * 0.75);
      if (h < WATER_Y) {
        let ford = 0;
        for (const f of FORDS) ford = Math.max(ford, smoothstep(0.62, 0.42, Math.hypot(x - f[0], z - f[1])));
        const stones = noise(x * 30, z * 30, 150);
        const bed = mix(mix(E.soilDark, E.wetEarth, 0.5), E.pebbles, ford * (0.15 + 0.3 * stones));
        c = mix(c, bed, smoothstep(WATER_Y, WATER_Y - 0.04, h));
      }
      // Footpaths and yards of bare earth.
      const dp = sample(field, field.path, x, z);
      if (dp < 0.15) {
        const pathW = 0.06 + 0.035 * (noise(x * 3, z * 3, 160) - 0.5) + 0.02 * (fine - 0.5);
        const onPath = smoothstep(pathW + 0.03, pathW - 0.015, dp);
        c = mix(c, mix(E.bareEarth, E.tamped, smoothstep(0.03, 0, dp) * 0.5), onPath * 0.9);
      }
      const dy = sample(field, field.yard, x, z);
      if (dy < 0.4) {
        const yardW = 0.16 + 0.12 * (fbm(x * 2.5, z * 2.5, 161, 2) - 0.5);
        const inYard = smoothstep(yardW + 0.06, yardW - 0.04, dy);
        c = mix(c, mix(E.bareEarth, E.tamped, fine * 0.5), inYard * 0.85);
      }
      // The tar seep's stain on the ground round it, in irregular tongues.
      const dt = Math.hypot(x - tar[0], z - tar[1]);
      if (dt < 1.2) {
        const tongue = 0.62 + 0.25 * (fbm(x * 2.2, z * 2.2, 170, 3) - 0.5) * 2;
        c = mix(c, PALETTE.tar.stain, smoothstep(tongue, tongue - 0.25, dt) * 0.8);
      }
      const k = (j * W + i) * 4;
      data[k] = Math.max(0, Math.min(255, c[0]));
      data[k + 1] = Math.max(0, Math.min(255, c[1]));
      data[k + 2] = Math.max(0, Math.min(255, c[2]));
      data[k + 3] = 255;
    }
  }
  // Soft contact shade under trees and houses (light that the sky cannot reach).
  for (const s of shades) {
    const ci = ((s.x - GROUND_RECT.x0) / (GROUND_RECT.x1 - GROUND_RECT.x0)) * W;
    const cj = ((s.z - GROUND_RECT.z0) / (GROUND_RECT.z1 - GROUND_RECT.z0)) * H;
    const rp = s.r * TEXELS_PER_UNIT;
    for (let j = Math.max(0, Math.floor(cj - rp)); j <= Math.min(H - 1, Math.ceil(cj + rp)); j++) {
      for (let i = Math.max(0, Math.floor(ci - rp)); i <= Math.min(W - 1, Math.ceil(ci + rp)); i++) {
        const d = Math.hypot(i - ci, j - cj) / rp;
        if (d >= 1) continue;
        const f = 1 - s.k * (1 - d * d) * (1 - d * d);
        const k = (j * W + i) * 4;
        data[k] = (data[k] as number) * f;
        data[k + 1] = (data[k + 1] as number) * f;
        data[k + 2] = (data[k + 2] as number) * f;
      }
    }
  }
  const texture = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return { texture, width: W, height: H, millis: performance.now() - started };
}

export function groundMesh(field: Field, texture: THREE.Texture): THREE.Mesh {
  const { nx, nz, step } = field;
  const pos = new Float32Array(nx * nz * 3);
  const uv = new Float32Array(nx * nz * 2);
  const W = GROUND_RECT.x1 - GROUND_RECT.x0;
  const Hh = GROUND_RECT.z1 - GROUND_RECT.z0;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const x = GROUND_RECT.x0 + i * step;
      const z = GROUND_RECT.z0 + j * step;
      pos[k * 3] = x;
      pos[k * 3 + 1] = field.height[k] as number;
      pos[k * 3 + 2] = z;
      uv[k * 2] = (x - GROUND_RECT.x0) / W;
      uv[k * 2 + 1] = (z - GROUND_RECT.z0) / Hh;
    }
  }
  const index = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let n = 0;
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      // Alternate the diagonal so that no long straight seams run across the relief.
      if (((i + j) & 1) === 0) index.set([a, c, b, b, c, d], n);
      else index.set([a, c, d, a, d, b], n);
      n += 6;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.96, metalness: 0 });
  patchGround(mat);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'ground';
  return mesh;
}

/** Deterministic yes/no for scattering. */
export const chance = (x: number, z: number, seed: number): number => hash2(Math.round(x * 1000), Math.round(z * 1000), seed);
