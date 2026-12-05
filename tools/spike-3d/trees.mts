/**
 * Resinous wood. Each conifer is a trunk with irregular, drooping bough masses that hang off it at
 * uneven heights and sides, never a stack of cones or tiers. A few variants are built in code and
 * instanced; every instance differs again in height, lean, fullness and turn by a hash of its place.
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE } from './palette.mts';
import type { Rgb } from './palette.mts';
import { hash2, noise, rng } from './noise.mts';
import { GROUND_RECT, SAMPLE_RECT, T, centre, forestState, hexAt, heightAt, sample, weightAt } from './world.mts';
import type { Field } from './world.mts';
import type { Shade } from './ground.mts';
import { patchObject } from './mapshader.mts';

const FO = PALETTE.forest;

function paint(geo: THREE.BufferGeometry, colour: (p: THREE.Vector3, n: THREE.Vector3) => Rgb | [number, number, number]): void {
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  const col = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    const rgb = colour(p, n);
    c.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

const mixRgb = (a: Rgb, b: Rgb, t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * One bough mass: a lump that reaches out from the trunk towards `azimuth`, with its outer end
 * hanging down and a ragged outline.
 */
let LOW_DETAIL = false;

function boughMass(rand: () => number, reach: number, thick: number, azimuth: number, droop: number, seed: number): THREE.BufferGeometry {
  // Small masses need fewer triangles: at the size they are drawn the difference does not show.
  // The far-zoom variant uses the coarse mass everywhere.
  const g = new THREE.IcosahedronGeometry(1, reach > 0.075 && !LOW_DETAIL ? 1 : 0);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const m = mergeVertices(g);
  const pos = m.getAttribute('position');
  const v = new THREE.Vector3();
  const ca = Math.cos(azimuth);
  const sa = Math.sin(azimuth);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // Ragged outline: each direction pushed in or out.
    const rough = 0.7 + 0.6 * noise(v.x * 2.1 + v.y * 2.3 + seed, v.z * 2.3 - v.y * 1.7, seed);
    v.multiplyScalar(rough);
    // Long towards the azimuth, shorter across it.
    let along = v.x * ca + v.z * sa;
    const across = -v.x * sa + v.z * ca;
    along = along * reach * (along > 0 ? 1.1 : 0.45);
    let y = v.y * thick;
    // The outer end hangs down.
    const out = Math.max(0, along) / reach;
    y -= droop * out * out * reach;
    if (y < 0) y *= 0.8;
    const w = across * reach * 0.7;
    pos.setXYZ(i, along * ca - w * sa, y, along * sa + w * ca);
  }
  m.computeVertexNormals();
  const shade = 0.86 + 0.28 * rand();
  const warm = rand() * 0.3;
  paint(m, (p, n) => {
    const tip = Math.min(1, Math.hypot(p.x, p.z) / (reach * 1.1));
    const under = n.y < -0.15 ? 0.6 : 0;
    let c = mixRgb(FO.bough, FO.boughTip, Math.max(0, tip - 0.5) * 0.9 + warm * Math.max(0, n.y) * 0.5);
    c = mixRgb(c, FO.boughDeep, Math.max(under, 0.4 - tip * 0.5));
    return [c[0] * shade, c[1] * shade, c[2] * shade];
  });
  return m;
}

function trunk(height: number, r0: number, r1: number, bend: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, height, LOW_DETAIL ? 4 : 6, LOW_DETAIL ? 2 : 5, true);
  g.translate(0, height / 2, 0);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = y / height;
    pos.setX(i, pos.getX(i) + bend * Math.sin(t * 2.2 + seed) * t);
    pos.setZ(i, pos.getZ(i) + bend * 0.6 * Math.sin(t * 1.7 + seed * 2) * t);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  paint(g, (p) => mixRgb(FO.barkDark, FO.bark, Math.min(1, 0.3 + p.y * 0.8)));
  return g;
}

const trunkX = (t: number, bend: number, seed: number): number => bend * Math.sin(t * 2.2 + seed) * t;
const trunkZ = (t: number, bend: number, seed: number): number => bend * 0.6 * Math.sin(t * 1.7 + seed * 2) * t;

/**
 * A fir- or cypress-like conifer of height 1. Many small hanging bough masses at random heights and
 * sides, pushed off the trunk's axis, inside a ragged, nearly columnar outline with a blunt, uneven
 * top: no tiers, no stacked cones and no spike on top (together those make the Christmas-tree
 * picture). The trunk shows below the lowest boughs, which start at a different height on every
 * variant.
 */
function firVariant(seed: number): THREE.BufferGeometry {
  const rand = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const bend = 0.012 + 0.02 * rand();
  parts.push(trunk(0.9, 0.03, 0.008, bend, seed));
  const low = 0.12 + 0.26 * rand();
  const fullness = 0.85 + 0.3 * rand();
  const count = 16 + Math.floor(rand() * 5);
  const top = 0.88 + 0.06 * rand();
  const heights = Array.from({ length: count }, () => low + (top - low) * Math.pow(rand(), 0.8)).sort((a, b) => a - b);
  heights.forEach((t, i) => {
    const az = rand() * Math.PI * 2;
    const u = (t - low) / (top - low);
    // Nearly columnar, rounding off only near the top.
    const envelope = (0.07 + 0.17 * (1 - Math.pow(u, 2.6)) + 0.04 * (1 - u)) * fullness;
    const reach = envelope * (0.5 + 0.55 * rand());
    const thick = reach * (0.45 + 0.25 * rand()) + 0.014;
    const droop = 0.4 + 0.5 * rand();
    const side = reach * 0.35 * rand();
    const sa = rand() * Math.PI * 2;
    const cx = trunkX(t, bend, seed) + Math.cos(sa) * side;
    const cz = trunkZ(t, bend, seed) + Math.sin(sa) * side;
    parts.push(boughMass(rand, reach, thick, az, droop, seed * 13 + i).translate(cx, t * 0.95, cz));
  });
  // A blunt, rounded top that leans to one side.
  const lean = rand() * Math.PI * 2;
  parts.push(
    boughMass(rand, 0.06, 0.055, lean, 0.1, seed * 19).translate(
      trunkX(top, bend, seed) + Math.cos(lean) * 0.02,
      top * 0.95 + 0.02,
      trunkZ(top, bend, seed) + Math.sin(lean) * 0.02,
    ),
  );
  return mergeGeometries(parts.map((p) => p.toNonIndexed()));
}

/**
 * A pine-like conifer: the trunk bare for half its height, then a crown of a few rounded clumps
 * held out at different heights and sides, so the top is an uneven cloud, not a fan.
 */
function pineVariant(seed: number): THREE.BufferGeometry {
  const rand = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const bend = 0.025 + 0.03 * rand();
  parts.push(trunk(0.92, 0.03, 0.01, bend, seed));
  const low = 0.36 + 0.1 * rand();
  const clumps = 5 + Math.floor(rand() * 2);
  let az = rand() * Math.PI * 2;
  for (let c = 0; c < clumps; c++) {
    const t = low + ((0.92 - low) * (c + 0.3 * rand())) / clumps;
    az += 2.0 + rand() * 1.8;
    const off = c === clumps - 1 ? 0.01 : 0.05 + 0.08 * rand() * (1 - (t - low));
    const cx = trunkX(t, bend, seed) + Math.cos(az) * off;
    const cz = trunkZ(t, bend, seed) + Math.sin(az) * off;
    const size = (0.09 + 0.05 * rand()) * (c === clumps - 1 ? 0.8 : 1);
    for (let k = 0; k < 3; k++) {
      const a = az + (k - 1) * 1.6 + rand() * 0.6;
      const reach = size * (0.7 + 0.4 * rand());
      parts.push(
        boughMass(rand, reach, reach * (0.55 + 0.2 * rand()), a, 0.15 + 0.2 * rand(), seed * 23 + c * 5 + k).translate(
          cx + Math.cos(a) * size * 0.25,
          t * 0.92 + (rand() - 0.5) * 0.04,
          cz + Math.sin(a) * size * 0.25,
        ),
      );
    }
  }
  // Dead stubs of lower branches would make a cross with the trunk: left out on purpose.
  return mergeGeometries(parts.map((p) => p.toNonIndexed()));
}

function stumpGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.03, 0.038, 0.05, 7, 1, false);
  g.translate(0, 0.022, 0);
  // Slant the cut a little.
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0.03) pos.setY(i, pos.getY(i) + pos.getX(i) * 0.25);
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  paint(g, (p, n) => (n.y > 0.7 && p.y > 0.03 ? PALETTE.earth.cutWood : FO.bark));
  return g;
}

function lumpGeometry(seed: number, colour: (p: THREE.Vector3, n: THREE.Vector3) => Rgb | [number, number, number], flat: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const m = mergeVertices(g);
  const pos = m.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.multiplyScalar(0.7 + 0.6 * noise(v.x * 1.8 + seed, v.z * 1.8 + v.y * 1.3, seed));
    v.y = v.y * flat + flat * 0.6;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  m.computeVertexNormals();
  paint(m, colour);
  return m;
}

export interface Plant {
  readonly kind: 'fir' | 'pine' | 'stump' | 'shrub' | 'rock';
  readonly variant: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly h: number;
  readonly wide: number;
  readonly yaw: number;
  readonly leanX: number;
  readonly leanZ: number;
}

const FIR_VARIANTS = 7;
const TAR = centre(7, 14);
const PINE_VARIANTS = 3;

/** Where trees, stumps, shrubs and rocks stand. Deterministic. */
export function placePlants(field: Field): Plant[] {
  const out: Plant[] = [];
  const spacing = 0.21;
  const x0 = Math.max(GROUND_RECT.x0, SAMPLE_RECT.x0 - 0.9);
  const x1 = Math.min(GROUND_RECT.x1, SAMPLE_RECT.x1 + 0.9);
  const z0 = Math.max(GROUND_RECT.z0, SAMPLE_RECT.z0 - 0.9);
  const z1 = Math.min(GROUND_RECT.z1, SAMPLE_RECT.z1 + 0.9);
  for (let gz = 0; z0 + gz * spacing < z1; gz++) {
    for (let gx = 0; x0 + gx * spacing < x1; gx++) {
      const r = (k: number): number => hash2(gx, gz, 900 + k);
      const x = x0 + (gx + 0.15 + 0.7 * r(0)) * spacing + (gz & 1 ? spacing * 0.5 : 0);
      const z = z0 + (gz + 0.15 + 0.7 * r(1)) * spacing;
      const forest = weightAt(field, T.forest, x, z);
      const hill = weightAt(field, T.hill, x, z);
      const plain = weightAt(field, T.plain, x, z) + weightAt(field, T.water, x, z) * 0.5;
      const dr = sample(field, field.river, x, z);
      const dp = sample(field, field.path, x, z);
      const dy = sample(field, field.yard, x, z);
      if (dr < 0.62 || dp < 0.1 || dy < 0.18) continue;
      // Nothing grows in the tar seep.
      if (Math.hypot(x - TAR[0], z - TAR[1]) < 0.6) continue;
      const y = heightAt(field, x, z);
      const [col, row] = hexAt(x + sample(field, field.warpX, x, z), z + sample(field, field.warpZ, x, z));
      const state = forestState(col, row);
      const pick = r(2);
      // Lone trees are always firs: a pine standing alone, seen from above, reads as a palm.
      const isPine = r(3) < 0.28 && forest > 0.5;
      const tree = (scale: number): Plant => ({
        kind: isPine ? 'pine' : 'fir',
        variant: Math.floor(r(4) * (isPine ? PINE_VARIANTS : FIR_VARIANTS)),
        x,
        y: y - 0.01,
        z,
        h: scale * (0.46 + 0.3 * r(5)),
        wide: 0.8 + 0.45 * r(6),
        yaw: r(7) * Math.PI * 2,
        leanX: (r(8) - 0.5) * 0.12,
        leanZ: (r(9) - 0.5) * 0.12,
      });
      if (forest > 0.5) {
        if (state === 'full') {
          if (pick < 0.86) out.push(tree(1));
        } else if (state === 'thinned') {
          if (pick < 0.32) out.push(tree(1));
          else if (pick < 0.72) out.push({ ...tree(1), kind: 'stump', variant: 0, h: 0.8 + 0.5 * r(5), wide: 0.8 + 0.5 * r(6), leanX: 0, leanZ: 0 });
        } else {
          if (pick < 0.07) out.push(tree(0.9));
          else if (pick < 0.62) out.push({ ...tree(1), kind: 'stump', variant: 0, h: 0.8 + 0.5 * r(5), wide: 0.8 + 0.5 * r(6), leanX: 0, leanZ: 0 });
        }
      } else if (forest > 0.2) {
        // The forest thins out into the open ground: a ragged edge, not a wall.
        if (pick < forest * 0.9 && state === 'full') out.push(tree(0.85));
      } else if (plain > 0.6 && pick < 0.012) {
        out.push(tree(0.8));
      } else if ((plain > 0.5 || hill > 0.5) && pick < (hill > 0.5 ? 0.04 : 0.02)) {
        out.push({ ...tree(1), kind: 'shrub', variant: Math.floor(r(4) * 3), h: 0.035 + 0.03 * r(5), wide: 0.04 + 0.035 * r(6) });
      } else if (hill > 0.6 && pick > 0.955) {
        out.push({ ...tree(1), kind: 'rock', variant: Math.floor(r(4) * 3), y: y - 0.015, h: 0.03 + 0.04 * r(5), wide: 0.05 + 0.08 * r(6), leanX: 0, leanZ: 0 });
      }
    }
  }
  return out;
}

/** Soft contact shade under each tree, painted into the ground. */
export function plantShades(plants: readonly Plant[]): Shade[] {
  return plants
    .filter((p) => p.kind === 'fir' || p.kind === 'pine' || p.kind === 'shrub')
    .map((p) => ({ x: p.x, z: p.z, r: p.kind === 'shrub' ? p.wide * 1.3 : p.h * 0.32 * p.wide, k: p.kind === 'shrub' ? 0.25 : 0.38 }));
}

/** Instanced meshes with a near and a far geometry; the far one is used at far zoom classes. */
export interface PlantMeshes {
  readonly group: THREE.Object3D;
  setDetail(far: boolean): void;
}

const CHUNKS_X = 3;
const CHUNKS_Z = 2;

export function plantMeshes(plants: readonly Plant[]): PlantMeshes {
  const group = new THREE.Group();
  group.name = 'plants';
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  // Needle texture: a fine dark-light break-up of every bough mass, faded out before it can shimmer.
  patchObject(material, 0.55);
  const build = (far: boolean): { kind: Plant['kind']; geos: THREE.BufferGeometry[] }[] => {
    LOW_DETAIL = far;
    const out = [
      { kind: 'fir' as const, geos: Array.from({ length: FIR_VARIANTS }, (_, i) => firVariant(101 + i * 7)) },
      { kind: 'pine' as const, geos: Array.from({ length: PINE_VARIANTS }, (_, i) => pineVariant(301 + i * 11)) },
      { kind: 'stump' as const, geos: [stumpGeometry()] },
      {
        kind: 'shrub' as const,
        geos: [0, 1, 2].map((s) =>
          lumpGeometry(
            500 + s,
            (p, n) => {
              const c = mixRgb(FO.boughDeep, FO.shrub, Math.min(1, 0.4 + n.y * 0.6));
              return mixRgb(c, PALETTE.earth.grassDry, p.y > 0.9 ? 0.2 : 0);
            },
            0.6,
          ),
        ),
      },
      {
        kind: 'rock' as const,
        geos: [0, 1, 2].map((s) => lumpGeometry(600 + s, (_p, n) => mixRgb(PALETTE.earth.rock, [170, 162, 146], Math.max(0, n.y) * 0.6), 0.5)),
      },
    ];
    LOW_DETAIL = false;
    return out;
  };
  const near = build(false);
  const farKinds = build(true);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const t = new THREE.Vector3();
  const tint = new THREE.Color();
  const swaps: { mesh: THREE.InstancedMesh; near: THREE.BufferGeometry; far: THREE.BufferGeometry }[] = [];
  // Instances are split into a few chunks of the map so that a close view culls what is off screen.
  const chunkOf = (p: Plant): number => {
    const cx = Math.min(CHUNKS_X - 1, Math.max(0, Math.floor(((p.x - GROUND_RECT.x0) / (GROUND_RECT.x1 - GROUND_RECT.x0)) * CHUNKS_X)));
    const cz = Math.min(CHUNKS_Z - 1, Math.max(0, Math.floor(((p.z - GROUND_RECT.z0) / (GROUND_RECT.z1 - GROUND_RECT.z0)) * CHUNKS_Z)));
    return cz * CHUNKS_X + cx;
  };
  near.forEach((k, ki) => {
    k.geos.forEach((geo, variant) => {
      for (let chunk = 0; chunk < CHUNKS_X * CHUNKS_Z; chunk++) {
        const list = plants.filter((p) => p.kind === k.kind && p.variant === variant && chunkOf(p) === chunk);
        if (list.length === 0) continue;
        const mesh = new THREE.InstancedMesh(geo, material, list.length);
        list.forEach((p, i) => {
          e.set(p.leanX, p.yaw, p.leanZ, 'YXZ');
          q.setFromEuler(e);
          if (k.kind === 'stump') s.set(p.wide, p.h, p.wide);
          else if (k.kind === 'shrub' || k.kind === 'rock') s.set(p.wide, p.h, p.wide * 0.85);
          else s.set(p.h * p.wide, p.h, p.h * p.wide);
          t.set(p.x, p.y, p.z);
          m.compose(t, q, s);
          mesh.setMatrixAt(i, m);
          // Each tree its own shade: some darker and bluer, some lighter and warmer.
          const v = hash2(Math.round(p.x * 1000), Math.round(p.z * 1000), 950);
          const w = hash2(Math.round(p.x * 1000), Math.round(p.z * 1000), 951);
          tint.setRGB(0.82 + 0.3 * v + 0.06 * w, 0.84 + 0.26 * v, 0.84 + 0.22 * v - 0.08 * w);
          mesh.setColorAt(i, tint);
        });
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        mesh.name = `${k.kind}-${variant}-${chunk}`;
        group.add(mesh);
        swaps.push({ mesh, near: geo, far: farKinds[ki]?.geos[variant] ?? geo });
      }
    });
  });
  return {
    group,
    setDetail(far: boolean) {
      for (const sw of swaps) sw.mesh.geometry = far ? sw.far : sw.near;
    },
  };
}
