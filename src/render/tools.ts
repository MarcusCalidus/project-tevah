/**
 * The tools of the model set with a handle and a head (the axe in its block, the adze and the mallet
 * leaning on their logs). Until step 26f the building ground laid them by the hewing trestle (art/ark.ts
 * `siteWork`); it lays none now: a head stands square to its handle, and once the view turns some side
 * sees any tool lying by itself square across, a T (CONTRIBUTING section 3;
 * tests/unit/art/tools-lying.test.ts). render/objects.ts still poses any tool a layout gives it. The
 * model set's tools come with their handles at about 30 degrees, low enough to read as a T from the
 * game's camera; here each tool's handle and head are set again, as one piece, so that the handle rises
 * at HANDLE_RISE:
 *
 *  - the axe: its head stays sunk in the block's top (only its back shows), its handle turned to come
 *    down towards the viewer's side, to the ground;
 *  - the adze and the mallet: their heads stay on the ground, their handles rise more steeply on to
 *    their logs.
 *
 * The block and the logs stay as the model has them. Everything here works on plain positions, so a
 * unit test can check the pose against the model files themselves.
 */

import { BufferAttribute, Matrix4, Quaternion, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import type { Model, ModelPart } from './models.ts';

export type ToolKind = 'axe' | 'adze' | 'mallet';

/** How steeply a tool's handle rises from the ground once set (radians). */
export const HANDLE_RISE = (45 * Math.PI) / 180;

/** How far in from the block's front edge the axe's head sits (metres). */
const AXE_IN_FROM_RIM = 0.08;

/** A handle's two ends (model space, metres). */
export interface HandleAxis {
  readonly head: Vector3;
  readonly butt: Vector3;
}

const at = (p: ArrayLike<number>, i: number): Vector3 => new Vector3(p[i * 3] as number, p[i * 3 + 1] as number, p[i * 3 + 2] as number);

/**
 * The handle's ends, from the positions of the handle's material (and, for a head of iron, of the
 * head): the main axis of the handle's points, its ends where the points end along it; the head end
 * is the one nearer the iron, or (a mallet, its head of wood) the end where the points spread widest.
 */
export function handleAxis(handle: ArrayLike<number>, iron: ArrayLike<number> | null): HandleAxis {
  const n = Math.floor(handle.length / 3);
  const c = new Vector3();
  for (let i = 0; i < n; i++) c.add(at(handle, i));
  c.divideScalar(Math.max(1, n));
  // The main axis by power iteration on the spread of the points.
  const cov = new Float64Array(9);
  for (let i = 0; i < n; i++) {
    const d = at(handle, i).sub(c);
    const v = [d.x, d.y, d.z];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) cov[a * 3 + b] = (cov[a * 3 + b] as number) + (v[a] as number) * (v[b] as number);
  }
  const C = (i: number): number => cov[i] as number;
  let u = new Vector3(0.3, 0.5, 0.8).normalize();
  for (let k = 0; k < 40; k++) {
    u = new Vector3(C(0) * u.x + C(1) * u.y + C(2) * u.z, C(3) * u.x + C(4) * u.y + C(5) * u.z, C(6) * u.x + C(7) * u.y + C(8) * u.z).normalize();
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    const t = at(handle, i).sub(c).dot(u);
    lo = Math.min(lo, t);
    hi = Math.max(hi, t);
  }
  const a = c.clone().addScaledVector(u, lo);
  const b = c.clone().addScaledVector(u, hi);
  let headAtB: boolean;
  if (iron && iron.length >= 3) {
    const m = new Vector3();
    const k = Math.floor(iron.length / 3);
    for (let i = 0; i < k; i++) m.add(at(iron, i));
    m.divideScalar(k);
    headAtB = m.distanceTo(b) < m.distanceTo(a);
  } else {
    // The end whose points stand furthest off the axis carries the head.
    const spread = (t0: number): number => {
      let s = 0;
      let m = 0;
      for (let i = 0; i < n; i++) {
        const d = at(handle, i).sub(c);
        const t = d.dot(u);
        if (Math.abs(t - t0) > (hi - lo) * 0.2) continue;
        s += d.addScaledVector(u, -t).length();
        m++;
      }
      return m > 0 ? s / m : 0;
    };
    headAtB = spread(hi) > spread(lo);
  }
  return headAtB ? { head: b, butt: a } : { head: a, butt: b };
}

/**
 * The transform (model space) that sets a tool's handle and head anew: about the head, so the head
 * stays where it is, the handle turned in its own upright plane to rise at HANDLE_RISE. The axe is
 * first mirrored front to back (its handle then comes down towards the viewer's side; the blade stays
 * down in the block), so its handle runs from the head down to the ground.
 */
export function posing(axis: HandleAxis, kind: ToolKind, blockRim: number | null = null): Matrix4 {
  const head = axis.head;
  const d = axis.butt.clone().sub(head);
  const out = new Matrix4();
  if (kind === 'axe') {
    // Mirror front to back across the head: z → 2·head.z − z.
    out.makeScale(1, 1, -1).premultiply(new Matrix4().makeTranslation(0, 0, 2 * head.z));
    d.z = -d.z;
  }
  const flat = Math.hypot(d.x, d.z) || 1;
  // The handle from head to butt: down to the ground for the axe, up on to the log for the others.
  const down = kind === 'axe' ? -1 : 1;
  const want = new Vector3((d.x / flat) * Math.cos(HANDLE_RISE), down * Math.sin(HANDLE_RISE), (d.z / flat) * Math.cos(HANDLE_RISE));
  const q = new Quaternion().setFromUnitVectors(d.clone().normalize(), want);
  const turn = new Matrix4().makeTranslation(-head.x, -head.y, -head.z).premultiply(new Matrix4().makeRotationFromQuaternion(q)).premultiply(new Matrix4().makeTranslation(head.x, head.y, head.z));
  const result = turn.multiply(out);
  // The axe's head moves to the block top's front edge, so its handle comes down in front of the
  // block, never through it.
  if (kind === 'axe' && blockRim !== null) result.premultiply(new Matrix4().makeTranslation(0, 0, blockRim - AXE_IN_FROM_RIM - head.z));
  return result;
}

/** The handle's rise from the level (radians, 0 to π/2) after a transform. */
export function riseOf(axis: HandleAxis, m: Matrix4): number {
  const d = axis.butt.clone().applyMatrix4(m).sub(axis.head.clone().applyMatrix4(m)).normalize();
  return Math.asin(Math.min(1, Math.abs(d.y)));
}

/** Positions of a geometry as a flat array. */
function positions(g: BufferGeometry): Float32Array {
  return g.getAttribute('position').array as Float32Array;
}

/** A geometry with a transform baked in; faces turned back the right way round if it mirrors. */
function moved(g: BufferGeometry, m: Matrix4): BufferGeometry {
  const out = g.clone();
  out.applyMatrix4(m);
  if (m.determinant() < 0 && out.index) {
    const a = Array.from(out.index.array);
    for (let i = 0; i + 2 < a.length; i += 3) {
      const t = a[i + 1] as number;
      a[i + 1] = a[i + 2] as number;
      a[i + 2] = t;
    }
    out.setIndex(new BufferAttribute(new Uint32Array(a), 1));
  }
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/** The faces of a geometry split in two by a test on each face's middle: (kept, taken). */
function splitFaces(g: BufferGeometry, take: (c: Vector3) => boolean): [BufferGeometry | null, BufferGeometry | null] {
  const index = g.index;
  const pos = positions(g);
  if (!index) return [g, null];
  const keep: number[] = [];
  const took: number[] = [];
  const c = new Vector3();
  for (let i = 0; i + 2 < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const e = index.getX(i + 2);
    c.copy(at(pos, a)).add(at(pos, b)).add(at(pos, e)).divideScalar(3);
    (take(c) ? took : keep).push(a, b, e);
  }
  const make = (list: number[]): BufferGeometry | null => {
    if (list.length === 0) return null;
    const out = g.clone();
    out.setIndex(new BufferAttribute(new Uint32Array(list), 1));
    return out;
  };
  return [make(keep), make(took)];
}

/** Distance from a point to the segment a–b. */
function toSegment(p: Vector3, a: Vector3, b: Vector3): number {
  const ab = b.clone().sub(a);
  const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / (ab.lengthSq() || 1)));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}

/**
 * A tool model with its handle and head set anew (posing). The handle is the `wood_hewn` part, the
 * head its `iron` part (the mallet's head is of the handle's wood); the handle's and the mallet
 * head's end grain (`wood_end`, shared with the block or log) goes with them where it lies on the
 * tool. Null if the model has no handle part.
 */
export function posedTool(model: Model, kind: ToolKind): { model: Model; axis: HandleAxis; matrix: Matrix4; made: BufferGeometry[] } | null {
  const handle = model.parts.find((p) => p.material.name === 'wood_hewn');
  if (!handle) return null;
  const iron = model.parts.find((p) => p.material.name === 'iron') ?? null;
  const axis = handleAxis(positions(handle.geometry), iron ? positions(iron.geometry) : null);
  // The block's front edge: the furthest its bark reaches towards the viewer.
  const bark = model.parts.find((p) => p.material.name === 'bark_conifer');
  bark?.geometry.computeBoundingBox();
  const rim = kind === 'axe' ? (bark?.geometry.boundingBox?.max.z ?? null) : null;
  const m = posing(axis, kind, rim);
  const reach = kind === 'mallet' ? 0.15 : 0.06;
  const parts: ModelPart[] = [];
  const made: BufferGeometry[] = [];
  const own = (g: BufferGeometry): BufferGeometry => {
    made.push(g);
    return g;
  };
  for (const p of model.parts) {
    if (p === handle || p === iron) {
      parts.push({ geometry: own(moved(p.geometry, m)), material: p.material });
      continue;
    }
    if (p.material.name === 'wood_end') {
      const [keep, take] = splitFaces(p.geometry, (c) => toSegment(c, axis.head, axis.butt) < reach);
      if (keep) parts.push({ geometry: keep === p.geometry ? keep : own(keep), material: p.material });
      if (take) parts.push({ geometry: own(moved(take, m)), material: p.material });
      continue;
    }
    parts.push(p);
  }
  return { model: { ...model, parts, name: `${model.name ?? kind}~posed` }, axis, matrix: m, made };
}
