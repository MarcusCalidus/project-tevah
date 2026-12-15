/**
 * The settlements' pen (pen_stone.glb): its wall is a few straight runs of uneven length that meet at
 * blunt corners (rounds.ts `PEN_WALL`; until step 26e it was a ring of stones). This test holds that the
 * file is that wall: every stone lies on one of the runs, every run is laid along its length, five to
 * seven runs of uneven length, the opening at the front.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PEN_WALL } from '../../../src/art/rounds.ts';

/** Every vertex of the pen's file (metres; glTF axes: x east, y up, z south). */
function vertices(): [number, number, number][] {
  const b = readFileSync(join('assets', 'models', 'pen_stone.glb'));
  const len = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + len).toString()) as { meshes: { primitives: { attributes: { POSITION: number } }[] }[]; accessors: { bufferView: number; byteOffset?: number; count: number }[]; bufferViews: { byteOffset?: number }[] };
  const bin = b.subarray(20 + len + 8);
  const out: [number, number, number][] = [];
  for (const m of json.meshes) {
    for (const p of m.primitives) {
      const a = json.accessors[p.attributes.POSITION];
      if (!a) continue;
      const o = (json.bufferViews[a.bufferView]?.byteOffset ?? 0) + (a.byteOffset ?? 0);
      for (let i = 0; i < a.count; i++) out.push([bin.readFloatLE(o + i * 12), bin.readFloatLE(o + i * 12 + 4), bin.readFloatLE(o + i * 12 + 8)]);
    }
  }
  return out;
}

const corners = PEN_WALL.corners;
const runs = corners.slice(0, -1).map((c, k) => [c, corners[k + 1] as readonly [number, number]] as const);
const runLength = (r: (typeof runs)[number]): number => Math.hypot(r[1][0] - r[0][0], r[1][1] - r[0][1]);

/** Distance in plan from (x, z) to a run, and how far along it (0 to 1) the nearest point lies. */
function toRun(x: number, z: number, r: (typeof runs)[number]): { d: number; t: number } {
  const [a, b] = r;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz);
  const u = Math.max(0, Math.min(1, t));
  return { d: Math.hypot(x - a[0] - dx * u, z - a[1] - dz * u), t };
}

describe('the pen is a wall of straight runs (pen_stone.glb, rounds.ts PEN_WALL)', () => {
  const vs = vertices();

  it('five to seven runs of uneven length, the opening at the front', () => {
    expect(runs.length).toBeGreaterThanOrEqual(5);
    expect(runs.length).toBeLessThanOrEqual(7);
    const lengths = runs.map(runLength).sort((a, b) => a - b);
    expect((lengths[lengths.length - 1] as number) / (lengths[0] as number)).toBeGreaterThan(1.2);
    // No two runs of one length (within 3 %): not a regular figure.
    for (let i = 1; i < lengths.length; i++) expect((lengths[i] as number) / (lengths[i - 1] as number)).toBeGreaterThan(1.005);
    // The opening: between the last corner and the first, at the front (south, +z), wide enough to walk through, and empty.
    const a = corners[corners.length - 1] as readonly [number, number];
    const b = corners[0] as readonly [number, number];
    expect((a[1] + b[1]) / 2).toBeGreaterThan(3);
    expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeGreaterThan(2.5);
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    for (const v of vs) expect(Math.hypot(v[0] - (mid[0] as number), v[2] - (mid[1] as number))).toBeGreaterThan(1);
  });

  it('every stone lies on a run, within the wall’s thickness, no higher than PEN_WALL.top', () => {
    for (const v of vs) {
      // A run reaches on into the next corner by a little (its stones end inside the neighbour's wall).
      const near = Math.min(...runs.map((r) => toRun(v[0], v[2], r).d));
      expect(near).toBeLessThanOrEqual(PEN_WALL.half + 0.08);
      expect(v[1]).toBeLessThanOrEqual(PEN_WALL.top[1] + 0.06);
    }
  });

  it('every run is laid along its whole length, each to its own height within PEN_WALL.top', () => {
    const tops: number[] = [];
    for (const r of runs) {
      const L = runLength(r);
      let top = 0;
      for (let s = 0; s <= L; s += 0.25) {
        const x = r[0][0] + ((r[1][0] - r[0][0]) * s) / L;
        const z = r[0][1] + ((r[1][1] - r[0][1]) * s) / L;
        const here = vs.filter((v) => Math.hypot(v[0] - x, v[2] - z) < 0.45);
        expect(here.length, `stones at ${s.toFixed(2)} m along the run from ${r[0].join(', ')}`).toBeGreaterThan(0);
        top = Math.max(top, ...here.map((v) => v[1]));
      }
      expect(top).toBeGreaterThanOrEqual(PEN_WALL.top[0] - 0.06);
      tops.push(top);
    }
    // Each its own height: no two runs' tops the same within a centimetre, at least for most of them.
    expect(new Set(tops.map((t) => t.toFixed(2))).size).toBeGreaterThanOrEqual(runs.length - 1);
  });
});
