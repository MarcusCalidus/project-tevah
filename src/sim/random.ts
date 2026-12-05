/**
 * Section 18: every random draw is a pure function of the campaign seed, the turn number,
 * a fixed tag for the purpose and an index. A draw does not depend on earlier draws.
 */

function fmix32(input: number): number {
  let h = input >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const tagCache = new Map<string, number>();

/** FNV-1a hash of a tag. */
function hashTag(tag: string): number {
  const cached = tagCache.get(tag);
  if (cached !== undefined) return cached;
  let h = 0x811c9dc5;
  for (let i = 0; i < tag.length; i++) {
    h ^= tag.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h >>>= 0;
  tagCache.set(tag, h);
  return h;
}

function combine(h: number, v: number): number {
  return fmix32((h ^ (v >>> 0)) + 0x9e3779b9 + ((h << 6) >>> 0) + (h >>> 2));
}

/** A number in [0, 1) fixed by (seed, turn, tag, index). */
export function draw(seed: number, turn: number, tag: string, index: number): number {
  let h = fmix32(seed >>> 0);
  h = combine(h, turn);
  h = combine(h, hashTag(tag));
  h = combine(h, index);
  return fmix32(h) / 4294967296;
}

/** An integer from `min` to `max` (both included), fixed by (seed, turn, tag, index). */
export function drawInt(seed: number, turn: number, tag: string, index: number, min: number, max: number): number {
  return min + Math.floor(draw(seed, turn, tag, index) * (max - min + 1));
}
