import { describeSealedIn, UNANSWERED } from './sealed-in.ts';

// Decision 194, second share, part 2: alerts left unanswered at random, seeds 6 to 10 (sealed-in.ts,
// `UNANSWERED`; seeds 1 to 5 and what the whole share covers are in sealed-in-b.test.ts).
describeSealedIn(
  'alerts left unanswered at random, part 2',
  UNANSWERED.filter((r) => r.seed > 5),
);
