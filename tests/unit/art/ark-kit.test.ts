/**
 * Rules of the ark's kit (tools/blender/models_ark.py, models_ark_gear.py), read from the model files
 * as the renderer reads them (CONTRIBUTING section 3):
 * - the plank joints of the side walls, on the whole wall as the ark puts its bays together (every
 *   hull length, every place of the entrance, mirrored bays and the seam included): no joint within
 *   1.8 m of a joint one or two courses below, or 0.9 m of one three or four courses below (the
 *   opening's edges a little less), and every plank between 2.7 m (1.2 m beside the opening) and
 *   13 m long, those that run over a bay border included;
 * - no stall partition stands inside the side entrance's opening in a middle bay;
 * - the staging's ramps rest on their two ends only: no pole stands under a ramp.
 *
 * The joints are read from the outside coat (tar_out_1..3), which the kit splits at the planks' joints.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { arkPlan, BAY_M, courseJoints, stepNode } from '../../../src/art/ark.ts';
import type { ArkPiece } from '../../../src/art/ark.ts';
import { fixtureState, getMap, playerView } from '../../../src/sim/index.ts';

/** The kit's numbers (models_ark.py): JOINT_SEP, EDGE_SEP, PIECE_MIN, PIECE_SHORT, SEAM_PIECE_MAX, OPEN_HALF, OPEN_COURSES. */
const JOINT_SEP = [1.8, 1.8, 0.9, 0.9];
const EDGE_SEP = [1.6, 1.2, 0.9, 0.9];
const PIECE_MIN = 2.7;
const PIECE_SHORT = 1.2;
const PIECE_MAX = 13.0;
const OPEN_HALF = 2.0;
const OPEN_COURSES = [1, 8];
const COURSES = 30;
const EPS = 0.02;

interface Glb {
  nodes: { name: string; mesh?: number; translation?: number[] }[];
  meshes: { primitives: { indices: number; material?: number; attributes: Record<string, number> }[] }[];
  materials?: { name: string }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number; type?: string }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}

const files = new Map<string, { json: Glb; bin: Buffer }>();
function file(name: string): { json: Glb; bin: Buffer } {
  let f = files.get(name);
  if (!f) {
    const b = readFileSync(join('assets', 'models', `${name}.glb`));
    const len = b.readUInt32LE(12);
    f = { json: JSON.parse(b.subarray(20, 20 + len).toString()) as Glb, bin: b.subarray(20 + len + 8) };
    files.set(name, f);
  }
  return f;
}

interface Prim {
  material: string;
  pos: Float32Array;
  nor: Float32Array;
  index: Uint32Array;
  /** Vertex colours, RGB 0..1 (empty where the primitive has none). */
  col: Float32Array;
}

/** Every primitive of a node: material name, positions and normals (in the node's frame), indices. */
function prims(name: string, node: string): Prim[] {
  const g = file(name);
  const n = g.json.nodes.find((x) => x.name === node);
  const mesh = n?.mesh !== undefined ? g.json.meshes[n.mesh] : undefined;
  if (!mesh) throw new Error(`no node ${node} in ${name}`);
  const vec3 = (accessor: number): Float32Array => {
    const a = g.json.accessors[accessor];
    if (!a) throw new Error('no accessor');
    const v = g.json.bufferViews[a.bufferView];
    const stride = v?.byteStride ?? 12;
    const o = (v?.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const out = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = g.bin.readFloatLE(o + i * stride + k * 4);
    return out;
  };
  return mesh.primitives.map((prim) => {
    const ia = g.json.accessors[prim.indices];
    if (!ia) throw new Error('no accessor');
    const io = (g.json.bufferViews[ia.bufferView]?.byteOffset ?? 0) + (ia.byteOffset ?? 0);
    const index = new Uint32Array(ia.count);
    for (let i = 0; i < ia.count; i++) index[i] = ia.componentType === 5125 ? g.bin.readUInt32LE(io + i * 4) : g.bin.readUInt16LE(io + i * 2);
    const material = prim.material !== undefined ? (g.json.materials?.[prim.material]?.name ?? '') : '';
    const col = new Float32Array(0);
    const ca = prim.attributes.COLOR_0 !== undefined ? g.json.accessors[prim.attributes.COLOR_0] : undefined;
    if (ca) {
      const v = g.json.bufferViews[ca.bufferView];
      const n = ca.type === 'VEC4' ? 4 : 3;
      const size = ca.componentType === 5126 ? 4 : ca.componentType === 5123 ? 2 : 1;
      const stride = v?.byteStride ?? n * size;
      const o = (v?.byteOffset ?? 0) + (ca.byteOffset ?? 0);
      const out = new Float32Array(ca.count * 3);
      for (let i = 0; i < ca.count; i++) {
        for (let k = 0; k < 3; k++) {
          const at = o + i * stride + k * size;
          out[i * 3 + k] = size === 4 ? g.bin.readFloatLE(at) : size === 2 ? g.bin.readUInt16LE(at) / 65535 : (g.bin[at] as number) / 255;
        }
      }
      return { material, pos: vec3(prim.attributes.POSITION as number), nor: vec3(prim.attributes.NORMAL as number), index, col: out };
    }
    return { material, pos: vec3(prim.attributes.POSITION as number), nor: vec3(prim.attributes.NORMAL as number), index, col };
  });
}

const COAT_STEPS = ['tar_out_1', 'tar_out_2', 'tar_out_3'];

/** The joints of one coat node as placed (mirrored where the bay is), per wall and course of its step. */
function pieceJoints(p: ArkPiece): { south: number[][]; north: number[][]; first: number } {
  const k = COAT_STEPS.indexOf(stepNode(p.node));
  const name = p.file === 'end' ? 'ark_bay_end' : 'ark_bay_mid';
  const geo = prims(name, p.node);
  const out = { south: Array.from({ length: 10 }, () => [] as number[]), north: Array.from({ length: 10 }, () => [] as number[]), first: k * 10 };
  for (const g of geo) {
    const j = courseJoints(g.pos, g.index, k * 10, 10);
    for (const wall of ['south', 'north'] as const) j[wall].forEach((xs, c) => out[wall][c]?.push(...xs.map((x) => (p.mirror ? -x : x))));
  }
  return out;
}

interface Course {
  /** Joints along the whole wall, metres from the west end. */
  joints: number[];
  /** The opening's edges in this course (the side entrance), metres from the west end. */
  edges: number[];
}

/** The side walls of a design, course by course, as the plan puts the bays together. */
function walls(design: Record<string, unknown>): { south: Course[]; north: Course[]; total: number; bays: number } {
  const view = playerView(fixtureState('complete'));
  const plan = arkPlan(getMap(), { ...view, design: { ...view.design, ...design } });
  if (!plan) throw new Error('no plan');
  const bays = plan.shape.bays;
  const total = bays * BAY_M;
  const out = { south: [] as Course[], north: [] as Course[], total, bays };
  for (const wall of ['south', 'north'] as const) for (let c = 0; c < COURSES; c++) out[wall].push({ joints: [], edges: [] });
  const sideDoor = design.door_position === 'side';
  for (const p of plan.pieces.filter((q) => COAT_STEPS.includes(stepNode(q.node)))) {
    const j = pieceJoints(p);
    const x0 = (p.bay + 0.5) * BAY_M;
    for (const wall of ['south', 'north'] as const) {
      j[wall].forEach((xs, i) => {
        const c = j.first + i;
        const course = out[wall][c] as Course;
        const opening = sideDoor && wall === 'south' && p.bay === plan.shape.doorBay && c >= (OPEN_COURSES[0] as number) && c < (OPEN_COURSES[1] as number);
        for (const x of xs) {
          // The coat round the corner timbers is no joint; the opening's edges are kept apart.
          const g = x0 + x;
          if (g < 0.6 || g > total - 0.6) continue;
          if (opening && Math.abs(Math.abs(x) - OPEN_HALF) < 0.1) course.edges.push(x0 + Math.sign(x) * OPEN_HALF);
          else course.joints.push(g);
        }
      });
    }
  }
  // One place per joint (a coat piece's two faces at a joint may differ by a hair).
  const merge = (xs: number[]): number[] => [...xs].sort((a, b) => a - b).filter((x, i, a) => i === 0 || x - (a[i - 1] as number) > 0.05);
  for (const wall of ['south', 'north'] as const) for (const c of out[wall]) {
    c.joints = merge(c.joints);
    c.edges = merge(c.edges);
  }
  return out;
}

const DESIGNS = [200, 250, 300, 350].flatMap((hull_length) => (['side', 'end', 'top'] as const).map((door_position) => ({ hull_length, door_position })));

describe('the plank joints of the side walls (models_ark.py, wall_pattern)', () => {
  it('stay clear of the joints one to four courses below, across every bay border, mirrored bays and the seam included', () => {
    let checked = 0;
    for (const d of DESIGNS) {
      const w = walls(d);
      for (const wall of ['south', 'north'] as const) {
        const courses = w[wall];
        courses.forEach((here, c) => {
          for (let k = 1; k <= 4 && c - k >= 0; k++) {
            const below = courses[c - k] as Course;
            const where = (x: number, y: number): string => `${d.hull_length} ${d.door_position} ${wall} course ${c} at ${x.toFixed(2)}, course ${c - k} at ${y.toFixed(2)}`;
            for (const x of here.joints) {
              for (const y of below.joints) expect(Math.abs(x - y), where(x, y)).toBeGreaterThanOrEqual((JOINT_SEP[k - 1] as number) - EPS);
              for (const y of below.edges) expect(Math.abs(x - y), where(x, y)).toBeGreaterThanOrEqual((EDGE_SEP[k - 1] as number) - EPS);
              checked++;
            }
            for (const x of here.edges) for (const y of below.joints) expect(Math.abs(x - y), where(x, y)).toBeGreaterThanOrEqual((EDGE_SEP[k - 1] as number) - EPS);
          }
        });
      }
    }
    expect(checked).toBeGreaterThan(5000);
  });

  it('make planks between 2.7 and 13 m long (1.2 m beside the opening), over the bay borders too', () => {
    for (const d of DESIGNS) {
      const w = walls(d);
      for (const wall of ['south', 'north'] as const) {
        w[wall].forEach((course, c) => {
          const marks = [...course.joints.map((x) => ({ x, edge: false })), ...course.edges.map((x) => ({ x, edge: true })), { x: 0, edge: false }, { x: w.total, edge: false }].sort((a, b) => a.x - b.x);
          for (let i = 1; i < marks.length; i++) {
            const a = marks[i - 1] as { x: number; edge: boolean };
            const b = marks[i] as { x: number; edge: boolean };
            if (a.edge && b.edge) continue; // the opening
            const len = b.x - a.x;
            const where = `${d.hull_length} ${d.door_position} ${wall} course ${c}: ${a.x.toFixed(2)} to ${b.x.toFixed(2)}`;
            expect(len, where).toBeGreaterThanOrEqual((a.edge || b.edge ? PIECE_SHORT : PIECE_MIN) - EPS);
            expect(len, where).toBeLessThanOrEqual(PIECE_MAX + EPS);
          }
        });
      }
    }
  });
});

describe('the side walls over the bay borders', () => {
  /** The colours of a node's vertices that lie on one of its bay's borders, on a side wall, by place and facing. */
  function borderColours(file: string, node: string, mirror: boolean, east: boolean): Map<string, number[]> {
    const out = new Map<string, number[]>();
    for (const g of prims(file, node)) {
      if (g.col.length === 0) continue;
      for (let i = 0; i < g.pos.length / 3; i++) {
        const x = (mirror ? -1 : 1) * (g.pos[i * 3] as number);
        const z = g.pos[i * 3 + 2] as number;
        if (Math.abs(x - (east ? 1 : -1) * (BAY_M / 2)) > 1e-3 || Math.abs(z) < (50 * 0.445) / 2 - 0.4) continue;
        // The end faces of the courses at the border (drawn for a neighbour one step behind) face along
        // the ark, one bay's west and the other's east: they pair by the course they close.
        const sx = (mirror ? -1 : 1) * (g.nor[i * 3] as number);
        const nx = Math.abs(sx) > 0.9 ? Math.abs(sx) : sx;
        const key = [g.pos[i * 3 + 1], z, nx, g.nor[i * 3 + 1], g.nor[i * 3 + 2]].map((v) => (v as number).toFixed(3)).join(',');
        out.set(key, [g.col[i * 3] as number, g.col[i * 3 + 1] as number, g.col[i * 3 + 2] as number]);
      }
    }
    return out;
  }

  it('have planks and their coat of one colour where two bays meet, at every kind of border, full and low detail', () => {
    let pairs = 0;
    for (const d of DESIGNS) {
      const view = playerView(fixtureState('complete'));
      const plan = arkPlan(getMap(), { ...view, design: { ...view.design, ...d } });
      if (!plan) throw new Error('no plan');
      for (const step of ['frame_2', 'frame_3', 'frame_4', ...COAT_STEPS]) {
        const pieces = plan.pieces.filter((p) => stepNode(p.node) === step);
        for (let b = 0; b + 1 < plan.shape.bays; b++) {
          const w = pieces.find((p) => p.bay === b);
          const e = pieces.find((p) => p.bay === b + 1);
          if (!w || !e) throw new Error(`no ${step} in bay ${b} or ${b + 1}`);
          for (const low of ['', '_lod1']) {
            const file = (p: ArkPiece): string => (p.file === 'end' ? 'ark_bay_end' : 'ark_bay_mid') + low;
            // The west bay's east border and the east bay's west border, as placed.
            const a = borderColours(file(w), w.node, w.mirror, true);
            const c = borderColours(file(e), e.node, e.mirror, false);
            const where = `${d.hull_length} ${d.door_position} ${step}${low} bays ${b}|${b + 1}`;
            expect(a.size, where).toBeGreaterThan(0);
            // Nearly every corner on one side has its partner on the other (the entrance's opening and
            // a step's own top edge aside), so a mismatch cannot hide behind a key that finds none.
            const matched = [...a.keys()].filter((key) => c.has(key)).length;
            expect(matched / a.size, `${where}: ${matched} of ${a.size} matched`).toBeGreaterThanOrEqual(0.9);
            expect(matched / c.size, `${where}: ${matched} of ${c.size} matched`).toBeGreaterThanOrEqual(0.9);
            for (const [key, ca] of a) {
              const cb = c.get(key);
              if (!cb) continue;
              pairs++;
              const diff = Math.max(...ca.map((v, k) => Math.abs(v - (cb[k] as number))));
              expect(diff, `${d.hull_length} ${d.door_position} ${step}${low} bays ${b}|${b + 1} (${w.mirror ? 'mirrored' : 'as is'}|${e.mirror ? 'mirrored' : 'as is'}) at ${key}`).toBeLessThan(0.01);
            }
          }
        }
      }
    }
    expect(pairs).toBeGreaterThan(1000);
  });
});

describe('the baked shade at the bay borders (ark_build.py, bake)', () => {
  it('is as deep at a border corner as at the other corners of its course: no light column at the borders', () => {
    const lum = (c: Float32Array, i: number): number => 0.2126 * (c[i * 3] as number) + 0.7152 * (c[i * 3 + 1] as number) + 0.0722 * (c[i * 3 + 2] as number);
    let checked = 0;
    for (const file of ['ark_bay_mid', 'ark_bay_end', 'ark_bay_mid_lod1', 'ark_bay_end_lod1']) {
      const names = (file.startsWith('ark_bay_mid') ? ['', '_door', '_seam'] : ['', '_door']).flatMap((v) => ['frame_2', 'frame_3', 'frame_4', ...COAT_STEPS].map((n) => n + v));
      for (const node of names) {
        let atBorder = 0;
        let inside = 0;
        let n = 0;
        for (const g of prims(file, node)) {
          if (g.col.length === 0) continue;
          // Corners of the side walls' outward faces, by plane and height.
          const groups = new Map<string, number[]>();
          for (let i = 0; i < g.pos.length / 3; i++) {
            const z = g.pos[i * 3 + 2] as number;
            const nz = g.nor[i * 3 + 2] as number;
            if (Math.abs(z) < (50 * 0.445) / 2 - 0.4 || nz * Math.sign(z) < 0.9) continue;
            const key = [g.pos[i * 3 + 1], z, nz].map((v) => (v as number).toFixed(3)).join(',');
            groups.set(key, [...(groups.get(key) ?? []), i]);
          }
          for (const idx of groups.values()) {
            const x = (i: number): number => g.pos[i * 3] as number;
            // A border corner (an end bay's own end is the ark's end, not a border) and the nearest
            // other corner at its height on the same plane.
            for (const i of idx.filter((q) => Math.abs(Math.abs(x(q)) - BAY_M / 2) < 1e-3 && !(file.startsWith('ark_bay_end') && x(q) < 0))) {
              const others = idx.filter((q) => Math.abs(Math.abs(x(q)) - BAY_M / 2) > 0.3);
              if (others.length === 0) continue;
              const j = others.reduce((best, q) => (Math.abs(x(q) - x(i)) < Math.abs(x(best) - x(i)) ? q : best));
              atBorder += lum(g.col, i);
              inside += lum(g.col, j);
              n++;
            }
          }
        }
        if (n === 0) continue;
        checked++;
        expect(atBorder / inside, `${file} ${node}: border corners against the others at their height (${n})`).toBeGreaterThan(0.95);
        expect(atBorder / inside, `${file} ${node}: border corners against the others at their height (${n})`).toBeLessThan(1.05);
      }
    }
    expect(checked).toBeGreaterThan(20);
  });
});

describe('the corner timbers (models_ark.py, corner_timbers and corner_coat)', () => {
  it('are one timber from foot to top: the pieces of two steps meet without a jog or a step in shade', () => {
    const lum = (c: Float32Array, i: number): number => 0.2126 * (c[i * 3] as number) + 0.7152 * (c[i * 3 + 1] as number) + 0.0722 * (c[i * 3 + 2] as number);
    // A corner timber's upright faces: out past the end wall's outer face and its coat, by the side walls.
    const corner = (file: string, node: string): Map<string, number>[] => {
      const out = new Map<string, number>();
      let top = -Infinity;
      let foot = Infinity;
      for (const g of prims(file, node)) {
        if (g.col.length === 0) continue;
        for (let i = 0; i < g.pos.length / 3; i++) {
          const [x, y, z] = [0, 1, 2].map((k) => g.pos[i * 3 + k] as number) as [number, number, number];
          if (x > -BAY_M / 2 - 0.1 || Math.abs(z) < 10.9 || Math.abs(g.nor[i * 3 + 1] as number) > 0.1) continue;
          top = Math.max(top, y);
          foot = Math.min(foot, y);
          out.set([x, y, z, ...[0, 2].map((k) => g.nor[i * 3 + k] as number)].map((v) => v.toFixed(3)).join(','), lum(g.col, i));
        }
      }
      // the corners at the piece's foot and at its top, keyed without their height
      const at = (h: number): Map<string, number> => new Map([...out].filter(([k]) => Math.abs(Number(k.split(',')[1]) - h) < 1e-3).map(([k, v]) => [k.split(',').filter((_, j) => j !== 1).join(','), v]));
      return [at(foot), at(top)];
    };
    let joins = 0;
    for (const file of ['ark_bay_end', 'ark_bay_end_lod1']) {
      for (const suffix of ['', '_door']) {
        for (const steps of [['frame_2', 'frame_3', 'frame_4'], ['tar_out_1', 'tar_out_2', 'tar_out_3']]) {
          for (let k = 0; k + 1 < steps.length; k++) {
            const where = `${file} ${steps[k]}${suffix}|${steps[k + 1]}${suffix}`;
            const lo = (corner(file, `${steps[k]}${suffix}`)[1]) as Map<string, number>;
            const hi = (corner(file, `${steps[k + 1]}${suffix}`)[0]) as Map<string, number>;
            // the same corners in plan (x and z to the millimetre) and the same faces, so no jog
            expect([...hi.keys()].sort(), where).toEqual([...lo.keys()].sort());
            expect(lo.size, where).toBeGreaterThanOrEqual(4);
            for (const [key, a] of lo) {
              const b = hi.get(key) as number;
              joins++;
              expect(Math.abs(b - a) / Math.max(a, 1e-3), `${where} at ${key}: ${a.toFixed(4)} | ${b.toFixed(4)}`).toBeLessThan(0.03);
            }
          }
        }
      }
    }
    expect(joins).toBeGreaterThan(50);
  });
});

describe('the stalls in a middle bay (models_ark.py, PARTITIONS)', () => {
  it('have no partition inside the side entrance’s opening', () => {
    let partitions = 0;
    for (const node of ['rooms_a_1', 'rooms_a_2', 'rooms_a_3']) {
      for (const g of prims('ark_bay_mid', node)) {
        for (let t = 0; t < g.index.length / 3; t++) {
          const v = [0, 1, 2].map((k) => g.index[t * 3 + k] as number);
          const nx = v.reduce((s, i) => s + (g.nor[i * 3] as number), 0) / 3;
          if (Math.abs(nx) < 0.9) continue;
          const xs = v.map((i) => g.pos[i * 3] as number);
          const zs = v.map((i) => g.pos[i * 3 + 2] as number);
          // A partition: a face across the hull, a metre or more deep, on the entrance's (south) side.
          if (Math.max(...zs) - Math.min(...zs) < 1 || Math.min(...zs) < 0) continue;
          partitions++;
          const x = xs.reduce((s, q) => s + q, 0) / 3;
          expect(Math.abs(x), `${node} at x ${x.toFixed(2)}`).toBeGreaterThan(OPEN_HALF);
        }
      }
    }
    expect(partitions).toBeGreaterThan(0);
  });
});

describe('the staging (models_ark_gear.py)', () => {
  it('carries each ramp at its two ends only: no pole stands under a ramp', () => {
    for (const k of [1, 2, 3, 4]) {
      const geo = prims(`ark_scaffold_${k}`, `ark_scaffold_${k}`);
      // The ramp: its planks and stringers, the faces that slope (wood, rising along x).
      let x0 = Infinity;
      let x1 = -Infinity;
      for (const g of geo.filter((p) => p.material === 'wood_adzed')) {
        for (let t = 0; t < g.index.length / 3; t++) {
          const v = [0, 1, 2].map((q) => g.index[t * 3 + q] as number);
          const ny = v.reduce((s, i) => s + (g.nor[i * 3 + 1] as number), 0) / 3;
          const nx = v.reduce((s, i) => s + (g.nor[i * 3] as number), 0) / 3;
          if (ny < 0.5 || Math.abs(nx) < 0.2) continue; // the ramp's top faces lean back along x
          for (const i of v) {
            x0 = Math.min(x0, g.pos[i * 3] as number);
            x1 = Math.max(x1, g.pos[i * 3] as number);
          }
        }
      }
      expect(x1 - x0, `ramp of section ${k}`).toBeGreaterThan(4);
      // The poles (round, of bark): none within the ramp's run, short of a hand's breadth at its ends.
      for (const g of geo.filter((p) => p.material === 'bark_conifer')) {
        for (let i = 0; i < g.pos.length / 3; i++) {
          const x = g.pos[i * 3] as number;
          expect(x > x0 + 0.3 && x < x1 - 0.3, `section ${k}: a pole at x ${x.toFixed(2)} under the ramp (${x0.toFixed(2)} to ${x1.toFixed(2)})`).toBe(false);
        }
      }
    }
  });
});
