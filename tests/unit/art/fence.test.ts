/**
 * The wattle fence (fence_straight.glb): one woven band with its stakes inside it. This test holds that
 * its top and its plan line are wavy, and back at the ends, where pieces meet, to one height and the
 * straight line; and, for the fences as laid at the settlements (rounds.ts `laidFencePieces`), that no
 * run is shorter than three pieces and no piece runs through a market stall.
 */
import { describe, expect, it } from 'vitest';
import { glbNodes } from './ark-glb.ts';
import type { NodeTris } from './ark-glb.ts';

type V3 = [number, number, number];

/** The file's triangles, split into their connected pieces (corners shared by position). */
function pieces(): { tris: NodeTris; lo: V3; hi: V3 }[] {
  const all: number[] = [];
  const mats: string[] = [];
  for (const t of glbNodes('fence_straight').values()) {
    all.push(...t.pos);
    mats.push(...t.material);
  }
  const n = mats.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i] as number] as number;
    return i;
  };
  const byKey = new Map<string, number>();
  for (let t = 0; t < n; t++) {
    for (let c = 0; c < 3; c++) {
      const key = [0, 1, 2].map((k) => (all[t * 9 + c * 3 + k] as number).toFixed(4)).join(',');
      const o = byKey.get(key);
      if (o === undefined) byKey.set(key, t);
      else parent[find(t)] = find(o);
    }
  }
  const groups = new Map<number, number[]>();
  for (let t = 0; t < n; t++) {
    const r = find(t);
    const g = groups.get(r);
    if (g) g.push(t);
    else groups.set(r, [t]);
  }
  return [...groups.values()].map((ts) => {
    const pos = new Float64Array(ts.length * 9);
    const lo: V3 = [Infinity, Infinity, Infinity];
    const hi: V3 = [-Infinity, -Infinity, -Infinity];
    ts.forEach((t, i) => {
      for (let k = 0; k < 9; k++) {
        const v = all[t * 9 + k] as number;
        pos[i * 9 + k] = v;
        lo[k % 3] = Math.min(lo[k % 3] as number, v);
        hi[k % 3] = Math.max(hi[k % 3] as number, v);
      }
    });
    return { tris: { pos, material: ts.map((t) => mats[t] as string) }, lo, hi };
  });
}

const parts = pieces();
/** Stakes: thin pieces standing up (glTF: x along the fence, y up, z across); the band is the rest. */
const stakes = parts.filter((p) => p.hi[0] - p.lo[0] < 0.1 && p.hi[2] - p.lo[2] < 0.1 && p.hi[1] - p.lo[1] > 0.5);
const band = parts.filter((p) => !stakes.includes(p));
const bandTris = band.map((p) => p.tris);

/** The band's top (highest point) within `near` metres of x along the fence, and its middle across there. */
function bandAt(x: number, near = 0.15): { top: number; mid: number } {
  let top = -Infinity;
  let lo = Infinity;
  let hi = -Infinity;
  for (const t of bandTris) {
    for (let i = 0; i < t.pos.length; i += 3) {
      if (Math.abs((t.pos[i] as number) - x) > near) continue;
      top = Math.max(top, t.pos[i + 1] as number);
      lo = Math.min(lo, t.pos[i + 2] as number);
      hi = Math.max(hi, t.pos[i + 2] as number);
    }
  }
  return { top, mid: (lo + hi) / 2 };
}

describe('the wattle fence’s band (fence_straight.glb)', () => {
  it('its top and its plan line are wavy, and back to one height and the straight line at both ends', () => {
    const xs = Array.from({ length: 41 }, (_, k) => -2 + k * 0.1);
    const at = xs.map(bandAt);
    const tops = at.map((p) => p.top);
    const mids = at.map((p) => p.mid);
    expect(Math.max(...tops) - Math.min(...tops)).toBeGreaterThan(0.03);
    expect(Math.max(...mids) - Math.min(...mids)).toBeGreaterThan(0.03);
    // The ends: pieces laid end to end meet in height and in line.
    const first = bandAt(-2, 0.005);
    const last = bandAt(2, 0.005);
    expect(Math.abs(first.top - last.top)).toBeLessThan(0.01);
    expect(Math.abs(first.mid)).toBeLessThan(0.01);
    expect(Math.abs(last.mid)).toBeLessThan(0.01);
  });
});

describe('the fences as laid at the settlements (objects.ts `fence`)', () => {
  it('lays no run of fewer than three joined pieces: a piece or two alone fence nothing (settlement 187 had one by the smithy)', async () => {
    const { getMap } = await import('../../../src/sim/index.ts');
    const { settlementLayout } = await import('../../../src/art/placement.ts');
    const { FENCE_MIN_RUN, laidFencePieces } = await import('../../../src/art/rounds.ts');
    const map = getMap();
    const short: string[] = [];
    let laid = 0;
    let alone = 0;
    for (const s of map.settlements) {
      const l = settlementLayout(map, s);
      for (const [fi, f] of l.fences.entries()) {
        const pieces = laidFencePieces(map, f, l.stalls, 4 / 20);
        laid += pieces.length;
        alone += laidFencePieces(map, f, l.stalls, 4 / 20, 1).length - pieces.length;
        // Runs: pieces joined end to end (one's end is the next one's start).
        let run = 0;
        for (const [k, p] of pieces.entries()) {
          const before = pieces[k - 1];
          if (before !== undefined && Math.hypot(before.b.x - p.a.x, before.b.y - p.a.y) < 1e-9) run++;
          else {
            if (run > 0 && run < FENCE_MIN_RUN) short.push(`${s} fence ${fi}: a run of ${run} ending before piece ${k}`);
            run = 1;
          }
        }
        if (run > 0 && run < FENCE_MIN_RUN) short.push(`${s} fence ${fi}: a run of ${run} at its end`);
      }
    }
    expect(FENCE_MIN_RUN).toBe(3);
    expect(short).toEqual([]);
    // On this map the rule leaves out the one piece the other rules left (by the smithy at 187): no fence is laid for now.
    expect(alone).toBeGreaterThan(0);
    expect(laid).toBe(0);
  });

  it('no piece runs through a market stall, and every piece keeps clear of the stalls’ corner posts (settlement 187)', async () => {
    const { settlementLayout } = await import('../../../src/art/placement.ts');
    const { fenceMeetsStall, stallPosts } = await import('../../../src/art/rounds.ts');
    const { getMap } = await import('../../../src/sim/index.ts');
    const map = getMap();
    let met = 0;
    for (const s of map.settlements) {
      const l = settlementLayout(map, s);
      for (const f of l.fences) {
        for (let i = 0; i + 1 < f.points.length; i++) {
          const a = f.points[i] as { x: number; y: number };
          const b = f.points[i + 1] as { x: number; y: number };
          if (fenceMeetsStall(a, b, l.stalls)) met++;
          // Every stall's corner posts lie clear of every piece left in (more than the band's half thickness and a post's).
          const n = Math.max(1, Math.round((Math.hypot(b.x - a.x, b.y - a.y) * 20) / 4));
          for (let k = 0; k < n; k++) {
            const pa = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n };
            const pb = { x: a.x + ((b.x - a.x) * (k + 1)) / n, y: a.y + ((b.y - a.y) * (k + 1)) / n };
            if (fenceMeetsStall(pa, pb, l.stalls)) continue;
            for (const post of l.stalls.flatMap((t) => stallPosts(map, t))) {
              const dx = (pb.x - pa.x) * 20;
              const dy = (pb.y - pa.y) * 20;
              const ox = post.x - pa.x * 20;
              const oy = post.z - pa.y * 20;
              const u = Math.max(0, Math.min(1, (ox * dx + oy * dy) / (dx * dx + dy * dy)));
              expect(Math.hypot(ox - dx * u, oy - dy * u)).toBeGreaterThan(0.1);
            }
          }
        }
      }
    }
    // The fence of settlement 187 meets a stall (that is what this keeps from showing).
    expect(met).toBeGreaterThan(0);
  });
});
