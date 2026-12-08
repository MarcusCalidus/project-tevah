import { describeSealedIn, describeShareCovers, LOSING, UNANSWERED } from './sealed-in.ts';

// Decision 194, second share: alerts left unanswered at random, on ten seeds of thirty years, half of
// them with fellers kept deep in the far east (sealed-in.ts, `UNANSWERED`). This file: seeds 1 to 5, and
// what the whole share covers; seeds 6 to 10 are in sealed-in-d.test.ts.
describeSealedIn(
  'alerts left unanswered at random, part 1',
  UNANSWERED.filter((r) => r.seed <= 5),
);
describeShareCovers('alerts left unanswered at random', UNANSWERED, LOSING.unanswered);
