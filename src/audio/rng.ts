/**
 * A small seeded generator (mulberry32). Every random part of a sound (the breath of the pipe, the grain of a
 * drum stroke, the tail of the room, the small unevenness of a player's hands) is drawn from a seed, so a
 * sound is the same on every device and in every test run.
 */
export type Random = () => number;

/** Numbers from 0 (included) to 1 (excluded). */
export function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A number from -1 to 1 that is more often near 0: the sum of two draws. */
export function spread(random: Random): number {
  return random() + random() - 1;
}
