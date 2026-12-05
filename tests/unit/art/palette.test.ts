import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COLOUR_NAMES, cssVarName, mix, PALETTE, paletteCssProperties, paletteCssText, sceneColours, srgbToLinear, TONE_NAMES, toneOf } from '../../../src/art/palette.ts';

/** The roles the brief asks for, by the palette's own names. */
const REQUIRED = [
  'meadow',
  'hill',
  'earth',
  'clay',
  'sand',
  'stone',
  'forestFloor',
  'needle',
  'bark',
  'wood',
  'water',
  'shallows',
  'sky',
  'tar',
  'soil',
  'crop',
  'grain',
  'wall',
  'roof',
  'household',
  'store',
  'parchment',
  'ink',
  'threat',
  'unsafe',
  'fog',
  'border',
  'paper',
  'dusk',
] as const;

const lum = (c: number): number => ((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11;

describe('palette', () => {
  it('defines every role, each with all five tones as 24-bit colours', () => {
    for (const name of REQUIRED) expect(COLOUR_NAMES).toContain(name);
    for (const name of COLOUR_NAMES) {
      for (const tone of TONE_NAMES) {
        const c = PALETTE[name][tone];
        expect(Number.isInteger(c)).toBe(true);
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(0xffffff);
      }
    }
  });

  it('derives light and shadow tones by one function, ordered from dark to light', () => {
    for (const name of COLOUR_NAMES) {
      const t = PALETTE[name];
      expect(lum(t.deep)).toBeLessThanOrEqual(lum(t.shade));
      expect(lum(t.shade)).toBeLessThanOrEqual(lum(t.base));
      expect(lum(t.base)).toBeLessThanOrEqual(lum(t.light));
      expect(lum(t.light)).toBeLessThanOrEqual(lum(t.pale));
      expect(t.light).toBe(toneOf(t.base, 0.22));
      expect(t.shade).toBe(toneOf(t.base, -0.22));
    }
    expect(mix(0x000000, 0xffffff, 0.5)).toBe(0x808080);
  });

  it('exports every tone of every colour as a CSS custom property', () => {
    const props = paletteCssProperties();
    expect(Object.keys(props)).toHaveLength(COLOUR_NAMES.length * TONE_NAMES.length);
    for (const name of COLOUR_NAMES) {
      for (const tone of TONE_NAMES) {
        const value = props[cssVarName(name, tone)];
        expect(value).toMatch(/^#[0-9a-f]{6}$/);
        expect(parseInt((value as string).slice(1), 16)).toBe(PALETTE[name][tone]);
      }
    }
    expect(cssVarName('forestFloor')).toBe('--tevah-forest-floor');
    expect(paletteCssText()).toContain('--tevah-tar-deep:');
  });

  it('gives every colour to the 3D scene as sRGB and as linear light', () => {
    const scene = sceneColours();
    for (const name of COLOUR_NAMES) {
      for (const tone of TONE_NAMES) {
        const c = scene[name][tone];
        expect(c.srgb).toBe(PALETTE[name][tone]);
        expect(c.linear[0]).toBeCloseTo(srgbToLinear(((c.srgb >> 16) & 255) / 255), 10);
        for (const v of c.linear) expect(v >= 0 && v <= 1).toBe(true);
      }
    }
    expect(srgbToLinear(1)).toBeCloseTo(1, 10);
    expect(srgbToLinear(0.5)).toBeCloseTo(0.214, 3);
  });

  it('is the only place in src/art with a colour literal', () => {
    const dir = join(import.meta.dirname, '..', '..', '..', 'src', 'art');
    const offenders: string[] = [];
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory() || entry === 'palette.ts') continue;
      const text = readFileSync(path, 'utf8');
      if (/0x[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|\brgba?\(|\bhsla?\(/.test(text)) offenders.push(entry);
    }
    expect(offenders).toEqual([]);
  });
});
