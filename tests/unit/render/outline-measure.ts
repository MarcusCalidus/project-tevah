/**
 * A measure shared by the tests of the ground's outlines (fields.test.ts, plots.test.ts): whether a
 * line on the ground runs along a hex border.
 */

import { hexAtWorld, worldCentre } from '../../../src/art/hex.ts';
import type { Rect } from '../../../src/render/coords.ts';

/**
 * Where `fn` crosses `level` (marching squares, 1/40 apart): the longest run along a hex border,
 * and how far the line lies from an outline (`dist`, a signed distance), where `seen`.
 */
export function measure(rect: Rect, fn: (x: number, z: number) => number, level: number, dist: (x: number, z: number) => number, seen: (x: number, z: number) => boolean = () => true): { longestRun: number; meanDistance: number; maxDistance: number; runEnd: [number, number] } {
  const step = 1 / 40;
  const x0 = rect.x0 - 0.5;
  const z0 = rect.z0 - 0.5;
  const nx = Math.ceil((rect.x1 - rect.x0 + 1) / step) + 1;
  const nz = Math.ceil((rect.z1 - rect.z0 + 1) / step) + 1;
  const v = new Float64Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) v[j * nx + i] = fn(x0 + i * step, z0 + j * step) - level;
  const segs: [number, number, number, number][] = [];
  const at = (a: number, b: number): number => a / (a - b);
  for (let j = 0; j + 1 < nz; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      const a = v[j * nx + i] as number;
      const b = v[j * nx + i + 1] as number;
      const c = v[(j + 1) * nx + i + 1] as number;
      const d = v[(j + 1) * nx + i] as number;
      const X = x0 + i * step;
      const Z = z0 + j * step;
      const p: [number, number][] = [];
      if (a > 0 !== b > 0) p.push([X + at(a, b) * step, Z]);
      if (b > 0 !== c > 0) p.push([X + step, Z + at(b, c) * step]);
      if (c > 0 !== d > 0) p.push([X + (1 - at(c, d)) * step, Z + step]);
      if (d > 0 !== a > 0) p.push([X, Z + (1 - at(d, a)) * step]);
      for (let k = 0; k + 1 < p.length; k += 2) {
        const [ax, az] = p[k] as [number, number];
        const [bx, bz] = p[k + 1] as [number, number];
        if (Math.hypot(bx - ax, bz - az) > 1e-9) segs.push([ax, az, bx, bz]);
      }
    }
  }
  // Chain the pieces into lines, in order.
  const key = (x: number, z: number): string => `${Math.round(x * 1e5)},${Math.round(z * 1e5)}`;
  const ends = new Map<string, number[]>();
  segs.forEach((s, i) => {
    for (const k of [key(s[0], s[1]), key(s[2], s[3])]) ends.set(k, [...(ends.get(k) ?? []), i]);
  });
  const used = new Uint8Array(segs.length);
  const normals = [[1, 0], [0.5, Math.sqrt(3) / 2], [-0.5, Math.sqrt(3) / 2]] as const;
  let longestRun = 0;
  let runEnd: [number, number] = [0, 0];
  let sum = 0;
  let n = 0;
  let maxDistance = 0;
  for (let s0 = 0; s0 < segs.length; s0++) {
    if (used[s0]) continue;
    used[s0] = 1;
    const first = segs[s0] as [number, number, number, number];
    const line: [number, number][] = [[first[0], first[1]], [first[2], first[3]]];
    for (const dir of [1, -1]) {
      for (;;) {
        const end = (dir === 1 ? line[line.length - 1] : line[0]) as [number, number];
        const next = (ends.get(key(end[0], end[1])) ?? []).find((k) => !used[k]);
        if (next === undefined) break;
        used[next] = 1;
        const t = segs[next] as [number, number, number, number];
        const q: [number, number] = key(t[0], t[1]) === key(end[0], end[1]) ? [t[2], t[3]] : [t[0], t[1]];
        if (dir === 1) line.push(q);
        else line.unshift(q);
      }
    }
    let run = 0;
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i] as [number, number];
      const [bx, bz] = line[i + 1] as [number, number];
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      if (!seen(mx, mz) || mx < rect.x0 || mx > rect.x1 || mz < rect.z0 || mz > rect.z1) {
        run = 0;
        continue;
      }
      const len = Math.hypot(bx - ax, bz - az);
      // The nearest border of the hex the point is in, and whether the line runs along it.
      const { col, row } = hexAtWorld(mx, mz);
      const c = worldCentre(col, row);
      let near = Infinity;
      let along = 1;
      for (const [nx2, nz2] of normals) {
        const d = 0.5 - Math.abs((mx - c.x) * nx2 + (mz - c.y) * nz2);
        if (d < near) {
          near = d;
          along = Math.abs(((bx - ax) * nx2 + (bz - az) * nz2) / len);
        }
      }
      run = near < 0.06 && along < Math.sin((10 * Math.PI) / 180) ? run + len : 0;
      if (run > longestRun) runEnd = [mx, mz];
      longestRun = Math.max(longestRun, run);
      const d = Math.abs(dist(mx, mz));
      sum += d;
      n++;
      maxDistance = Math.max(maxDistance, d);
    }
  }
  return { longestRun, meanDistance: n > 0 ? sum / n : 0, maxDistance, runEnd };
}
