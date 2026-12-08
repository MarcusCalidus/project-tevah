import { describeAlertLists } from './alert-lists.ts';

// The second review of step 21 (point 2), first share: a careful player, and a reckless one.
describeAlertLists('a careful and a reckless player', [
  { seed: 1, years: 15 },
  { seed: 3, years: 15 },
  { seed: 12, years: 10, reckless: true },
]);
