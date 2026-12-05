/** Section 3: practice levels. `points` is the practice needed for the level, `multiplier` the work multiplier. */
export const PRACTICE_LEVELS: readonly { readonly points: number; readonly multiplier: number }[] = [
  { points: 0, multiplier: 1.0 },
  { points: 4, multiplier: 1.15 },
  { points: 12, multiplier: 1.3 },
  { points: 28, multiplier: 1.45 },
];

/** Section 3: practice points gained per season worked in a group. */
export const PRACTICE_PER_SEASON = 1;
