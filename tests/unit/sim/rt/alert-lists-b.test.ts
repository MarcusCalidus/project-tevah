import { describeAlertLists } from './alert-lists.ts';

// The second review of step 21 (point 2), second share: fellers kept in the far east.
describeAlertLists('fellers kept in the far east', [
  { seed: 2, years: 15, farEast: true },
  { seed: 4, years: 15, farEast: true },
  { seed: 5, years: 10, farEast: true, reckless: true },
]);
