/**
 * Deterministic noise for textures and relief, from an integer hash only (no Math.random, no
 * state). Everything is a pure function of world coordinates, so two chunks of the map that
 * overlap compute the same value at the same place.
 */

/** A hash of two integers and a seed to [0, 1). */
export function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Value noise in [0, 1), smooth, with a lattice spacing of 1. */
export function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/**
 * Fractal noise in about [−1, 1]: `octaves` layers of value noise, each twice as fine and half as
 * strong. `minWavelength` (in the same units as x and y) drops octaves finer than that, so that a
 * texture never gets features smaller than a few screen pixels (tiny spots read as plus signs).
 */
export function fbm(x: number, y: number, seed: number, octaves: number, minWavelength = 0): number {
  let sum = 0;
  let norm = 0;
  let amp = 1;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    if (minWavelength > 0 && 1 / freq < minWavelength) break;
    sum += (valueNoise(x * freq, y * freq, seed + i * 131) * 2 - 1) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

/** Noise seeds, one per purpose. */
export const NOISE = {
  warp: 11,
  warp2: 12,
  relief: 21,
  grass: 31,
  grassFine: 32,
  soil: 41,
  water: 51,
  ripple: 52,
  tar: 61,
  edge: 71,
  fog: 81,
  stones: 91,
} as const;
