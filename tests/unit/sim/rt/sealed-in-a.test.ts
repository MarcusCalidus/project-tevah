import { describeSealedIn } from './sealed-in.ts';

// Decision 194, first share: a careful household answering every alert, on ten seeds of thirty years.
describeSealedIn('every alert answered', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((seed) => ({ seed, years: 30 })));
