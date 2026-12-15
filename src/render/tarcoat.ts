/**
 * The surface of the ark's coat of tar (material `tar_coat`): darker pitch in the seams between the
 * plank courses and at the planks' joints, a tone of its own for every plank, and a dull gloss that
 * varies from plank to plank and along each brush stroke. Nothing here is a picture: the kit's faces
 * are measured once when they load, and the material's shader does the rest per pixel.
 *
 * What each face of the coat carries (two vertex attributes, in metres of the kit's own frame):
 *
 * - `tarSeam` = (along, across, length, height): how far the point lies along its face from the face's
 *   start and up from its foot, and the face's length and height. A plank's coat in the full-detail
 *   files is one face per plank and course, so its edges are the course's seams and the plank's ends.
 * - `tarFace` = (flags, key): which ends of the face are joints between two planks (an end at a bay
 *   border, a corner or the entrance is no joint, so no dark line ever runs across the courses
 *   there), whether the face gets seams at all, whether it is a band of several courses (the
 *   low-detail and far files draw five or three courses as one face: their course lines and staggered
 *   joints are drawn into it), and a key that picks the plank's tone. Faces are told apart by their UVs
 *   only, so a mirrored bay and a plank's two halves on either side of a bay border get the same key.
 *
 * Seams follow the courses: a course line runs along its course, and a joint stops at its course's
 * edges (CONTRIBUTING section 3). The joints of neighbouring courses never meet: the kit staggers the
 * real ones, and a band's drawn joints lie about half a plank on from the course below, never closer than
 * about 0.18 of a plank (0.67 m) to one of them.
 *
 * Detail is filtered by the size of a pixel: a seam narrower than a pixel is drawn as its share of the
 * pixel, and where a course is only a few pixels high the lines give way to their mean, so nothing
 * shimmers as the camera moves. The surface is drawn at medium and high. The low level (phones,
 * software renderers) keeps the plain shader, as before: the surface cost it about half a millisecond
 * in five on a close view of the hull, and low must cost no more than it did.
 */

import { BufferAttribute, Vector2 } from 'three';
import type { BufferGeometry, Material, WebGLProgramParametersWithUniforms } from 'three';
import { BAY_M, COURSE_FOOT, COURSE_H } from '../art/ark.ts';

/** The values of the coat's surface; the shader reads them from here. */
export const TAR_SURFACE = {
  /** Height of a plank course on the hull, metres (the kit's courses, art/ark.ts). */
  course: COURSE_H,
  /** Length of a plank drawn into a band (two spacings of the bay's uprights), metres. */
  plank: BAY_M / 3,
  /**
   * How far a band's joints move on from one course to the next, as a share of a plank, how much that
   * varies, and how far each joint strays on its own: a joint stays well clear of every joint of the
   * course below and clear of those two to five courses below (tests/unit/render/tarcoat.test.ts),
   * so no joint lines up with one below. Three sevenths of a plank comes back only seven courses down
   * (half a plank would line up every other course, 0.4 every fifth).
   */
  bandStep: 3 / 7,
  bandJitter: 0.03,
  jointJitter: 0.025,
  /** No joint is drawn into a band nearer than this to the band's end, metres. */
  endClear: 0.4,
  /** Width of the dark core of a seam, metres. */
  seamWidth: 0.02,
  /** Width of the darker pitch pooled beside a seam, metres. */
  seamHalo: 0.07,
  /** How much darker the core of a seam is (share of the coat's tone taken away), and the pooled pitch beside it. */
  seamDark: 0.5,
  haloDark: 0.22,
  /**
   * Spread of the planks' tones (a plank is up to half of this lighter or darker). Round 2 of step 27
   * moved most of it to the courses (`courseUp`, `courseDown`; 0.3 before): a plank a few pixels long
   * averaged out, and the wall read as one plain surface; a whole course of a tone reads as boards.
   */
  tone: 0.16,
  /** Roughness of a plank's coat: from glossy to dull, picked per plank. Never a mirror: no less than `roughFloor`. */
  roughMin: 0.36,
  roughMax: 0.58,
  roughFloor: 0.32,
  /** The worn lower lip of each course is duller by this much; the pitch in a seam has this roughness. */
  lipRough: 0.14,
  seamRough: 0.82,
  /** Brush strokes along each plank (medium and high): their share of the tone and of the roughness. */
  strokeTone: 0.22,
  strokeRough: 0.2,
  /** How far each plank's coat swells at its middle, metres (medium and high): the gloss slides over it. */
  swell: 0.02,
  /**
   * The courses (round 2 of step 27: the roof and the coated walls read as one plain dark surface at the
   * ark's own zoom and at the middle zoom). Each course of planks, on a wall and on the roof, takes a tone
   * of its own: 1 + courseUp - (courseUp + courseDown) h^2, h the course's place in the golden-ratio
   * sequence (so two courses side by side always differ, and any few of them keep the coat's mean): most
   * courses lie within a little of the coat's tone and about a third are clearly darker, at most
   * `courseDown` darker and `courseUp` lighter (the coat's mean within a few percent, its lightest plank
   * within half as light again: tests/unit/render/tarcoat.test.ts and ark-roof.test.ts). Where a course is
   * under about two pixels high it gives way to the coat's tone.
   */
  courseUp: 0.2,
  courseDown: 0.4,
  /**
   * The roof: its courses are faces without seams, which took their tone from their height, so the whole
   * roof was one tone and read as one plain ribbed surface. A course of the roof is counted from the ridge
   * in courses of `roofCourseW` metres of the kit across the hull (tools/blender/models_ark.py: thirteen
   * courses down each slope), from the world's place, so the low-detail and far roofs, whose bands span
   * several courses, show the courses where the near roof has its boards, and take a gloss of their own
   * (between `roofRoughMin` and `roofRoughMax`). Every face without seams also varies calmly along the
   * hull and across it (`roofAlong` of the tone, over about `roofRun` metres along). A narrow face that is
   * not roof (a lip, the coat inside, no wider than `roofCourseMax`) takes a tone by its key, up to half
   * of `keyTone` lighter or darker.
   */
  roofCourseW: 0.8533,
  roofCourseMax: 1.2,
  keyTone: 0.16,
  roofAlong: 0.2,
  roofRun: 7,
  roofRoughMin: 0.32,
  roofRoughMax: 0.66,
  /**
   * Looking towards the sun the glint is much of what the coat shows, eased under its ceiling (ark.ts
   * ARK_GLINT). A duller plank or course (its roughness towards the top of its range) gives back less of
   * it, by up to this share; never more than the ceiling.
   */
  courseGloss: 0.15,
} as const;

/**
 * Bits of `tarFace.x`: which ends are joints, a band of courses, seams at all, and which ends lie at
 * the wall's end in this file (a bay border or a corner), where the plank goes on in the next bay.
 */
export const TAR_FLAG = { startJoint: 1, endJoint: 2, band: 4, seams: 8, startBorder: 16, endBorder: 32 } as const;


/** Metres to world units (a hex is 20 m across). */
const M = 1 / 20;

/** One flat face of the coat, measured in its UVs (metres; U across, V along the plank). */
export interface TarFace {
  readonly normal: readonly [number, number, number];
  /** The plane's distance from the origin along the normal. */
  readonly d: number;
  readonly u0: number;
  readonly u1: number;
  readonly v0: number;
  readonly v1: number;
  /** +1 if U grows upwards on this face, -1 if it grows downwards. */
  readonly up: number;
  readonly flags: number;
  readonly key: number;
  /** The course (counted from the lowest, 0) that the face's foot lies on; 0 for an upright timber. */
  readonly course: number;
}

/** Faces of a geometry, by the geometry (a mirrored copy is measured on its own: its normals differ). */
const measured = new WeakMap<BufferGeometry, TarFace[]>();

/** Directions of growing U and V on a triangle, in the geometry's frame (null for a degenerate one). */
function uvAxes(p: number[][], t: number[][]): { u: number[]; v: number[] } | null {
  const e1 = [0, 1, 2].map((k) => (p[1]?.[k] as number) - (p[0]?.[k] as number));
  const e2 = [0, 1, 2].map((k) => (p[2]?.[k] as number) - (p[0]?.[k] as number));
  const du1 = (t[1]?.[0] as number) - (t[0]?.[0] as number);
  const dv1 = (t[1]?.[1] as number) - (t[0]?.[1] as number);
  const du2 = (t[2]?.[0] as number) - (t[0]?.[0] as number);
  const dv2 = (t[2]?.[1] as number) - (t[0]?.[1] as number);
  const det = du1 * dv2 - du2 * dv1;
  if (Math.abs(det) < 1e-9) return null;
  const r = 1 / det;
  return { u: [0, 1, 2].map((k) => ((e1[k] as number) * dv2 - (e2[k] as number) * dv1) * r), v: [0, 1, 2].map((k) => ((e2[k] as number) * du1 - (e1[k] as number) * du2) * r) };
}

const unit = (a: number[]): number[] => {
  const l = Math.hypot(...a) || 1;
  return a.map((x) => x / l);
};

/** A small whole number from a face's UV bounds: the same for a face and its mirrored copy. */
function keyOf(u0: number, u1: number, v0: number, v1: number): number {
  let h = 2166136261;
  for (const x of [u0, u1, v0, v1]) {
    h ^= Math.round(x * 100) & 0xffff;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h % 4096;
}

/**
 * The flat faces of a coat geometry (indexed, as the kit's files load): triangles that share a vertex
 * are one face. `banded`: the file draws several courses as one face (the low-detail and far files).
 */
export function tarFaces(geo: BufferGeometry, banded: boolean): { faces: TarFace[]; faceOf: Int32Array } {
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  const count = pos.count;
  const index = geo.index ? Array.from(geo.index.array) : Array.from({ length: count }, (_, i) => i);
  const parent = Int32Array.from({ length: count }, (_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r] as number;
    while (parent[i] !== r) {
      const n = parent[i] as number;
      parent[i] = r;
      i = n;
    }
    return r;
  };
  for (let t = 0; t + 2 < index.length; t += 3) {
    const a = find(index[t] as number);
    for (const k of [1, 2]) {
      const b = find(index[t + k] as number);
      if (a !== b) parent[b] = a;
    }
  }
  // Per face: its vertices' bounds in UV, its normal and plane, and its axes from one good triangle.
  const roots = new Map<number, number>();
  const acc: { n: number[]; d: number; c: number; u0: number; u1: number; v0: number; v1: number; y0: number; axes: { u: number[]; v: number[] } | null }[] = [];
  const faceOf = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const r = find(i);
    let f = roots.get(r);
    if (f === undefined) {
      f = acc.length;
      roots.set(r, f);
      acc.push({ n: [0, 0, 0], d: 0, c: 0, u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity, y0: Infinity, axes: null });
    }
    faceOf[i] = f;
    const a = acc[f] as (typeof acc)[number];
    const n = [nor.getX(i), nor.getY(i), nor.getZ(i)];
    for (let k = 0; k < 3; k++) (a.n[k] as number) += n[k] as number;
    a.d += (n[0] as number) * pos.getX(i) + (n[1] as number) * pos.getY(i) + (n[2] as number) * pos.getZ(i);
    a.c++;
    a.u0 = Math.min(a.u0, uv.getX(i));
    a.u1 = Math.max(a.u1, uv.getX(i));
    a.v0 = Math.min(a.v0, uv.getY(i));
    a.v1 = Math.max(a.v1, uv.getY(i));
    a.y0 = Math.min(a.y0, pos.getY(i));
  }
  for (let t = 0; t + 2 < index.length; t += 3) {
    const a = acc[faceOf[index[t] as number] as number];
    if (!a || a.axes) continue;
    const ids = [0, 1, 2].map((k) => index[t + k] as number);
    a.axes = uvAxes(
      ids.map((i) => [pos.getX(i), pos.getY(i), pos.getZ(i)]),
      ids.map((i) => [uv.getX(i), uv.getY(i)]),
    );
  }
  const shapes = acc.map((a) => {
    const n = unit(a.n);
    const u = a.axes ? unit(a.axes.u) : [0, 1, 0];
    const v = a.axes ? unit(a.axes.v) : [1, 0, 0];
    const height = a.u1 - a.u0;
    // Seams on the faces of a wall whose planks run level: one course (or a band of them, `banded`);
    // never on the narrow lips under the courses, the coat's ends at the entrance or the wide panels inside.
    const wall = Math.abs(n[1] as number) < 0.6 && Math.abs(v[1] as number) < 0.5;
    const seams = wall && (banded ? height >= 0.3 : height >= 0.15 && height < 0.6);
    // An upright timber (its grain runs up: the corner timbers) is one timber from foot to top, though
    // its coat comes in the coat's steps: every piece takes the tone of the lowest course, so that no
    // step in tone or gloss runs across it where two pieces meet.
    const upright = Math.abs(v[1] as number) >= 0.5;
    const course = upright ? 0 : Math.max(0, Math.round((a.y0 - COURSE_FOOT) / TAR_SURFACE.course));
    return { n, d: a.d / a.c, u0: a.u0, u1: a.u1, v0: a.v0, v1: a.v1, up: (u[1] as number) >= 0 ? 1 : -1, seams, course };
  });
  // The wall's ends in this file: the farthest ends of its faces along it (by the face's normal).
  const ends = new Map<string, { lo: number; hi: number }>();
  const wallOf = (s: (typeof shapes)[number]): string => s.n.map((x) => Math.round(x * 20)).join('|');
  for (const s of shapes) {
    if (!s.seams) continue;
    const e = ends.get(wallOf(s)) ?? { lo: Infinity, hi: -Infinity };
    ends.set(wallOf(s), { lo: Math.min(e.lo, s.v0), hi: Math.max(e.hi, s.v1) });
  }
  // Joints: two faces of one plane and one course that meet end to end.
  const joints = shapes.map(() => 0);
  const lane = (s: (typeof shapes)[number]): string => [...s.n.map((x) => Math.round(x * 50)), Math.round(s.d * 200), Math.round(s.u0 * 200), Math.round(s.u1 * 200)].join('|');
  const lanes = new Map<string, number[]>();
  shapes.forEach((s, i) => {
    if (!s.seams) return;
    const k = lane(s);
    const list = lanes.get(k) ?? [];
    list.push(i);
    lanes.set(k, list);
  });
  for (const list of lanes.values()) {
    for (const i of list) {
      for (const j of list) {
        if (i === j) continue;
        const a = shapes[i] as (typeof shapes)[number];
        const b = shapes[j] as (typeof shapes)[number];
        if (Math.abs(a.v1 - b.v0) < 0.003) {
          joints[i] = (joints[i] as number) | TAR_FLAG.endJoint;
          joints[j] = (joints[j] as number) | TAR_FLAG.startJoint;
        }
      }
    }
  }
  const faces: TarFace[] = shapes.map((s, i) => {
    const e = ends.get(wallOf(s));
    const j = joints[i] as number;
    const border = !s.seams || !e ? 0 : (Math.abs(s.v0 - e.lo) < 0.003 && !(j & TAR_FLAG.startJoint) ? TAR_FLAG.startBorder : 0) | (Math.abs(s.v1 - e.hi) < 0.003 && !(j & TAR_FLAG.endJoint) ? TAR_FLAG.endBorder : 0);
    return {
      normal: [s.n[0] as number, s.n[1] as number, s.n[2] as number],
      d: s.d,
      u0: s.u0,
      u1: s.u1,
      v0: s.v0,
      v1: s.v1,
      up: s.up,
      flags: s.seams ? TAR_FLAG.seams | (banded ? TAR_FLAG.band : 0) | j | border : 0,
      key: keyOf(s.u0, s.u1, s.v0, s.v1),
      course: s.course,
    };
  });
  return { faces, faceOf };
}

/** The two attributes of a vertex at UV (u, v) on a face. */
function seamOf(f: TarFace | undefined, u: number, v: number, seam: Float32Array, face: Float32Array, i: number): void {
  if (!f) {
    seam.set([0, 0, 1, 1], i * 4);
    face.set([0, 0, 0, 0], i * 4);
    return;
  }
  seam.set([v - f.v0, f.up > 0 ? u - f.u0 : f.u1 - u, f.v1 - f.v0, f.u1 - f.u0], i * 4);
  face.set([f.flags, f.key, f.course, 0], i * 4);
}

/**
 * Gives a coat geometry from the kit its two attributes (`tarSeam`, `tarFace`). `banded`: the file
 * draws several courses as one face. Returns the geometry.
 */
export function addTarSeams(geo: BufferGeometry, banded: boolean): BufferGeometry {
  const { faces, faceOf } = tarFaces(geo, banded);
  const uv = geo.getAttribute('uv');
  const n = geo.getAttribute('position').count;
  const seam = new Float32Array(n * 4);
  const face = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) seamOf(faces[faceOf[i] as number], uv.getX(i), uv.getY(i), seam, face, i);
  geo.setAttribute('tarSeam', new BufferAttribute(seam, 4));
  geo.setAttribute('tarFace', new BufferAttribute(face, 4));
  geo.userData['tarBanded'] = banded;
  measured.set(geo, faces);
  return geo;
}

/**
 * Gives a piece cut from a coat geometry (the coat's front, ark.ts `trimCoatGeometry`: whole
 * triangles, not indexed) the attributes of the faces it was cut from, so that a plank laid looks the
 * same before and after the front has passed. Nothing happens if the source has none.
 */
export function copyTarSeams(piece: BufferGeometry, source: BufferGeometry): void {
  if (!source.getAttribute('tarSeam')) return;
  let faces = measured.get(source);
  if (!faces) {
    faces = tarFaces(source, source.userData['tarBanded'] === true).faces;
    measured.set(source, faces);
  }
  const pos = piece.getAttribute('position');
  const nor = piece.getAttribute('normal');
  const uv = piece.getAttribute('uv');
  const n = pos.count;
  const seam = new Float32Array(n * 4);
  const face = new Float32Array(n * 4);
  for (let t = 0; t + 2 < n; t += 3) {
    const c = [0, 1, 2].map((k) => (pos.getComponent(t, k) + pos.getComponent(t + 1, k) + pos.getComponent(t + 2, k)) / 3);
    const nn = unit([0, 1, 2].map((k) => nor.getComponent(t, k)));
    const cu = (uv.getX(t) + uv.getX(t + 1) + uv.getX(t + 2)) / 3;
    const cv = (uv.getY(t) + uv.getY(t + 1) + uv.getY(t + 2)) / 3;
    const d = (nn[0] as number) * (c[0] as number) + (nn[1] as number) * (c[1] as number) + (nn[2] as number) * (c[2] as number);
    const f = faces.find(
      (g) => g.normal[0] * (nn[0] as number) + g.normal[1] * (nn[1] as number) + g.normal[2] * (nn[2] as number) > 0.999 && Math.abs(g.d - d) < 0.003 && cu >= g.u0 - 1e-4 && cu <= g.u1 + 1e-4 && cv >= g.v0 - 1e-4 && cv <= g.v1 + 1e-4,
    );
    for (let k = 0; k < 3; k++) seamOf(f, uv.getX(t + k), uv.getY(t + k), seam, face, t + k);
  }
  piece.setAttribute('tarSeam', new BufferAttribute(seam, 4));
  piece.setAttribute('tarFace', new BufferAttribute(face, 4));
}

const f = (x: number): string => x.toFixed(4);

/** Four hashes at once, each of its own component only (no sine: cheap on every graphics chip). */
const HASH = /* glsl */ `
vec4 tarHash(vec4 p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}`;

/** The face's flags and its courses, decoded per vertex and handed on unchanged (flat). */
const FACE_VARYINGS = 'flat varying vec4 vTarBits;\nflat varying vec4 vTarMore;\nflat varying vec2 vTarCourses;\nvarying vec4 vTarSeam;';
const FACE_VERTEX = /* glsl */ `
  {
    float fl = floor(tarFace.x + 0.5);
    vTarBits = mod(floor(fl / vec4(1.0, 2.0, 4.0, 8.0)), 2.0);
    vTarMore = vec4(mod(floor(fl / vec2(16.0, 32.0)), 2.0), floor(tarFace.y + 0.5), floor(tarFace.z + 0.5));
    float high = max(tarSeam.w, 1e-3);
    float n = vTarBits.z > 0.5 ? max(1.0, floor(high / ${f(TAR_SURFACE.course)} + 0.5)) : 1.0;
    vTarCourses = vec2(n, high / n);
    vTarSeam = tarSeam;
  }`;

/** A course's tone by its place `h` (0 to 1, GLSL): most near the coat's tone, some clearly darker (TAR_SURFACE.courseUp, courseDown). */
const COURSE_TONE = (h: string): string => `(${f(1 + TAR_SURFACE.courseUp)} - ${f(TAR_SURFACE.courseUp + TAR_SURFACE.courseDown)} * ${h} * ${h})`;

/** The fragment code before the light: seams, the plank's tone, and what the gloss and the normal need. */
const SURFACE = /* glsl */ `
  // ----- the coat of tar (tarcoat.ts)
  // The face's flags, decoded once per vertex (FACE_VERTEX).
  float tStart = vTarBits.x;
  float tEnd = vTarBits.y;
  float tBand = vTarBits.z;
  float tSeams = vTarBits.w;
  float tStartB = vTarMore.x;
  float tEndB = vTarMore.y;
  float tKey = vTarMore.z;
  float tCourses = vTarCourses.x;
  float tCh = vTarCourses.y;
  float tAlong = vTarSeam.x;
  float tAcross = vTarSeam.y;
  float tLen = max(vTarSeam.z, 1e-3);
  // A pixel's size in metres along and across the planks (outside every branch: derivatives).
  float tFa = max(fwidth(tAlong), 1e-5);
  float tFc = max(fwidth(tAcross), 1e-5);
  float tCourse = min(floor(tAcross / tCh), tCourses - 1.0);
  float tIn = clamp(tAcross - tCourse * tCh, 0.0, tCh);
  float tV = tIn / tCh;
  // The plank: the face itself, or in a band one of the planks drawn into it; a band's own ends (bay
  // borders, corners, the entrance) are no joints.
  // A plank that runs on over the wall's end in this file (a bay border) takes its tone from its
  // course alone, so that its two halves in two bays, whatever files they come from, look the same.
  float tPlank = 0.0;
  float tToStart = tStart > 0.5 ? tAlong : 1e3;
  float tToEnd = tEnd > 0.5 ? tLen - tAlong : 1e3;
  // A face without seams (the roof's courses, the lips, the coat inside) takes its tone from its height
  // alone, the same in every bay.
  float tOver = max(max(tStartB, tEndB), 1.0 - tSeams);
  float tRow = vTarMore.w;
  if (tBand > 0.5) {
    // Each course's joints lie about half a plank on from the course below, give or take a little, and
    // each joint strays a little on its own: never in line with the course below, never a regular grid.
    float tC = tCourse + tRow;
    float tP = ${f(TAR_SURFACE.plank)};
    float tOff = fract(tC * ${f(TAR_SURFACE.bandStep)} + ${f(TAR_SURFACE.bandJitter)} * (tarHash(vec4(tC * 0.71 + 0.3)).x - 0.5)) * tP;
    float tA = tAlong + tOff;
    float tK = floor(tA / tP);
    float tR = tA - tK * tP;
    // Where the joints round this one lie (k - 1 to k + 2), each strayed by its own amount (one hash
    // per joint, all four at once).
    vec4 tJ = (tarHash((tK + vec4(-1.0, 0.0, 1.0, 2.0)) * 1.37 + tC * 17.3) - 0.5) * ${f(TAR_SURFACE.jointJitter)} * tP;
    float tS0 = tR - tJ.y;
    float tE0 = tP + tJ.z - tR;
    tPlank = tK;
    if (tS0 < 0.0) {
      tPlank = tK - 1.0;
      tS0 = tP + tR - tJ.x;
      tE0 = tJ.y - tR;
    } else if (tE0 < 0.0) {
      tPlank = tK + 1.0;
      tS0 = tR - tP - tJ.z;
      tE0 = 2.0 * tP + tJ.w - tR;
    }
    // A joint that would fall within a short step of the band's end is left out: the plank runs on to
    // the end (and over a bay border into the next bay), with no seam and no sliver of another tone there.
    bool tFirst = tAlong - tS0 < ${f(TAR_SURFACE.endClear)};
    bool tLast = tAlong + tE0 > tLen - ${f(TAR_SURFACE.endClear)};
    tToStart = tFirst ? 1e3 : tS0;
    tToEnd = tLast ? 1e3 : tE0;
    tOver = (tFirst && tStartB > 0.5) || (tLast && tEndB > 0.5) ? 1.0 : 0.0;
  }
  tRow += tCourse;
  // The seams: a dark core (its share of the pixel) and darker pitch pooled beside it; where a course
  // is only a few pixels high, their mean.
  float tDc = min(tIn, tCh - tIn);
  float tDj = min(tToStart, tToEnd);
  float tW = ${f(TAR_SURFACE.seamWidth)};
  float tCoreC = clamp((min(tDc + 0.5 * tFc, tW) - max(tDc - 0.5 * tFc, 0.0)) / tFc, 0.0, 1.0);
  float tCoreJ = clamp((min(tDj + 0.5 * tFa, tW) - max(tDj - 0.5 * tFa, 0.0)) / tFa, 0.0, 1.0);
  float tHalo = 1.0 - smoothstep(0.0, ${f(TAR_SURFACE.seamHalo)}, min(tDc + 0.5 * tFc, tDj + 0.5 * tFa));
  float tSeam = max(tCoreC, tCoreJ) * ${f(TAR_SURFACE.seamDark)} + tHalo * ${f(TAR_SURFACE.haloDark)};
  float tMean = (2.0 * tW * ${f(TAR_SURFACE.seamDark)} + ${f(TAR_SURFACE.seamHalo)} * ${f(TAR_SURFACE.haloDark)}) / tCh;
  float tSharp = smoothstep(0.3 * tCh, 0.1 * tCh, tFc);
  tSeam = tSeams * mix(tMean, tSeam, tSharp);
  // The plank's tone and gloss: from the plank, its course and its bay (every bay looks its own, though
  // the kit repeats), or from the course alone for a plank that runs on over a bay border.
  float tHull = (vWorld.x - uTarOrigin.x + vWorld.z - uTarOrigin.y) * ${f(1 / M)};
  float tBay = floor((vWorld.x - uTarOrigin.x) * ${f(1 / M)} / ${f(TAR_SURFACE.plank * 3)} + 0.5 / ${f(TAR_SURFACE.plank * 3)});
  float tH1 = tarHash(vec4(tOver > 0.5 ? tRow * 1.73 + 0.61 : tKey * 0.137 + tRow * 1.71 + tBay * 7.31 + tPlank * 23.3 + 0.37)).x;
  float tH2 = fract(tH1 * 7.31 + 0.37);
  float tTone = 1.0 + ${f(TAR_SURFACE.tone)} * (tH1 - 0.5);
  // The roof's courses, counted from the ridge across the hull in the kit's metres (outside every branch:
  // derivatives). tUp: a face that looks up (the roof), from the world's own slopes.
  vec3 tNw = cross(dFdx(vWorld), dFdy(vWorld));
  float tUp = step(0.7 * length(tNw), abs(tNw.y));
  float tKz = abs(vWorld.z - uTarOrigin.y) / (uTarAcross * ${f(TAR_SURFACE.roofCourseW)});
  float tKs = 1.0 - smoothstep(0.3, 0.6, fwidth(tKz));
  float tRough = 0.0;
  // How sharply a course is seen (1: at least about two pixels), for the course's share of the glint.
  float tCourseSeen = 0.0;
  if (tSeams < 0.5) {
    // The roof, the lips and the coat inside: the roof's courses a tone each (TAR_SURFACE.courseUp,
    // courseDown), counted from the world's place, so the near, low-detail and far roofs agree; another
    // narrow face (a lip, the coat inside) its own tone by its key (keyTone); and all of them the same calm
    // change along and across the hull, from the world's place.
    float tNarrow = step(tCh, ${f(TAR_SURFACE.roofCourseMax)}) * (1.0 - tUp);
    float tHc = tarHash(vec4(tKey * 0.173 + 0.29)).x;
    // A course of the roof: its number from the ridge, the two slopes apart; its tone's place in the
    // golden-ratio sequence, so neighbouring courses always differ and any few of them keep the coat's mean.
    float tHr = fract(floor(tKz) * 0.618034 + (vWorld.z > uTarOrigin.y ? 0.5 : 0.0) + 0.17);
    float tRs = tUp * tKs;
    tH2 = mix(0.5, fract(tHc * 5.17 + 0.11), tNarrow);
    tH2 = mix(tH2, fract(tHr * 5.17 + 0.11), tRs);
    tRough = tRs;
    tCourseSeen = tRs;
    vec2 tWm = (vWorld.xz - uTarOrigin) * ${f(1 / M)};
    float tRun = vnoise(vec2(tWm.x / ${f(TAR_SURFACE.roofRun)}, tWm.y / 1.3 + 17.0)) * 0.7 + vnoise(vec2(tWm.x / ${f(TAR_SURFACE.roofRun * 0.4)} + 5.1, tWm.y / 0.9 + 2.3)) * 0.3;
    tTone = (1.0 + ${f(TAR_SURFACE.keyTone)} * (tHc - 0.5) * tNarrow + (${COURSE_TONE('tHr')} - 1.0) * tRs) * (1.0 + ${f(TAR_SURFACE.roofAlong)} * (tRun - 0.5));
  } else {
    // A course of planks on a wall: a tone of its own, where it is at least about two pixels high.
    float tCs = 1.0 - smoothstep(0.35 * tCh, 0.7 * tCh, tFc);
    float tHw = fract(tRow * 0.618034 + 0.31);
    tTone *= 1.0 + (${COURSE_TONE('tHw')} - 1.0) * tCs;
    // The course's gloss: its planks lean together towards glossy or dull.
    tH2 = mix(tH2, 0.5 * tH2 + 0.5 * fract(tHw * 5.17 + 0.11), tCs);
    tCourseSeen = tCs;
  }
  float tStroke = 0.5;
  // Brush strokes along the plank: long and narrow, gone before they could shimmer. They run on in
  // metres along the hull from its west end, so a plank's two halves in two bays meet without a step.
  float tNear = 1.0 - smoothstep(0.006, 0.03, max(tFa, tFc));
  if (tNear > 0.0) tStroke = mix(0.5, vnoise(vec2(tHull * 1.7 + tRow * 3.1, tV * 7.0 + tRow * 5.3)), tNear);
  tTone *= 1.0 + ${f(TAR_SURFACE.strokeTone)} * (tStroke - 0.5);
  diffuseColor.rgb *= tTone * (1.0 - tSeam);
`;

/** After the light (and the glint's ceiling): a duller course gives back less of the glint. */
const COURSE_GLINT = /* glsl */ `
  {
    float tGl = 1.0 - ${f(TAR_SURFACE.courseGloss)} * tH2 * tCourseSeen;
    reflectedLight.directSpecular *= tGl;
    reflectedLight.indirectSpecular *= tGl;
  }
`;

const GLOSS = /* glsl */ `
  roughnessFactor = mix(mix(${f(TAR_SURFACE.roughMin)}, ${f(TAR_SURFACE.roofRoughMin)}, tRough), mix(${f(TAR_SURFACE.roughMax)}, ${f(TAR_SURFACE.roofRoughMax)}, tRough), tH2) + ${f(TAR_SURFACE.lipRough)} * (1.0 - tV) * (1.0 - tV) * tSeams + ${f(TAR_SURFACE.strokeRough)} * (tStroke - 0.5);
  roughnessFactor = clamp(mix(roughnessFactor, ${f(TAR_SURFACE.seamRough)}, clamp(tSeam * 1.6, 0.0, 1.0)), ${f(TAR_SURFACE.roughFloor)}, 1.0);
`;

/** The plank's slight swell across its course: the normal leans with the slope. */
const SWELL = /* glsl */ `
  {
    // height = swell * (1 - s^2), s from -1 at the foot to 1 at the top; its slope across, in world units per world unit.
    float tS = 2.0 * tV - 1.0;
    float tSlope = ${f(TAR_SURFACE.swell)} * -2.0 * tS * 2.0 / tCh * tSeams * tSharp;
    vec2 tDh = vec2(dFdx(tAcross), dFdy(tAcross)) * tSlope * ${f(M)};
    vec3 tSx = dFdx(-vViewPosition);
    vec3 tSy = dFdy(-vViewPosition);
    vec3 tR1 = cross(tSy, normal);
    vec3 tR2 = cross(normal, tSx);
    float tDet = dot(tSx, tR1) * faceDirection;
    vec3 tGrad = sign(tDet) * (tDh.x * tR1 + tDh.y * tR2);
    normal = normalize(abs(tDet) * normal - tGrad);
  }
`;

/** The define that switches the surface on: without it the shader is the plain one, as before. */
const ON = 'TEVAH_TAR_SURFACE';

/**
 * Adds the coat's surface to its material, after the shader additions every object gets
 * (shaders.ts `patchObject`, which must be applied first). `on`: medium and high.
 */
export function patchTarCoat(material: Material, on: boolean): void {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${key()}-tar-${material.defines?.[ON] !== undefined ? 'on' : 'off'}`;
  setTarSurface(material, on);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.uniforms['uTarOrigin'] = tarOrigin;
    shader.uniforms['uTarAcross'] = tarAcross;
    patchTarShader(shader);
  };
}

/** Where the hull's strokes are counted from (world x and z of its west end; ark.ts sets it). */
export const tarOrigin = { value: new Vector2(0, 0) };
/** World units per metre of the kit across the hull (the pieces' width scale, ark.ts sets it): the roof's courses are counted in it. */
export const tarAcross = { value: 1 / 20 };

/** Switches the surface on or off (a change of quality level). */
export function setTarSurface(material: Material, on: boolean): void {
  const defines = (material.defines ??= {}) as Record<string, unknown>;
  const was = defines[ON] !== undefined;
  if (on) defines[ON] = '';
  else delete defines[ON];
  if (was !== on) material.needsUpdate = true;
}

/** A block of shader code that is compiled only with the surface on. */
const only = (code: string): string => `#ifdef ${ON}\n${code}\n#endif`;

/** The shader's text with the coat's additions (also for the unit tests). */
export function patchTarShader(shader: Pick<WebGLProgramParametersWithUniforms, 'vertexShader' | 'fragmentShader'>): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${only(`attribute vec4 tarSeam;\nattribute vec4 tarFace;\n${FACE_VARYINGS}`)}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${only(FACE_VERTEX)}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${only(`${FACE_VARYINGS}\nuniform vec2 uTarOrigin;\nuniform float uTarAcross;\n${HASH}`)}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${only(SURFACE)}`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${only(GLOSS)}`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${only(SWELL)}`)
    .replace('#include <aomap_fragment>', `${only(COURSE_GLINT)}\n#include <aomap_fragment>`);
}
