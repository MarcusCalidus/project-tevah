import { describe, expect, it } from 'vitest';
import { features, neighbourList, pathNetwork, toldPaths } from '../../../src/art/features.ts';
import type { Curve, PathNetwork } from '../../../src/art/features.ts';
import { buildingGround } from '../../../src/art/site.ts';
import { shownHex } from '../../../src/render/explored.ts';
import { fixtureState, getMap, playerView } from '../../../src/sim/index.ts';

const map = getMap();

describe('the worn paths', () => {
  it('form one network where no point joins more than three ways (four ways in one point make a cross)', () => {
    const net = pathNetwork(map);
    expect(net.edges.length).toBeGreaterThan(5);
    const degree = new Map<number, number>();
    for (const [a, b] of net.edges) {
      degree.set(a, (degree.get(a) ?? 0) + 1);
      degree.set(b, (degree.get(b) ?? 0) + 1);
    }
    expect(Math.max(...degree.values())).toBeLessThanOrEqual(3);
  });

  it('never cross each other: two paths meet only where they join', () => {
    const curves = features(map).paths;
    const net = pathNetwork(map);
    const nearJoin = (x: number, y: number): boolean => net.points.some((p) => Math.hypot(p.x - x, p.y - y) < 0.03);
    const segs = curves.map((c) => Array.from({ length: c.xs.length - 1 }, (_, i) => [c.xs[i] as number, c.ys[i] as number, c.xs[i + 1] as number, c.ys[i + 1] as number] as const));
    for (let a = 0; a < segs.length; a++) {
      for (let b = a + 1; b < segs.length; b++) {
        for (const [x1, y1, x2, y2] of segs[a] ?? []) {
          for (const [x3, y3, x4, y4] of segs[b] ?? []) {
            const den = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
            if (Math.abs(den) < 1e-12) continue;
            const t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / den;
            const u = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / den;
            if (t < 0 || t > 1 || u < 0 || u > 1) continue;
            expect(nearJoin(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)).toBe(true);
          }
        }
      }
    }
  });

  it('part at a slant where they fork: no way leaves another square to it, and forks lie a path’s width apart', () => {
    const net = pathNetwork(map);
    const curves = features(map).paths;
    const degree = new Map<number, number>();
    for (const [a, b] of net.edges) {
      degree.set(a, (degree.get(a) ?? 0) + 1);
      degree.set(b, (degree.get(b) ?? 0) + 1);
    }
    const forks = [...degree].filter(([, d]) => d === 3).map(([v]) => v);
    expect(forks.length).toBeGreaterThan(0);
    for (const v of forks) {
      const p = net.points[v] as { x: number; y: number };
      for (const u of forks) if (u !== v) expect(Math.hypot((net.points[u]?.x ?? 0) - p.x, (net.points[u]?.y ?? 0) - p.y)).toBeGreaterThan(0.1);
      const dirs: number[] = [];
      for (const c of curves) {
        const n = c.xs.length;
        for (const [i, j] of [[0, 3], [n - 1, n - 4]] as const) {
          if (Math.hypot((c.xs[i] as number) - p.x, (c.ys[i] as number) - p.y) < 1e-6) dirs.push(Math.atan2((c.ys[j] as number) - (c.ys[i] as number), (c.xs[j] as number) - (c.xs[i] as number)));
        }
      }
      expect(dirs.length).toBe(3);
      for (let a = 0; a < dirs.length; a++) {
        for (let b = a + 1; b < dirs.length; b++) {
          const d = Math.abs(Math.atan2(Math.sin((dirs[a] as number) - (dirs[b] as number)), Math.cos((dirs[a] as number) - (dirs[b] as number))));
          expect(Math.abs(d - Math.PI / 2)).toBeGreaterThan((20 * Math.PI) / 180);
        }
      }
    }
  });

  it('never run under the ark: they keep off the ark’s row, the longest and widest hull included', () => {
    const g = buildingGround(map);
    expect(g).not.toBeNull();
    if (!g) return;
    const half = (60 * 0.445) / 20 / 2;
    for (const c of features(map).paths) {
      c.xs.forEach((x, i) => {
        const y = c.ys[i] as number;
        expect(x > g.arkEast - (350 * 0.445) / 20 && x < g.arkEast && Math.abs(y - g.rowY) < half).toBe(false);
      });
    }
  });
});

/**
 * Everything the tests above hold of the paths with every hex told, for any network: no point joins
 * more than three ways; two paths meet only where they join; at a fork no two ways leave within 20°
 * of a right angle, and forks lie more than 0.1 apart; no path runs under the ark; and no path folds
 * back on itself (no turn sharper than 60° between two samples). Returns what breaks.
 */
function pathFaults(net: PathNetwork, curves: readonly Curve[]): string[] {
  const out: string[] = [];
  const degree = new Map<number, number>();
  for (const [a, b] of net.edges) {
    degree.set(a, (degree.get(a) ?? 0) + 1);
    degree.set(b, (degree.get(b) ?? 0) + 1);
  }
  if (Math.max(0, ...degree.values()) > 3) out.push('a point joins more than three ways');
  const forks = [...degree].filter(([, d]) => d === 3).map(([v]) => net.points[v] as { x: number; y: number });
  for (const p of forks) {
    for (const q of forks) if (q !== p && Math.hypot(q.x - p.x, q.y - p.y) <= 0.1) out.push(`forks closer than 0.1 at ${p.x.toFixed(2)},${p.y.toFixed(2)}`);
    const dirs: number[] = [];
    for (const c of curves) {
      const n = c.xs.length;
      for (const [i, j] of [[0, 3], [n - 1, n - 4]] as const) {
        if (Math.hypot((c.xs[i] as number) - p.x, (c.ys[i] as number) - p.y) < 1e-6) dirs.push(Math.atan2((c.ys[j] as number) - (c.ys[i] as number), (c.xs[j] as number) - (c.xs[i] as number)));
      }
    }
    if (dirs.length !== 3) out.push(`a fork at ${p.x.toFixed(2)},${p.y.toFixed(2)} has ${dirs.length} curve ends`);
    for (let a = 0; a < dirs.length; a++) {
      for (let b = a + 1; b < dirs.length; b++) {
        const d = Math.abs(Math.atan2(Math.sin((dirs[a] as number) - (dirs[b] as number)), Math.cos((dirs[a] as number) - (dirs[b] as number))));
        if (Math.abs(d - Math.PI / 2) <= (20 * Math.PI) / 180) out.push(`a fork at ${p.x.toFixed(2)},${p.y.toFixed(2)} parts at ${((d * 180) / Math.PI).toFixed(1)}°`);
      }
    }
  }
  // Crossings, through a grid of the segments (each pair of curves checked where they share a cell).
  const CELL = 0.25;
  const grid = new Map<string, [number, number][]>();
  curves.forEach((c, ci) => {
    for (let i = 0; i + 1 < c.xs.length; i++) {
      const x0 = Math.floor(Math.min(c.xs[i] as number, c.xs[i + 1] as number) / CELL);
      const x1 = Math.floor(Math.max(c.xs[i] as number, c.xs[i + 1] as number) / CELL);
      const y0 = Math.floor(Math.min(c.ys[i] as number, c.ys[i + 1] as number) / CELL);
      const y1 = Math.floor(Math.max(c.ys[i] as number, c.ys[i + 1] as number) / CELL);
      for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) (grid.get(`${gx},${gy}`) ?? grid.set(`${gx},${gy}`, []).get(`${gx},${gy}`) as [number, number][]).push([ci, i]);
    }
  });
  const nearJoin = (x: number, y: number): boolean => net.points.some((p) => Math.hypot(p.x - x, p.y - y) < 0.03);
  const seen = new Set<string>();
  for (const cell of grid.values()) {
    for (let m = 0; m < cell.length; m++) {
      for (let k = m + 1; k < cell.length; k++) {
        const [ca, ia] = cell[m] as [number, number];
        const [cb, ib] = cell[k] as [number, number];
        if (ca === cb) continue;
        const key = ca < cb ? `${ca}:${ia}:${cb}:${ib}` : `${cb}:${ib}:${ca}:${ia}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const A = curves[ca] as Curve;
        const B = curves[cb] as Curve;
        const [x1, y1, x2, y2] = [A.xs[ia] as number, A.ys[ia] as number, A.xs[ia + 1] as number, A.ys[ia + 1] as number];
        const [x3, y3, x4, y4] = [B.xs[ib] as number, B.ys[ib] as number, B.xs[ib + 1] as number, B.ys[ib + 1] as number];
        const den = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
        if (Math.abs(den) < 1e-12) continue;
        const t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / den;
        const u = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const x = x1 + (x2 - x1) * t;
        const y = y1 + (y2 - y1) * t;
        if (!nearJoin(x, y)) out.push(`two paths cross at ${x.toFixed(2)},${y.toFixed(2)}`);
      }
    }
  }
  // No path folds back on itself (the sharpest turn between two samples of a curve).
  for (const c of curves) {
    for (let i = 1; i + 1 < c.xs.length; i++) {
      const ax = (c.xs[i] as number) - (c.xs[i - 1] as number);
      const ay = (c.ys[i] as number) - (c.ys[i - 1] as number);
      const bx = (c.xs[i + 1] as number) - (c.xs[i] as number);
      const by = (c.ys[i + 1] as number) - (c.ys[i] as number);
      if (Math.hypot(ax, ay) < 1e-9 || Math.hypot(bx, by) < 1e-9) continue;
      if (Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) > Math.PI / 3) out.push(`a path folds back at ${(c.xs[i] as number).toFixed(2)},${(c.ys[i] as number).toFixed(2)}`);
    }
  }
  const g = buildingGround(map);
  if (g) {
    const half = (60 * 0.445) / 20 / 2;
    for (const c of curves) c.xs.forEach((x, i) => {
      if (x > g.arkEast - (350 * 0.445) / 20 && x < g.arkEast && Math.abs((c.ys[i] as number) - g.rowY) < half) out.push(`a path runs under the ark at ${x.toFixed(2)}`);
    });
  }
  return out;
}

const shownOf = (fixture: 'start' | 'midgame' | 'late'): boolean[] => {
  const view = playerView(fixtureState(fixture));
  return map.hexes.map((h) => shownHex(map, view, h.index));
};

/**
 * Seeded orders in which the late fixture's land beyond the start's is told, a hex at a time, each
 * beside land already told (as exploring tells it). The paths are laid over told land only (step 26i),
 * so every set of told hexes has a network of its own, and each must keep the rules.
 */
function revealOrders(orders: number): boolean[][] {
  const start = shownOf('start');
  const late = shownOf('late');
  const extra = map.hexes.map((h) => h.index).filter((i) => late[i] && !start[i]);
  let seed = 12345;
  const next = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const sets: boolean[][] = [];
  for (let o = 0; o < orders; o++) {
    const told = start.slice();
    const left = new Set(extra);
    while (left.size > 0) {
      const beside = [...left].filter((i) => neighbourList(map, i).some((n) => told[n]));
      const pick = beside.length > 0 ? (beside[Math.floor(next() * beside.length)] as number) : ([...left][0] as number);
      left.delete(pick);
      told[pick] = true;
      sets.push(told.slice());
    }
  }
  return sets;
}

describe('the worn paths over told land only (step 26i)', () => {
  it('keep every rule above on the start, midgame and late fixtures', () => {
    for (const f of ['start', 'midgame', 'late'] as const) {
      const told = shownOf(f);
      const { net, curves } = toldPaths(map, (i) => told[i] === true);
      expect(pathFaults(net, curves), f).toEqual([]);
    }
  });

  it('keep every rule above for every set of told hexes on the way from the start to the late fixture, in 10 seeded orders', () => {
    const sets = revealOrders(10);
    expect(sets.length).toBeGreaterThan(2000);
    const faults = new Map<string, number>();
    for (const told of sets) {
      const { net, curves } = toldPaths(map, (i) => told[i] === true);
      for (const f of pathFaults(net, curves)) faults.set(f, (faults.get(f) ?? 0) + 1);
    }
    expect(Object.fromEntries(faults)).toEqual({});
  });
});
