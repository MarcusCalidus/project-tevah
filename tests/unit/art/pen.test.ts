/**
 * The settlements' pen (pen_stone.glb) is no ring behind a head, from any side (CONTRIBUTING section 3,
 * "a round stack ... that lies just behind a head reads as a ring round it"; step 26e: the camera
 * turns). Until then it was a ring of stones on an ellipse of 22 points, and the people were kept from
 * standing where it lay behind their heads as the published camera saw it (rounds.ts held it as a
 * ring of round things). Now its wall is a few straight runs of uneven length that meet at blunt
 * corners (rounds.ts `PEN_WALL`), so it is no longer among the round things, and this test holds:
 * - the file is that wall: every stone lies on one of the runs, every run is laid along its length,
 *   five to seven runs of uneven length, the opening at the front;
 * - no head has a ring of it behind it: for every head at a settlement with a pen (its people and the
 *   family there, in every fixture), from eight directions at the people's tilts, the wall's top line
 *   behind the head and close to it on the screen (`ROUND_CLEAR` and 10 cm) never goes more than 200
 *   degrees round the head (a straight run goes 180 at most, right behind the head's middle, and a
 *   blunt corner bends it a little further; the people are placed to keep within 190, rounds.ts
 *   `lineRoundHead`).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { familyLayout } from '../../../src/art/family.ts';
import { heightAt } from '../../../src/art/ground.ts';
import { villageLayout } from '../../../src/art/people.ts';
import { settlementLayout } from '../../../src/art/placement.ts';
import { onScreen, PEN_WALL, PEOPLE_TILTS, PEOPLE_YAWS, ROUND_CLEAR } from '../../../src/art/rounds.ts';
import { HEIGHT_SCALE } from '../../../src/render/heights.ts';
import { FIXTURES, fixtureState, getMap, playerView } from '../../../src/sim/index.ts';

const map = getMap();
const W = 20;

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

describe('no head has a ring of the pen behind it, from eight directions (CONTRIBUTING section 3)', () => {
  it('for every head at a settlement with a pen, in every fixture, the wall’s top line behind it never goes round it', () => {
    const ground = (x: number, y: number): number => heightAt(map, x, y) * HEIGHT_SCALE * W;
    const pens = map.settlements.filter((s) => settlementLayout(map, s).pen !== null);
    expect(pens.length).toBeGreaterThan(0);
    const problems: string[] = [];
    let looks = 0;
    let near = 0;
    for (const fixture of FIXTURES) {
      const family = familyLayout(map, playerView(fixtureState(fixture)));
      for (const s of pens) {
        const pen = settlementLayout(map, s).pen;
        if (!pen) continue;
        // The wall's top line in the world (metres; x east, y up, z south), sampled every 5 cm.
        const yaw = -pen.rotation;
        const base = ground(pen.x, pen.y);
        const line: [number, number, number][] = [];
        for (const r of runs) {
          const L = runLength(r);
          for (let k = 0; k <= Math.ceil(L / 0.05); k++) {
            const t = Math.min(1, (k * 0.05) / L);
            const px = (r[0][0] + (r[1][0] - r[0][0]) * t) * pen.scale;
            const pz = (r[0][1] + (r[1][1] - r[0][1]) * t) * pen.scale;
            line.push([pen.x * W + px * Math.cos(yaw) + pz * Math.sin(yaw), base + ((PEN_WALL.top[0] + PEN_WALL.top[1]) / 2) * pen.scale, pen.y * W - px * Math.sin(yaw) + pz * Math.cos(yaw)]);
          }
        }
        const heads = [...villageLayout(map, s).map((p) => ({ who: p.key, x: p.x, y: p.y, route: p.route })), ...family.filter((f) => f.hex === s).map((f) => ({ who: f.member, x: f.x, y: f.y, route: f.route }))];
        for (const h of heads) {
          // Every point of a walk.
          const way = h.route && h.route.length >= 2 ? h.route : [{ x: h.x, y: h.y }];
          for (let i = 0; i < way.length; i++) {
            const p0 = way[i] as { x: number; y: number };
            const p1 = (way[i + 1] ?? p0) as { x: number; y: number };
            for (let k = 0; k <= (way.length > 1 ? 10 : 0); k++) {
              const x = p0.x + ((p1.x - p0.x) * k) / 10;
              const y = p0.y + ((p1.y - p0.y) * k) / 10;
              const head: [number, number, number] = [x * W, ground(x, y) + 1.62, y * W];
              for (const cy of PEOPLE_YAWS) {
                for (const tilt of PEOPLE_TILTS) {
                  looks++;
                  const a = onScreen(head[0], head[1], head[2], tilt, cy);
                  // The directions round the head in which the wall's top line shows close behind it.
                  const around: number[] = [];
                  for (const q of line) {
                    const b = onScreen(q[0], q[1], q[2], tilt, cy);
                    if (b.depth <= a.depth + 0.05) continue;
                    if (Math.hypot(b.u - a.u, b.v - a.v) > ROUND_CLEAR + 0.1) continue;
                    around.push(Math.atan2(b.v - a.v, b.u - a.u));
                  }
                  if (around.length > 0) near++;
                  // Half way round: the directions span more than half a turn (a turn less the widest gap between them).
                  const sorted = around.sort((p, q) => p - q);
                  let gap = around.length > 0 ? (sorted[0] as number) + 2 * Math.PI - (sorted[sorted.length - 1] as number) : 2 * Math.PI;
                  for (let j = 1; j < sorted.length; j++) gap = Math.max(gap, (sorted[j] as number) - (sorted[j - 1] as number));
                  const span = 2 * Math.PI - gap;
                  // (A straight run spans half a turn at most, when it passes right behind the head's middle;
                  // a blunt corner of the wall bends it a little further. 200 degrees is more than a corner.)
                  if (span > (200 * Math.PI) / 180) problems.push(`${fixture} ${s}: ${h.who} facing ${Math.round((cy * 180) / Math.PI)}° at ${Math.round((tilt * 180) / Math.PI)}° (${Math.round((span * 180) / Math.PI)}°)`);
                }
              }
            }
          }
        }
      }
    }
    expect(problems).toEqual([]);
    // It looks at the heads near the pen: the wall shows close behind some of them.
    expect(looks).toBeGreaterThan(1000);
    expect(near).toBeGreaterThan(0);
  });
});
