import { describeSealedIn } from './sealed-in.ts';

// Decision 194, second share: alerts left unanswered at random, on eight seeds of thirty years, half of
// them with fellers kept deep in the far east.
describeSealedIn(
  'alerts left unanswered at random',
  [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => ({ seed, years: 30, unanswered: true, farEast: seed % 2 === 0 })),
);
