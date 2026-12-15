/**
 * The mist's look (step 27, decision 212): slow, soft variation inside the mist and a less even edge, still
 * telling nothing of what lies under it. What is held here, without a browser:
 *   - the banks and the edge's shape are worked out from the point and the mist's clock only: their shader
 *     code reads no texture, no field and no hidden flag (tests/unit/render/hidden-land.test.ts holds the
 *     fields themselves);
 *   - the banks are large and soft (a hex and more, no fine grain) and clearly there: a port of the shader's
 *     noise measures how much they vary and over what distance;
 *   - they drift no faster than MIST_FLOW, no faster than the mist drifted before (0.012 a second);
 *   - the edge's shape keeps none as none and full as full, so the mist reaches no further either way, and
 *     the planning view's softer edge still covers at least what the land's mist covers;
 *   - the banks' tones are the fog's, never lighter than its base tone and never white.
 */

import { describe, expect, it } from 'vitest';
import { MIST, MIST_CROWN, MIST_HOLLOW, PALETTE, srgbToLinear } from '../../../src/art/palette.ts';
import type { Rgb } from '../../../src/art/palette.ts';
import { MIST_CLEAR, MIST_DRIFT, MIST_EDGE_SPREAD, MIST_FLOW, MIST_FULL, mistCover } from '../../../src/render/fields.ts';
import { mistShapeChunk, PLANNING_MIST_SOFT } from '../../../src/render/shaders.ts';

const chunk = mistShapeChunk();
const body = (name: string): string => new RegExp(`float ${name}\\(vec2 p\\) \\{([\\s\\S]*?)\\n\\}`).exec(chunk)?.[1] ?? '';

// A port of the shader's value noise (shaders.ts NOISE), close enough for its statistics.
const fract = (x: number): number => x - Math.floor(x);
function h21(x: number, y: number): number {
  let px = fract(x * 123.34);
  let py = fract(y * 456.21);
  const d = px * (px + 45.32) + py * (py + 45.32);
  px += d;
  py += d;
  return fract(px * py);
}
function vnoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = h21(ix, iy) + (h21(ix + 1, iy) - h21(ix, iy)) * ux;
  const b = h21(ix, iy + 1) + (h21(ix + 1, iy + 1) - h21(ix, iy + 1)) * ux;
  return a + (b - a) * uy;
}
const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
/** shaders.ts mistHollow at the clock's start. */
function hollow(x: number, z: number): number {
  const qx = 0.8 * x + 0.6 * z;
  const qz = -0.6 * x + 0.8 * z;
  const banks = vnoise(qx * 0.42 + 5.3, qz * 0.42 + 5.3) * 0.5 + vnoise(x * 0.7 + 11, z * 0.7 + 11) * 0.35 + vnoise(qz * 1.1 + 3.7, qx * 1.1 + 3.7) * 0.15;
  return smooth(0.15, 0.85, banks);
}

describe('the mist’s banks and edge come from the point and the clock only', () => {
  it('reads no texture, no field and no hidden flag', () => {
    for (const name of ['mistEdge', 'mistHollow']) {
      const code = body(name);
      expect(code.length, name).toBeGreaterThan(40);
      for (const word of ['texture', 'texelFetch', 'fieldAt', 'hiddenAt', 'uField', 'uHidden', 'frontier', 'plainAt']) expect(code, `${name} uses ${word}`).not.toContain(word);
      // Its inputs: the point and the mist's clock (which stands still for reduced motion and ?still=1).
      expect(code).toContain('uMistTime');
    }
  });

  it('drifts no faster than MIST_FLOW, and that no faster than the mist drifted before', () => {
    expect(MIST_FLOW).toBeLessThanOrEqual(0.012);
    // Each clock term moves the noise's point by its factor in world units a second; a pair is one drift.
    for (const name of ['mistEdge', 'mistHollow']) {
      const pairs = [...body(name).matchAll(/vec2 d = vec2\(uMistTime \* ([\d.]+), uMistTime \* ([\d.]+)\)/g)];
      expect(pairs.length, name).toBe(1);
      const [, a, b] = pairs[0] as RegExpMatchArray;
      expect(Math.hypot(Number(a), Number(b)), name).toBeLessThanOrEqual(MIST_FLOW + 1e-6);
    }
  });
});

describe('the mist’s banks are large, soft and clearly there', () => {
  // A wide sample of the map's world (a hex is one unit).
  const pts: [number, number][] = [];
  for (let z = -2; z < 14; z += 0.37) for (let x = -2; x < 20; x += 0.41) pts.push([x, z]);
  const values = pts.map(([x, z]) => hollow(x, z));

  it('vary over most of their range', () => {
    const sorted = [...values].sort((a, b) => a - b);
    const q = (p: number): number => sorted[Math.floor(p * (sorted.length - 1))] as number;
    expect(q(0.9) - q(0.1)).toBeGreaterThan(0.45);
  });

  it('vary within a patch of three hexes, the size of a small field of mist', () => {
    const ranges: number[] = [];
    for (let z = 0; z < 12; z += 1.5) {
      for (let x = 0; x < 18; x += 1.5) {
        let lo = 1;
        let hi = 0;
        for (let j = 0; j <= 3; j += 0.25) {
          for (let i = 0; i <= 3; i += 0.25) {
            lo = Math.min(lo, hollow(x + i, z + j));
            hi = Math.max(hi, hollow(x + i, z + j));
          }
        }
        ranges.push(hi - lo);
      }
    }
    ranges.sort((a, b) => a - b);
    expect(ranges[Math.floor(ranges.length / 2)]).toBeGreaterThan(0.6);
  });

  it('change little over a quarter of a hex: no fine grain', () => {
    let worst = 0;
    let sum = 0;
    for (const [x, z] of pts) {
      const d = Math.abs(hollow(x + 0.25, z) - hollow(x, z));
      worst = Math.max(worst, d);
      sum += d;
    }
    expect(sum / pts.length).toBeLessThan(0.06);
    expect(worst).toBeLessThan(0.25);
  });

  it('take their tones from the fog: the crown its base tone, never lighter, never white; MIST between them', () => {
    const lin = (c: Rgb): number[] => [16, 8, 0].map((s) => srgbToLinear(((c >> s) & 255) / 255));
    const luma = (c: Rgb): number => {
      const l = lin(c);
      return 0.2126 * (l[0] as number) + 0.7152 * (l[1] as number) + 0.0722 * (l[2] as number);
    };
    expect(MIST_CROWN).toBe(PALETTE.fog.base);
    expect(luma(MIST_HOLLOW)).toBeLessThan(luma(MIST));
    expect(luma(MIST)).toBeLessThan(luma(MIST_CROWN));
    // Warm, as the fog is: more red than blue in all three.
    for (const c of [MIST_CROWN, MIST, MIST_HOLLOW]) expect((lin(c)[0] as number) > (lin(c)[2] as number)).toBe(true);
    // Never near white: the crown stays well under the palette's paper.
    expect(luma(MIST_CROWN)).toBeLessThan(luma(PALETTE.paper.base) * 0.85);
  });
});

describe('the mist’s edge is shaped, and reaches no further', () => {
  const k = Math.log2(MIST_EDGE_SPREAD);
  const exponents = [-1, -0.5, 0, 0.5, 1].map((t) => 2 ** (t * k));

  it('keeps none as none and full as full, whatever its shape', () => {
    for (const e of exponents) {
      expect(mistCover(MIST_CLEAR + 0.01) ** e).toBe(0);
      expect(mistCover(MIST_FULL - 0.01) ** e).toBe(1);
    }
    expect(exponents[0]).toBeCloseTo(1 / MIST_EDGE_SPREAD, 9);
    expect(exponents[4]).toBeCloseTo(MIST_EDGE_SPREAD, 9);
  });

  it('is covered by the planning view’s softer edge at every exponent and every phase of the drift', () => {
    // The planning view's own cover with no reach (shaders.ts PLANNING_FIELDS): softer, its clear end PLANNING_MIST_SOFT further out.
    const plan = (v: number): number => 1 - smooth(MIST_FULL, MIST_CLEAR + PLANNING_MIST_SOFT, v);
    for (let v = MIST_FULL - 0.1; v <= MIST_CLEAR + 0.2; v += 0.001) {
      for (const drift of [-MIST_DRIFT, 0, MIST_DRIFT]) {
        const land = mistCover(v + drift) ** exponents[0]!;
        expect(plan(v + drift), `at ${v.toFixed(3)}`).toBeGreaterThanOrEqual(land - 1e-9);
      }
    }
  });
});
