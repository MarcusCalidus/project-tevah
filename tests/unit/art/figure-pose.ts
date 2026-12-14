import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The family's figure files posed by a clip of `figure_moves.glb`, read in plain numbers (glTF axes: x to
 * the figure's left, y up, z forward for a figure turned 0, which faces south). A node's place in the
 * figure's own frame: the rest pose's translation, rotation and scale of every node, with the clip's
 * rotation and translation sampled at a time (linear, quaternions by slerp, looping) put in their place
 * by node name, the hierarchy walked from the scene's root (step 26f, round 3: the heads of the boilers
 * and the hewers read from the files, not as typed numbers).
 */

interface Doc {
  nodes: { name?: string; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  scenes: { nodes: number[] }[];
  scene?: number;
  animations?: { name: string; channels: { sampler: number; target: { node: number; path: string } }[]; samplers: { input: number; output: number }[] }[];
  accessors: { bufferView: number; byteOffset?: number; count: number; type: string }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}

interface File {
  readonly doc: Doc;
  readonly bin: Buffer;
}

/** A 4×4 matrix, column-major. */
type Mat = number[];
/** A quaternion: x, y, z, w. */
type Q = [number, number, number, number];
type P3 = [number, number, number];

const files = new Map<string, File>();

function load(name: string): File {
  let f = files.get(name);
  if (!f) {
    const b = readFileSync(join('assets', 'models', `${name}.glb`));
    const len = b.readUInt32LE(12);
    f = { doc: JSON.parse(b.subarray(20, 20 + len).toString()) as Doc, bin: b.subarray(20 + len + 8) };
    files.set(name, f);
  }
  return f;
}

function floats(f: File, ai: number): number[][] {
  const a = f.doc.accessors[ai];
  if (!a) throw new Error(`no accessor ${ai}`);
  const n = a.type === 'VEC4' ? 4 : a.type === 'VEC3' ? 3 : a.type === 'VEC2' ? 2 : 1;
  const v = f.doc.bufferViews[a.bufferView];
  const stride = v?.byteStride ?? n * 4;
  const base = (v?.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out: number[][] = [];
  for (let i = 0; i < a.count; i++) {
    const row: number[] = [];
    for (let k = 0; k < n; k++) row.push(f.bin.readFloatLE(base + i * stride + k * 4));
    out.push(row);
  }
  return out;
}

function compose(t: readonly number[], q: readonly number[], s: readonly number[]): Mat {
  const [x, y, z, w] = q as Q;
  const [sx, sy, sz] = s as P3;
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    t[0] as number, t[1] as number, t[2] as number, 1,
  ];
}

function mul(a: Mat, b: Mat): Mat {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] = (o[c * 4 + r] as number) + (a[k * 4 + r] as number) * (b[c * 4 + k] as number);
  return o;
}

function slerp(a: Q, b: Q, f: number): Q {
  let [bx, by, bz, bw] = b;
  let d = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (d < 0) {
    [bx, by, bz, bw] = [-bx, -by, -bz, -bw];
    d = -d;
  }
  if (d > 0.9995) {
    const q: Q = [a[0] + (bx - a[0]) * f, a[1] + (by - a[1]) * f, a[2] + (bz - a[2]) * f, a[3] + (bw - a[3]) * f];
    const l = Math.hypot(...q);
    return q.map((v) => v / l) as Q;
  }
  const th = Math.acos(d);
  const s = Math.sin(th);
  const ka = Math.sin((1 - f) * th) / s;
  const kb = Math.sin(f * th) / s;
  return [a[0] * ka + bx * kb, a[1] * ka + by * kb, a[2] * ka + bz * kb, a[3] * ka + bw * kb];
}

function clip(move: string): NonNullable<Doc['animations']>[number] {
  const a = load('figure_moves').doc.animations?.find((x) => x.name === move);
  if (!a) throw new Error(`no clip ${move}`);
  return a;
}

/** How long a clip runs, seconds. */
export function clipLength(move: string): number {
  const m = load('figure_moves');
  return Math.max(...clip(move).samplers.map((s) => Math.max(...floats(m, s.input).map((r) => r[0] as number))));
}

/** Where a node of a figure (plus a point in the node's own frame) stands in the figure's frame, posed by `move` at `t` seconds. */
export function nodeAt(figure: string, move: string, t: number, node: string, local: readonly number[] = [0, 0, 0]): P3 {
  const f = load(figure);
  const m = load('figure_moves');
  const anim = clip(move);
  const pose = new Map<string, { r?: number[]; t?: number[] }>();
  for (const ch of anim.channels) {
    const smp = anim.samplers[ch.sampler];
    if (!smp) continue;
    const times = floats(m, smp.input).map((r) => r[0] as number);
    const vals = floats(m, smp.output);
    const dur = times[times.length - 1] as number;
    const tt = dur > 0 ? t % dur : 0;
    let k = 0;
    while (k < times.length - 2 && (times[k + 1] as number) <= tt) k++;
    const span = Math.max(1e-9, (times[k + 1] ?? (times[k] as number)) - (times[k] as number));
    const f0 = Math.max(0, Math.min(1, (tt - (times[k] as number)) / span));
    const a = vals[k] as number[];
    const b = vals[k + 1] ?? a;
    const name = m.doc.nodes[ch.target.node]?.name ?? '';
    const p = pose.get(name) ?? {};
    if (ch.target.path === 'rotation') p.r = slerp(a as Q, b as Q, f0);
    else if (ch.target.path === 'translation') p.t = a.map((v, i) => v + ((b[i] as number) - v) * f0);
    pose.set(name, p);
  }
  let found: Mat | null = null;
  const walk = (i: number, parent: Mat): void => {
    const n = f.doc.nodes[i];
    if (!n) return;
    const p = pose.get(n.name ?? '');
    const here = mul(parent, compose(p?.t ?? n.translation ?? [0, 0, 0], p?.r ?? n.rotation ?? [0, 0, 0, 1], n.scale ?? [1, 1, 1]));
    if (n.name === node) found = here;
    for (const c of n.children ?? []) walk(c, here);
  };
  for (const r of f.doc.scenes[f.doc.scene ?? 0]?.nodes ?? []) walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const w = found as Mat | null;
  if (!w) throw new Error(`no node ${node} in ${figure}`);
  const [x, y, z] = local as P3;
  return [
    (w[0] as number) * x + (w[4] as number) * y + (w[8] as number) * z + (w[12] as number),
    (w[1] as number) * x + (w[5] as number) * y + (w[9] as number) * z + (w[13] as number),
    (w[2] as number) * x + (w[6] as number) * y + (w[10] as number) * z + (w[14] as number),
  ];
}

/** The eight of the family, as their figure files are named (`figure_<name>`). */
export const MEMBER_FIGURES = ['noah', 'noah_wife', 'shem', 'shem_wife', 'ham', 'ham_wife', 'japheth', 'japheth_wife'] as const;

/** The head's point as the measures of step 26f take it: 0.09 m up the head node, about the middle of the head. */
export const HEAD_POINT: readonly number[] = [0, 0.09, 0];
