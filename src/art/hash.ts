/**
 * Per-hex variation. Every difference between two hexes of one terrain (where a tree stands, how a
 * seep is shaped) comes from a hash of the hex's coordinates, so a hex looks the same every time it
 * is drawn, at every zoom level. No `Math.random` in the art.
 */

/** A 32-bit hash of integers (col, row, salt…). Pure and stable. */
export function hashInts(...values: readonly number[]): number {
  let h = 0x811c9dc5;
  for (const v of values) {
    h = Math.imul(h ^ (v | 0), 0x01000193);
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    h ^= h >>> 15;
  }
  return h >>> 0;
}

/** A small deterministic sequence of numbers, started from a hash. */
export class Variation {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0 || 0x9e3779b9;
  }

  /** The next number in [0, 1). */
  next(): number {
    // mulberry32
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** A number in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** An integer in [min, max]. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** −1 or 1. */
  sign(): number {
    return this.next() < 0.5 ? -1 : 1;
  }
}

/** Salts, one per purpose, so that adding a purpose never changes another one's draws. */
export const SALT = {
  ground: 1,
  trees: 2,
  hill: 3,
  water: 4,
  field: 5,
  tar: 6,
  buildings: 7,
  fog: 8,
  marks: 9,
  site: 10,
  scatter: 11,
  fieldEdge: 12,
  family: 13,
  people: 14,
  herds: 15,
  markPlace: 16,
} as const;
