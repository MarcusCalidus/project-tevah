import { describeSealedIn } from './sealed-in.ts';

// Decision 194, third share: a reckless household that sends members in with the player's yes and leaves
// them there, on six seeds of thirty years.
// Members in danger, measured 2026-12-08 with a season of 600 ticks and the lines of decision 193.
const LOST: Readonly<Record<number, number>> = { 1: 10, 2: 4, 3: 5, 5: 5, 6: 6, 12: 7 };
describeSealedIn('members sent in with the yes', [1, 2, 3, 5, 6, 12].map((seed) => ({ seed, years: 30, reckless: true, lost: LOST[seed] as number })));
