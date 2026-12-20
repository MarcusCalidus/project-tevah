/**
 * The ark kit's model files as the shape tests read them (ark-faces.test.ts, ark-shapes.test.ts):
 * each node's triangles in the bay's frame (glTF's: x east along the ark, y up, z south), with the
 * node's own place added. A small bounding volume tree casts rays against a set of triangles.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface GlbJson {
  nodes: { name: string; mesh?: number; translation?: number[] }[];
  meshes: { primitives: { indices: number; material?: number; attributes: Record<string, number> }[] }[];
  materials?: { name: string }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}

/** A node's triangles: 9 numbers per triangle (three corners), and each triangle's material. */
export interface NodeTris {
  readonly pos: Float64Array;
  readonly material: readonly string[];
}

const cache = new Map<string, Map<string, NodeTris>>();

/** Every node of a model file (assets/models/<name>.glb), by name, its triangles placed at the node's translation. */
export function glbNodes(name: string): Map<string, NodeTris> {
  const hit = cache.get(name);
  if (hit) return hit;
  const b = readFileSync(join('assets', 'models', `${name}.glb`));
  const len = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + len).toString()) as GlbJson;
  const bin = b.subarray(20 + len + 8);
  const out = new Map<string, NodeTris>();
  for (const node of json.nodes) {
    if (node.mesh === undefined) continue;
    const mesh = json.meshes[node.mesh];
    if (!mesh) continue;
    const t = node.translation ?? [0, 0, 0];
    const pos: number[] = [];
    const material: string[] = [];
    for (const prim of mesh.primitives) {
      const pa = json.accessors[prim.attributes.POSITION as number];
      const ia = json.accessors[prim.indices];
      if (!pa || !ia) throw new Error('no accessor');
      const pv = json.bufferViews[pa.bufferView];
      const stride = pv?.byteStride ?? 12;
      const po = (pv?.byteOffset ?? 0) + (pa.byteOffset ?? 0);
      const io = (json.bufferViews[ia.bufferView]?.byteOffset ?? 0) + (ia.byteOffset ?? 0);
      const mat = prim.material !== undefined ? (json.materials?.[prim.material]?.name ?? '') : '';
      for (let i = 0; i < ia.count; i++) {
        const v = ia.componentType === 5125 ? bin.readUInt32LE(io + i * 4) : bin.readUInt16LE(io + i * 2);
        for (let k = 0; k < 3; k++) pos.push(bin.readFloatLE(po + v * stride + k * 4) + (t[k] ?? 0));
        if (i % 3 === 0) material.push(mat);
      }
    }
    out.set(node.name, { pos: Float64Array.from(pos), material });
  }
  cache.set(name, out);
  return out;
}

/** Each mesh node's translation in a model file (the renderer sets it aside: a node's triangles stand in its own frame). */
export function glbTranslations(name: string): Map<string, readonly number[]> {
  const b = readFileSync(join('assets', 'models', `${name}.glb`));
  const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as GlbJson;
  return new Map(json.nodes.filter((n) => n.mesh !== undefined).map((n) => [n.name, n.translation ?? [0, 0, 0]]));
}

/** Triangles moved by (dx, dy, dz). */
export function moved(t: NodeTris, dx: number, dy = 0, dz = 0): NodeTris {
  const pos = Float64Array.from(t.pos);
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] = (pos[i] as number) + dx;
    pos[i + 1] = (pos[i + 1] as number) + dy;
    pos[i + 2] = (pos[i + 2] as number) + dz;
  }
  return { pos, material: t.material };
}

/** A bounding volume tree over triangles, for rays. */
export class Bvh {
  private readonly tri: Float64Array;
  private readonly order: Int32Array;
  // per tree node: box (6), first, count (leaf) or -1 and child index
  private readonly boxes: number[] = [];
  private readonly first: number[] = [];
  private readonly count: number[] = [];
  private readonly left: number[] = [];
  private readonly right: number[] = [];

  constructor(sets: readonly NodeTris[]) {
    let n = 0;
    for (const s of sets) n += s.pos.length / 9;
    this.tri = new Float64Array(n * 9);
    let o = 0;
    for (const s of sets) {
      this.tri.set(s.pos, o);
      o += s.pos.length;
    }
    this.order = Int32Array.from({ length: n }, (_, i) => i);
    const cx = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) cx[i * 3 + k] = ((this.tri[i * 9 + k] as number) + (this.tri[i * 9 + 3 + k] as number) + (this.tri[i * 9 + 6 + k] as number)) / 3;
    if (n > 0) this.build(0, n, cx);
  }

  get triangles(): number {
    return this.tri.length / 9;
  }

  private build(start: number, end: number, cx: Float64Array): number {
    const id = this.first.length;
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    const clo = [Infinity, Infinity, Infinity];
    const chi = [-Infinity, -Infinity, -Infinity];
    for (let i = start; i < end; i++) {
      const t = this.order[i] as number;
      for (let c = 0; c < 3; c++) {
        for (let k = 0; k < 3; k++) {
          const v = this.tri[t * 9 + c * 3 + k] as number;
          if (v < (lo[k] as number)) lo[k] = v;
          if (v > (hi[k] as number)) hi[k] = v;
        }
      }
      for (let k = 0; k < 3; k++) {
        const v = cx[t * 3 + k] as number;
        if (v < (clo[k] as number)) clo[k] = v;
        if (v > (chi[k] as number)) chi[k] = v;
      }
    }
    this.boxes.push(...lo, ...hi);
    this.first.push(start);
    this.count.push(end - start);
    this.left.push(-1);
    this.right.push(-1);
    if (end - start <= 4) return id;
    let axis = 0;
    for (let k = 1; k < 3; k++) if ((chi[k] as number) - (clo[k] as number) > (chi[axis] as number) - (clo[axis] as number)) axis = k;
    const mid = ((clo[axis] as number) + (chi[axis] as number)) / 2;
    let m = start;
    for (let i = start; i < end; i++) {
      const t = this.order[i] as number;
      if ((cx[t * 3 + axis] as number) < mid) {
        this.order[i] = this.order[m] as number;
        this.order[m] = t;
        m++;
      }
    }
    if (m === start || m === end) m = (start + end) >> 1;
    this.count[id] = -1;
    this.left[id] = this.build(start, m, cx);
    this.right[id] = this.build(m, end, cx);
    return id;
  }

  /**
   * Whether a ray from o along d (unit) hits a triangle that faces back along it (toward o: one the
   * renderer draws for a camera that looks down the ray at o) at a distance above tMin, other than
   * triangle `skip` (an index into the sets as given, in order), and below tMax. A triangle that faces
   * away is culled and hides nothing.
   */
  hits(o: readonly number[], d: readonly number[], tMin: number, skip: number, tMax = Infinity): boolean {
    if (this.first.length === 0) return false;
    const inv = d.map((v) => (Math.abs(v) < 1e-12 ? 1e12 : 1 / v));
    const stack = [0];
    while (stack.length > 0) {
      const id = stack.pop() as number;
      const b = id * 6;
      let t0 = -Infinity;
      let t1 = Infinity;
      for (let k = 0; k < 3; k++) {
        const a = ((this.boxes[b + k] as number) - (o[k] as number)) * (inv[k] as number);
        const c = ((this.boxes[b + 3 + k] as number) - (o[k] as number)) * (inv[k] as number);
        t0 = Math.max(t0, Math.min(a, c));
        t1 = Math.min(t1, Math.max(a, c));
      }
      if (t1 < Math.max(t0, tMin - 1e-6) || t0 > tMax) continue;
      const count = this.count[id] as number;
      if (count < 0) {
        stack.push(this.left[id] as number, this.right[id] as number);
        continue;
      }
      const first = this.first[id] as number;
      for (let i = first; i < first + count; i++) {
        const t = this.order[i] as number;
        if (t === skip) continue;
        if (this.ray(t, o, d, tMin, tMax)) return true;
      }
    }
    return false;
  }

  private ray(t: number, o: readonly number[], d: readonly number[], tMin: number, tMax: number): boolean {
    const p = this.tri;
    const i = t * 9;
    const e1 = [(p[i + 3] as number) - (p[i] as number), (p[i + 4] as number) - (p[i + 1] as number), (p[i + 5] as number) - (p[i + 2] as number)];
    const e2 = [(p[i + 6] as number) - (p[i] as number), (p[i + 7] as number) - (p[i + 1] as number), (p[i + 8] as number) - (p[i + 2] as number)];
    if (dot(cross(e1, e2), d) <= 0) return false;
    const q = cross(d, e2);
    const det = dot(e1, q);
    if (Math.abs(det) < 1e-12) return false;
    const f = 1 / det;
    const s = [(o[0] as number) - (p[i] as number), (o[1] as number) - (p[i + 1] as number), (o[2] as number) - (p[i + 2] as number)];
    const u = f * dot(s, q);
    if (u < -1e-9 || u > 1 + 1e-9) return false;
    const r = cross(s, e1);
    const v = f * dot(d, r);
    if (v < -1e-9 || u + v > 1 + 1e-9) return false;
    const at = f * dot(e2, r);
    return at > tMin && at < tMax;
  }
}

export function cross(a: readonly number[], b: readonly number[]): number[] {
  return [(a[1] as number) * (b[2] as number) - (a[2] as number) * (b[1] as number), (a[2] as number) * (b[0] as number) - (a[0] as number) * (b[2] as number), (a[0] as number) * (b[1] as number) - (a[1] as number) * (b[0] as number)];
}

export function dot(a: readonly number[], b: readonly number[]): number {
  return (a[0] as number) * (b[0] as number) + (a[1] as number) * (b[1] as number) + (a[2] as number) * (b[2] as number);
}
