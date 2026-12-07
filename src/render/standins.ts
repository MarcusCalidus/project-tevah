/**
 * Code-built stand-ins for every kind of the model library (models.ts), until the Blender models
 * arrive. Each follows the library's size conventions and the rules of CONTRIBUTING sections 3 and 4:
 *
 * - Conifers are trunks with irregular, ragged masses of boughs set unevenly to the sides: a pine
 *   with its crown high on a bare trunk, a cypress whose masses reach lower. Never a stack of cones
 *   or tiers, never a symmetric pointed cone, and no side branches (a stub across a trunk is a cross).
 * - Dwellings are low, thick-walled, slightly uneven mud houses with a flat roof and a raised,
 *   rounded rim, and one low doorway without a frame. No gable anywhere.
 * - Trestles have their legs at the very ends of the beam, splayed outwards (no post under the
 *   middle of a beam). Cords run along their stakes' line and stakes lean away from it.
 * - Logs lie with one end to the front; stacks are staggered, never set two by two.
 *
 * All colours come from `sceneColours()`; lighting comes from the scene, none is painted in, except
 * a little darkening low and inside a mass where sky light cannot reach.
 */

import { BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, IcosahedronGeometry, MeshStandardMaterial, Vector3 } from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hashInts, Variation } from '../art/hash.ts';
import { valueNoise } from '../art/noise.ts';
import { sceneColours } from '../art/palette.ts';
import type { ColourName, ToneName } from '../art/palette.ts';
import type { Detail, ModelKind } from './models.ts';
import { patchObject } from './shaders.ts';

export type MaterialName = 'foliage' | 'bark' | 'mud' | 'wood' | 'tar' | 'stone';

const SC = sceneColours();
/** A palette tone as a three.js colour (linear light). */
export function tone(name: ColourName, t: ToneName = 'base'): Color {
  return new Color(SC[name][t].srgb);
}

/** The shared materials of the stand-ins, made once. */
class MaterialSet {
  private readonly made = new Map<MaterialName, MeshStandardMaterial>();

  get(name: MaterialName): MeshStandardMaterial {
    let m = this.made.get(name);
    if (m) return m;
    switch (name) {
      case 'foliage':
        m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
        patchObject(m, 'foliage', 0.55);
        break;
      case 'bark':
        m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
        patchObject(m, 'bark', 0.25);
        break;
      case 'mud':
        m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.97, metalness: 0 });
        patchObject(m, 'mud', 0.14);
        break;
      case 'wood':
        m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
        patchObject(m, 'wood', 0.1);
        break;
      case 'tar':
        m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0, envMapIntensity: 0.35 });
        patchObject(m, 'tar', 0);
        break;
      case 'stone':
        m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
        patchObject(m, 'stone', 0.2);
        break;
    }
    this.made.set(name, m);
    return m;
  }

  all(): MeshStandardMaterial[] {
    return [...this.made.values()];
  }

  dispose(): void {
    for (const m of this.made.values()) m.dispose();
    this.made.clear();
  }
}

export const MATERIALS = new MaterialSet();

export const STAND_IN_VARIANTS: Readonly<Record<ModelKind, number>> = {
  pine: 4,
  cypress: 4,
  stump: 2,
  stumpBlock: 2,
  dwelling: 6,
  store: 6,
  house: 6,
  wall: 1,
  logStack: 6,
  choppingBlock: 1,
  peg: 1,
  line: 1,
  trestle: 1,
  beam: 2,
  tarLump: 3,
  stone: 3,
  // Kinds that come from the model files only.
  pineYoung: 0,
  cypressYoung: 0,
  felled: 0,
  pegsLine: 0,
  beamStack: 0,
  tarHeap: 0,
  tarSeep: 0,
  rock: 0,
  outcrop: 0,
  smithy: 0,
  wares: 0,
  tent: 0,
  pen: 0,
  animal: 0,
  cluster: 0,
  fence: 0,
  fieldBank: 0,
  hedge: 0,
  sheaves: 0,
  plankStack: 0,
  tarPot: 0,
  toolAxe: 0,
  toolAdze: 0,
  toolMallet: 0,
  stall: 0,
  // The ground's dressing: from the model files only.
  grass: 0,
  scrub: 0,
  fern: 0,
  forestRock: 0,
  oldStump: 0,
  reeds: 0,
  pebbles: 0,
};

/** Where the doorway sits along the front for each house variant; the last variant has it at the back. */
export const DOOR_SLOTS: readonly number[] = [-0.6, -0.3, 0, 0.3, 0.6];

/** The house variant whose doorway is nearest to a place's (null: no doorway on the front). */
export function doorVariant(door: number | null): number {
  if (door === null) return DOOR_SLOTS.length;
  let best = 0;
  DOOR_SLOTS.forEach((d, i) => {
    if (Math.abs(d - door) < Math.abs((DOOR_SLOTS[best] as number) - door)) best = i;
  });
  return best;
}

export interface StandInPart {
  readonly geometry: BufferGeometry;
  readonly material: MaterialName;
}

// ----- Geometry helpers -----

/** Colours every vertex of a geometry. */
function paint(geo: BufferGeometry, colour: (p: Vector3, n: Vector3, i: number) => Color): BufferGeometry {
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  const col = new Float32Array(pos.count * 3);
  const p = new Vector3();
  const n = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    const c = colour(p, n, i);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new BufferAttribute(col, 3));
  return geo;
}

/** The same attributes on every part (position, normal, color), not indexed: what batching needs. */
function finish(geo: BufferGeometry): BufferGeometry {
  let g = geo.index ? geo.toNonIndexed() : geo;
  for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (!g.getAttribute('color')) g = paint(g, () => new Color(1, 1, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function merged(parts: BufferGeometry[]): BufferGeometry {
  const list = parts.map((p) => finish(p));
  const g = mergeGeometries(list, false);
  if (!g) throw new Error('standins: parts do not merge');
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

const noise3 = (p: Vector3, seed: number): number => valueNoise(p.x * 2.1 + p.y * 1.3 + seed * 0.37, p.z * 2.3 - p.y * 1.7, seed);

/** A ragged lump: an icosahedron pushed in and out by noise, smooth-shaded. */
function lump(seed: number, fine: boolean, rough = 0.55): BufferGeometry {
  const ico = new IcosahedronGeometry(1, fine ? 1 : 0);
  ico.deleteAttribute('normal');
  ico.deleteAttribute('uv');
  const g = mergeVertices(ico);
  const pos = g.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.multiplyScalar(1 - rough / 2 + rough * noise3(v, seed));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** A tapering, slightly bent trunk of height h from radius r0 at the foot to r1 at the top. */
function trunk(h: number, r0: number, r1: number, bend: number, seed: number, fine: boolean): BufferGeometry {
  const g = new CylinderGeometry(r1, r0, h, fine ? 6 : 4, fine ? 4 : 2, true);
  g.translate(0, h / 2, 0);
  g.deleteAttribute('uv');
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / h;
    pos.setX(i, pos.getX(i) + trunkX(t, bend, seed));
    pos.setZ(i, pos.getZ(i) + trunkZ(t, bend, seed));
  }
  g.computeVertexNormals();
  const deep = tone('bark', 'deep');
  const base = tone('bark', 'base');
  return paint(g, (p) => deep.clone().lerp(base, Math.min(1, 0.25 + (p.y / h) * 0.9)));
}

const trunkX = (t: number, bend: number, seed: number): number => bend * Math.sin(t * 2.4 + seed) * t;
const trunkZ = (t: number, bend: number, seed: number): number => bend * 0.7 * Math.sin(t * 1.9 + seed * 2) * t;

/** Colours a bough mass: deep inside and below, lighter towards its sunlit top and tips. */
function needles(g: BufferGeometry, centre: Vector3, size: number, crownTop: number, shade: number, warm: number): BufferGeometry {
  const deep = tone('needle', 'deep');
  const darker = tone('needle', 'shade');
  const base = tone('needle', 'base');
  const light = tone('needle', 'light');
  const c = new Color();
  return paint(g, (p, n) => {
    const out = Math.min(1, p.clone().sub(centre).length() / Math.max(1e-3, size));
    const up = Math.max(0, n.y);
    const low = Math.min(1, Math.max(0, p.y / crownTop));
    c.copy(deep).lerp(darker, 0.3 + low * 0.5);
    c.lerp(base, Math.min(1, out * 0.8 + up * 0.35) * (0.55 + 0.45 * low));
    c.lerp(light, Math.max(0, up - 0.35) * 0.55 * warm);
    return c.clone().multiplyScalar(shade);
  });
}

// ----- Trees (height 1) -----

/**
 * A pine-like conifer: the trunk bare for about half its height, then a crown of a few flattened,
 * ragged clumps held out at different heights and to different sides, so the top is an uneven cloud.
 */
function pine(variant: number, fine: boolean): StandInPart[] {
  const v = new Variation(hashInts(variant, 301));
  const bend = v.range(0.03, 0.06);
  const seed = variant * 7 + 1;
  const parts: BufferGeometry[] = [];
  const low = v.range(0.5, 0.6);
  const top = v.range(0.9, 0.96);
  const count = fine ? v.int(13, 16) : v.int(7, 8);
  for (let i = 0; i < count; i++) {
    const t = low + (top - low) * Math.pow(v.next(), 0.7);
    const u = (t - low) / (top - low);
    const az = v.range(0, Math.PI * 2);
    const reach = (0.12 + 0.1 * (1 - u * u)) * v.range(0.6, 1.1) * (fine ? 1 : 1.25);
    const thick = reach * v.range(0.32, 0.45) + 0.012;
    const off = reach * v.range(0.1, 0.35);
    const cx = trunkX(t, bend, seed) + Math.cos(az) * off;
    const cz = trunkZ(t, bend, seed) + Math.sin(az) * off;
    const g = bough(seed * 13 + i, fine, reach, thick, az, v.range(0.2, 0.45));
    g.translate(cx, t, cz);
    parts.push(needles(g, new Vector3(cx, t, cz), reach, top, v.range(0.86, 1.1), v.range(0.5, 1)));
  }
  // A small, rounded top, off the trunk's line.
  const lean = v.range(0, Math.PI * 2);
  const g = bough(seed * 19, fine, 0.07, 0.04, lean, 0.1);
  g.translate(trunkX(top, bend, seed) + Math.cos(lean) * 0.02, top + 0.015, trunkZ(top, bend, seed) + Math.sin(lean) * 0.02);
  parts.push(needles(g, new Vector3(0, top, 0), 0.08, top, 1.0, 0.9));
  const foliage = merged(parts);
  const stem = trunk(top - 0.02, 0.032, 0.012, bend, seed, fine);
  normaliseCrown(foliage, stem);
  return [
    { geometry: finish(stem), material: 'bark' },
    { geometry: foliage, material: 'foliage' },
  ];
}

/**
 * One bough mass: a ragged lump that reaches out from the trunk towards `azimuth`, longer outwards
 * than across, its outer end hanging down. Many of these, at uneven heights and sides, make a crown
 * that reads as needles on boughs, not as a ball and never as a cone.
 */
function bough(seed: number, fine: boolean, reach: number, thick: number, azimuth: number, droop: number): BufferGeometry {
  const g = lump(seed, fine, 0.6);
  const pos = g.getAttribute('position');
  const ca = Math.cos(azimuth);
  const sa = Math.sin(azimuth);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    let along = x * ca + z * sa;
    const across = -x * sa + z * ca;
    along = along * reach * (along > 0 ? 1.0 : 0.4);
    const out = Math.max(0, along) / reach;
    let yy = y * thick - droop * out * out * reach;
    if (yy < 0) yy *= 0.75;
    const w = across * reach * 0.62;
    pos.setXYZ(i, along * ca - w * sa, yy, along * sa + w * ca);
  }
  g.computeVertexNormals();
  return g;
}

/** Scales a crown sideways so that its widest reach is 0.2 (the library's convention); the trunk follows a little. */
function normaliseCrown(foliage: BufferGeometry, stem: BufferGeometry): void {
  foliage.computeBoundingBox();
  const b = foliage.boundingBox;
  if (!b) return;
  const reach = Math.max(Math.abs(b.min.x), Math.abs(b.max.x), Math.abs(b.min.z), Math.abs(b.max.z));
  const k = 0.2 / Math.max(1e-3, reach);
  foliage.scale(k, 1, k);
  const kt = Math.min(1.3, Math.max(0.8, k));
  stem.scale(kt, 1, kt);
  foliage.computeBoundingBox();
  foliage.computeBoundingSphere();
}

/**
 * A narrow, cypress-like conifer: elongated masses from low on the trunk to near the top, set off the
 * axis to uneven sides, widest in the lower half; a blunt, lopsided top. Never a symmetric cone.
 */
function cypress(variant: number, fine: boolean): StandInPart[] {
  const v = new Variation(hashInts(variant, 401));
  const bend = v.range(0.008, 0.02);
  const seed = variant * 11 + 3;
  const parts: BufferGeometry[] = [];
  const low = v.range(0.17, 0.27);
  const top = v.range(0.86, 0.93);
  const fullness = v.range(0.85, 1.15);
  const count = fine ? v.int(17, 21) : v.int(8, 10);
  const heights = Array.from({ length: count }, () => low + (top - low) * Math.pow(v.next(), 0.85)).sort((a, b) => a - b);
  heights.forEach((t, i) => {
    const u = (t - low) / (top - low);
    // Nearly a column, rounding off only towards the top.
    const envelope = (0.07 + 0.15 * (1 - Math.pow(u, 2.4)) + 0.03 * (1 - u)) * fullness;
    const reach = envelope * v.range(0.55, 1.05) * (fine ? 1 : 1.2);
    const thick = reach * v.range(0.45, 0.7) + 0.014;
    const az = v.range(0, Math.PI * 2);
    const side = reach * 0.3 * v.next();
    const sa = v.range(0, Math.PI * 2);
    const cx = trunkX(t, bend, seed) + Math.cos(sa) * side;
    const cz = trunkZ(t, bend, seed) + Math.sin(sa) * side;
    // The lowest boughs hang less, so the trunk shows under them.
    const g = bough(seed * 17 + i, fine, reach, thick, az, v.range(0.4, 0.9) * Math.min(1, 0.35 + u * 3));
    g.translate(cx, t * 0.96, cz);
    parts.push(needles(g, new Vector3(cx, t, cz), reach, top, v.range(0.86, 1.08), v.range(0.3, 0.8)));
  });
  // A blunt top that leans to one side.
  const lean = v.range(0, Math.PI * 2);
  const g = bough(seed * 19, fine, 0.06, 0.05, lean, 0.1);
  g.translate(trunkX(top, bend, seed) + Math.cos(lean) * 0.02, top * 0.96 + 0.02, trunkZ(top, bend, seed) + Math.sin(lean) * 0.02);
  parts.push(needles(g, new Vector3(0, top, 0), 0.07, top, 1.0, 0.8));
  const foliage = merged(parts);
  const stem = trunk(top - 0.04, 0.03, 0.01, bend, seed, fine);
  normaliseCrown(foliage, stem);
  return [
    { geometry: finish(stem), material: 'bark' },
    { geometry: foliage, material: 'foliage' },
  ];
}

function stump(variant: number): StandInPart[] {
  const v = new Variation(hashInts(variant, 501));
  const g = new CylinderGeometry(0.85, 1, 1, 9, 1, false);
  g.translate(0, 0.5, 0);
  g.deleteAttribute('uv');
  const tilt = v.range(0.12, 0.3);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0.9) pos.setY(i, pos.getY(i) + pos.getX(i) * tilt);
  g.computeVertexNormals();
  const cut = tone('wood', 'shade').lerp(tone('bark', 'light'), 0.3);
  const bark = tone('bark', 'base');
  const deep = tone('bark', 'deep');
  paint(g, (p, n) => (n.y > 0.6 && p.y > 0.8 ? cut : deep.clone().lerp(bark, p.y)));
  return [{ geometry: finish(g), material: 'bark' }];
}

/**
 * A stump far out: a square block with a flat top, its sides along the map's axes. A round cut face of
 * a few pixels is drawn as a plus sign (CONTRIBUTING section 3: make it a small square). Its top is
 * darker than the cut face, so that it is less of a dot. Variant 0 stands for a felled tree's stump,
 * variant 1 for an old broken one, which is brown all over.
 */
function stumpBlock(variant: number): StandInPart[] {
  const g = new BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  g.deleteAttribute('uv');
  const top = variant === 1 ? tone('bark', 'base').lerp(tone('bark', 'light'), 0.5) : tone('wood', 'shade').lerp(tone('bark', 'light'), 0.5);
  const side = tone('bark', 'shade');
  paint(g, (_p, n) => (n.y > 0.5 ? top : side));
  return [{ geometry: finish(g), material: 'wood' }];
}

// ----- Mud houses -----

/** The outline of a rounded rectangle (half size 0.5), as points round it, counter-clockwise seen from above. */
function roundedOutline(corner: number, perCorner: number, perSide: number): { x: number; z: number }[] {
  const pts: { x: number; z: number }[] = [];
  const h = 0.5 - corner;
  const centres = [
    [h, h, 0],
    [-h, h, Math.PI / 2],
    [-h, -h, Math.PI],
    [h, -h, (3 * Math.PI) / 2],
  ] as const;
  for (let k = 0; k < 4; k++) {
    const [cx, cz, a0] = centres[k] as readonly [number, number, number];
    for (let i = 0; i <= perCorner; i++) {
      const a = a0 + (i / perCorner) * (Math.PI / 2);
      pts.push({ x: cx + Math.cos(a) * corner, z: cz + Math.sin(a) * corner });
    }
    // Points along the straight side to the next corner, for unevenness.
    const [nx, nz, na] = centres[(k + 1) % 4] as readonly [number, number, number];
    const from = { x: cx + Math.cos(a0 + Math.PI / 2) * corner, z: cz + Math.sin(a0 + Math.PI / 2) * corner };
    const to = { x: nx + Math.cos(na) * corner, z: nz + Math.sin(na) * corner };
    for (let i = 1; i < perSide; i++) {
      const t = i / perSide;
      pts.push({ x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t });
    }
  }
  return pts;
}

interface HouseTones {
  readonly wall: Color;
  readonly wallLow: Color;
  readonly wallHigh: Color;
  readonly rim: Color;
  readonly roof: Color;
}

/**
 * A low, thick-walled mud house of footprint 1 × 1 and height 1 to the top of its roof rim: walls
 * leaning in a little as they rise, uneven by hand, rounded corners; a flat roof sunk a little inside
 * a raised, rounded rim; one low doorway, a dark opening with no frame.
 */
function mudHouse(variant: number, tones: HouseTones, seed: number, fine: boolean): StandInPart[] {
  const outline = roundedOutline(0.12, fine ? 3 : 2, fine ? 4 : 2);
  const n = outline.length;
  // Rings from below the ground up the wall, over the rounded rim and down onto the roof.
  const rings: { y: number; s: number; colour: 'low' | 'wall' | 'high' | 'rim' }[] = [
    { y: -0.08, s: 1.0, colour: 'low' },
    { y: 0.08, s: 0.995, colour: 'low' },
    { y: 0.5, s: 0.975, colour: 'wall' },
    { y: 0.86, s: 0.958, colour: 'high' },
    { y: 0.95, s: 0.952, colour: 'rim' },
    { y: 1.0, s: 0.93, colour: 'rim' },
    { y: 0.985, s: 0.895, colour: 'rim' },
    { y: 0.935, s: 0.88, colour: 'rim' },
  ];
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new Color();
  const wobble = (x: number, z: number, y: number, k: number): number => valueNoise(x * 5.3 + seed, z * 5.1 + y * 3.7, seed + k) - 0.5;
  for (const r of rings) {
    for (const p of outline) {
      const radial = 1 + wobble(p.x, p.z, r.y, 1) * 0.035;
      const x = p.x * r.s * radial;
      const z = p.z * r.s * radial;
      const y = r.y + (r.y > 0.9 ? wobble(p.x, p.z, 0, 2) * 0.03 : 0);
      pos.push(x, y, z);
      const patch = valueNoise(p.x * 4 + seed, p.z * 4 + r.y * 6, seed + 9);
      if (r.colour === 'low') c.copy(tones.wallLow).lerp(tones.wall, 0.25 + patch * 0.3);
      else if (r.colour === 'wall') c.copy(tones.wall).lerp(tones.wallHigh, patch * 0.4);
      else if (r.colour === 'high') c.copy(tones.wallHigh).lerp(tones.wall, patch * 0.3);
      else c.copy(tones.rim).lerp(tones.wallHigh, patch * 0.3);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < n; i++) {
      const a = k * n + i;
      const b = k * n + ((i + 1) % n);
      const d = (k + 1) * n + i;
      const e = (k + 1) * n + ((i + 1) % n);
      idx.push(a, d, b, b, d, e);
    }
  }
  // The roof: a slightly uneven flat surface inside the rim.
  const last = (rings.length - 1) * n;
  const centre = pos.length / 3;
  pos.push(0, 0.94, 0);
  c.copy(tones.roof);
  col.push(c.r, c.g, c.b);
  const inner = pos.length / 3;
  for (let i = 0; i < n; i++) {
    const p = outline[i] as { x: number; z: number };
    pos.push(p.x * 0.6, 0.938 + wobble(p.x, p.z, 1, 3) * 0.01, p.z * 0.6);
    c.copy(tones.roof).lerp(tones.rim, valueNoise(p.x * 6 + seed, p.z * 6, seed + 4) * 0.25);
    col.push(c.r, c.g, c.b);
  }
  // The rim's inner foot is roof colour too.
  for (let i = 0; i < n; i++) {
    c.copy(tones.roof).lerp(tones.rim, 0.35);
    col.splice((last + i) * 3, 3, c.r, c.g, c.b);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    idx.push(last + i, inner + i, last + j, last + j, inner + i, inner + j);
    idx.push(inner + i, centre, inner + j);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  // Faces wound counter-clockwise from outside; computeVertexNormals gives smooth mud.
  g.computeVertexNormals();
  const parts: BufferGeometry[] = [g];
  // The doorway: a low dark opening on the front (+z), or at the back for the last variant.
  const back = variant >= DOOR_SLOTS.length;
  const dx = back ? 0.15 : (DOOR_SLOTS[variant] as number) * 0.36;
  const w = 0.17;
  const h = 0.58;
  const zBottom = 0.5 * 0.995 + 0.006;
  const zTop = 0.5 * (0.995 - ((0.995 - 0.975) * (h - 0.08)) / 0.42) + 0.006;
  const door = new BufferGeometry();
  const dz = (z: number): number => (back ? -z : z);
  const quad = [dx - w / 2, 0.0, dz(zBottom), dx + w / 2, 0.0, dz(zBottom), dx + w / 2, h, dz(zTop), dx - w / 2, h, dz(zTop)];
  door.setAttribute('position', new BufferAttribute(new Float32Array(quad), 3));
  door.setIndex(back ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
  door.computeVertexNormals();
  const opening = tone('dusk', 'base').lerp(tone('bark', 'deep'), 0.35);
  paint(door, (p) => opening.clone().lerp(tone('bark', 'deep'), p.y < 0.05 ? 0.4 : 0));
  parts.push(door);
  return [{ geometry: merged(parts), material: 'mud' }];
}

function houseTones(kind: 'dwelling' | 'store' | 'house'): HouseTones {
  const wall = tone('wall', 'base');
  const roofBase = kind === 'dwelling' ? tone('wall', 'base').lerp(tone('household', 'base'), 0.22) : kind === 'store' ? tone('wall', 'base').lerp(tone('store', 'shade'), 0.35) : tone('wall', 'base').lerp(tone('roof', 'base'), 0.5);
  return {
    wall,
    wallLow: tone('wall', 'shade').lerp(tone('earth', 'shade'), 0.3),
    wallHigh: tone('wall', 'light').lerp(wall, 0.5),
    rim: tone('wall', 'light'),
    roof: roofBase,
  };
}

/** A low earthen wall piece 1 long, rounded at the ends and on top; pieces overlap along a wall's line. */
function wallPiece(): StandInPart[] {
  const g = lump(71, true, 0.25);
  g.scale(0.55, 1, 0.6);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setY(i, Math.max(-0.2, pos.getY(i) * 0.55 + 0.35));
  g.computeVertexNormals();
  const low = tone('earth', 'shade').lerp(tone('wall', 'shade'), 0.5);
  const top = tone('wall', 'shade').lerp(tone('earth', 'base'), 0.3);
  paint(g, (p) => low.clone().lerp(top, Math.min(1, Math.max(0, p.y + 0.1))).multiplyScalar(0.9 + 0.2 * valueNoise(p.x * 9, p.z * 9 + p.y * 5, 72)));
  return [{ geometry: finish(g), material: 'mud' }];
}

// ----- Wood: logs, beams, stakes -----

/** One log lying along z (one end to the front), radius r, length len, centred at (x, y, z). */
function log(x: number, y: number, z: number, r: number, len: number, seed: number): BufferGeometry {
  const g = new CylinderGeometry(r, r * 1.04, len, 9, 1, false);
  g.deleteAttribute('uv');
  g.rotateX(Math.PI / 2);
  g.rotateZ(seed * 0.7);
  g.translate(x, y, z);
  g.computeVertexNormals();
  const cut = tone('wood', 'base');
  const cutDark = tone('wood', 'shade');
  const bark = tone('bark', 'base');
  const deep = tone('bark', 'shade');
  return paint(g, (p, n) => (Math.abs(n.z) > 0.7 ? cut.clone().lerp(cutDark, Math.min(1, Math.hypot(p.x - x, p.y - y) / r) * 0.5) : deep.clone().lerp(bark, Math.max(0, n.y) * 0.8)));
}

/** Rows of a stack from the bottom: 3, then 2, then 1, staggered. */
function stackRows(count: number): number[] {
  const rows: number[] = [];
  let left = count;
  for (const width of [3, 2, 1]) {
    if (left <= 0) break;
    rows.push(Math.min(width, left));
    left -= width;
  }
  return rows;
}

/** A stack of `count` logs, about 1 wide, lying with one end to the front. */
function logStack(count: number): StandInPart[] {
  const r = 0.17;
  const parts: BufferGeometry[] = [];
  const v = new Variation(hashInts(count, 601));
  stackRows(count).forEach((n, row) => {
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * r * 2.02 + v.range(-0.01, 0.01);
      const y = r + row * r * 1.72;
      parts.push(log(x, y, v.range(-0.04, 0.04), r, v.range(0.78, 0.95), i + row * 3));
    }
  });
  return [{ geometry: merged(parts), material: 'wood' }];
}

function choppingBlock(): StandInPart[] {
  const g = new CylinderGeometry(0.92, 1, 1, 10, 1, false);
  g.translate(0, 0.5, 0);
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  const cut = tone('wood', 'shade');
  const bark = tone('bark', 'base');
  paint(g, (p, n) => (n.y > 0.7 ? cut : tone('bark', 'deep').lerp(bark, p.y)));
  return [{ geometry: finish(g), material: 'wood' }];
}

function peg(): StandInPart[] {
  const g = new CylinderGeometry(0.035, 0.05, 1, 5, 1, false);
  g.translate(0, 0.5, 0);
  // A sharpened foot under the ground.
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  const wood = tone('wood', 'shade');
  paint(g, (p) => wood.clone().lerp(tone('bark', 'base'), 1 - p.y));
  return [{ geometry: finish(g), material: 'wood' }];
}

function line(): StandInPart[] {
  const g = new CylinderGeometry(0.5, 0.5, 1, 4, 1, true);
  g.rotateZ(Math.PI / 2);
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  const cord = tone('sand', 'shade');
  paint(g, () => cord);
  return [{ geometry: finish(g), material: 'wood' }];
}

/** A beam 1 long with legs at its very ends, splayed outwards along its length: seen from any side, no T. */
function trestle(): StandInPart[] {
  const beam = new BoxGeometry(1, 0.1, 0.12);
  beam.translate(0, 0.95, 0);
  const parts: BufferGeometry[] = [beam];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new BoxGeometry(0.06, 1.0, 0.05);
      leg.translate(0, -0.5, 0);
      // Lean outwards along the beam: the foot lies beyond the beam's end.
      leg.rotateZ(sx * 0.2);
      leg.translate(sx * 0.47, 0.92, sz * 0.035);
      parts.push(leg);
    }
  }
  const wood = tone('wood', 'shade');
  const bark = tone('bark', 'light');
  return [{ geometry: merged(parts.map((p) => paint(p, (q, n) => wood.clone().lerp(bark, 0.3 + Math.max(0, -n.y) * 0.3 - q.y * 0.1)))), material: 'wood' }];
}

function beam(variant: number): StandInPart[] {
  const g = new BoxGeometry(1, 1, 1, 4, 1, 1);
  g.deleteAttribute('uv');
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) + Math.sin(pos.getX(i) * 3 + variant) * 0.02);
  g.computeVertexNormals();
  const a = tone('wood', 'base');
  const b = tone('wood', 'shade');
  paint(g, (p, n) => (Math.abs(n.x) > 0.7 ? b.clone().lerp(tone('bark', 'base'), 0.2) : a.clone().lerp(b, 0.3 + valueNoise(p.x * 8 + variant, p.y * 3, 7) * 0.4)));
  return [{ geometry: finish(g), material: 'wood' }];
}

function tarLump(variant: number): StandInPart[] {
  const g = lump(800 + variant, true, 0.4);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) * 0.55 + 0.3);
  g.computeVertexNormals();
  const tar = tone('tar', 'base');
  const deep = tone('tar', 'deep');
  paint(g, (_p, n) => deep.clone().lerp(tar, Math.max(0, n.y)));
  return [{ geometry: finish(g), material: 'tar' }];
}

function stone(variant: number): StandInPart[] {
  const g = lump(900 + variant, true, 0.5);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) * 0.5 + 0.1);
  g.computeVertexNormals();
  const s = tone('stone', 'base');
  const d = tone('stone', 'shade');
  paint(g, (_p, n) => d.clone().lerp(s, Math.max(0, n.y)));
  return [{ geometry: finish(g), material: 'stone' }];
}

/** Builds the stand-in of a kind and variant. */
export function buildStandIn(kind: ModelKind, variant: number, detail: Detail): StandInPart[] {
  const fine = detail === 'near';
  switch (kind) {
    case 'pine':
      return pine(variant, fine);
    case 'cypress':
      return cypress(variant, fine);
    case 'stump':
      return stump(variant);
    case 'stumpBlock':
      return stumpBlock(variant);
    case 'dwelling':
    case 'store':
    case 'house':
      return mudHouse(variant, houseTones(kind), hashInts(variant, kind.length, 707) % 97, true);
    case 'wall':
      return wallPiece();
    case 'logStack':
      return logStack(variant + 1);
    case 'choppingBlock':
      return choppingBlock();
    case 'peg':
      return peg();
    case 'line':
      return line();
    case 'trestle':
      return trestle();
    case 'beam':
      return beam(variant);
    case 'tarLump':
      return tarLump(variant);
    case 'stone':
      return stone(variant);
    default:
      return [];
  }
}
