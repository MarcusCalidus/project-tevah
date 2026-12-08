import { describeSealedIn } from './sealed-in.ts';

// Decision 194, second share: alerts left unanswered at random, on eight seeds of thirty years, half of
// them with fellers kept deep in the far east. Members in danger, measured 2026-12-08 with a season of
// 600 ticks and the lines of decision 193 (`lost`, sealed-in.ts): none on seeds 1 and 2.
const LOST: Readonly<Record<number, number>> = { 1: 0, 2: 0, 3: 2, 4: 1, 5: 3, 6: 3, 7: 4, 8: 6 };
describeSealedIn(
  'alerts left unanswered at random',
  [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => ({ seed, years: 30, unanswered: true, farEast: seed % 2 === 0, lost: LOST[seed] as number })),
);
