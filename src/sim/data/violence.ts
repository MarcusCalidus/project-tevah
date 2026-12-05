/** Section 11: the world's violence level at the start. */
export const VIOLENCE_START = 10;
/** Section 11: rise of the violence level per season. */
export const VIOLENCE_RISE = 0.35;
/** Section 11: the violence level never exceeds this. */
export const VIOLENCE_MAX = 80;
/** Section 11: chance per season that a safe region becomes threatened is `level ÷ 100 × weight × THREAT_FACTOR`. */
export const THREAT_FACTOR = 0.12;
/** Section 11: an ordinary unsafe region stays unsafe for this many seasons at least … */
export const UNSAFE_MIN_SEASONS = 2;
/** Section 11: … and at most. */
export const UNSAFE_MAX_SEASONS = 5;
/** Section 11: the levels at which the four named events happen, in order. */
export const NAMED_EVENT_LEVELS: readonly number[] = [20, 35, 50, 65];
/** Section 11: a named event makes its region unsafe for this many seasons at least … */
export const NAMED_UNSAFE_MIN_SEASONS = 8;
/** Section 11: … and at most. */
export const NAMED_UNSAFE_MAX_SEASONS = 12;
