import { MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { sceneColours } from '../../../src/art/palette.ts';
import { tameCoals } from '../../../src/render/coals.ts';

const lum = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

describe('the smith’s coals (render/coals.ts)', () => {
  it('are a dull dark red-brown bed with a faint warm tone, never white and never brighter than the ground', () => {
    // As the model file gives them: white, with a strong white emissive.
    const m = new MeshStandardMaterial({ color: 0xcccccc, emissive: 0xffffff, emissiveIntensity: 1.5, name: 'coals' });
    tameCoals(m);
    const glow = m.emissive.clone().multiplyScalar(m.emissiveIntensity);
    // Warm: red before green before blue.
    expect(glow.r).toBeGreaterThan(glow.g);
    expect(glow.g).toBeGreaterThanOrEqual(glow.b);
    // What the coals give off by themselves is a small part of what the meadow reflects in the sun.
    const meadow = sceneColours().meadow.base.linear;
    expect(lum(glow.r, glow.g, glow.b)).toBeLessThan(lum(meadow[0], meadow[1], meadow[2]) * 0.25);
    // Their bed is darker than the meadow, and no colour of their own is white.
    expect(lum(m.color.r, m.color.g, m.color.b)).toBeLessThan(lum(meadow[0], meadow[1], meadow[2]));
    expect(m.vertexColors).toBe(false);
    expect(m.emissiveMap).toBeNull();
  });
});
