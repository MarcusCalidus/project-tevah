import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AnimationClip, Line3, Matrix4, Quaternion, QuaternionKeyframeTrack, Ray, Triangle, Vector3, VectorKeyframeTrack } from 'three';
import type { KeyframeTrack } from 'three';
import { dragFromWalk } from '../../../src/render/figures.ts';

/**
 * Long hair down the back, measured on the built files as the game poses them (step 26j, decision 218):
 * a figure file skinned on the CPU (joint's world matrix × inverse bind matrix, four weights a vertex),
 * its joints posed by a clip of `figure_moves.glb` or `villager_moves.glb` (sampled by node name with
 * three.js's own interpolants), and the pull (`drag`) made from the walk by the renderer's own
 * `dragFromWalk`. Distances are metres.
 *
 * The hanging hair is every hair vertex that rests below the head joint (the joint at the top of the
 * neck: the hair on the skull lies above it); the hair down the back is the part of it that rests behind
 * the body's middle (a lock forward over a shoulder is not), and its free end the part of that which
 * rests within `END_SPAN` of its lowest point. How far it stands off is its distance from the nearest surface of the
 * trunk (skin and cloth, not the arms). Whether something comes through it is looked at on the hair down
 * the back, below `BELOW_NECK`: cloth of the trunk over the hair's outer face, and an arm (taken as a rod
 * round its bones). The cloth is thin and layered (a shawl over a vest, a sash round the waist), so
 * which side of it a point lies on cannot be told from its surface at a rim or a hem; cloth lying over
 * the hair, along the hair's own normal, can.
 */

interface Doc {
  nodes: { name?: string; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; mesh?: number }[];
  scenes: { nodes: number[] }[];
  scene?: number;
  skins?: { joints: number[]; inverseBindMatrices: number }[];
  meshes?: { primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[];
  materials?: { name: string }[];
  animations?: { name: string; channels: { sampler: number; target: { node: number; path: string } }[]; samplers: { input: number; output: number }[] }[];
  accessors: { bufferView: number; byteOffset?: number; count: number; type: string; componentType: number; normalized?: boolean }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}

interface File {
  readonly doc: Doc;
  readonly bin: Buffer;
}

const files = new Map<string, File>();

function load(name: string): File {
  let f = files.get(name);
  if (!f) {
    const b = readFileSync(join(process.env['HAIR_MODELS'] ?? join('assets', 'models'), `${name}.glb`));
    const len = b.readUInt32LE(12);
    f = { doc: JSON.parse(b.subarray(20, 20 + len).toString()) as Doc, bin: b.subarray(20 + len + 8) };
    files.set(name, f);
  }
  return f;
}

const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function read(f: File, ai: number): Float64Array {
  const a = f.doc.accessors[ai];
  if (!a) throw new Error(`no accessor ${ai}`);
  const n = WIDTH[a.type] ?? 1;
  const size = a.componentType === 5126 || a.componentType === 5125 ? 4 : a.componentType === 5123 || a.componentType === 5122 ? 2 : 1;
  const v = f.doc.bufferViews[a.bufferView];
  const stride = v?.byteStride ?? n * size;
  const base = (v?.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out = new Float64Array(a.count * n);
  for (let i = 0; i < a.count; i++) {
    for (let k = 0; k < n; k++) {
      const at = base + i * stride + k * size;
      let x: number;
      if (a.componentType === 5126) x = f.bin.readFloatLE(at);
      else if (a.componentType === 5125) x = f.bin.readUInt32LE(at);
      else if (a.componentType === 5123) x = f.bin.readUInt16LE(at) / (a.normalized ? 65535 : 1);
      else x = f.bin.readUInt8(at) / (a.normalized ? 255 : 1);
      out[i * n + k] = x;
    }
  }
  return out;
}

/** The moves file that holds a clip. */
function movesFileOf(move: string): string {
  const source = move === 'drag' ? 'walk' : move;
  for (const name of ['figure_moves', 'villager_moves']) if (load(name).doc.animations?.some((a) => a.name === source)) return name;
  throw new Error(`no clip ${move}`);
}

const clips = new Map<string, AnimationClip>();

/** A clip as three.js tracks (`<node>.quaternion`, `<node>.position`), the pull made from the walk by the renderer's own code. */
export function clipOf(move: string): AnimationClip {
  let c = clips.get(move);
  if (c) return c;
  if (move === 'drag') {
    c = dragFromWalk(clipOf('walk'));
  } else {
    const m = load(movesFileOf(move));
    const anim = m.doc.animations?.find((a) => a.name === move);
    if (!anim) throw new Error(`no clip ${move}`);
    const tracks: KeyframeTrack[] = [];
    for (const ch of anim.channels) {
      const smp = anim.samplers[ch.sampler];
      if (!smp) continue;
      const name = m.doc.nodes[ch.target.node]?.name ?? '';
      const times = Array.from(read(m, smp.input));
      const values = Array.from(read(m, smp.output));
      if (ch.target.path === 'rotation') tracks.push(new QuaternionKeyframeTrack(`${name}.quaternion`, times, values));
      else if (ch.target.path === 'translation') tracks.push(new VectorKeyframeTrack(`${name}.position`, times, values));
    }
    c = new AnimationClip(move, -1, tracks);
  }
  clips.set(move, c);
  return c;
}

/** The joints' names a clip moves. */
export function clipJoints(move: string): string[] {
  return clipOf(move).tracks.map((t) => t.name.slice(0, t.name.lastIndexOf('.')));
}

/** Every joint name of a figure file's skin. */
export function skinJoints(figure: string): string[] {
  const f = load(figure);
  const skin = f.doc.skins?.[0];
  return skin ? skin.joints.map((j) => f.doc.nodes[j]?.name ?? '') : [];
}

interface Figure {
  /** Rest positions, normals, joints and weights of every vertex, and which part each vertex is (material). */
  readonly pos: Float64Array;
  readonly nrm: Float64Array;
  readonly joints: Uint8Array;
  readonly weights: Float64Array;
  readonly hair: Uint8Array;
  /** Triangles of the body (everything but the hair): vertex indices. */
  readonly bodyTris: Int32Array;
  readonly count: number;
}

const figures = new Map<string, Figure>();

function figureOf(name: string): Figure {
  let fig = figures.get(name);
  if (fig) return fig;
  const f = load(name);
  const mesh = f.doc.meshes?.[0];
  if (!mesh) throw new Error(`no mesh in ${name}`);
  const pos: number[] = [];
  const nrm: number[] = [];
  const joints: number[] = [];
  const weights: number[] = [];
  const hair: number[] = [];
  const tris: number[] = [];
  for (const p of mesh.primitives) {
    const base = pos.length / 3;
    const P = read(f, p.attributes['POSITION'] as number);
    const N = read(f, p.attributes['NORMAL'] as number);
    const J = read(f, p.attributes['JOINTS_0'] as number);
    const W = read(f, p.attributes['WEIGHTS_0'] as number);
    const I = read(f, p.indices);
    const isHair = f.doc.materials?.[p.material]?.name === 'hair';
    pos.push(...P);
    nrm.push(...N);
    joints.push(...J);
    weights.push(...W);
    for (let i = 0; i < P.length / 3; i++) hair.push(isHair ? 1 : 0);
    if (!isHair) for (const i of I) tris.push(base + i);
  }
  fig = { pos: Float64Array.from(pos), nrm: Float64Array.from(nrm), joints: Uint8Array.from(joints), weights: Float64Array.from(weights), hair: Uint8Array.from(hair), bodyTris: Int32Array.from(tris), count: pos.length / 3 };
  figures.set(name, fig);
  return fig;
}

/** The skin's joint matrices of a figure posed by `move` at `t` seconds (no move: the rest pose). */
function jointMatrices(figure: string, move: string | null, t: number): Matrix4[] {
  const f = load(figure);
  const pose = new Map<string, { q?: Quaternion; p?: Vector3 }>();
  if (move) {
    const clip = clipOf(move);
    const dur = clip.duration;
    const tt = dur > 0 ? ((t % dur) + dur) % dur : 0;
    for (const track of clip.tracks) {
      const node = track.name.slice(0, track.name.lastIndexOf('.'));
      const v = track.InterpolantFactoryMethodLinear(new Float64Array(track.getValueSize())).evaluate(tt);
      const e = pose.get(node) ?? {};
      if (track.name.endsWith('.quaternion')) e.q = new Quaternion(v[0], v[1], v[2], v[3]);
      else e.p = new Vector3(v[0], v[1], v[2]);
      pose.set(node, e);
    }
  }
  const world = new Map<number, Matrix4>();
  const walk = (i: number, parent: Matrix4): void => {
    const n = f.doc.nodes[i];
    if (!n) return;
    const e = pose.get(n.name ?? '');
    const tr = n.translation ?? [0, 0, 0];
    const r = n.rotation ?? [0, 0, 0, 1];
    const s = n.scale ?? [1, 1, 1];
    const local = new Matrix4().compose(e?.p ?? new Vector3(tr[0], tr[1], tr[2]), e?.q ?? new Quaternion(r[0], r[1], r[2], r[3]), new Vector3(s[0], s[1], s[2]));
    const here = parent.clone().multiply(local);
    world.set(i, here);
    for (const c of n.children ?? []) walk(c, here);
  };
  for (const r of f.doc.scenes[f.doc.scene ?? 0]?.nodes ?? []) walk(r, new Matrix4());
  const skin = f.doc.skins?.[0];
  if (!skin) throw new Error(`no skin in ${figure}`);
  const ibm = read(f, skin.inverseBindMatrices);
  return skin.joints.map((j, k) => (world.get(j) ?? new Matrix4()).clone().multiply(new Matrix4().fromArray(Array.from(ibm.subarray(k * 16, k * 16 + 16)))));
}

/** Positions and normals of every vertex of a figure posed by `move` at `t` (null: at rest). */
export function posed(figure: string, move: string | null, t: number): { pos: Float64Array; nrm: Float64Array } {
  const fig = figureOf(figure);
  const jm = jointMatrices(figure, move, t).map((m) => m.elements);
  const pos = new Float64Array(fig.count * 3);
  const nrm = new Float64Array(fig.count * 3);
  for (let i = 0; i < fig.count; i++) {
    const x = fig.pos[i * 3] as number;
    const y = fig.pos[i * 3 + 1] as number;
    const z = fig.pos[i * 3 + 2] as number;
    const nx = fig.nrm[i * 3] as number;
    const ny = fig.nrm[i * 3 + 1] as number;
    const nz = fig.nrm[i * 3 + 2] as number;
    let px = 0;
    let py = 0;
    let pz = 0;
    let qx = 0;
    let qy = 0;
    let qz = 0;
    for (let k = 0; k < 4; k++) {
      const w = fig.weights[i * 4 + k] as number;
      if (w === 0) continue;
      const e = jm[fig.joints[i * 4 + k] as number] as number[];
      px += w * ((e[0] as number) * x + (e[4] as number) * y + (e[8] as number) * z + (e[12] as number));
      py += w * ((e[1] as number) * x + (e[5] as number) * y + (e[9] as number) * z + (e[13] as number));
      pz += w * ((e[2] as number) * x + (e[6] as number) * y + (e[10] as number) * z + (e[14] as number));
      qx += w * ((e[0] as number) * nx + (e[4] as number) * ny + (e[8] as number) * nz);
      qy += w * ((e[1] as number) * nx + (e[5] as number) * ny + (e[9] as number) * nz);
      qz += w * ((e[2] as number) * nx + (e[6] as number) * ny + (e[10] as number) * nz);
    }
    const l = Math.hypot(qx, qy, qz) || 1;
    pos[i * 3] = px;
    pos[i * 3 + 1] = py;
    pos[i * 3 + 2] = pz;
    nrm[i * 3] = qx / l;
    nrm[i * 3 + 1] = qy / l;
    nrm[i * 3 + 2] = qz / l;
  }
  return { pos, nrm };
}

/** How far up from its lowest point the hanging hair counts as its free end, metres. */
export const END_SPAN = 0.06;
/**
 * How far below the neck joint the hair down the back is looked at for cloth or an arm coming through
 * it, metres: above it the hair passes the collar's edge, which it lies against at rest.
 */
export const BELOW_NECK = 0.06;
/** How near the hanging hair (at rest) a triangle of the body must be to be measured against, metres. */
const NEAR = 0.4;
/** How far out from the hair's outer face (along its normal) cloth over it is looked for, metres. */
const COVER = 0.03;
/** The arms as rods round their bones (upper arm, forearm, hand), with the rod's radius (a forearm in its sleeve), metres. */
const ARMS = [['upper_arm_l', 'forearm_l', 'hand_l'], ['upper_arm_r', 'forearm_r', 'hand_r']] as const;
const ARM_R = 0.045;

interface Hanging {
  /** The hanging hair's vertices; those of them behind the body's middle (the hair down the back, not a lock forward over a shoulder); and the free end of the hair down the back. */
  readonly all: number[];
  readonly back: Set<number>;
  readonly end: number[];
  /** Those resting `BELOW_NECK` below the neck joint and behind the body's middle: the hair down the back, not a lock forward over a shoulder. */
  readonly low: Set<number>;
  /** The trunk's triangles near it (vertex indices, three a triangle): neither an arm's nor the neck's or the head's, so the back, the shoulders and the chest. */
  readonly trunk: number[];
}

const hangings = new Map<string, Hanging>();

/** Where a joint of a figure rests (the figure's frame, metres). */
function restAt(figure: string, joint: string): Vector3 {
  const f = load(figure);
  const skin = f.doc.skins?.[0];
  const k = skin?.joints.findIndex((j) => f.doc.nodes[j]?.name === joint) ?? -1;
  if (!skin || k < 0) throw new Error(`no joint ${joint} in ${figure}`);
  const ibm = read(f, skin.inverseBindMatrices);
  // The inverse bind matrix takes the joint's rest place to the origin.
  return new Vector3().setFromMatrixPosition(new Matrix4().fromArray(Array.from(ibm.subarray(k * 16, k * 16 + 16))).invert());
}

/** Where a joint of a figure is in a pose (the figure's frame, metres). */
function jointAt(figure: string, move: string | null, t: number, joint: string): Vector3 {
  const f = load(figure);
  const k = f.doc.skins?.[0]?.joints.findIndex((j) => f.doc.nodes[j]?.name === joint) ?? -1;
  return restAt(figure, joint).applyMatrix4(jointMatrices(figure, move, t)[k] as Matrix4);
}

function hangingOf(figure: string): Hanging {
  let h = hangings.get(figure);
  if (h) return h;
  const fig = figureOf(figure);
  const neckY = restAt(figure, 'neck').y;
  const headY = restAt(figure, 'head').y;
  const all: number[] = [];
  for (let i = 0; i < fig.count; i++) if (fig.hair[i] && (fig.pos[i * 3 + 1] as number) < headY) all.push(i);
  const low = new Set(all.filter((i) => (fig.pos[i * 3 + 1] as number) < neckY - BELOW_NECK && (fig.pos[i * 3 + 2] as number) < 0));
  // The free end of the hair down the back: behind the body's middle, so never a lock forward over a shoulder.
  const back = all.filter((i) => (fig.pos[i * 3 + 2] as number) < 0);
  const lowest = Math.min(...back.map((i) => fig.pos[i * 3 + 1] as number));
  const end = back.filter((i) => (fig.pos[i * 3 + 1] as number) < lowest + END_SPAN);
  const at = (v: number): Vector3 => new Vector3(fig.pos[v * 3] as number, fig.pos[v * 3 + 1] as number, fig.pos[v * 3 + 2] as number);
  // The arms', the neck's and the head's joints: a triangle whose corners all follow mostly the others is the trunk's.
  const names = skinJoints(figure);
  const arm = new Set(names.flatMap((n, k) => (/^(upper_arm|forearm|hand|grip)_|^neck$|^head$|^hair/.test(n) ? [k] : [])));
  const armShare = (v: number): number => {
    let s = 0;
    for (let k = 0; k < 4; k++) if (arm.has(fig.joints[v * 4 + k] as number)) s += fig.weights[v * 4 + k] as number;
    return s;
  };
  const trunk: number[] = [];
  for (let t = 0; t < fig.bodyTris.length; t += 3) {
    const tri = [0, 1, 2].map((k) => fig.bodyTris[t + k] as number);
    const c = tri.reduce((acc, v) => acc.add(at(v)), new Vector3()).divideScalar(3);
    if (tri.every((v) => armShare(v) < 0.5) && all.some((i) => at(i).distanceTo(c) < NEAR)) trunk.push(...tri);
  }
  h = { all, back: new Set(back), end, low, trunk };
  hangings.set(figure, h);
  return h;
}

/** The distance of point p from the nearest of the triangles (Ericson, Real-Time Collision Detection 5.1.5). */
function distance(p: Vector3, pos: Float64Array, tris: readonly number[]): number {
  let best = Infinity;
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const q = new Vector3();
  const tri = new Triangle();
  for (let t = 0; t < tris.length; t += 3) {
    a.fromArray(pos, (tris[t] as number) * 3);
    b.fromArray(pos, (tris[t + 1] as number) * 3);
    c.fromArray(pos, (tris[t + 2] as number) * 3);
    tri.set(a, b, c).closestPointToPoint(p, q);
    best = Math.min(best, q.distanceTo(p));
  }
  return best;
}

/** How far along the ray from p in direction d (unit) the first of the triangles lies (either face), or Infinity if none within `max`. */
function rayHit(p: Vector3, d: Vector3, pos: Float64Array, tris: readonly number[], max: number): number {
  const ray = new Ray(p, d);
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const hit = new Vector3();
  let best = Infinity;
  for (let t = 0; t < tris.length; t += 3) {
    a.fromArray(pos, (tris[t] as number) * 3);
    b.fromArray(pos, (tris[t + 1] as number) * 3);
    c.fromArray(pos, (tris[t + 2] as number) * 3);
    if (!ray.intersectTriangle(a, b, c, false, hit)) continue;
    const s = hit.distanceTo(p);
    if (s > 1e-5 && s < max) best = Math.min(best, s);
  }
  return best;
}

/** The nearest point to p on a line through the given points. */
function nearestOnLine(p: Vector3, line: readonly Vector3[]): Vector3 {
  let best = (line[0] as Vector3).clone();
  let bd = Infinity;
  for (let k = 0; k + 1 < line.length; k++) {
    const seg = new Line3(line[k] as Vector3, line[k + 1] as Vector3);
    const c = seg.closestPointToPoint(p, true, new Vector3());
    const d = c.distanceTo(p);
    if (d < bd) [bd, best] = [d, c];
  }
  return best;
}

interface Pose {
  /** Each hanging hair vertex's distance from the trunk. */
  readonly trunk: Map<number, number>;
  /** How deep each vertex of the hair down the back lies in an arm (negative: how far outside). */
  readonly arm: Map<number, number>;
  /** For each vertex of the hair down the back, how near over its face (along its normal) the trunk's cloth lies; Infinity if not within `COVER`. */
  readonly cover: Map<number, number>;
}

function poseOf(figure: string, move: string | null, t: number): Pose {
  const h = hangingOf(figure);
  const { pos, nrm } = posed(figure, move, t);
  const arms = ARMS.map((side) => side.map((j) => jointAt(figure, move, t, j)));
  const trunk = new Map<number, number>();
  const arm = new Map<number, number>();
  const cover = new Map<number, number>();
  for (const i of h.all) {
    const p = new Vector3().fromArray(pos, i * 3);
    trunk.set(i, distance(p, pos, h.trunk));
    if (!h.low.has(i)) continue;
    arm.set(i, Math.max(...arms.map((line) => ARM_R - nearestOnLine(p, line).distanceTo(p))));
    cover.set(i, rayHit(p, new Vector3().fromArray(nrm, i * 3), pos, h.trunk, COVER));
  }
  return { trunk, arm, cover };
}

export interface HairMeasure {
  /** The free end's largest distance from the trunk over the frames measured, metres. */
  readonly endOff: number;
  /** How much further from the trunk than at rest the free end comes at most, metres. */
  readonly endLift: number;
  /** How much further from the trunk than at rest any of the hair down the back comes at most, metres. */
  readonly lift: number;
  /** How much deeper than at rest any of the hair down the back goes into an arm at most, metres (0 if never). */
  readonly inArm: number;
  /**
   * How many vertices of the hair down the back cloth of the trunk comes through, in any of the frames:
   * cloth lies over the hair's outer face (along its normal), where at rest none does.
   */
  readonly covered: number;
  /** The frame (seconds) where the free end stands off most. */
  readonly worstAt: number;
}

const rests = new Map<string, Pose>();

/** The hanging hair of a figure over `frames` evenly spaced frames of a clip (null: the rest pose only), against its rest pose. */
export function measureHair(figure: string, move: string | null, frames = 12): HairMeasure {
  const h = hangingOf(figure);
  let rest = rests.get(figure);
  if (!rest) rests.set(figure, (rest = poseOf(figure, null, 0)));
  const dur = move ? clipOf(move).duration : 0;
  let endOff = 0;
  let endLift = 0;
  let lift = 0;
  let inArm = 0;
  let worstAt = 0;
  const covered = new Set<number>();
  const ends = new Set(h.end);
  for (let k = 0; k < (move ? frames : 1); k++) {
    const t = (dur * k) / frames;
    const at = poseOf(figure, move, t);
    for (const i of h.all) {
      const d = at.trunk.get(i) as number;
      const r = rest.trunk.get(i) as number;
      if (h.back.has(i)) lift = Math.max(lift, d - r);
      if (ends.has(i)) {
        endLift = Math.max(endLift, d - r);
        if (d > endOff) [endOff, worstAt] = [d, t];
      }
      if (!h.low.has(i)) continue;
      inArm = Math.max(inArm, (at.arm.get(i) as number) - Math.max(0, rest.arm.get(i) as number));
      if (rest.cover.get(i) === Infinity && (at.cover.get(i) as number) < COVER) covered.add(i);
    }
  }
  return { endOff, endLift, lift, inArm, covered: covered.size, worstAt };
}

/** The three figures with long hair down the back (decision 218). */
export const LONG_HAIR = ['figure_japheth_wife', 'figure_ham_wife', 'villager_woman_b'] as const;

/** Every clip a figure can play: the family's and the settlements' moves, and the pull the renderer makes from the walk. */
export function everyMove(): string[] {
  const names = ['figure_moves', 'villager_moves'].flatMap((f) => (load(f).doc.animations ?? []).map((a) => a.name));
  return [...new Set([...names, 'drag'])];
}
