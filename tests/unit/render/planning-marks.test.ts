import { describe, expect, it } from 'vitest';
import { hexPixelCentre, worldCentre } from '../../../src/art/hex.ts';
import { cssColour, PALETTE } from '../../../src/art/palette.ts';
import { groundModel, MAT, newSample, samplePlanning } from '../../../src/art/ground.ts';
import { buildingGround } from '../../../src/art/site.ts';
import { MIST_CLEAR, MIST_FULL } from '../../../src/render/fields.ts';
import { PLANNING_FIELDS, PLANNING_MIST_SOFT, PLANNING_RIVER_EASE } from '../../../src/render/shaders.ts';
import { getMap } from '../../../src/sim/index.ts';

/**
 * The planning view's cheap cures of step 24 (point 4): a wood's or a hill's mark stands off its
 * hex's middle, each its own way, so the marks do not line up in the hex grid's rows; and the
 * building ground's ends are uneven, with no straight end and no corner of a hex.
 */

const map = getMap();

/** The painter, loaded by a path the type check of the tests does not follow (it draws on a canvas, a DOM type: as nogrid.test.ts). */
interface Painter {
  readonly MARK_OFF: readonly [number, number];
  readonly MARK_SIZE: readonly [number, number];
  readonly MARK_REACH: number;
  markPlaces(m: typeof map): Map<number, { dx: number; dy: number; size: number }>;
  paintPlanning(ctx: unknown, req: { map: typeof map; scale: number; x: number; y: number; width: number; height: number }): void;
  hexPixelRect(col: number, row: number, scale: number): { x: number; y: number; width: number; height: number };
}
const painterPath = '../../../src/art/painter.ts';
const painter = (await import(/* @vite-ignore */ painterPath)) as Painter;
const { MARK_OFF, MARK_REACH, MARK_SIZE, markPlaces, paintPlanning, hexPixelRect } = painter;

/** The flat shapes the planning picture fills, each with its colour and the middle of its points (pixels). */
function shapes(scale: number): { colour: string; x: number; y: number }[] {
  const out: { colour: string; x: number; y: number }[] = [];
  let pts: [number, number][] = [];
  let colour = '';
  const target: Record<string, unknown> = {
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: () => undefined,
    beginPath: () => {
      pts = [];
    },
    moveTo: (x: number, y: number) => pts.push([x, y]),
    lineTo: (x: number, y: number) => pts.push([x, y]),
    fill: () => {
      const x = pts.reduce((a, p) => a + p[0], 0) / pts.length;
      const y = pts.reduce((a, p) => a + p[1], 0) / pts.length;
      out.push({ colour, x, y });
    },
  };
  const ctx = new Proxy(target, {
    get: (t, k: string) => (k in t ? t[k] : () => undefined),
    set: (_t, k: string, v: unknown) => {
      if (k === 'fillStyle') colour = String(v);
      return true;
    },
  });
  const a = hexPixelRect(0, 0, scale);
  const b = hexPixelRect(map.cols - 1, map.rows - 1, scale);
  paintPlanning(ctx, { map, scale, x: 0, y: 0, width: Math.ceil(b.x + b.width - a.x + a.x), height: Math.ceil(b.y + b.height) });
  return out;
}

describe('the planning view’s marks and building ground', () => {
  it('sets each wood’s and hill’s mark off its hex’s middle by the map’s hash, in many directions', () => {
    const scale = 40;
    const all = shapes(scale);
    const marks = [
      ...all.filter((s) => s.colour === cssColour(PALETTE.needle.shade)).map((s) => ({ ...s, kind: 'forest' })),
      ...all.filter((s) => s.colour === cssColour(PALETTE.hill.light)).map((s) => ({ ...s, kind: 'hill' })),
    ];
    for (const kind of ['forest', 'hill'] as const) {
      const angles: number[] = [];
      const all = map.hexes.filter((h) => h.terrain === kind);
      // A wood or a hill whose painted land has no room for its mark goes without (markPlaces): a few.
      const hexes = all.filter((h) => markPlaces(map).has(h.index));
      expect(hexes.length).toBeGreaterThan(5);
      expect(hexes.length).toBeGreaterThanOrEqual(all.length * 0.85);
      for (const h of hexes) {
        const c = hexPixelCentre(h.col, h.row, scale);
        // The mark of this hex: the nearest of its kind.
        const m = marks.filter((s) => s.kind === kind).reduce((best, s) => (Math.hypot(s.x - c.x, s.y - c.y) < Math.hypot(best.x - c.x, best.y - c.y) ? s : best));
        const off = Math.hypot(m.x - c.x, m.y - c.y) / scale;
        // Near its own hex: set off by at most MARK_OFF, its own shape lopsided by a little more.
        expect(off, `${kind} ${h.index}`).toBeLessThan(MARK_OFF[1] + 0.12);
        angles.push(Math.atan2(m.y - c.y, m.x - c.x));
      }
      // Each kind in every quarter of the compass (a mark at its hex's middle leans one way only:
      // the hill's to the south, the wood's to the south too).
      const quarters = new Set(angles.map((a) => Math.floor(((a + Math.PI) / (Math.PI / 2)) % 4)));
      expect(quarters.size, kind).toBe(4);
    }
  });

  it('sets each mark up to 0.3 of a hex off, all of it on its own land as painted, clear of the others, and a little larger or smaller', () => {
    const places = markPlaces(map);
    const model = groundModel(map);
    const s = newSample();
    const all = [...places.entries()].map(([i, p]) => {
      const h = map.hexes[i] as { col: number; row: number; terrain: string };
      const c = worldCentre(h.col, h.row);
      return { i, kind: h.terrain, x: c.x + p.dx, y: c.y + p.dy, r: MARK_REACH * p.size, off: Math.hypot(p.dx, p.dy), size: p.size };
    });
    expect(all.length).toBeGreaterThan(10);
    for (const m of all) {
      expect(m.off).toBeLessThanOrEqual(MARK_OFF[1] + 1e-9);
      for (let j = 0; j < 24; j++) {
        const x = m.x + Math.cos((j / 24) * Math.PI * 2) * m.r * 0.98;
        const y = m.y + Math.sin((j / 24) * Math.PI * 2) * m.r * 0.98;
        // On its land as the planning picture paints it (a wood's or a hill's own mass, whose edge
        // follows no hex): never under the building ground, the river, a field or other land.
        samplePlanning(model, x, y, s);
        expect(s.mat, `mark of ${m.i} reaches off its painted land`).toBe(m.kind === 'forest' ? MAT.forest : MAT.hill);
      }
      for (const q of all) if (q !== m) expect(Math.hypot(q.x - m.x, q.y - m.y), `marks of ${m.i} and ${q.i}`).toBeGreaterThanOrEqual(q.r + m.r);
    }
    // Off by much and by little, and of several sizes.
    expect(Math.max(...all.map((m) => m.off))).toBeGreaterThan(0.2);
    expect(Math.max(...all.map((m) => m.size)) - Math.min(...all.map((m) => m.size))).toBeGreaterThan((MARK_SIZE[1] - MARK_SIZE[0]) * 0.5);
  });

  it('paints the building ground with uneven ends: its left and right edges wander, row by row', () => {
    const g = buildingGround(map);
    expect(g).not.toBeNull();
    if (!g) return;
    const model = groundModel(map);
    const s = newSample();
    const ark = map.hexes.filter((h) => h.terrain === 'ark').map((h) => worldCentre(h.col, h.row));
    const x0 = Math.min(...ark.map((c) => c.x)) - 1;
    const x1 = Math.max(...ark.map((c) => c.x)) + 1;
    const ends: { left: number; right: number }[] = [];
    for (let z = g.y0 + 0.04; z <= g.y1 - 0.04; z += 0.01) {
      let left = Infinity;
      let right = -Infinity;
      for (let x = x0; x <= x1; x += 0.004) {
        samplePlanning(model, x, z, s);
        if (s.mat === MAT.site) {
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      }
      if (Number.isFinite(left)) ends.push({ left, right });
    }
    expect(ends.length).toBeGreaterThan(10);
    // Not a straight end, and not two straight pieces meeting at a hex's corner: the edge moves
    // back and forth along it.
    for (const side of ['left', 'right'] as const) {
      const xs = ends.map((e) => e[side]);
      expect(Math.max(...xs) - Math.min(...xs), side).toBeGreaterThan(0.03);
      let turns = 0;
      for (let i = 2; i < xs.length; i++) if (Math.sign((xs[i] as number) - (xs[i - 1] as number)) * Math.sign((xs[i - 1] as number) - (xs[i - 2] as number)) < 0) turns++;
      expect(turns, side).toBeGreaterThanOrEqual(2);
    }
  });

  it('draws the mist’s edge softer than on the land and eases the river into it', () => {
    expect(PLANNING_MIST_SOFT).toBeGreaterThan(0.1);
    expect(PLANNING_RIVER_EASE).toBeGreaterThan(PLANNING_MIST_SOFT);
    // Full where the land's mist is full (nothing more of hidden land shows), clear further into shown land.
    expect(PLANNING_FIELDS).toContain(`float cover = 1.0 - smoothstep(${MIST_FULL.toFixed(4)}, ${(MIST_CLEAR + PLANNING_MIST_SOFT).toFixed(4)}, mv);`);
    expect(PLANNING_FIELDS).toContain(`float eased = (1.0 - smoothstep(${MIST_FULL.toFixed(4)}, ${(MIST_CLEAR + PLANNING_RIVER_EASE).toFixed(4)}, mv)) * river;`);
    expect(PLANNING_FIELDS).toContain('return mix(c, uMist, max(cover, eased));');
  });
});
