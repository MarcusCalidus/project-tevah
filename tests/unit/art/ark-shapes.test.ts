/**
 * The ark's rooms and decks make no T, no plus and no ladder from any side (CONTRIBUTING section 3,
 * "lines that meet at right angles", "a post rising from the middle of a rail"; decision 162: the
 * camera turns). The test reads the built kit files (full and low detail) and takes the rooms' walls,
 * rails, boards and posts as members: each group of faces that share corners, as its box. Beside them
 * stand the hull's side walls and their uprights, which every cross wall meets.
 *
 * The measures, from each of the eight directions the camera faces at tilts of 26, 45 and 65 degrees
 * and from straight above, with members seen as lines along their length:
 * - a T: a member ends against another (its end face within 5 cm of the other's box) at a point that
 *   lies in the middle half of the other (at least a quarter of its length from either end; where the
 *   other stands upright, the point is where the first one's top edge meets it), and the two lines
 *   meet at 70 to 110 degrees on the screen. Excused is a meeting under a deep edge: a level member
 *   that the other meets rises at least 0.3 m above the other's top (a cross wall standing against
 *   the hull's wall, as a row of posts under a deep beam), or a post meets a level member from below
 *   whose depth is at least the post's width (a post under a deep beam).
 * - a plus: two members cross (each runs on at least 10 cm past the other on both sides) and their
 *   lines cross at 70 to 110 degrees on the screen.
 * Level boards that run on in one line at one height with gaps of at most 2 m are taken as one
 * member (a rail broken by openings still reads as one rail).
 * - a ladder: along one side of the assembled ark, four cross walls at even spacing (three gaps in a
 *   row within 10 % of one another), for every ark the designs give (8 to 14 bays), every bay of the
 *   entrance (the bays east of it are mirrored), and every build step with the bays west of a bay
 *   one step ahead of it.
 * - decks: every beam of a deck's laid part lies under that part's own planks (a beam set before its
 *   planks lies bare across the hull, and a row of bare beams is a ladder from the ends), also in each
 *   half of the second part as a bay at the deck's front shows it.
 * - a deck being laid (step 26d): the edges of its laid floor across the hull, through every bay of
 *   both steps in every design, near and far, make no ladder, and there is exactly one of them.
 */
import { describe, expect, it } from 'vitest';
import { arkPlan, HALF_HI, HALF_LO, halfAt, nodeHalf } from '../../../src/art/ark.ts';
import type { ArkPiece } from '../../../src/art/ark.ts';
import { getMap } from '../../../src/sim/index.ts';
import type { StageId } from '../../../src/sim/index.ts';
import { glbNodes } from './ark-glb.ts';
import type { NodeTris } from './ark-glb.ts';
import { DESIGNS, stageAt } from './ark-views.ts';

const C = 0.445;
const BAY = 25 * C;
const YH = 25 * C; // the hull's outer face (glTF z), half its width of 50 cubits
const Y_IN = YH - 0.12; // the planking's inner face
const Y_POST = Y_IN - 0.35; // the uprights' inner face
const HW = 30 * C - C;
const Z1 = 0.88;
const STOREY = (HW - Z1) / 3;
const U = Array.from({ length: 6 }, (_, i) => -BAY / 2 + BAY / 12 + (i * BAY) / 6);

interface Member {
  readonly name: string;
  /** The hull's wall or an upright, which the rooms' members meet (not looked at among themselves). */
  readonly context?: boolean;
  readonly lo: readonly number[];
  readonly hi: readonly number[];
  /** The axis it runs along: 0 along the ark, 1 up, 2 across. */
  readonly axis: 0 | 1 | 2;
}

/** The members of a node: groups of triangles that share a corner, as boxes, with the axis they run along. */
function members(t: NodeTris, name: string): Member[] {
  const n = t.pos.length / 9;
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i] as number] as number;
      i = parent[i] as number;
    }
    return i;
  };
  const seen = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      const k = [0, 1, 2].map((a) => Math.round((t.pos[i * 9 + c * 3 + a] as number) * 1000)).join(',');
      const j = seen.get(k);
      if (j === undefined) seen.set(k, i);
      else parent[find(i)] = find(j);
    }
  }
  const boxes = new Map<number, { lo: number[]; hi: number[] }>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const b = boxes.get(r) ?? { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
    for (let c = 0; c < 3; c++) {
      for (let a = 0; a < 3; a++) {
        const v = t.pos[i * 9 + c * 3 + a] as number;
        b.lo[a] = Math.min(b.lo[a] as number, v);
        b.hi[a] = Math.max(b.hi[a] as number, v);
      }
    }
    boxes.set(r, b);
  }
  const out: Member[] = [];
  for (const b of boxes.values()) {
    const d = [0, 1, 2].map((a) => (b.hi[a] as number) - (b.lo[a] as number));
    const axis = d.indexOf(Math.max(...d)) as 0 | 1 | 2;
    const rest = d.filter((_, a) => a !== axis);
    // A member is long against its section (a wall: twice its height; a post or a board: more)
    if ((d[axis] as number) >= 2 * Math.max(...rest) && (d[axis] as number) > 0.5) out.push({ name, lo: b.lo, hi: b.hi, axis });
  }
  return out;
}

/** Level boards in one line at one height, with gaps of at most 2 m, joined into one member. */
function chains(ms: Member[]): Member[] {
  const level = ms.filter((m) => m.axis !== 1);
  const rest = ms.filter((m) => m.axis === 1);
  const used = new Set<Member>();
  const out: Member[] = [...rest];
  for (const m of level) {
    if (used.has(m)) continue;
    const a = m.axis;
    const c = a === 0 ? 2 : 0;
    const mid = (q: Member): number => ((q.lo[c] as number) + (q.hi[c] as number)) / 2;
    const line = level.filter((q) => !used.has(q) && q.axis === a && Math.abs(mid(q) - mid(m)) < 0.1 && Math.abs((q.hi[1] as number) - (m.hi[1] as number)) < 0.05).sort((p, q) => (p.lo[a] as number) - (q.lo[a] as number));
    let run: Member[] = [];
    const flush = (): void => {
      if (run.length === 0) return;
      const lo = [0, 1, 2].map((k) => Math.min(...run.map((q) => q.lo[k] as number)));
      const hi = [0, 1, 2].map((k) => Math.max(...run.map((q) => q.hi[k] as number)));
      out.push({ name: run.length > 1 ? `${m.name} (${run.length} boards in a line)` : m.name, lo, hi, axis: a });
      run = [];
    };
    for (const q of line) {
      const last = run[run.length - 1];
      if (last && (q.lo[a] as number) - (last.hi[a] as number) > 2) flush();
      run.push(q);
      used.add(q);
    }
    flush();
  }
  return out;
}

/** The hull's side walls and their uprights on one storey (its floor at Z1), for the members that meet them. */
function hull(end: boolean): Member[] {
  const x0 = end ? -BAY / 2 + 0.12 : -BAY / 2;
  const out: Member[] = [];
  for (const s of [-1, 1]) {
    const [za, zb] = [s * Y_IN, s * YH].sort((p, q) => p - q) as [number, number];
    out.push({ name: 'hull wall', lo: [x0, Z1, za], hi: [BAY / 2, Z1 + STOREY, zb], axis: 0, context: true });
    const [pa, pb] = [s * Y_POST, s * Y_IN].sort((p, q) => p - q) as [number, number];
    for (const x of U) out.push({ name: 'upright', lo: [x - 0.15, Z1, pa], hi: [x + 0.15, Z1 + STOREY, pb], axis: 1, context: true });
  }
  return out;
}

interface View {
  readonly name: string;
  readonly right: readonly number[];
  readonly up: readonly number[];
}

const VIEWS: View[] = [];
for (let yaw = 0; yaw < 360; yaw += 45) {
  for (const tilt of [26, 45, 65, 90]) {
    if (tilt === 90 && yaw > 0) continue;
    const y = (yaw * Math.PI) / 180;
    const p = (tilt * Math.PI) / 180;
    const toCam = [-Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)];
    const right = [Math.cos(y), 0, Math.sin(y)];
    const up = [toCam[1]! * right[2]! - toCam[2]! * right[1]!, toCam[2]! * right[0]! - toCam[0]! * right[2]!, toCam[0]! * right[1]! - toCam[1]! * right[0]!];
    VIEWS.push({ name: tilt === 90 ? 'from above' : `yaw ${yaw}, tilt ${tilt}`, right, up });
  }
}

/** A member's length on the screen and its direction there. */
function onScreen(m: Member, v: View): { len: number; dir: number[] } {
  const d = m.hi[m.axis]! - m.lo[m.axis]!;
  const sx = (v.right[m.axis] as number) * d;
  const sy = (v.up[m.axis] as number) * d;
  const len = Math.hypot(sx, sy);
  return { len, dir: len > 0 ? [sx / len, sy / len] : [0, 0] };
}

function screenAngle(a: Member, b: Member, v: View): number | null {
  const pa = onScreen(a, v);
  const pb = onScreen(b, v);
  if (pa.len < 0.3 || pb.len < 0.3) return null;
  const c = Math.abs(pa.dir[0]! * pb.dir[0]! + pa.dir[1]! * pb.dir[1]!);
  return (Math.acos(Math.min(1, c)) * 180) / Math.PI;
}

const TOL = 0.05;
const overlap = (a0: number, a1: number, b0: number, b1: number, tol: number): boolean => a0 <= b1 + tol && b0 <= a1 + tol;

/** Every T and plus among the members, from every view. */
function shapes(ms: Member[]): string[] {
  const bad: string[] = [];
  const all = chains(ms);
  for (const [i, a] of all.entries()) {
    if (a.context) continue;
    for (const [j, b] of all.entries()) {
      if (a === b || a.axis === b.axis) continue;
      const ax = a.axis;
      const bx = b.axis;
      const others = [0, 1, 2].filter((k) => k !== ax);
      // A plus: the two run through each other.
      const crossing = [0, 1, 2].every((k) => overlap(a.lo[k]!, a.hi[k]!, b.lo[k]!, b.hi[k]!, -0.01)) && a.lo[ax]! < b.lo[ax]! - 0.1 && a.hi[ax]! > b.hi[ax]! + 0.1 && b.lo[bx]! < a.lo[bx]! - 0.1 && b.hi[bx]! > a.hi[bx]! + 0.1;
      if (crossing && (b.context || i < j)) {
        for (const v of VIEWS) {
          const ang = screenAngle(a, b, v);
          if (ang !== null && ang >= 70) bad.push(`plus: ${a.name} through ${b.name}, ${v.name}, ${ang.toFixed(0)} degrees`);
        }
        continue;
      }
      // A T: one of a's ends against b's side, in b's middle half.
      for (const e of [a.lo[ax]!, a.hi[ax]!]) {
        if (e < b.lo[ax]! - TOL || e > b.hi[ax]! + TOL) continue;
        if (!others.every((k) => overlap(a.lo[k]!, a.hi[k]!, b.lo[k]!, b.hi[k]!, TOL))) continue;
        const t = bx === 1 ? a.hi[1]! : (a.lo[bx]! + a.hi[bx]!) / 2;
        const f = (t - b.lo[bx]!) / (b.hi[bx]! - b.lo[bx]!);
        if (f < 0.25 || f > 0.75) continue;
        if (bx !== 1) {
          const deepAbove = ax !== 1 && b.hi[1]! >= a.hi[1]! + 0.3;
          const width = Math.max(...others.filter((k) => k !== 1).map((k) => a.hi[k]! - a.lo[k]!));
          const beamOnPost = ax === 1 && b.lo[1]! >= a.hi[1]! - TOL && b.hi[1]! - b.lo[1]! >= width;
          if (deepAbove || beamOnPost) continue;
        }
        for (const v of VIEWS) {
          const ang = screenAngle(a, b, v);
          if (ang !== null && ang >= 70) bad.push(`T: ${a.name} ends in the middle of ${b.name} (${(f * 100).toFixed(0)} %), ${v.name}, ${ang.toFixed(0)} degrees`);
        }
      }
    }
  }
  return bad;
}

const FILES = ['ark_bay_mid', 'ark_bay_end', 'ark_bay_mid_lod1', 'ark_bay_end_lod1'];
const ROOMS = ['rooms_a_1', 'rooms_a_2', 'rooms_a_3'];

function nodeMembers(file: string, nodes: readonly string[]): Member[] {
  const all = glbNodes(file);
  return nodes.flatMap((n) => {
    const t = all.get(n);
    if (!t) throw new Error(`${file}: no node ${n}`);
    return members(t, n);
  });
}

describe('the rooms make no T and no plus from any side', () => {
  for (const file of FILES) {
    it(`${file}: compartments, step by step, and the open holds`, () => {
      const end = file.includes('end');
      const bad: string[] = [];
      for (const k of [1, 2, 3]) {
        const ms = [...nodeMembers(file, ROOMS.slice(0, k)), ...hull(end)];
        bad.push(...shapes(ms).map((s) => `${ROOMS[k - 1]}: ${s}`));
      }
      bad.push(...shapes([...nodeMembers(file, ['rooms_b_1']), ...hull(end)]).map((s) => `rooms_b_1: ${s}`));
      expect(bad.slice(0, 12), `${bad.length} shapes`).toEqual([]);
    });
  }
});

/**
 * x of each cross wall (a member running across the hull) on one side (glTF z > 0: south) in the given
 * nodes; the faces of one wall drawn apart (its two sides, less than 0.3 m from each other) as one.
 */
function crossWalls(file: string, nodes: readonly string[], south: boolean): number[] {
  const xs = nodeMembers(file, nodes)
    .filter((m) => m.axis === 2 && m.hi[1]! - m.lo[1]! > 1.5 && (m.lo[2]! + m.hi[2]!) / 2 > 0 === south)
    .map((m) => (m.lo[0]! + m.hi[0]!) / 2)
    .sort((a, b) => a - b);
  const walls: number[][] = [];
  for (const x of xs) {
    const last = walls[walls.length - 1];
    if (last && x - (last[last.length - 1] as number) < 0.3) last.push(x);
    else walls.push([x]);
  }
  return walls.map((w) => w.reduce((a, b) => a + b, 0) / w.length);
}

/** A row of `run` + 1 walls at even spacing (gaps within 10 % of one another) in sorted positions. */
function ladder(xs: number[], run: number): number[] | null {
  const s = [...xs].sort((a, b) => a - b);
  const g = s.slice(1).map((x, i) => x - (s[i] as number));
  for (let i = 0; i + run <= g.length; i++) {
    const w = g.slice(i, i + run);
    if (Math.max(...w) - Math.min(...w) < 0.1 * Math.max(...w)) return s.slice(i, i + run + 1);
  }
  return null;
}

describe('the rooms never stand as a ladder', () => {
  for (const detail of ['', '_lod1']) {
    it(`along each side of every ark the designs give${detail ? ' (low detail)' : ''}`, () => {
      const bad: string[] = [];
      for (const south of [true, false]) {
        const at = (kind: 'mid' | 'end', step: number): number[] => crossWalls(`ark_bay_${kind}${detail}`, ROOMS.slice(0, step), south);
        for (let n = 8; n <= 14; n++) {
          for (let door = 0; door < n; door++) {
            for (const step of [1, 2, 3]) {
              for (let ahead = 0; ahead <= n; ahead++) {
                const xs: number[] = [];
                for (let i = 0; i < n; i++) {
                  const kind = i === 0 || i === n - 1 ? 'end' : 'mid';
                  const mirror = i > door;
                  for (const x of at(kind, Math.min(3, step + (i < ahead ? 1 : 0)))) xs.push(i * BAY + (mirror ? -x : x));
                }
                const row = ladder(xs, 3);
                if (row) bad.push(`${south ? 'south' : 'north'}, ${n} bays, entrance in bay ${door}, step ${step} (${ahead} bays ahead): walls at ${row.map((x) => x.toFixed(2)).join(', ')}`);
              }
            }
          }
        }
      }
      expect(bad.slice(0, 8), `${bad.length} ladders`).toEqual([]);
    });
  }
});

describe('the rooms stand alike in full and low detail', () => {
  it('every cross wall at the same place, step by step', () => {
    for (const kind of ['mid', 'end']) {
      for (const step of [1, 2, 3]) {
        for (const south of [true, false]) {
          const near = crossWalls(`ark_bay_${kind}`, ROOMS.slice(0, step), south).sort((a, b) => a - b);
          const far = crossWalls(`ark_bay_${kind}_lod1`, ROOMS.slice(0, step), south).sort((a, b) => a - b);
          expect(far.map((x) => x.toFixed(2)), `${kind} ${ROOMS[step - 1]} ${south ? 'south' : 'north'}`).toEqual(near.map((x) => x.toFixed(2)));
          if (step === 3) expect(near.length).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });
});

/** The triangles of a node in one half of its own frame (art/ark.ts `halfAt`). */
function halfTris(t: NodeTris, half: string): NodeTris {
  const pos: number[] = [];
  const material: string[] = [];
  for (let i = 0; i < t.pos.length; i += 9) {
    if (halfAt((t.pos[i]! + t.pos[i + 3]! + t.pos[i + 6]!) / 3) !== half) continue;
    pos.push(...t.pos.subarray(i, i + 9));
    material.push(t.material[i / 9] ?? '');
  }
  return { pos: Float64Array.from(pos), material };
}

describe('the decks lay no beam bare', () => {
  for (const file of FILES) {
    it(`${file}: each laid part's beams lie under its own planks`, () => {
      const all = glbNodes(file);
      const bad: string[] = [];
      for (const k of [1, 2, 3, 4]) {
        // The second part also as each of its halves, as a bay at the deck's front shows it (step 26d).
        for (const [part, half] of [[1, ''], [2, ''], [2, HALF_LO], [2, HALF_HI]] as const) {
          const node = `deck${k}_${part}${half}`;
          const whole = all.get(`deck${k}_${part}`);
          if (!whole) throw new Error(`${file}: no node ${node}`);
          const t = half ? halfTris(whole, half) : whole;
          // the floor's top: the highest level faces that face up and reach across most of the width
          const tops: { x0: number; x1: number; y: number }[] = [];
          for (let i = 0; i < t.pos.length; i += 9) {
            const ys = [t.pos[i + 1]!, t.pos[i + 4]!, t.pos[i + 7]!];
            if (Math.max(...ys) - Math.min(...ys) > 1e-4) continue;
            const xs = [t.pos[i]!, t.pos[i + 3]!, t.pos[i + 6]!];
            tops.push({ x0: Math.min(...xs), x1: Math.max(...xs), y: ys[0]! });
          }
          const floor = Math.max(...tops.map((q) => q.y));
          const planks = tops.filter((q) => Math.abs(q.y - floor) < 1e-3);
          const beams = members(t, node).filter((m) => m.axis === 2 && m.hi[2]! - m.lo[2]! > 15 && m.hi[1]! < floor - 0.01 && m.hi[0]! - m.lo[0]! < 0.5);
          for (const m of beams) {
            const x = (m.lo[0]! + m.hi[0]!) / 2;
            if (!planks.some((q) => q.x0 <= x + 1e-3 && q.x1 >= x - 1e-3)) bad.push(`${node}: a beam at x ${x.toFixed(2)} lies bare`);
          }
        }
      }
      expect(bad).toEqual([]);
    });
  }
});

/**
 * A deck being laid (step 26d). Where a laid part of a floor meets a bare one, its edge runs straight
 * across the hull: from above a line, from the ends and the sides a step down to the deck below. So
 * every such edge counts as a bare cross line from every side the camera can look from. Laid step by
 * step over all bays, a deck showed an edge in every bay (each bay's first part a strip with bare floor
 * on both sides): a ladder. Laid bay by bay, the only edge is at the work's front.
 */
describe('a deck being laid stands as no ladder, with one edge at its front', () => {
  /** The floor of a node (or of one half of it) in its own frame: the x spans of its top faces. */
  const floors = new Map<string, [number, number][]>();
  function floorOf(file: string, placed: string): [number, number][] {
    const key = `${file}|${placed}`;
    const hit = floors.get(key);
    if (hit) return hit;
    const { node, half } = nodeHalf(placed);
    const t = glbNodes(file).get(node);
    if (!t) throw new Error(`${file}: no node ${node}`);
    const p = t.pos;
    let top = -Infinity;
    for (let i = 0; i < p.length; i += 9) {
      const ys = [p[i + 1]!, p[i + 4]!, p[i + 7]!];
      if (Math.max(...ys) - Math.min(...ys) < 1e-4) top = Math.max(top, ys[0]!);
    }
    const out: [number, number][] = [];
    for (let i = 0; i < p.length; i += 9) {
      const xs = [p[i]!, p[i + 3]!, p[i + 6]!];
      const ys = [p[i + 1]!, p[i + 4]!, p[i + 7]!];
      if (Math.max(...ys) - Math.min(...ys) > 1e-4 || Math.abs(ys[0]! - top) > 1e-3) continue;
      if (half && halfAt((xs[0]! + xs[1]! + xs[2]!) / 3) !== half) continue;
      out.push([Math.min(...xs), Math.max(...xs)]);
    }
    floors.set(key, out);
    return out;
  }

  /** The edges of deck k's laid floor across the hull (metres from the west end), the hull's own ends left out. */
  function deckEdges(pieces: readonly ArkPiece[], k: number, bays: number, low: boolean): number[] {
    const spans: [number, number][] = [];
    for (const p of pieces) {
      if (p.bay < 0 || !new RegExp(`^deck${k}_`).test(p.node)) continue;
      const file = `ark_bay_${p.file}${low ? '_lod1' : ''}`;
      const mid = (p.bay + 0.5) * BAY;
      for (const [a, b] of floorOf(file, p.node)) spans.push(p.mirror ? [mid - b, mid - a] : [mid + a, mid + b]);
    }
    spans.sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const [a, b] of spans) {
      const last = merged[merged.length - 1];
      if (last && a <= last[1] + 0.05) last[1] = Math.max(last[1], b);
      else merged.push([a, b]);
    }
    // The end walls' inner faces stand 0.12 m in from the hull's ends.
    return merged.flat().filter((x) => x > 0.2 && x < bays * BAY - 0.2);
  }

  it('for every design the tests use, every deck, through each bay of both steps, near and far', () => {
    const map = getMap();
    const bad: string[] = [];
    let looked = 0;
    DESIGNS.forEach((design, d) => {
      const decks = design.deck_count as number;
      for (let k = 1; k <= decks; k++) {
        const stage = `deck_${k}` as StageId;
        const n = (design.hull_length as number) / 25;
        const units = 2 * n;
        for (let u = 0; u < units; u++) {
          for (const f of [0, 0.5, 0.999]) {
            const share = (u + f) / units;
            const plan = arkPlan(map, stageAt(design, stage, share));
            if (!plan) throw new Error('no plan');
            for (const [set, list, low] of [['near', plan.pieces, false], ['far', plan.far, true]] as const) {
              const edges = deckEdges(list, k, n, low);
              const laid = list.some((p) => new RegExp(`^deck${k}_`).test(p.node));
              const at = `design ${d} (${n} bays), deck ${k} at ${(share * 100).toFixed(1)}% (unit ${u}), ${set}`;
              looked++;
              const row = ladder(edges, 3);
              if (row) bad.push(`${at}: a ladder of edges at ${row.map((x) => x.toFixed(2)).join(', ')}`);
              if (laid && edges.length !== 1) bad.push(`${at}: ${edges.length} edges (${edges.map((x) => x.toFixed(2)).join(', ')}), not one`);
              if (!laid && edges.length !== 0) bad.push(`${at}: edges without a laid floor`);
            }
          }
        }
      }
    });
    expect(looked).toBeGreaterThan(500);
    expect(bad.slice(0, 12), `${bad.length} faults`).toEqual([]);
  });
});
