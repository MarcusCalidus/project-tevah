/**
 * Soft contact shadows: a small dark patch on the ground under whoever stands there (the family, the
 * people of the settlements, the Nephilim, the animals), so that nobody seems to hover. It matters most
 * at the low quality level, where the sun casts no shadows at all; at the other levels it adds the
 * little darkening right under the feet that the shadow map is too coarse to show.
 *
 * Rules kept here (CONTRIBUTING sections 3 and 4):
 * - A patch is a filled soft disc, darkest in its middle and fading to nothing at its edge
 *   (`contactFalloff`): it never reads as a ring, and it lies flat on the ground under the feet, never
 *   behind a head.
 * - Its colour is the palette's `dusk`, the colour of every cast shadow; where the sun's shadow also
 *   falls it adds only a little (`CONTACT_STRENGTH` is lower where the sun casts shadows).
 * - It lies on the land as the mesh has it (tilted to the slope, a hair above it, with a polygon
 *   offset), writes no depth and fades into the haze like the ground under it.
 *
 * All patches of one owner are one instanced mesh: one draw call.
 *
 *   const contacts = new ContactShadows(heights);
 *   parent.add(contacts.mesh);
 *   contacts.set('sheep', [{ x, z, rx: 0.02, rz: 0.035, yaw }]);   // replaces that group's patches
 *   contacts.move('sheep', 0, x, z, yaw);                           // one patch follows a walker
 *   contacts.clear('sheep');
 *   setContactLevel(quality.shadowMap > 0);                         // once for all, from index.ts
 */

import { Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, Quaternion, ShaderMaterial, UniformsLib, UniformsUtils, Vector3 } from 'three';
import type { HeightGrid } from './heights.ts';
import { tone } from './standins.ts';

/** One patch: where it lies (scene x, z), its half extents along its own x and z (world units), its turn and its strength. */
export interface ContactSpot {
  readonly x: number;
  readonly z: number;
  /** Half width along the patch's own x axis and half length along its own z axis, world units. */
  readonly rx: number;
  readonly rz: number;
  /** Turn about the vertical, as `Object3D.rotation.y` (the same turn as the thing standing on it). */
  readonly yaw?: number;
  /** 0 to 1, times the level's strength (default 1). */
  readonly strength?: number;
}

/** Metres to world units: a hex is 20 m across. */
const M = 1 / 20;
/** The patch under a person of the family or of a settlement (half extents, world units), and under a Nephilim (broader). */
export const PERSON_SPOT = Object.freeze({ rx: 0.5 * M, rz: 0.44 * M });
export const BROAD_SPOT = Object.freeze({ rx: 0.7 * M, rz: 0.6 * M });
/** How dark a patch is in its middle: where the sun casts no shadows (the low level) and where it does. */
export const CONTACT_STRENGTH = Object.freeze({ withoutShadows: 0.6, withShadows: 0.3 });
/** How far a patch lies above the land, world units (with a polygon offset on top). */
const LIFT = 0.0012;

/**
 * How dark a patch is at a distance `r` from its middle (0 in the middle, 1 at its edge), as a share of
 * its strength: 1 in the middle, falling smoothly and steadily to 0 at the edge, never rising again
 * (a filled disc, never a ring). The shader below computes the same.
 */
export function contactFalloff(r: number): number {
  if (r >= 1) return 0;
  const q = 1 - Math.max(0, r) * Math.max(0, r);
  return q * q;
}

/** The level's strength, shared by every patch on the map. */
const uLevel: { value: number } = { value: CONTACT_STRENGTH.withoutShadows };

/** Sets how dark the patches are: lighter where the sun casts shadows of its own (the medium and high levels). */
export function setContactLevel(sunCastsShadows: boolean): void {
  uLevel.value = sunCastsShadows ? CONTACT_STRENGTH.withShadows : CONTACT_STRENGTH.withoutShadows;
}

/** The level's strength as it is now (for tests). */
export function contactLevel(): number {
  return uLevel.value;
}

const VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute float strength;
varying vec2 vSpot;
varying float vStrength;
void main() {
  vSpot = uv * 2.0 - 1.0;
  vStrength = strength;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform vec3 uColour;
uniform float uLevel;
varying vec2 vSpot;
varying float vStrength;
void main() {
  float r2 = dot(vSpot, vSpot);
  if (r2 >= 1.0) discard;
  float q = 1.0 - r2;
  float a = q * q * vStrength * uLevel;
  #ifdef USE_FOG
    // Fades into the haze with the ground under it, never a dark patch in the haze.
    a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  gl_FragColor = vec4(uColour, a);
  #include <colorspace_fragment>
}
`;

function makeMaterial(): ShaderMaterial {
  const m = new ShaderMaterial({
    name: 'contact-shadow',
    uniforms: UniformsUtils.merge([UniformsLib.fog, { uColour: { value: new Color() } }]),
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  // The palette's colour of every cast shadow; the level's strength is shared by all patches.
  (m.uniforms['uColour'] as { value: Color }).value.copy(tone('dusk', 'base'));
  m.uniforms['uLevel'] = uLevel;
  return m;
}

/** A flat square of side 2 lying on the ground (x east, z south), its uv mapped to -1…1 in the shader. */
function makeGeometry(capacity: number): PlaneGeometry {
  const g = new PlaneGeometry(2, 2);
  g.rotateX(-Math.PI / 2);
  g.setAttribute('strength', new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(DynamicDrawUsage));
  return g;
}

export class ContactShadows {
  /** The one mesh of all patches: add it where the things standing on them are (it hides with them). */
  mesh: InstancedMesh;
  private readonly heights: HeightGrid;
  private readonly material = makeMaterial();
  private capacity: number;
  private readonly groups = new Map<string, ContactSpot[]>();
  /** Where each group's patches start in the instance list. */
  private readonly starts = new Map<string, number>();
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly turn = new Quaternion();
  private readonly n = new Vector3();
  private readonly p = new Vector3();
  private readonly s = new Vector3();
  private static readonly UP = new Vector3(0, 1, 0);

  constructor(heights: HeightGrid, capacity = 64) {
    this.heights = heights;
    this.capacity = Math.max(1, capacity);
    this.mesh = this.makeMesh();
  }

  private makeMesh(): InstancedMesh {
    const mesh = new InstancedMesh(makeGeometry(this.capacity), this.material, this.capacity);
    mesh.name = 'contact-shadows';
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    // A few hundred small quads at most: cheaper to draw than to cull one by one.
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    // After the ground and everything opaque, before the marks of the interface.
    mesh.renderOrder = 1;
    return mesh;
  }

  /** How many patches lie on the land now. */
  get count(): number {
    return this.mesh.count;
  }

  /** Replaces the patches of a group (an owner's name: 'people', 'hex:12', a herd). */
  set(group: string, spots: readonly ContactSpot[]): void {
    if (spots.length === 0) this.groups.delete(group);
    else this.groups.set(group, [...spots]);
    this.rebuild();
  }

  /** Removes a group's patches. */
  clear(group: string): void {
    if (!this.groups.delete(group)) return;
    this.rebuild();
  }

  /** Moves one patch of a group (by its place in the list given to `set`): for whoever walks. */
  move(group: string, index: number, x: number, z: number, yaw?: number): void {
    const list = this.groups.get(group);
    const start = this.starts.get(group);
    const spot = list?.[index];
    if (!list || start === undefined || !spot) return;
    const next: ContactSpot = { ...spot, x, z, yaw: yaw ?? spot.yaw ?? 0 };
    list[index] = next;
    this.write(start + index, next);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Moves one patch of a group and sets its strength (0 to 1): for whoever walks and fades. */
  moveFaded(group: string, index: number, x: number, z: number, yaw: number, strength: number): void {
    const list = this.groups.get(group);
    const start = this.starts.get(group);
    const spot = list?.[index];
    if (!list || start === undefined || !spot) return;
    if (spot.x === x && spot.z === z && spot.yaw === yaw && (spot.strength ?? 1) === strength) return;
    const next: ContactSpot = { ...spot, x, z, yaw, strength };
    list[index] = next;
    this.write(start + index, next);
    this.mesh.instanceMatrix.needsUpdate = true;
    (this.mesh.geometry.getAttribute('strength') as InstancedBufferAttribute).needsUpdate = true;
  }

  /** The patch at a place in the instance list as it lies: its middle and its turn (for tests). */
  spotAt(i: number): { x: number; y: number; z: number } | null {
    if (i < 0 || i >= this.mesh.count) return null;
    this.mesh.getMatrixAt(i, this.m);
    const e = this.m.elements;
    return { x: e[12] as number, y: e[13] as number, z: e[14] as number };
  }

  private rebuild(): void {
    let total = 0;
    for (const list of this.groups.values()) total += list.length;
    if (total > this.capacity) {
      while (this.capacity < total) this.capacity *= 2;
      const old = this.mesh;
      const parent = old.parent;
      this.mesh = this.makeMesh();
      if (parent) {
        parent.remove(old);
        parent.add(this.mesh);
      }
      old.geometry.dispose();
      old.dispose();
    }
    this.starts.clear();
    let i = 0;
    for (const [group, list] of this.groups) {
      this.starts.set(group, i);
      for (const spot of list) this.write(i++, spot);
    }
    this.mesh.count = i;
    this.mesh.instanceMatrix.needsUpdate = true;
    (this.mesh.geometry.getAttribute('strength') as InstancedBufferAttribute).needsUpdate = true;
  }

  /** Lays one patch on the land: right under the feet, on the land's height, tilted to its slope. */
  private write(i: number, spot: ContactSpot): void {
    const h = this.heights;
    const size = Math.max(spot.rx, spot.rz);
    const x = spot.x;
    const z = spot.z;
    const e = size;
    // The slope under the patch, from the land's heights round it.
    this.n.set(h.at(x - e, z) - h.at(x + e, z), 2 * e, h.at(x, z - e) - h.at(x, z + e)).normalize();
    this.q.setFromUnitVectors(ContactShadows.UP, this.n);
    this.turn.setFromAxisAngle(ContactShadows.UP, spot.yaw ?? 0);
    this.q.multiply(this.turn);
    this.p.set(x, h.at(x, z) + LIFT, z);
    this.s.set(spot.rx, 1, spot.rz);
    this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
    (this.mesh.geometry.getAttribute('strength') as InstancedBufferAttribute).setX(i, Math.min(1, Math.max(0, spot.strength ?? 1)));
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.material.dispose();
    this.groups.clear();
    this.starts.clear();
  }
}
