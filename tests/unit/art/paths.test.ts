import { describe, expect, it } from 'vitest';
import { features, pathNetwork } from '../../../src/art/features.ts';
import { buildingGround } from '../../../src/art/site.ts';
import { getMap } from '../../../src/sim/index.ts';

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
