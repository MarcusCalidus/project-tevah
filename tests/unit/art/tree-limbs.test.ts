/**
 * No limb or stub of a tree leaves its trunk level, and no two leave it at one height on opposite
 * sides (CONTRIBUTING section 3: a bar across an upright trunk reads as a T, two opposite ones as a
 * cross). Checked on every tree model on record in assets/manifest.json, the low-detail ones too, so
 * that a later tree model cannot bring the shape back.
 *
 * How the files are read: the parts in the `bark_conifer` material are split into pieces that hang
 * together (vertices welded by position first, since the exporter splits them at hard edges and
 * seams). The biggest piece is the trunk; its axis is the main direction of its vertices (upright for
 * a standing tree, level for a felled one). Every other piece is a limb or a stub, and its axis is the
 * main direction of its own vertices. A piece whose lowest point is at or below the ground is a root
 * lying on the ground and is not judged. A limb is judged against the trunk: its angle to the plane
 * square to the trunk's axis (level, for an upright trunk) must be at least LIMB_MIN degrees, up or
 * down. Two limbs shallower than PAIR_STEEP degrees whose feet lie within PAIR_DZ metres of each other
 * along the trunk must not leave it on opposite sides (more than PAIR_OPPOSITE degrees apart round it);
 * two steeper ones make a fork, as the main limbs inside a pine's crown do.
 * A limb that rises and one that drops on the other side run on into one slanted bar through the
 * trunk, so two such within MIXED_DZ metres must be at most MIXED_APART degrees apart round it.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const LIMB_MIN = 30;
const PAIR_DZ = 0.6;
const PAIR_OPPOSITE = 120;
/** Two limbs this steep or steeper make a fork (a Y), not the arms of a cross: they may part on opposite sides. */
const PAIR_STEEP = 60;
/** A limb that rises and one that drops, this near each other (metres), may stand at most this far apart round the trunk (degrees). */
const MIXED_DZ = 1.5;
const MIXED_APART = 45;
/** A piece reaching this low (metres, glTF y) touches the ground: a root, not a limb. */
const GROUND = 0.02;

type V3 = [number, number, number];

interface Glb {
  nodes: { mesh?: number; rotation?: number[]; scale?: number[]; matrix?: number[] }[];
  meshes: { primitives: { material?: number; indices?: number; attributes: Record<string, number> }[] }[];
  materials: { name: string }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}

interface Manifest {
  files: { path: string; kind: string; source?: string }[];
}

const TREE_SOURCES = new Set(['tools/blender/models_conifers.py', 'tools/blender/models_trees.py']);
const TREE_NAME = /^(conifer_|tree_|stump_)/;

const manifest = JSON.parse(readFileSync(join('assets', 'manifest.json'), 'utf8')) as Manifest;
const TREES = manifest.files
  .filter((f) => f.kind === 'model' && f.path.endsWith('.glb'))
  .map((f) => ({ name: f.path.replace(/^assets\/models\//, '').replace(/\.glb$/, ''), source: f.source ?? '' }))
  .filter((f) => TREE_SOURCES.has(f.source) || TREE_NAME.test(f.name))
  .map((f) => f.name)
  .filter((n) => n !== 'log_pile');

/** The bark's triangles of one model file, as positions. */
function barkTriangles(file: string): V3[][] {
  const b = readFileSync(join('assets', 'models', `${file}.glb`));
  const len = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + len).toString()) as Glb;
  const bin = b.subarray(20 + len + 8);
  for (const n of json.nodes) {
    if (n.mesh === undefined) continue;
    if (n.matrix || n.scale || (n.rotation && Math.abs((n.rotation[3] ?? 1) - 1) > 1e-6)) throw new Error(`${file}: a node with a rotation or scale is not read here`);
  }
  const tris: V3[][] = [];
  for (const m of json.meshes) {
    for (const p of m.primitives) {
      if (json.materials[p.material ?? -1]?.name !== 'bark_conifer') continue;
      const pa = json.accessors[p.attributes['POSITION'] ?? -1];
      if (!pa) throw new Error(`${file}: no positions`);
      const po = (json.bufferViews[pa.bufferView]?.byteOffset ?? 0) + (pa.byteOffset ?? 0);
      const ps = json.bufferViews[pa.bufferView]?.byteStride ?? 12;
      const pos = (i: number): V3 => [bin.readFloatLE(po + i * ps), bin.readFloatLE(po + i * ps + 4), bin.readFloatLE(po + i * ps + 8)];
      const ia = json.accessors[p.indices ?? -1];
      if (!ia) throw new Error(`${file}: no indices`);
      const io = (json.bufferViews[ia.bufferView]?.byteOffset ?? 0) + (ia.byteOffset ?? 0);
      const idx = (k: number): number => (ia.componentType === 5125 ? bin.readUInt32LE(io + k * 4) : ia.componentType === 5123 ? bin.readUInt16LE(io + k * 2) : bin.readUInt8(io + k));
      for (let k = 0; k + 2 < ia.count; k += 3) tris.push([pos(idx(k)), pos(idx(k + 1)), pos(idx(k + 2))]);
    }
  }
  return tris;
}

/** The pieces that hang together: lists of vertex positions, the biggest first. */
function pieces(tris: V3[][]): V3[][] {
  const key = (v: V3): string => v.map((x) => Math.round(x * 1e4)).join(',');
  const ids = new Map<string, number>();
  const verts: V3[] = [];
  const id = (v: V3): number => {
    const k = key(v);
    let i = ids.get(k);
    if (i === undefined) {
      i = verts.length;
      ids.set(k, i);
      verts.push(v);
    }
    return i;
  };
  const parent: number[] = [];
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i] ?? i] ?? i;
      i = parent[i] ?? i;
    }
    return i;
  };
  for (const t of tris) {
    const [a, b, c] = t.map(id) as [number, number, number];
    while (parent.length < verts.length) parent.push(parent.length);
    parent[find(a)] = find(b);
    parent[find(b)] = find(c);
  }
  const groups = new Map<number, V3[]>();
  verts.forEach((v, i) => {
    const r = find(i);
    const g = groups.get(r) ?? [];
    g.push(v);
    groups.set(r, g);
  });
  return [...groups.values()].sort((a, b) => b.length - a.length);
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mean = (vs: V3[]): V3 => {
  const m: V3 = [0, 0, 0];
  for (const v of vs) for (let i = 0; i < 3; i++) m[i] = (m[i] ?? 0) + (v[i] ?? 0) / vs.length;
  return m;
};

/** The main direction of a cloud of points (power iteration on its covariance). */
function axis(vs: V3[]): V3 {
  const c = mean(vs);
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const v of vs) {
    const d = sub(v, c);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i * 3 + j] = (m[i * 3 + j] ?? 0) + (d[i] ?? 0) * (d[j] ?? 0);
  }
  let a: V3 = norm([1, 2, 3]);
  for (let k = 0; k < 200; k++) {
    a = norm([(m[0] ?? 0) * a[0] + (m[1] ?? 0) * a[1] + (m[2] ?? 0) * a[2], (m[3] ?? 0) * a[0] + (m[4] ?? 0) * a[1] + (m[5] ?? 0) * a[2], (m[6] ?? 0) * a[0] + (m[7] ?? 0) * a[1] + (m[8] ?? 0) * a[2]]);
  }
  return a;
}

interface Limb {
  angle: number;
  /** Whether it leaves toward the trunk's top (the end its axis points to). */
  rises: boolean;
  foot: number;
  azimuth: number;
}

/** Every limb of a tree: its angle to the plane square to the trunk, and where its foot sits. */
function limbs(file: string): { trunkUp: number; limbs: Limb[] } {
  const ps = pieces(barkTriangles(file));
  const trunk = ps[0];
  if (!trunk) throw new Error(`${file}: no bark`);
  const c = mean(trunk);
  let t = axis(trunk);
  if (t[1] < 0) t = [-t[0], -t[1], -t[2]];
  const u = norm(cross(t, Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  const w = cross(t, u);
  const out: Limb[] = [];
  for (const p of ps.slice(1)) {
    if (Math.min(...p.map((v) => v[1])) <= GROUND) continue;
    const a = axis(p);
    // the foot: the piece's point nearest the trunk's axis
    let foot = p[0] ?? c;
    let best = Infinity;
    for (const v of p) {
      const d = sub(v, c);
      const r = Math.hypot(dot(d, u), dot(d, w));
      if (r < best) {
        best = r;
        foot = v;
      }
    }
    const dir = sub(mean(p), foot);
    out.push({
      angle: (Math.asin(Math.min(1, Math.abs(dot(a, t)))) * 180) / Math.PI,
      rises: dot(dir, t) > 0,
      foot: dot(sub(foot, c), t),
      azimuth: (Math.atan2(dot(dir, w), dot(dir, u)) * 180) / Math.PI,
    });
  }
  return { trunkUp: (Math.asin(Math.min(1, Math.abs(t[1]))) * 180) / Math.PI, limbs: out };
}

describe('tree limbs and stubs leave the trunk at a slant', () => {
  it('finds the tree models on record', () => {
    expect(TREES.length).toBeGreaterThanOrEqual(30);
    expect(TREES).toContain('conifer_pine_a');
    expect(TREES).toContain('tree_felled');
  });

  for (const file of TREES) {
    it(`${file}: every limb at least ${LIMB_MIN} degrees off square to the trunk, none paired across it`, () => {
      const { limbs: ls } = limbs(file);
      for (const [i, l] of ls.entries()) expect(l.angle, `${file} limb ${i} (foot ${l.foot.toFixed(2)} m along the trunk)`).toBeGreaterThanOrEqual(LIMB_MIN);
      for (let i = 0; i < ls.length; i++) {
        for (let j = i + 1; j < ls.length; j++) {
          const a = ls[i];
          const b = ls[j];
          if (!a || !b) continue;
          const apart = Math.abs(((a.azimuth - b.azimuth + 540) % 360) - 180);
          if (a.rises !== b.rises && Math.abs(a.foot - b.foot) < MIXED_DZ) expect(apart, `${file} limbs ${i} and ${j}: one rises, one drops, in one line through the trunk`).toBeLessThanOrEqual(MIXED_APART);
          if (a.angle >= PAIR_STEEP || b.angle >= PAIR_STEEP || Math.abs(a.foot - b.foot) > PAIR_DZ) continue;
          expect(apart, `${file} limbs ${i} and ${j} at ${a.foot.toFixed(2)} and ${b.foot.toFixed(2)} m leave on opposite sides`).toBeLessThanOrEqual(PAIR_OPPOSITE);
        }
      }
    });
  }
});

// The reader itself must see the limbs: without them the check would pass on anything.
describe('the limb reader', () => {
  it('sees the limbs of a pine-like conifer and the cut boughs of the felled trunk', () => {
    expect(limbs('conifer_pine_a').limbs.length).toBeGreaterThanOrEqual(4);
    expect(limbs('conifer_pine_a').trunkUp).toBeGreaterThan(80);
    expect(limbs('tree_felled').limbs.length).toBe(5);
    expect(limbs('tree_felled').trunkUp).toBeLessThan(10);
  });
});
