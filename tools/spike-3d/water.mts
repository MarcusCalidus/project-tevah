/**
 * The river (one band of water over the carved channel, with a depth tint and an optional slow
 * shimmer) and the tar seep (a dark, dully glossy film in an irregular, lobed outline).
 */
import * as THREE from 'three';
import { PALETTE, unit } from './palette.mts';
import { hash2, noise, fbm, smoothstep } from './noise.mts';
import { FORDS, GROUND_RECT, RIVER_LINE, WATER_Y, centre, heightAt } from './world.mts';
import type { Field } from './world.mts';
import { patchObject, uniforms } from './mapshader.mts';

function srgbColour(c: readonly [number, number, number]): THREE.Color {
  return new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
}

export function riverMesh(field: Field, env: THREE.Texture | null): THREE.Mesh {
  const { nx, nz, step, height } = field;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const map = new Int32Array(nx * nz).fill(-1);
  const shallow = srgbColour(unit(PALETTE.sky.waterShallow));
  const deep = srgbColour(unit(PALETTE.sky.waterDeep));
  const c = new THREE.Color();
  const vertex = (i: number, j: number): number => {
    const k = j * nx + i;
    if ((map[k] as number) >= 0) return map[k] as number;
    const depth = WATER_Y - (height[k] as number);
    const x = GROUND_RECT.x0 + i * step;
    const z = GROUND_RECT.z0 + j * step;
    pos.push(x, WATER_Y, z);
    c.copy(shallow).lerp(deep, smoothstep(0.02, 0.26, depth));
    // Clear at the edge (the wet bed shows through), deeper water is more opaque.
    const alpha = smoothstep(-0.005, 0.05, depth) * 0.45 + smoothstep(0.05, 0.24, depth) * 0.47;
    col.push(c.r, c.g, c.b, alpha);
    map[k] = pos.length / 3 - 1;
    return map[k] as number;
  };
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const k = j * nx + i;
      const hs = [height[k], height[k + 1], height[k + nx], height[k + nx + 1]] as number[];
      // Water only in the river's channel: other hollows (the tar seep) stay dry.
      if (Math.min(...hs) > WATER_Y + 0.005 || (field.river[k] as number) > 1.0) continue;
      const a = vertex(i, j);
      const b = vertex(i + 1, j);
      const cc = vertex(i, j + 1);
      const d = vertex(i + 1, j + 1);
      idx.push(a, cc, b, b, cc, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    transparent: true,
    roughness: 0.16,
    metalness: 0,
    envMap: env,
    envMapIntensity: 0.5,
    depthWrite: false,
  });
  patchObject(mat);
  const objectPatch = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    objectPatch(shader, renderer);
    shader.uniforms['uTime'] = uniforms.uTime;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        {
          // Slow shimmer: two drifting ripple fields bend the normal; uTime stands still when the
          // device asks for reduced motion.
          vec2 p = vWorld.xz;
          float t = uTime;
          float r1 = sin(p.x * 9.0 + p.y * 4.0 + t * 0.9) + sin(p.x * 4.0 - p.y * 11.0 - t * 0.7);
          float r2 = sin(p.x * 23.0 - p.y * 17.0 + t * 1.3) * 0.5;
          vec3 bend = vec3(r1 * 0.035 + r2 * 0.02, 0.0, (r1 - r2) * 0.03);
          normal = normalize(normal + (viewMatrix * vec4(bend, 0.0)).xyz);
        }`,
      );
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'river';
  mesh.renderOrder = 1;
  mesh.receiveShadow = true;
  return mesh;
}

/** The tar seep: a few lobed films, a large one and two small ones, lying on the hollow. */
export function tarMesh(field: Field, env: THREE.Texture | null): THREE.Mesh {
  const [tx, tz] = centre(7, 14);
  const pools: [number, number, number, number][] = [
    [tx - 0.02, tz + 0.02, 0.3, 1],
  ];
  const pos: number[] = [];
  const idx: number[] = [];
  const rings = 8;
  const seg = 64;
  for (const [px, pz, rad, seed] of pools) {
    const level = heightAt(field, px, pz) + 0.012;
    const base = pos.length / 3;
    pos.push(px, level, pz);
    for (let r = 1; r <= rings; r++) {
      const f = r / rings;
      for (let s = 0; s < seg; s++) {
        const a = (s / seg) * Math.PI * 2;
        // A lobed, uneven outline: not round, so it can never read as a ring.
        const lobes = 1 + 0.28 * Math.sin(a * 3 + seed) + 0.16 * Math.sin(a * 5 + seed * 2) + 0.35 * (fbm(Math.cos(a) * 1.5 + seed, Math.sin(a) * 1.5, 80 + seed, 3) - 0.5);
        const rr = rad * f * lobes;
        const x = px + Math.cos(a) * rr * 1.15;
        const z = pz + Math.sin(a) * rr * 0.95;
        const ground = heightAt(field, x, z) + 0.004;
        // A liquid surface is level; at its edge it thins to a film on the ground.
        const y = r === rings ? ground - 0.001 : Math.max(ground, level - 0.01 * (1 - f) + 0.002 * noise(x * 20, z * 20, 81));
        pos.push(x, y, z);
      }
    }
    for (let s = 0; s < seg; s++) {
      const s1 = (s + 1) % seg;
      idx.push(base, base + 1 + s1, base + 1 + s);
      for (let r = 1; r < rings; r++) {
        const a = base + 1 + (r - 1) * seg + s;
        const b = base + 1 + (r - 1) * seg + s1;
        const c = base + 1 + r * seg + s;
        const d = base + 1 + r * seg + s1;
        idx.push(a, b, c, b, d, c);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshPhysicalMaterial({
    color: srgbColour(unit(PALETTE.tar.pool)),
    // A weak specular: seen from high up the sun's mirror image fell on the tar and turned it white.
    specularIntensity: 0.6,
    envMap: env,
    envMapIntensity: 0.22,
    // Dull gloss: a soft sheen and a faint sky reflection on near-black.
    roughness: 0.36,
    metalness: 0,
  });
  patchObject(mat);
  const objectPatch = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    objectPatch(shader, renderer);
    // Slow swells and wrinkles in the surface, so the sheen breaks up as on a thick liquid.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      /* glsl */ `#include <normal_fragment_maps>
      {
        vec2 p = vWorld.xz;
        float a = vnoise(p * 7.0) - 0.5;
        float b = vnoise(p * 19.0 + 4.0) - 0.5;
        vec3 bend = vec3(a * 0.25 + b * 0.12, 0.0, (b - a) * 0.2);
        normal = normalize(normal + (viewMatrix * vec4(bend, 0.0)).xyz);
      }`,
    );
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'tar';
  return mesh;
}

/** A sky to reflect: a gradient dome rendered once into an environment map. */
export function skyEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 32, 16);
  const pos = geo.getAttribute('position');
  const cols: number[] = [];
  const zen = srgbColour(unit(PALETTE.sky.zenith));
  const haze = srgbColour(unit(PALETTE.sky.haze));
  const ground = srgbColour(unit(PALETTE.sky.ground));
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 10;
    if (y >= 0) c.copy(haze).lerp(zen, Math.pow(y, 0.6));
    else c.copy(haze).lerp(ground, Math.min(1, -y * 4));
    cols.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(scene, 0).texture;
  pmrem.dispose();
  return env;
}

/** Stones in the fords: a crossing you can see. They lie across the flow, just above the water. */
export function fordStones(field: Field): THREE.InstancedMesh {
  const mats: THREE.Matrix4[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  FORDS.forEach(([fx, fz], f) => {
    // Local direction of the river at the ford, from the nearest stretch of its centre line.
    let best = 0;
    let bd = Infinity;
    RIVER_LINE.forEach(([x, z], i) => {
      const d = Math.hypot(x - fx, z - fz);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    const a = RIVER_LINE[Math.max(0, best - 3)] as readonly [number, number];
    const b = RIVER_LINE[Math.min(RIVER_LINE.length - 1, best + 3)] as readonly [number, number];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const across: [number, number] = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
    const along: [number, number] = [-across[1], across[0]];
    const [cx, cz] = RIVER_LINE[best] as readonly [number, number];
    for (let k = -14; k <= 14; k++) {
      for (let lane = -1; lane <= 1; lane++) {
        const j1 = hash2(k, lane, 300 + f);
        if (lane !== 0 && j1 < 0.55) continue;
        const t = k * 0.055 + (hash2(k, lane, 310 + f) - 0.5) * 0.03;
        const o = lane * 0.09 + (hash2(k, lane, 320 + f) - 0.5) * 0.05;
        const x = cx + across[0] * t + along[0] * o;
        const z = cz + across[1] * t + along[1] * o;
        if (heightAt(field, x, z) > WATER_Y - 0.005) continue;
        const sz = 0.022 + 0.018 * hash2(k, lane, 330 + f);
        q.setFromEuler(new THREE.Euler(0, hash2(k, lane, 340 + f) * 6, 0));
        m.compose(new THREE.Vector3(x, WATER_Y - 0.012, z), q, new THREE.Vector3(sz * 1.2, sz * 0.55, sz));
        mats.push(m.clone());
      }
    }
  });
  const g = new THREE.IcosahedronGeometry(1, 1);
  g.deleteAttribute('uv');
  const pos = g.getAttribute('position');
  const cols: number[] = [];
  const c1 = srgbColour(unit(PALETTE.earth.pebbles));
  const c2 = srgbColour(unit(PALETTE.earth.rock));
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const c = c1.clone().lerp(c2, Math.max(0, y));
    cols.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0 });
  patchObject(mat, 0.3);
  const mesh = new THREE.InstancedMesh(g, mat, mats.length);
  mats.forEach((mm, i) => mesh.setMatrixAt(i, mm));
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  mesh.name = 'stone';
  return mesh;
}
