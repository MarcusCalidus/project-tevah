/**
 * The river: one band of water along the art's river course, lying in the carved bed. Its colour
 * deepens with the water's depth, it is clear at the edge where the wet bed shows through, it
 * reflects a little sky, and a slow shimmer moves on it (stopped for reduced motion and for still
 * pictures; see shaders.ts).
 */

import { BackSide, BufferAttribute, BufferGeometry, Color, Mesh, MeshBasicMaterial, MeshStandardMaterial, PMREMGenerator, Scene, SphereGeometry } from 'three';
import type { Texture, WebGLRenderer } from 'three';
import { riverCourse } from '../art/placement.ts';
import type { GameMap } from '../sim/index.ts';
import type { HeightGrid } from './heights.ts';
import { patchWater } from './shaders.ts';
import { tone } from './standins.ts';

const ACROSS = 9;
/**
 * The most light the sun's glint may add to the water (linear, before tone mapping; render/shaders.ts
 * `shineCap` eases the glint into it). Looking towards the sun (yaw 135) the glint of the smooth
 * surface under a sun of 5.5 had turned the river white with blue blobs, like ice (the sweep of
 * 2026-12-15); under this ceiling it stays a shine on blue water from every side, and a faint glint
 * (looking away from the sun, as from the north) is left nearly as it was.
 */
export const WATER_GLINT = 0.08;
/** How far the band reaches beyond the water's width on each side (it fades out where the land rises above it). */
const OVERLAP = 0.09;

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export function riverMesh(map: GameMap, heights: HeightGrid, env: Texture | null): Mesh {
  const mat = new MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.1, metalness: 0, envMap: env, envMapIntensity: 0.55, depthWrite: false });
  patchWater(mat, WATER_GLINT);
  const mesh = new Mesh(riverGeometry(map, heights), mat);
  mesh.name = 'river';
  mesh.renderOrder = 1;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * The river's surface on the land as it is shown (built again when it changes, render/index.ts): it
 * lies in its channel, which the plain does not lay level on shown land (fields.ts plainOf).
 */
export function riverGeometry(map: GameMap, heights: HeightGrid): BufferGeometry {
  const course = riverCourse(map);
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const shallow = tone('shallows', 'shade').lerp(tone('water', 'base'), 0.3);
  const deep = tone('water', 'deep');
  const c = new Color();
  for (const river of course.rivers) {
    if (river.length < 2) continue;
    const smooth = riverLevels(river, heights);
    const start = pos.length / 3;
    river.forEach((p, i) => {
      const a = river[Math.max(0, i - 1)] as typeof p;
      const b = river[Math.min(river.length - 1, i + 1)] as typeof p;
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / len;
      const nz = (b.x - a.x) / len;
      const level = smooth[i] as number;
      const reach = p.width / 2 + OVERLAP;
      for (let k = 0; k < ACROSS; k++) {
        const t = (k / (ACROSS - 1)) * 2 - 1;
        const x = p.x + nx * t * reach;
        const z = p.y + nz * t * reach;
        const ground = heights.at(x, z);
        const depth = level - ground;
        pos.push(x, level, z);
        c.copy(shallow).lerp(deep, smoothstep(0.0, 0.04, depth));
        const alpha = smoothstep(-0.002, 0.006, depth) * (0.42 + 0.45 * smoothstep(0.004, 0.032, depth));
        col.push(c.r, c.g, c.b, alpha);
      }
    });
    for (let i = 0; i + 1 < river.length; i++) {
      for (let k = 0; k + 1 < ACROSS; k++) {
        const a = start + i * ACROSS + k;
        const b = a + 1;
        const d = a + ACROSS;
        const e = d + 1;
        // Wound so that the face looks up (counter-clockwise seen from above).
        idx.push(a, b, d, b, e, d);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('color', new BufferAttribute(new Float32Array(col), 4));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // A level surface: point every normal straight up (the bends would tilt them).
  const n = geo.getAttribute('normal');
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  geo.computeBoundingSphere();
  return geo;
}

/** The water's level along a river (world y per point): a little under the banks, a little over the bed, smoothed along the river. */
export function riverLevels(river: readonly { x: number; y: number; width: number }[], heights: Pick<HeightGrid, 'at'>): number[] {
  const levels = river.map((p, i) => {
    const a = river[Math.max(0, i - 1)] as typeof p;
    const b = river[Math.min(river.length - 1, i + 1)] as typeof p;
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / len;
    const nz = (b.x - a.x) / len;
    const bed = heights.at(p.x, p.y);
    const half = p.width / 2;
    const bank = Math.min(heights.at(p.x + nx * half * 1.05, p.y + nz * half * 1.05), heights.at(p.x - nx * half * 1.05, p.y - nz * half * 1.05));
    return Math.max(bed + 0.035, Math.min(bank - 0.004, bed + 0.07));
  });
  const smooth = levels.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let k = -4; k <= 4; k++) {
      const v = levels[i + k];
      if (v !== undefined) {
        sum += v;
        n++;
      }
    }
    return sum / n;
  });
  return smooth;
}

/** A sky to reflect: a dome in the palette's sky tones, rendered once into an environment map. */
export function skyEnvironment(renderer: WebGLRenderer): Texture {
  const scene = new Scene();
  const geo = new SphereGeometry(10, 32, 16);
  const pos = geo.getAttribute('position');
  const cols: number[] = [];
  const zenith = tone('sky', 'base');
  const haze = tone('sky', 'pale');
  const ground = tone('earth', 'shade');
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 10;
    if (y >= 0) c.copy(haze).lerp(zenith, Math.pow(y, 0.6));
    else c.copy(haze).lerp(ground, Math.min(1, -y * 4));
    cols.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new BufferAttribute(new Float32Array(cols), 3));
  const mat = new MeshBasicMaterial({ vertexColors: true, side: BackSide });
  scene.add(new Mesh(geo, mat));
  const pmrem = new PMREMGenerator(renderer);
  const env = pmrem.fromScene(scene, 0).texture;
  pmrem.dispose();
  geo.dispose();
  mat.dispose();
  return env;
}
