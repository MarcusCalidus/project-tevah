/**
 * The wattle fence (fence_straight.glb) is no row of crosses from any side (CONTRIBUTING section 3, "a
 * vertical line over a horizontal band"; step 26e: the camera turns). Until then it was stakes standing
 * above a level rail with rods between, and the renderer laid only the stretches that ran within 30
 * degrees of east and west, so that the published camera never saw one along its length. Now it is one
 * woven band with its stakes inside it, seen safely from every side (the steep stretches stay out for
 * another reason, objects.ts `fence`). This test holds:
 * - no stake shows: from sixteen directions round the piece, at the people's tilts and from above, every
 *   point of a stake above the ground is hidden behind the band's faces;
 * - the stakes end under the band's top, each at its own height;
 * - the top and the plan line are wavy, and back at the ends, where pieces meet, to one height and the
 *   straight line;
 * - the band reaches below the ground, so no stake shows under it either.
 */
import { describe, expect, it } from 'vitest';
import { Bvh, glbNodes } from './ark-glb.ts';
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
/** Stakes: thin pieces standing up (glTF: x along the fence, y up, z across). */
const stakes = parts.filter((p) => p.hi[0] - p.lo[0] < 0.1 && p.hi[2] - p.lo[2] < 0.1 && p.hi[1] - p.lo[1] > 0.5);
const band = parts.filter((p) => !stakes.includes(p));
const bandTris = band.map((p) => p.tris);
const bvh = new Bvh(bandTris);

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

describe('the wattle fence is one woven band with its stakes inside (fence_straight.glb)', () => {
  it('has stakes, and a band that reaches from below the ground to the top', () => {
    expect(stakes.length).toBeGreaterThanOrEqual(6);
    expect(band.length).toBeGreaterThanOrEqual(1);
    const lo = Math.min(...band.map((p) => p.lo[1]));
    expect(lo).toBeLessThan(0);
  });

  it('no stake shows from any side: every point of a stake above the ground lies behind the band', () => {
    const shown: string[] = [];
    let looks = 0;
    for (let a = 0; a < 16; a++) {
      const around = (a * Math.PI) / 8;
      for (const tiltDeg of [26, 35, 45, 55, 65, 89]) {
        const t = (tiltDeg * Math.PI) / 180;
        // From the stake towards the camera.
        const d = [Math.cos(t) * Math.cos(around), Math.sin(t), Math.cos(t) * Math.sin(around)];
        for (const s of stakes) {
          for (let i = 0; i < s.tris.pos.length; i += 3) {
            const o = [s.tris.pos[i] as number, s.tris.pos[i + 1] as number, s.tris.pos[i + 2] as number];
            if ((o[1] as number) < 0.01) continue;
            looks++;
            if (!bvh.hits(o, d, 1e-5, -1)) shown.push(`stake at ${(o[0] as number).toFixed(2)} m, ${(o[1] as number).toFixed(2)} m up, from ${a * 22.5}° at ${tiltDeg}°`);
          }
        }
      }
    }
    expect(looks).toBeGreaterThan(1000);
    expect(shown.slice(0, 12)).toEqual([]);
  });

  it('each stake ends under the band’s top, at its own height', () => {
    const tops: number[] = [];
    for (const s of stakes) {
      const x = (s.lo[0] + s.hi[0]) / 2;
      const over = bandAt(x, 0.06).top;
      expect(s.hi[1]).toBeLessThan(over - 0.02);
      tops.push(over - s.hi[1]);
    }
    expect(new Set(tops.map((t) => t.toFixed(3))).size).toBeGreaterThan(stakes.length / 2);
  });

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
  it('make no plus or x with one another on the screen, from eight directions at the people’s tilts', async () => {
    const { getMap } = await import('../../../src/sim/index.ts');
    const { settlementLayout } = await import('../../../src/art/placement.ts');
    const { fenceMeetsStall, laidFencePieces } = await import('../../../src/art/rounds.ts');
    const { heightAt } = await import('../../../src/art/ground.ts');
    const { onScreen, PEOPLE_TILTS, PEOPLE_YAWS } = await import('../../../src/art/rounds.ts');
    const { HEIGHT_SCALE } = await import('../../../src/render/heights.ts');
    const map = getMap();
    const W = 20;
    type Seg = { a: V3; b: V3; who: string };
    let fenced = 0;
    let steep = 0;
    let throughStall = 0;
    let pieces = 0;
    let pairs = 0;
    const problems: string[] = [];
    for (const s of map.settlements) {
      const segs: Seg[] = [];
      for (const [fi, f] of settlementLayout(map, s).fences.entries()) {
        fenced++;
        for (let i = 0; i + 1 < f.points.length; i++) {
          const a = f.points[i] as { x: number; y: number };
          const b = f.points[i + 1] as { x: number; y: number };
          const len = Math.hypot(b.x - a.x, b.y - a.y) * W;
          // rounds.ts `laidFencePieces` lays only the stretches within 30 degrees of east and west, and no piece through a stall.
          if (Math.abs(Math.atan2(b.y - a.y, Math.abs(b.x - a.x))) > Math.PI / 6) {
            steep++;
            continue;
          }
          const n = Math.max(1, Math.round(len / 4));
          for (let k = 0; k < n; k++) {
            const pa = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n };
            const pb = { x: a.x + ((b.x - a.x) * (k + 1)) / n, y: a.y + ((b.y - a.y) * (k + 1)) / n };
            if (fenceMeetsStall(pa, pb, settlementLayout(map, s).stalls)) throughStall++;
          }
        }
        // The pieces objects.ts lays (rounds.ts `laidFencePieces`), each piece's top line in the world (metres).
        const top = (q: { x: number; y: number }): V3 => [q.x * W, heightAt(map, q.x, q.y) * HEIGHT_SCALE * W + 0.9 * 0.9, q.y * W];
        // Every piece the other rules leave, also one that the rule of three joined pieces leaves out.
        for (const [k, piece] of laidFencePieces(map, f, settlementLayout(map, s).stalls, 4 / W, 1).entries()) segs.push({ a: top(piece.a), b: top(piece.b), who: `${s} fence ${fi} piece ${k}` });
      }
      pieces += segs.length;
      for (const yaw of PEOPLE_YAWS) {
        for (const tilt of PEOPLE_TILTS) {
          const on = segs.map((g) => ({ g, p: onScreen(g.a[0], g.a[1], g.a[2], tilt, yaw), q: onScreen(g.b[0], g.b[1], g.b[2], tilt, yaw) }));
          for (let i = 0; i < on.length; i++) {
            for (let j = i + 1; j < on.length; j++) {
              const A = on[i] as (typeof on)[number];
              const B = on[j] as (typeof on)[number];
              pairs++;
              const r = [A.q.u - A.p.u, A.q.v - A.p.v];
              const t = [B.q.u - B.p.u, B.q.v - B.p.v];
              const den = (r[0] as number) * (t[1] as number) - (r[1] as number) * (t[0] as number);
              if (Math.abs(den) < 1e-9) continue;
              const w = [B.p.u - A.p.u, B.p.v - A.p.v];
              const ua = ((w[0] as number) * (t[1] as number) - (w[1] as number) * (t[0] as number)) / den;
              const ub = ((w[0] as number) * (r[1] as number) - (w[1] as number) * (r[0] as number)) / den;
              // A plus or an x: each runs on beyond the other on both sides, at a wide angle.
              const angle = Math.asin(Math.min(1, Math.abs(den) / (Math.hypot(r[0] as number, r[1] as number) * Math.hypot(t[0] as number, t[1] as number))));
              if (ua > 0.15 && ua < 0.85 && ub > 0.15 && ub < 0.85 && angle > Math.PI / 4) problems.push(`${A.g.who} and ${B.g.who}, facing ${Math.round((yaw * 180) / Math.PI)}° at ${Math.round((tilt * 180) / Math.PI)}°`);
            }
          }
        }
      }
    }
    expect(fenced).toBeGreaterThan(0);
    // (The steep end stretches are left out, objects.ts says why; and the piece through a stall.)
    expect(steep).toBeGreaterThan(0);
    expect(throughStall).toBeGreaterThan(0);
    // Said plainly (the second look of step 26e): on today's map the other rules leave ONE piece, at one settlement, so there is no
    // pair of pieces to compare and the measure above runs on nothing. These two lines hold that fact: when a fence is laid again
    // they fail, and whoever lays it replaces them by a floor on `pairs`, so that the check for a plus is seen to look at pieces.
    expect(pieces).toBe(1);
    expect(pairs).toBe(0);
    expect(problems).toEqual([]);
  });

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

  it('no piece runs through a market stall: no corner post stands across the band (settlement 187)', async () => {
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
