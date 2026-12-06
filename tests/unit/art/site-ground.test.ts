/**
 * The building ground as painted (art/ground.ts, art/site.ts): its edge wanders and is never
 * ruler-straight, it joins the grass over a worn margin, and its work tracks part from one another as
 * forks: none crosses another, none meets another at a right angle.
 */
import { describe, expect, it } from 'vitest';
import { groundModel, MAT, newSample, sampleGround, siteEdge } from '../../../src/art/ground.ts';
import { buildingGround, siteTracks, trackDistance } from '../../../src/art/site.ts';
import { getMap } from '../../../src/sim/index.ts';

const map = getMap();
const g = buildingGround(map);

/** Where the painted edge lies along a line from inside the ground outwards (y for a fixed x). */
function edgeY(x: number, from: number, to: number): number {
  let lo = from;
  let hi = to;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (g && siteEdge(g, x, mid) < 0) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Whether segments ab and cd cross. */
function cross(a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }, d: { x: number; y: number }): boolean {
  const o = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }): number => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}

describe('the building ground as painted', () => {
  it('has an edge that wanders in and out, inside the footprint and never ruler-straight', () => {
    if (!g) throw new Error('no building ground');
    const mid = (g.y0 + g.y1) / 2;
    const ys: number[] = [];
    for (let x = g.x0 + 0.3; x < g.x1 - 0.3; x += 0.05) ys.push(edgeY(x, mid, g.y1 + 0.3));
    const spread = Math.max(...ys) - Math.min(...ys);
    expect(spread).toBeGreaterThan(0.05);
    // It never reaches past the footprint's own margin round the levelled ground.
    expect(Math.max(...ys)).toBeLessThan(g.y1 + 0.12);
    // And it turns gently: no step between neighbouring samples is a corner.
    for (let i = 1; i < ys.length; i++) expect(Math.abs((ys[i] as number) - (ys[i - 1] as number))).toBeLessThan(0.05);
  });

  it('is the same every time it is sampled, and wears the grass round it', () => {
    if (!g) throw new Error('no building ground');
    const model = groundModel(map);
    const a = newSample();
    const b = newSample();
    let worn = 0;
    let site = 0;
    for (let x = g.x0; x < g.x1; x += 0.37) {
      for (let y = g.y0 - 0.2; y < g.y1 + 0.2; y += 0.041) {
        sampleGround(model, x, y, 128, a);
        sampleGround(model, x, y, 128, b);
        expect(b).toEqual(a);
        if (a.mat === MAT.site) site++;
        else if (a.wear > 0.2 && siteEdge(g, x, y) > 0) worn++;
      }
    }
    expect(site).toBeGreaterThan(100);
    expect(worn).toBeGreaterThan(5);
  });

  it('lays its work tracks as forks: the branches part from the long track at a slant and never cross a track', () => {
    if (!g) throw new Error('no building ground');
    const t = siteTracks(g);
    expect(t.branches.length).toBeGreaterThan(0);
    const wave = (w: typeof t.south, x: number): { x: number; y: number } => {
      // The long track's middle line, found where the distance to it is least.
      let best = { x, y: w.y };
      let d = Infinity;
      for (let y = w.y - 0.1; y <= w.y + 0.1; y += 0.0005) {
        const r = trackDistance({ ...t, branches: [], north: { ...t.north, x0: 1e9, x1: -1e9 } }, x, y);
        if (r.d < d) {
          d = r.d;
          best = { x, y };
        }
      }
      return best;
    };
    const lines = [
      ...t.branches.map((b) => b.pts),
      Array.from({ length: 80 }, (_, i) => wave(t.north, t.north.x0 + ((t.north.x1 - t.north.x0) * i) / 79)),
    ];
    for (const [i, b] of t.branches.entries()) {
      const p0 = b.pts[0] as { x: number; y: number };
      const p1 = b.pts[1] as { x: number; y: number };
      // It starts on the long track and heads off at a slant to it (a fork, not a T).
      const on = wave(t.south, p0.x);
      expect(Math.abs(on.y - p0.y)).toBeLessThan(0.002);
      const ahead = wave(t.south, p0.x - 0.02);
      const turn = Math.atan2(p1.y - p0.y, p1.x - p0.x) - Math.atan2(ahead.y - on.y, ahead.x - on.x);
      const angle = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
      expect(angle).toBeGreaterThan((12 * Math.PI) / 180);
      expect(angle).toBeLessThan((45 * Math.PI) / 180);
      // It never crosses another branch or the north track.
      for (const [k, other] of lines.entries()) {
        if (k === i) continue;
        for (let m = 0; m + 1 < b.pts.length; m++) {
          for (let n = 0; n + 1 < other.length; n++) {
            expect(cross(b.pts[m] as { x: number; y: number }, b.pts[m + 1] as { x: number; y: number }, other[n] as { x: number; y: number }, other[n + 1] as { x: number; y: number })).toBe(false);
          }
        }
      }
      // After it has parted, it never comes back to the long track.
      for (const p of b.pts.slice(3)) expect(Math.abs(wave(t.south, p.x).y - p.y)).toBeGreaterThan(0.03);
    }
  });
});
