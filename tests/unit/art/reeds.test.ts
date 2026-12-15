import { describe, expect, it } from 'vitest';
import { onScreen, PEOPLE_TILTS, PEOPLE_YAWS } from '../../../src/art/rounds.ts';
import { cardTris, readAlpha, silhouetteRows } from './plant-files.ts';
import type { Alpha, CardTri } from './plant-files.ts';

/**
 * Reeds read as reeds from every side (step 26g; CONTRIBUTING section 3: "A conifer is never a stack of triangles", and a
 * clump of reeds must not read as one). Step 13b's reed card set short leaves at five even heights up every stem, each
 * shorter than the one below, and its clumps were widest low down and ran to a point: seen close they read as small
 * conifers with their branches in tiers (docs/progress.md U71). Now stems and blades rise from the foot and arch out near
 * their tips (tools/blender/textures.py `reed`), and the clump's cards face three ways (models_plants.py `reeds`).
 *
 * Two measures, on the built files themselves:
 * - the outline of each clump, its cards drawn with their picture's alpha, from the eight directions at every tilt where
 *   people are shown: the widest third of its height (by its widest row) is never the bottom one, and the top third is at
 *   least half as wide as the widest (step 13b's clumps ran to a spire: their top third down to a quarter of the widest for
 *   reeds_a and a twenty-fifth for reeds_b; now at least 0.75 and 0.6);
 * - the card's picture, row by row: no two wide bands with a narrow one between them (a tier), counting only bands at
 *   least 60 % as wide as the widest row, so that a plume above the clump is not a tier.
 */

const FILES = ['reeds_a', 'reeds_b'];
/** The outline is drawn in cells of this many metres. */
const CELL = 0.02;
/** The top third of the outline is at least this share of the widest third's width. */
const TOP_SHARE = 0.5;

/** The width of each third of an outline (its widest row), bottom first. */
function thirds(rows: readonly number[]): [number, number, number] {
  const n = rows.length;
  const widest = (k: number): number => Math.max(0, ...rows.slice(Math.floor((k * n) / 3), Math.floor(((k + 1) * n) / 3)));
  return [widest(0), widest(1), widest(2)];
}

/** The outline's thirds of a reed file from every direction and tilt where people are shown. */
function reedOutlines(tris: readonly CardTri[], pic: Alpha): { yaw: number; tilt: number; thirds: [number, number, number] }[] {
  const out: { yaw: number; tilt: number; thirds: [number, number, number] }[] = [];
  for (const yaw of PEOPLE_YAWS) {
    for (const tilt of PEOPLE_TILTS) {
      const rows = silhouetteRows(tris, pic, (p) => onScreen(p[0], p[1], p[2], tilt, yaw), CELL);
      out.push({ yaw, tilt, thirds: thirds(rows) });
    }
  }
  return out;
}

/**
 * The tiers of a card's picture: its rows' opaque share in bands of eight rows, smoothed over three bands, bottom up; a
 * tier is a peak at least `WIDE` of the widest band, and two tiers are two such peaks with a band between them under
 * `NARROW` of the lower of the two.
 */
const WIDE = 0.6;
const NARROW = 0.8;
function tiersOf(pic: Alpha): number {
  const bands: number[] = [];
  for (let y0 = pic.height - 8; y0 >= 0; y0 -= 8) {
    let n = 0;
    for (let y = y0; y < y0 + 8; y++) for (let x = 0; x < pic.width; x++) if ((pic.a[y * pic.width + x] as number) > 0.5) n++;
    bands.push(n / 8);
  }
  const s = bands.map((_, i) => ((bands[i - 1] ?? bands[i] ?? 0) + (bands[i] ?? 0) + (bands[i + 1] ?? bands[i] ?? 0)) / 3);
  const top = Math.max(...s);
  const peaks: number[] = [];
  for (let i = 1; i < s.length - 1; i++) {
    const v = s[i] as number;
    if (v >= WIDE * top && v >= (s[i - 1] as number) && v > (s[i + 1] as number)) peaks.push(i);
  }
  let tiers = peaks.length > 0 ? 1 : 0;
  let last = peaks[0];
  for (const p of peaks.slice(1)) {
    const valley = Math.min(...s.slice(last as number, p + 1));
    if (valley < NARROW * Math.min(s[last as number] as number, s[p] as number)) {
      tiers++;
      last = p;
    } else if ((s[p] as number) > (s[last as number] as number)) last = p;
  }
  return tiers;
}

describe('reeds read as reeds from every side (step 26g)', () => {
  const pic = readAlpha('reed_stems');

  it('draws the reed card with no leaves in tiers', () => {
    expect(tiersOf(pic)).toBe(1);
  });

  for (const file of FILES) {
    it(`gives ${file} an outline that is widest high up or even from every direction, never a triangle on its base`, () => {
      const tris = cardTris(file, 'reed_card');
      expect(tris.length).toBeGreaterThan(0);
      const outlines = reedOutlines(tris, pic);
      expect(outlines.length).toBe(PEOPLE_YAWS.length * PEOPLE_TILTS.length);
      for (const o of outlines) {
        const [bottom, middle, top] = o.thirds;
        const where = `${file} from ${Math.round((o.yaw * 180) / Math.PI)} degrees at ${Math.round((o.tilt * 180) / Math.PI)}: ${o.thirds.map((t) => t.toFixed(2)).join(' ')}`;
        expect(bottom, where).toBeLessThanOrEqual(Math.max(middle, top));
        expect(top, where).toBeGreaterThanOrEqual(TOP_SHARE * Math.max(bottom, middle, top));
      }
    });
  }
});
