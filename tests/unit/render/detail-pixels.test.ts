/**
 * The close picture round a near view (render/terrain.ts `detailPixels`, step 36): it has one pixel size wherever the view stands, so
 * that its canvas never changes size once its texture is on the graphics card (a larger upload into the texture's first storage is
 * refused there, and the card kept an empty or an old picture: the dark square of the playtest of 2026-12-20). Its pixels cover the
 * wanted square round the view, and the world rectangle it reports is exactly what those pixels cover.
 */

import { describe, expect, it } from 'vitest';
import { HEX_RADIUS } from '../../../src/art/hex.ts';

/** render/terrain.ts, loaded by its path (it speaks of canvases, which the unit tests' type check does not know: as hidden-land.test.ts). */
const terrainPath = '../../../src/render/terrain.ts';
type Rect = { x0: number; z0: number; x1: number; z1: number };
const { detailPixels } = (await import(/* @vite-ignore */ terrainPath)) as { detailPixels: (x: number, z: number) => { x: number; y: number; width: number; height: number; world: Rect } };

const SIZE = 3.6;
const SCALE = 384;

describe('the close picture has one size at every place of the view', () => {
  const places: { x: number; z: number }[] = [];
  // A sweep with fractions of a pixel and of a hex, both signs, and the hex centres' irrational row spacing.
  for (let i = 0; i < 400; i++) places.push({ x: -2 + i * 0.0731 + (i % 7) / (SCALE * 7), z: -2 + i * 0.0617 + (i % 5) / (SCALE * 5) });
  for (let row = 0; row < 30; row++) for (let col = 0; col < 30; col += 7) places.push({ x: col + (row % 2) * 0.5, z: row * 1.5 * HEX_RADIUS });

  it('the same width and height everywhere, the least that always covers the wanted square', () => {
    const sizes = new Set(places.map(({ x, z }) => `${detailPixels(x, z).width}x${detailPixels(x, z).height}`));
    expect([...sizes]).toEqual([`${Math.ceil(SIZE * SCALE) + 1}x${Math.ceil(SIZE * SCALE) + 1}`]);
  });

  it('covers the wanted square round the view', () => {
    for (const { x, z } of places) {
      const { world } = detailPixels(x, z);
      const eps = 1e-9;
      expect(world.x0).toBeLessThanOrEqual(x - SIZE / 2 + eps);
      expect(world.z0).toBeLessThanOrEqual(z - SIZE / 2 + eps);
      expect(world.x1).toBeGreaterThanOrEqual(x + SIZE / 2 - eps);
      expect(world.z1).toBeGreaterThanOrEqual(z + SIZE / 2 - eps);
      // Less than one pixel more on each side than it must.
      expect(x - SIZE / 2 - world.x0).toBeLessThan(1 / SCALE + eps);
      expect(z - SIZE / 2 - world.z0).toBeLessThan(1 / SCALE + eps);
    }
  });

  it('says exactly which world rectangle its pixels cover (map pixels as art/hex.ts counts them)', () => {
    for (const { x, z } of places) {
      const px = detailPixels(x, z);
      expect(Number.isInteger(px.x) && Number.isInteger(px.y)).toBe(true);
      expect(px.world.x0).toBeCloseTo(px.x / SCALE - 0.5, 12);
      expect(px.world.z0).toBeCloseTo(px.y / SCALE - HEX_RADIUS, 12);
      expect(px.world.x1 - px.world.x0).toBeCloseTo(px.width / SCALE, 12);
      expect(px.world.z1 - px.world.z0).toBeCloseTo(px.height / SCALE, 12);
    }
  });
});
