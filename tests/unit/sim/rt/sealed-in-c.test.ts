import { describeSealedIn } from './sealed-in.ts';

// Decision 194, third share: a reckless household that sends members in with the player's yes and leaves
// them there, on six seeds of thirty years.
describeSealedIn('members sent in with the yes', [1, 2, 3, 5, 6, 12].map((seed) => ({ seed, years: 30, reckless: true })));
