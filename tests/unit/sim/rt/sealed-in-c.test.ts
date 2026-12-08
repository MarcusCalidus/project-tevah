import { describeSealedIn, describeShareCovers, LOSING, RECKLESS } from './sealed-in.ts';

// Decision 194, third share: a reckless household that sends members in with the yes and leaves them
// there, on six seeds of thirty years (sealed-in.ts, `RECKLESS`).
describeSealedIn('members sent in with the yes', RECKLESS);
describeShareCovers('members sent in with the yes', RECKLESS, LOSING.reckless);
