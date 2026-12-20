/**
 * The ark's rooms and decks as the built kit files (full and low detail) have them: the rooms' walls,
 * rails, boards and posts read as members (each group of faces that share corners, as its box).
 * - the rooms: every cross wall stands at the same place in full and in low detail, step by step;
 * - decks: every beam of a deck's laid part lies under that part's own planks, also in each half of
 *   the second part as a bay at the deck's front shows it, and no triangle of a deck's second part
 *   crosses the middle of its node (step 26d);
 * - a deck being laid (step 26d): through every bay of both steps in every design, near and far, its
 *   laid floor has exactly one edge across the hull, and none without a laid floor.
 */
import { describe, expect, it } from 'vitest';
import { arkPlan, HALF_HI, HALF_LO, halfAt } from '../../../src/art/ark.ts';
import { getMap } from '../../../src/sim/index.ts';
import type { StageId } from '../../../src/sim/index.ts';
import { glbNodes, glbTranslations } from './ark-glb.ts';
import type { NodeTris } from './ark-glb.ts';
import { deckEdges } from './ark-floors.ts';
import { DESIGNS, stageAt } from './ark-views.ts';

interface Member {
  readonly name: string;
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

describe('a deck\'s second step parts in two halves cleanly (step 26d)', () => {
  for (const file of FILES) {
    it(`${file}: no triangle of deck<k>_2 crosses x = 0 of its node`, () => {
      // The renderer cuts deck<k>_2 by the middle of each triangle in the node's own frame (render/ark.ts
      // `halfGeometry`, art/ark.ts `halfAt`), without the node's translation; the plan places halves at
      // the bay's middle. A triangle across x = 0 would be drawn whole with one half: a sliver of floor
      // reaching into the half that is not laid, or a gap where the laid half lacks it.
      const nodes = glbNodes(file);
      const moves = glbTranslations(file);
      const bad: string[] = [];
      let seen = 0;
      for (const k of [1, 2, 3, 4]) {
        const node = `deck${k}_2`;
        const t = nodes.get(node);
        const at = moves.get(node);
        if (!t || !at) throw new Error(`${file}: no node ${node}`);
        if (Math.abs(at[0] ?? 0) > 1e-6) bad.push(`${node}: its node stands at x ${(at[0] ?? 0).toFixed(3)}, not at the bay's middle`);
        const dx = at[0] ?? 0;
        let across = 0;
        if (t.pos.length === 0) bad.push(`${node}: no triangles`);
        for (let i = 0; i < t.pos.length; i += 9, seen++) {
          const xs = [t.pos[i]! - dx, t.pos[i + 3]! - dx, t.pos[i + 6]! - dx];
          if (Math.min(...xs) < -1e-4 && Math.max(...xs) > 1e-4) across++;
        }
        if (across > 0) bad.push(`${node}: ${across} triangles cross x = 0; halfGeometry would draw each whole with the half its middle lies in`);
      }
      expect(seen).toBeGreaterThanOrEqual(16);
      expect(bad).toEqual([]);
    });
  }
});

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
 * across the hull. Laid bay by bay (art/ark.ts), the only such edge is at the work's front.
 */
describe('a deck being laid has one edge, at its front', () => {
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
