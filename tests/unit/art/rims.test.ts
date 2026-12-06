import { describe, expect, it } from 'vitest';
import { edgeCorners, HEX_RADIUS, UNIT_CORNERS } from '../../../src/art/hex.ts';
import { DASH_HALF, PLANNING_RIM_PX, rimCovers, THREAT_DASH, UNSAFE_LINE } from '../../../src/art/rims.ts';
import { PALETTE } from '../../../src/art/palette.ts';
import type { Rgb } from '../../../src/art/palette.ts';
import { PLANNING_RIMS } from '../../../src/render/shaders.ts';

/** Screen pixels per hex width in the planning view on the smallest screen (a phone held sideways, 844×390): about 25; 20 to be safe. */
const PHONE_PLANNING_PX = 20;
/** The shortest dash and the shortest gap a threatened rim may show there, in screen pixels. */
const MIN_RUN_PX = 5;

const luma = (c: Rgb): number => 0.2126 * ((c >> 16) & 0xff) + 0.7152 * ((c >> 8) & 0xff) + 0.0722 * (c & 0xff);

/** Walks an outline of `edges` hex edges in steps of one screen pixel and returns the runs of covered and uncovered pixels. */
function runs(status: 'threatened' | 'unsafe', edges: number, pxPerHex: number): { on: number[]; off: number[] } {
  const step = 1 / pxPerHex;
  const on: number[] = [];
  const off: number[] = [];
  let current: boolean | null = null;
  let length = 0;
  for (let s = 0; s < edges * HEX_RADIUS; s += step) {
    // Along an edge, from its middle.
    const along = (s % HEX_RADIUS) - HEX_RADIUS / 2;
    const c = rimCovers(status, along);
    if (c === current) length++;
    else {
      if (current !== null) (current ? on : off).push(length);
      current = c;
      length = 1;
    }
  }
  if (current !== null) (current ? on : off).push(length);
  return { on, off };
}

describe('the two region states differ in their rims’ pattern and lightness (colour-blind players)', () => {
  it('a threatened rim alternates dash and gap along its outline, each long enough to see in the planning view on a phone', () => {
    const r = runs('threatened', 6, PHONE_PLANNING_PX);
    // One dash per edge; the gaps at the corners join the halves of two edges (the first and last runs are halves).
    expect(r.on.length).toBe(6);
    expect(r.off.length).toBeGreaterThanOrEqual(6);
    for (const n of r.on) expect(n).toBeGreaterThanOrEqual(MIN_RUN_PX);
    for (const n of r.off.slice(1, -1)) expect(n).toBeGreaterThanOrEqual(MIN_RUN_PX);
  });

  it('an unsafe rim is one unbroken line along its outline', () => {
    const r = runs('unsafe', 6, PHONE_PLANNING_PX);
    expect(r.on.length).toBe(1);
    expect(r.off.length).toBe(0);
  });

  it('the planning view draws them with the same dash, at a width of at least 2.5 screen pixels', () => {
    expect(PLANNING_RIMS).toContain(DASH_HALF.toFixed(5));
    expect(PLANNING_RIMS).toContain(PLANNING_RIM_PX.toFixed(2));
    expect(PLANNING_RIM_PX).toBeGreaterThanOrEqual(2.5);
  });

  it('the dash is light and the solid line dark, and the dash stands out from the amber glow it lies on', () => {
    expect(luma(THREAT_DASH) - luma(UNSAFE_LINE)).toBeGreaterThan(150);
    expect(luma(THREAT_DASH) - luma(PALETTE.threat.base)).toBeGreaterThan(40);
  });

  it('the overlay picture paints the same pattern: one dash in the middle of each threatened edge, the whole edge for unsafe', async () => {
    // The overlay painters speak of canvas contexts (DOM types, which the unit tests' type check leaves
    // out): loaded by a path the type check does not follow, and given a context that keeps each fill.
    const path = '../../../src/art/overlays.ts';
    type Paint = (ctx: unknown, cx: number, cy: number, scale: number, edges: readonly boolean[], part: 'rim') => void;
    const overlays = (await import(/* @vite-ignore */ path)) as { paintThreatened: Paint; paintUnsafe: Paint };
    const covered = (paint: Paint): ((x: number, y: number) => boolean) => {
      const polygons: number[][] = [];
      let current: number[] = [];
      const ctx = new Proxy({} as Record<string, unknown>, {
        get: (_t, k: string) => {
          if (k === 'beginPath') return () => (current = []);
          if (k === 'moveTo' || k === 'lineTo') return (x: number, y: number) => current.push(x, y);
          if (k === 'fill') return () => polygons.push(current);
          return () => undefined;
        },
        set: () => true,
      });
      paint(ctx, 0, 0, 100, [true, true, true, true, true, true], 'rim');
      return (x, y) =>
        polygons.some((poly) => {
          let inside = false;
          for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
            const [xi, yi, xj, yj] = [poly[i] as number, poly[i + 1] as number, poly[j] as number, poly[j + 1] as number];
            if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
          }
          return inside;
        });
    };
    const threat = covered(overlays.paintThreatened);
    const unsafe = covered(overlays.paintUnsafe);
    for (let d = 0; d < 6; d++) {
      const [ia, ib] = edgeCorners(d);
      const a = UNIT_CORNERS[ia] as { x: number; y: number };
      const b = UNIT_CORNERS[ib] as { x: number; y: number };
      for (let i = 1; i < 40; i++) {
        const t = i / 40;
        // Just inside the edge (the rim is a band along its inside), in pixels at 100 px per hex.
        const x = (a.x + (b.x - a.x) * t) * 0.96 * 100;
        const y = (a.y + (b.y - a.y) * t) * 0.96 * 100;
        const along = (t - 0.5) * HEX_RADIUS;
        if (Math.abs(Math.abs(along) - DASH_HALF) < 0.02) continue;
        expect(threat(x, y)).toBe(rimCovers('threatened', along));
        expect(unsafe(x, y)).toBe(true);
      }
    }
  });
});
