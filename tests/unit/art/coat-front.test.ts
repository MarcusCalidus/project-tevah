/**
 * The front of the outer coat while it is laid (art/ark.ts `coatFront`, `coatEnds`, `courseJoints`;
 * `trimCoat`): the edge between tar and bare timber steps from course to course, each
 * course ending at one of its own plank joints, never where one of the two courses below ended; the
 * steps lie round the place that matches the coated share; the same view always gives the same front;
 * and the trimmed geometry keeps each course's coat only up to its end.
 *
 * The joints are read from the kit's own files (assets/models), as the renderer reads them.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { arkPlan, BAY_M, COAT_STRIDE, coatEnds, COURSE_FOOT, COURSE_H, courseJoints, stepNode, trimCoat } from '../../../src/art/ark.ts';
import type { ArkPiece, ArkPlan, CoatFront, CourseJoints } from '../../../src/art/ark.ts';
import { getMap, playerView } from '../../../src/sim/index.ts';
import type { PlayerView, StageInfo } from '../../../src/sim/index.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

const map = getMap();
const late = playerView(fixtureState('late'));

interface Glb {
  nodes: { name: string; mesh?: number }[];
  meshes: { primitives: { indices: number; attributes: Record<string, number> }[] }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number }[];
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

/** A node's first primitive: positions and normals (mirrored along x where asked) and indices. */
function nodeGeometry(name: string, node: string, mirror: boolean): { pos: Float32Array; nor: Float32Array; index: Uint32Array } {
  const g = file(name);
  const n = g.json.nodes.find((x) => x.name === node);
  const prim = n?.mesh !== undefined ? g.json.meshes[n.mesh]?.primitives[0] : undefined;
  if (!prim) throw new Error(`no node ${node} in ${name}`);
  const vec3 = (accessor: number): Float32Array => {
    const a = g.json.accessors[accessor];
    if (!a) throw new Error('no accessor');
    const v = g.json.bufferViews[a.bufferView];
    const stride = v?.byteStride ?? 12;
    const o = (v?.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const out = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = g.bin.readFloatLE(o + i * stride + k * 4);
    if (mirror) for (let i = 0; i < a.count; i++) out[i * 3] = -(out[i * 3] as number);
    return out;
  };
  const pos = vec3(prim.attributes.POSITION as number);
  const nor = vec3(prim.attributes.NORMAL as number);
  const ia = g.json.accessors[prim.indices];
  if (!ia) throw new Error('no accessor');
  const io = (g.json.bufferViews[ia.bufferView]?.byteOffset ?? 0) + (ia.byteOffset ?? 0);
  const index = new Uint32Array(ia.count);
  for (let i = 0; i < ia.count; i++) index[i] = ia.componentType === 5125 ? g.bin.readUInt32LE(io + i * 4) : g.bin.readUInt16LE(io + i * 2);
  return { pos, nor, index };
}

const fileOf = (p: ArkPiece): string => (p.file === 'end' ? 'ark_bay_end' : 'ark_bay_mid');

/** The joints of the front's step in each reached bay, as the renderer reads them. */
function jointsFor(plan: ArkPlan, front: CoatFront): (bay: number, wall: 'south' | 'north') => CourseJoints | null {
  const pieces = [...plan.pieces, ...front.pieces].filter((p) => stepNode(p.node) === front.node);
  return (bay, wall) => {
    const p = pieces.find((q) => q.bay === bay);
    if (!p) return null;
    const g = nodeGeometry(fileOf(p), p.node, p.mirror);
    return courseJoints(g.pos, g.index, front.first, front.count)[wall];
  };
}

/** The late fixture's view with the coating's share set (outside then inside, as its design has it). */
function coatedTo(share: number): PlayerView {
  const stages: StageInfo[] = late.stages.map((s) => (s.stage === 'coating' && s.amount ? { ...s, built: share * s.amount, finished: share >= 1 } : s));
  return { ...late, stages };
}

/** Global ends (metres from the west end) of each course on one wall, from the per-bay ends. */
function globalEnds(front: CoatFront, ends: Map<number, { south: number[]; north: number[] }>, wall: 'south' | 'north', bays: number): number[] {
  return Array.from({ length: front.count }, (_, j) => {
    for (const b of front.reach) {
      const c = ends.get(b)?.[wall][j] ?? NaN;
      if (Number.isFinite(c)) return (b + 0.5) * BAY_M + c;
    }
    // Wholly coated in every reached bay: as far as the last reached bay goes; wholly bare: where the first starts.
    const last = Math.max(...front.reach);
    const first = Math.min(...front.reach);
    const all = front.reach.every((b) => ends.get(b)?.[wall][j] === Infinity);
    return all ? Math.min(bays, last + 1) * BAY_M : first * BAY_M;
  });
}

describe('the front of the outer coat', () => {
  it('is there only while the outer coat is being laid', () => {
    expect(arkPlan(map, coatedTo(0))?.coat).toBeNull();
    expect(arkPlan(map, coatedTo(1))?.coat).toBeNull();
    expect(arkPlan(map, playerView(fixtureState('midgame')))?.coat ?? null).toBeNull();
    expect(arkPlan(map, playerView(fixtureState('complete')))?.coat ?? null).toBeNull();
    // Coating both sides: the outside is three fifths of the work, the inside the rest.
    expect(arkPlan(map, coatedTo(0.3))?.coat?.node).toBe('tar_out_2');
    expect(arkPlan(map, coatedTo(0.75))?.coat ?? null).toBeNull();
    const front = arkPlan(map, late)?.coat;
    expect(front?.node).toBe('tar_out_1');
    expect(front?.count).toBe(10);
  });

  it('is the same for the same view', () => {
    const a = arkPlan(map, late);
    const b = arkPlan(map, late);
    if (!a?.coat || !b?.coat) throw new Error('no front');
    expect(b.coat).toEqual(a.coat);
    const ea = coatEnds(a.coat, a.shape.bays, jointsFor(a, a.coat));
    const eb = coatEnds(b.coat, b.shape.bays, jointsFor(b, b.coat));
    expect([...eb.entries()]).toEqual([...ea.entries()]);
  });

  it('ends every course at one of its own plank joints, never where either of the two courses below ended, and round the coated share', () => {
    let bias = 0;
    let samples = 0;
    for (let k = 1; k < 60; k++) {
      const share = (k / 60) * 0.6;
      const plan = arkPlan(map, coatedTo(share));
      const front = plan?.coat;
      if (!plan || !front) continue;
      const joints = jointsFor(plan, front);
      const ends = coatEnds(front, plan.shape.bays, joints);
      const total = plan.shape.bays * BAY_M;
      // Where the front stands matches the coated share of its step.
      // (Coating both sides: five steps over every bay, the first three outside.)
      const exact = share * 5 * plan.shape.bays;
      const done = Math.floor(exact + 1e-9);
      expect(front.node).toBe(`tar_out_${Math.floor(done / plan.shape.bays) + 1}`);
      expect(front.at).toBeCloseTo(((done % plan.shape.bays) + exact - done) * BAY_M, 6);
      for (const wall of ['south', 'north'] as const) {
        for (const b of front.reach) {
          const js = joints(b, wall);
          (ends.get(b)?.[wall] ?? []).forEach((c, j) => {
            if (Number.isFinite(c)) expect(js?.[j]?.some((x) => Math.abs(x - c) < 1e-6)).toBe(true);
          });
        }
        const g = globalEnds(front, ends, wall, plan.shape.bays);
        g.forEach((x, j) => {
          const inside = x > 1e-6 && x < total - 1e-6;
          for (const below of [g[j - 1], g[j - 2]]) if (inside && below !== undefined) expect(Math.abs(below - x)).toBeGreaterThan(0.05);
        });
        const mean = g.reduce((a, b) => a + b, 0) / g.length;
        expect(Math.abs(mean - front.at)).toBeLessThan(3.5);
        bias += mean - front.at;
        samples++;
      }
    }
    expect(samples).toBeGreaterThan(40);
    expect(Math.abs(bias / samples)).toBeLessThan(1.2);
  });

  it('steps from course to course: a course ends at most about seven metres from the course below, in every hull length', () => {
    let samples = 0;
    for (const length of [200, 250, 300, 350]) {
      for (let k = 1; k < 60; k++) {
        const v = coatedTo((k / 60) * 0.6);
        const plan = arkPlan(map, { ...v, design: { ...v.design, hull_length: length } });
        const front = plan?.coat;
        if (!plan || !front) continue;
        const ends = coatEnds(front, plan.shape.bays, jointsFor(plan, front));
        for (const wall of ['south', 'north'] as const) {
          const g = globalEnds(front, ends, wall, plan.shape.bays);
          for (let j = 1; j < g.length; j++) expect(Math.abs((g[j] as number) - (g[j - 1] as number)), `${length} ${k} ${wall} ${j}`).toBeLessThanOrEqual(7);
          samples++;
        }
      }
    }
    expect(samples).toBeGreaterThan(200);
  });

  it('coats a corner timber whole or not at all: no bands of tar and bare wood across it', () => {
    // The corner timbers' coat (models_ark.py, corner_coat): within 0.45 m of the end bay's end and 0.2 m of the side.
    // (all corners of a face near the same end and the same side: the walls' top edges run past both)
    const near = (vs: number[], limit: number): boolean => Math.min(...vs.map((v) => v * Math.sign(vs[0] as number))) > limit;
    const corner = (xs: number[], zs: number[]): boolean => near(xs, BAY_M / 2 - 0.45) && near(zs, (50 * 0.445) / 2 - 0.2);
    let whole = 0;
    let none = 0;
    for (let k = 1; k < 240; k++) {
      const plan = arkPlan(map, coatedTo((k / 240) * 0.6));
      const front = plan?.coat;
      if (!plan || !front) continue;
      const ends = coatEnds(front, plan.shape.bays, jointsFor(plan, front));
      for (const b of [0, plan.shape.bays - 1].filter((q) => front.reach.includes(q))) {
        const p = [...plan.pieces, ...front.pieces].find((q) => q.bay === b && stepNode(q.node) === front.node);
        const cut = ends.get(b);
        if (!p || !cut) continue;
        const g = nodeGeometry(fileOf(p), p.node, p.mirror);
        const vertex = (t: number, c: number): number[] => {
          const i = g.index[t * 3 + c] as number;
          return [...g.pos.subarray(i * 3, i * 3 + 3), ...g.nor.subarray(i * 3, i * 3 + 3), 0, 0, 1, 1, 1, 1];
        };
        // Each side's corner timber goes with its own wall's ends (south: z > 0).
        const all: [number, number] = [0, 0];
        for (let t = 0; t < g.index.length / 3; t++) {
          const v = [0, 1, 2].map((c) => vertex(t, c));
          const zs = v.map((q) => q[2] as number);
          if (corner(v.map((q) => q[0] as number), zs)) all[(zs[0] as number) > 0 ? 0 : 1] += 1;
        }
        const out = trimCoat(g.index.length / 3, vertex, cut, front.first, front.count);
        const kept: [number, number] = [0, 0];
        for (let t = 0; t < out.length / COAT_STRIDE / 3; t++) {
          const at = (c: number, m: number): number => out[(t * 3 + c) * COAT_STRIDE + m] as number;
          const zs = [0, 1, 2].map((c) => at(c, 2));
          if (corner([0, 1, 2].map((c) => at(c, 0)), zs)) kept[(zs[0] as number) > 0 ? 0 : 1] += 1;
        }
        for (const side of [0, 1] as const) {
          expect(all[side]).toBeGreaterThan(0);
          expect([0, all[side]], `share ${k}/240 bay ${b} ${side ? 'north' : 'south'}`).toContain(kept[side]);
          if (kept[side] === all[side]) whole++;
          else none++;
        }
      }
    }
    expect(whole).toBeGreaterThan(0);
    expect(none).toBeGreaterThan(0);
  });

  it("coats the entrance's open leaf whole or not at all, at once with the wall beside it, in every progress of the coat", () => {
    // The leaf's coat (models_ark.py, leaf_coat) stands out of the bay's walls, every corner at least
    // 0.46 m past the hull's side (an entrance in the side) or past the bay's end (at the end); the
    // walls' coat and the corner timbers' no more than 0.34 m.
    const off = (v: number[][]): boolean => v.every((q) => Math.abs(q[2] as number) > (50 * 0.445) / 2 + 0.4) || v.every((q) => Math.abs(q[0] as number) > BAY_M / 2 + 0.4);
    const area = (v: number[][]): number => {
      const [a, b, c] = v as [number[], number[], number[]];
      const u = [0, 1, 2].map((m) => (b[m] as number) - (a[m] as number));
      const w = [0, 1, 2].map((m) => (c[m] as number) - (a[m] as number));
      return Math.hypot((u[1] as number) * (w[2] as number) - (u[2] as number) * (w[1] as number), (u[2] as number) * (w[0] as number) - (u[0] as number) * (w[2] as number), (u[0] as number) * (w[1] as number) - (u[1] as number) * (w[0] as number)) / 2;
    };
    for (const door of ['side', 'end'] as const) {
      const at = (share: number): PlayerView => {
        const v = coatedTo(share);
        return { ...v, design: { ...v.design, door_position: door } };
      };
      const doorBay = door === 'end' ? 0 : Math.floor((arkPlan(map, at(0.1))?.shape.bays ?? 0) / 2);
      for (const low of [false, true]) {
        const seen = new Set<string>();
        const states = { whole: 0, none: 0 };
        for (let k = 1; k < 1200; k++) {
          const share = (k / 1200) * 0.6;
          const plan = arkPlan(map, at(share));
          const front = plan?.coat;
          if (!plan || !front || !front.reach.includes(doorBay)) continue;
          const p = [...plan.pieces, ...front.pieces].find((q) => q.bay === doorBay && stepNode(q.node) === front.node);
          const cut = coatEnds(front, plan.shape.bays, jointsFor(plan, front)).get(doorBay);
          if (!p || !cut) continue;
          const key = `${front.node}|${cut.south.join(',')}|${cut.north.join(',')}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const g = nodeGeometry(fileOf(p) + (low ? '_lod1' : ''), p.node, p.mirror);
          const vertex = (t: number, c: number): number[] => {
            const i = g.index[t * 3 + c] as number;
            return [...g.pos.subarray(i * 3, i * 3 + 3), ...g.nor.subarray(i * 3, i * 3 + 3), 0, 0, 1, 1, 1, 1];
          };
          const tris = g.index.length / 3;
          const leaf = { n: 0, area: 0, lo: Infinity, hi: -Infinity, far: -Infinity };
          for (let t = 0; t < tris; t++) {
            const v = [0, 1, 2].map((c) => vertex(t, c));
            if (!off(v)) continue;
            leaf.n++;
            leaf.area += area(v);
            for (const q of v) {
              leaf.lo = Math.min(leaf.lo, q[1] as number);
              leaf.hi = Math.max(leaf.hi, q[1] as number);
              leaf.far = Math.max(leaf.far, q[0] as number);
            }
          }
          // Only the first step of the outside coat holds the leaf (its courses).
          if (front.node !== 'tar_out_1') {
            expect(leaf.n, key).toBe(0);
            continue;
          }
          expect(leaf.n, key).toBeGreaterThan(0);
          const out = trimCoat(tris, vertex, cut, front.first, front.count);
          const kept = { n: 0, area: 0 };
          for (let t = 0; t < out.length / COAT_STRIDE / 3; t++) {
            const v = [0, 1, 2].map((c) => Array.from({ length: 3 }, (_, m) => out[(t * 3 + c) * COAT_STRIDE + m] as number));
            if (!off(v)) continue;
            kept.n++;
            kept.area += area(v);
          }
          const where = `${door} ${low ? 'low' : 'full'} share ${share.toFixed(4)} ${key}`;
          // Whole (every triangle, unclipped) or nothing.
          if (kept.n === 0) states.none++;
          else {
            expect(kept.n, where).toBe(leaf.n);
            expect(kept.area, where).toBeCloseTo(leaf.area, 6);
            states.whole++;
          }
          // At once with the wall beside it: every course at the leaf's height coated past the leaf's
          // far end (side), or started on both walls (end, as the end wall beside it).
          const courses = Array.from({ length: front.count }, (_, j) => j).filter((j) => {
            const lo = COURSE_FOOT + (front.first + j) * COURSE_H;
            return (j === 0 || leaf.hi > lo + 1e-4) && (j === front.count - 1 || leaf.lo < lo + COURSE_H - 1e-4);
          });
          const beside = door === 'side' ? courses.every((j) => (cut.south[j] ?? Infinity) >= leaf.far - 1e-6) : courses.every((j) => (cut.south[j] ?? Infinity) > -Infinity && (cut.north[j] ?? Infinity) > -Infinity);
          expect(kept.n > 0, where).toBe(beside);
        }
        expect(states.whole, `${door} ${low}`).toBeGreaterThan(0);
        expect(states.none, `${door} ${low}`).toBeGreaterThan(0);
      }
      // The inside coat has no front: each bay's step stands whole or not at all, its leaf's coat with it.
      for (let k = 1; k < 60; k++) {
        const plan = arkPlan(map, at(0.6 + (k / 60) * 0.4));
        expect(plan?.coat ?? null).toBeNull();
      }
    }
  });

  it('cuts the coat back course by course: each course keeps its coat up to its own end and no further', () => {
    const plan = arkPlan(map, late);
    const front = plan?.coat;
    if (!plan || !front) throw new Error('no front');
    const ends = coatEnds(front, plan.shape.bays, jointsFor(plan, front));
    for (const low of [false, true]) {
      for (const b of front.reach) {
        const p = [...plan.pieces, ...front.pieces].find((q) => q.bay === b && stepNode(q.node) === front.node);
        const cut = ends.get(b);
        if (!p || !cut) continue;
        const g = nodeGeometry(fileOf(p) + (low ? '_lod1' : ''), p.node, p.mirror);
        const vertex = (t: number, k: number): number[] => {
          const i = g.index[t * 3 + k] as number;
          return [...g.pos.subarray(i * 3, i * 3 + 3), ...g.nor.subarray(i * 3, i * 3 + 3), 0, 0, 1, 1, 1, 1];
        };
        const out = trimCoat(g.index.length / 3, vertex, cut, front.first, front.count);
        const at = (t: number, k: number, m: number): number => out[(t * 3 + k) * COAT_STRIDE + m] as number;
        for (let t = 0; t < out.length / COAT_STRIDE / 3; t++) {
          const xs = [0, 1, 2].map((k) => at(t, k, 0));
          const ys = [0, 1, 2].map((k) => at(t, k, 1));
          const zs = [0, 1, 2].map((k) => at(t, k, 2));
          if (Math.max(...xs) - Math.min(...xs) < 0.2 && Math.min(...xs.map(Math.abs)) > BAY_M / 2 - 0.1) continue;
          // Slivers of no size where a clip passes a corner say nothing about where a course ends.
          const ux = (xs[1] as number) - (xs[0] as number);
          const uy = (ys[1] as number) - (ys[0] as number);
          const uz = (zs[1] as number) - (zs[0] as number);
          const vx = (xs[2] as number) - (xs[0] as number);
          const vy = (ys[2] as number) - (ys[0] as number);
          const vz = (zs[2] as number) - (zs[0] as number);
          if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) < 1e-5) continue;
          const yc = ys.reduce((a, c) => a + c, 0) / 3;
          const level = Math.max(...ys) - Math.min(...ys) < 1e-4;
          const j = Math.max(0, Math.min(front.count - 1, Math.floor((yc - (level ? at(t, 0, 4) * 0.01 : 0) - COURSE_FOOT) / COURSE_H) - front.first));
          const end = (zs.reduce((a, c) => a + c, 0) > 0 ? cut.south : cut.north)[j] ?? Infinity;
          const where = JSON.stringify({ low, b, j, xs, ys, zs });
          expect(end, where).toBeGreaterThan(-Infinity);
          for (const x of xs) expect(x, where).toBeLessThanOrEqual(end + 1e-4);
        }
      }
    }
  });
});
