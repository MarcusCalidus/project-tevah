/**
 * Plain dwellings (home, store, the settlement), the settlement's fence and the crops on the
 * fields. No temple, altar, idol, image or banner.
 *
 * Cross-shape care: the fence is a row of close-set stakes with no rail (a rail across a post is a
 * cross); doorways are dark openings with no frame; roofs are gabled along one ridge or flat, never
 * hipped (a hipped roof seen from above is an X).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE } from './palette.mts';
import type { Rgb } from './palette.mts';
import { hash2, noise } from './noise.mts';
import { GROUND_RECT, HOUSES, MAP, T, centre, fenceLoop, fieldStage, furrowAngle, hexAt, heightAt, sample, weightAt } from './world.mts';
import type { Field, House } from './world.mts';
import { FURROWS_PER_UNIT } from './ground.mts';
import type { Shade } from './ground.mts';
import { patchObject } from './mapshader.mts';

const E = PALETTE.earth;

function srgb(c: Rgb, k = 1): [number, number, number] {
  const col = new THREE.Color().setRGB((c[0] * k) / 255, (c[1] * k) / 255, (c[2] * k) / 255, THREE.SRGBColorSpace);
  return [col.r, col.g, col.b];
}

/** A geometry built from triangles with one colour each, flat-shaded. */
class Builder {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, colour: [number, number, number]): void {
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    for (let i = 0; i < 3; i++) this.col.push(...colour);
  }
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, colour: [number, number, number]): void {
    this.tri(a, b, c, colour);
    this.tri(a, c, d, colour);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

function house(field: Field, hs: House, seed: number): THREE.BufferGeometry {
  const b = new Builder();
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const hw = hs.w / 2;
  const hd = hs.d / 2;
  // Walls stand on the lowest ground under the footprint and reach a little into it.
  let base = Infinity;
  for (const [dx, dz] of [
    [-hw, -hd],
    [hw, -hd],
    [-hw, hd],
    [hw, hd],
  ] as const) {
    const c = Math.cos(hs.yaw);
    const s = Math.sin(hs.yaw);
    base = Math.min(base, heightAt(field, hs.x + dx * c - dz * s, hs.z + dx * s + dz * c));
  }
  const y0 = base - 0.03;
  const y1 = base + hs.h;
  const tint = 0.94 + 0.1 * hash2(seed, 1, 3);
  const wall = srgb(E.wall, tint);
  const wallShade = srgb(E.wallShade, tint);
  const p = [v(-hw, y0, -hd), v(hw, y0, -hd), v(hw, y0, hd), v(-hw, y0, hd)];
  const q = [v(-hw, y1, -hd), v(hw, y1, -hd), v(hw, y1, hd), v(-hw, y1, hd)];
  b.quad(p[3] as THREE.Vector3, p[2] as THREE.Vector3, q[2] as THREE.Vector3, q[3] as THREE.Vector3, wall); // south
  b.quad(p[1] as THREE.Vector3, p[0] as THREE.Vector3, q[0] as THREE.Vector3, q[1] as THREE.Vector3, wallShade); // north
  b.quad(p[2] as THREE.Vector3, p[1] as THREE.Vector3, q[1] as THREE.Vector3, q[2] as THREE.Vector3, wallShade); // east
  b.quad(p[0] as THREE.Vector3, p[3] as THREE.Vector3, q[3] as THREE.Vector3, q[0] as THREE.Vector3, wall); // west
  // A doorway on the south side: a dark opening, no frame, set off the middle.
  const door = srgb(E.doorway);
  const dx = hw * (0.25 + 0.3 * hash2(seed, 2, 3)) * (hash2(seed, 3, 3) > 0.5 ? 1 : -1);
  const dw = Math.min(0.035, hw * 0.3);
  const dh = Math.min(hs.h * 0.7, 0.085);
  b.quad(v(dx - dw, base, hd + 0.002), v(dx + dw, base, hd + 0.002), v(dx + dw, base + dh, hd + 0.002), v(dx - dw, base + dh, hd + 0.002), door);
  const thatch = (k: number): [number, number, number] => srgb(E.thatch, k * (0.94 + 0.12 * hash2(seed, 4, 3)));
  if (hs.roof === 'gable') {
    // Ridge along the long side; gable ends are wall.
    const o = 0.03;
    const ridge = y1 + hs.d * 0.42;
    const r0 = v(-hw - o, ridge, 0);
    const r1 = v(hw + o, ridge, 0);
    const n0 = v(-hw - o, y1 - 0.012, -hd - o);
    const n1 = v(hw + o, y1 - 0.012, -hd - o);
    const s0 = v(-hw - o, y1 - 0.012, hd + o);
    const s1 = v(hw + o, y1 - 0.012, hd + o);
    // Roof in a few strips, each a slightly different straw, so it is not one flat plane of colour.
    const strips = 4;
    for (let i = 0; i < strips; i++) {
      const a = i / strips;
      const c = (i + 1) / strips;
      const k = 0.92 + 0.14 * noise(i * 1.7, seed, 9);
      b.quad(s0.clone().lerp(r0, a), s1.clone().lerp(r1, a), s1.clone().lerp(r1, c), s0.clone().lerp(r0, c), thatch(k));
      b.quad(n1.clone().lerp(r1, a), n0.clone().lerp(r0, a), n0.clone().lerp(r0, c), n1.clone().lerp(r1, c), thatch(k * 0.92));
    }
    // Underside of the eaves, so the roof has thickness from a low camera.
    b.quad(s1, s0, v(-hw - o, y1 - 0.02, hd + o), v(hw + o, y1 - 0.02, hd + o), thatch(0.6));
    b.quad(n0, n1, v(hw + o, y1 - 0.02, -hd - o), v(-hw - o, y1 - 0.02, -hd - o), thatch(0.6));
    b.tri(v(-hw, y1, hd), v(-hw, ridge - 0.02, 0), v(-hw, y1, -hd), wall);
    b.tri(v(hw, y1, -hd), v(hw, ridge - 0.02, 0), v(hw, y1, hd), wallShade);
  } else {
    // A flat roof of packed earth with a low lip.
    const o = 0.015;
    const t = y1 + 0.02;
    const roof = srgb(E.soil, 1.1 * tint);
    const lip = srgb(E.soil, 0.85 * tint);
    b.quad(v(-hw - o, t, hd + o), v(hw + o, t, hd + o), v(hw + o, t, -hd - o), v(-hw - o, t, -hd - o), roof);
    b.quad(v(-hw - o, y1, hd + o), v(hw + o, y1, hd + o), v(hw + o, t, hd + o), v(-hw - o, t, hd + o), lip);
    b.quad(v(hw + o, y1, -hd - o), v(-hw - o, y1, -hd - o), v(-hw - o, t, -hd - o), v(hw + o, t, -hd - o), lip);
    b.quad(v(hw + o, y1, hd + o), v(hw + o, y1, -hd - o), v(hw + o, t, -hd - o), v(hw + o, t, hd + o), lip);
    b.quad(v(-hw - o, y1, -hd - o), v(-hw - o, y1, hd + o), v(-hw - o, t, hd + o), v(-hw - o, t, -hd - o), lip);
  }
  const g = b.geometry();
  g.rotateY(-hs.yaw);
  g.translate(hs.x, 0, hs.z);
  return g;
}

/** Close-set stakes of uneven height, leaning a little. No rail runs across them. */
function fence(field: Field): THREE.BufferGeometry {
  const loop = fenceLoop();
  const parts: THREE.BufferGeometry[] = [];
  const stake = new THREE.CylinderGeometry(0.006, 0.008, 1, 5, 1, false);
  stake.translate(0, 0.5, 0);
  stake.deleteAttribute('uv');
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  loop.forEach(([x, z], i) => {
    const h = 0.055 + 0.03 * hash2(i, 1, 41);
    const g = stake.clone();
    e.set((hash2(i, 2, 41) - 0.5) * 0.15, 0, (hash2(i, 3, 41) - 0.5) * 0.15);
    q.setFromEuler(e);
    m.compose(new THREE.Vector3(x, heightAt(field, x, z) - 0.01, z), q, new THREE.Vector3(1, h, 1));
    g.applyMatrix4(m);
    const n = g.getAttribute('position').count;
    const k = 0.85 + 0.3 * hash2(i, 4, 41);
    const c = srgb(E.stakes, k);
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => c).flat(), 3));
    parts.push(g.toNonIndexed());
  });
  return mergeGeometries(parts);
}

export function buildingMeshes(field: Field): THREE.Object3D {
  const parts = HOUSES.map((h, i) => house(field, { ...h, w: h.w * 1.2, d: h.d * 1.2, h: h.h * 1.15 }, i + 1));
  // toNonIndexed keeps normals; the fence gets its own normals.
  const f = fence(field);
  f.computeVertexNormals();
  const merged = mergeGeometries([...parts, f]);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: false });
  patchObject(material, 0.3);
  const mesh = new THREE.Mesh(merged, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'buildings';
  return mesh;
}

export function houseShades(): Shade[] {
  return HOUSES.map((h) => ({ x: h.x, z: h.z, r: Math.max(h.w, h.d) * 0.85, k: 0.3 }));
}

/**
 * Crops standing in rows on growing and ripe fields: each row is one ragged ridge (a low tent of
 * two sloped strips with a jagged crest), broken into clumps where the crop is thin. The rows lie
 * on the painted furrow ridges.
 */
export function cropMeshes(field: Field): THREE.Object3D {
  const group = new THREE.Group();
  group.name = 'crops';
  const builders: Record<'growing' | 'ripe', { pos: number[]; col: number[] }> = { growing: { pos: [], col: [] }, ripe: { pos: [], col: [] } };
  const look = {
    growing: { height: 0.02, half: 0.022, base: srgb(E.grassLush, 0.8), top: srgb(E.sprout), gaps: 0.42 },
    ripe: { height: 0.028, half: 0.036, base: srgb(E.ripeDark, 0.75), top: srgb(E.ripe, 1.05), gaps: 0.2 },
  };
  const STEP = 0.03;
  for (const idx of MAP.fields) {
    const hx = MAP.hexes[idx];
    if (!hx) continue;
    const [cx, cz] = centre(hx.col, hx.row);
    if (cx < GROUND_RECT.x0 + 0.5 || cx > GROUND_RECT.x1 - 0.5 || cz < GROUND_RECT.z0 + 0.5 || cz > GROUND_RECT.z1 - 0.5) continue;
    const stage = fieldStage(hx.col, hx.row);
    if (stage !== 'growing' && stage !== 'ripe') continue;
    const L = look[stage];
    const out = builders[stage];
    const a = furrowAngle(hx.col, hx.row);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const seed = hx.col * 31 + hx.row;
    // Across-row coordinate of the hex centre, as the painter computes it.
    const nc = -cx * sa + cz * ca;
    const k0 = Math.floor(nc * FURROWS_PER_UNIT);
    for (let k = -18; k <= 18; k++) {
      const sAcross = (k0 + k + 0.25) / FURROWS_PER_UNIT - nc;
      let prev: { x: number; z: number; y: number; h: number } | null = null;
      for (let u = -1.3; u <= 1.3; u += STEP) {
        let x = cx + u * ca - sAcross * sa;
        let z = cz + u * sa + sAcross * ca;
        // The painted ridges wobble a little; follow them.
        const wob = (noise(x * 2, z * 2, seed) * 0.4) / FURROWS_PER_UNIT;
        x += sa * wob;
        z -= ca * wob;
        const inside =
          weightAt(field, T.field, x, z) > 0.6 &&
          (() => {
            const [c, r] = hexAt(x + sample(field, field.warpX, x, z), z + sample(field, field.warpZ, x, z));
            return c === hx.col && r === hx.row;
          })();
        const thin = noise(x * 9, z * 9, seed + 3) < L.gaps;
        if (!inside || thin) {
          prev = null;
          continue;
        }
        const ground = heightAt(field, x, z) - 0.003;
        const h = L.height * (0.65 + 0.6 * hash2(Math.round(x * 400), Math.round(z * 400), seed));
        const cur = { x, z, y: ground, h };
        if (prev) {
          // Two sloped strips from the ground on each side up to the crest.
          const side = (sign: number): void => {
            const ox = -sa * L.half * sign;
            const oz = ca * L.half * sign;
            const p0 = [prev!.x + ox, prev!.y, prev!.z + oz];
            const p1 = [cur.x + ox, cur.y, cur.z + oz];
            const t0 = [prev!.x, prev!.y + prev!.h, prev!.z];
            const t1 = [cur.x, cur.y + cur.h, cur.z];
            const tri = (A: number[], B: number[], C: number[], cA: number[], cB: number[], cC: number[]): void => {
              if (sign > 0) {
                out.pos.push(...A, ...B, ...C);
                out.col.push(...cA, ...cB, ...cC);
              } else {
                out.pos.push(...A, ...C, ...B);
                out.col.push(...cA, ...cC, ...cB);
              }
            };
            tri(p0, t0, p1, L.base, L.top, L.base);
            tri(p1, t0, t1, L.base, L.top, L.top);
          };
          side(1);
          side(-1);
        }
        prev = cur;
      }
    }
  }
  for (const stage of ['growing', 'ripe'] as const) {
    const b = builders[stage];
    if (b.pos.length === 0) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    g.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
    patchObject(material, 0.6);
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    mesh.name = `crop-${stage}`;
    group.add(mesh);
  }
  return group;
}
