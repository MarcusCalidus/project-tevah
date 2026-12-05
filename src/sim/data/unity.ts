import type { UnityWord } from '../ids.ts';

/** Section 12: unity at the start. */
export const UNITY_START = 95;
/** Section 12: highest unity. */
export const UNITY_MAX = 100;
/** Section 12: unity at or below this fails the season (`unity_lost`). */
export const UNITY_LOST_AT = 0;

/** Section 12: the words, from the top. A word applies from `min` upwards; `factor` is the work factor. */
export const UNITY_LEVELS: readonly { readonly word: UnityWord; readonly min: number; readonly factor: number }[] = [
  { word: 'close', min: 95, factor: 1.0 },
  { word: 'steady', min: 80, factor: 0.96 },
  { word: 'strained', min: 65, factor: 0.9 },
  { word: 'tense', min: 50, factor: 0.82 },
  { word: 'divided', min: 25, factor: 0.7 },
  { word: 'breaking', min: 0, factor: 0.55 },
];

/** Section 12: a worship evening kept. */
export const WORSHIP_GAIN = 1;
/** Section 12: extra gain when the format differs from the last worship evening that was held. */
export const WORSHIP_VARIETY_GAIN = 1;
/** Section 12: worship neglected for the 1st, 2nd and 3rd-or-later season in a row. */
export const WORSHIP_NEGLECT: readonly number[] = [3, 5, 7];
/** Section 12: rest days kept: rest prevents a loss and adds no gain. */
export const REST_GAIN = 0;
/** Section 12: rest neglected for the 1st, 2nd and 3rd-or-later season in a row. */
export const REST_NEGLECT: readonly number[] = [4, 5, 6];
/** Section 12 (decision 60): ridicule after warning, once in a season however many visits met it. */
export const WARN_RIDICULE_LOSS = 3;
/** Section 12: ridicule near a settlement. */
export const SETTLEMENT_RIDICULE_LOSS = 2;
/** Section 12: chance of ridicule near a settlement is `level ÷ 100 × SETTLEMENT_RIDICULE_FACTOR`. */
export const SETTLEMENT_RIDICULE_FACTOR = 0.3;
/** Section 12: a member working within this many steps of a settlement can draw ridicule. */
export const SETTLEMENT_RIDICULE_RADIUS = 2;
/** Section 11 and 12: a named violence event. */
export const NAMED_EVENT_LOSS = 5;
/** Section 11 and 12: a region next to the home region becomes unsafe. */
export const NEIGHBOUR_UNSAFE_LOSS = 2;
/** Section 12: chance per season that a disagreement begins (while none is open). */
export const DISAGREEMENT_CHANCE = 0.06;
/** Section 12: loss per season while a disagreement is open. */
export const DISAGREEMENT_LOSS = 2;
/** Section 12: gain when a disagreement is talked through. */
export const TALK_GAIN = 2;
/** Section 12: the death of Lamech. */
export const LAMECH_DEATH_LOSS = 20;
/** Section 12: comfort in one of the seasons after a death. */
export const COMFORT_GAIN = 8;
/** Sections 4 and 12: comfort is possible in this many seasons after a death. */
export const COMFORT_SEASONS = 2;
/** Section 12: a `prepare` evening makes the household prepared for this many following seasons. */
export const PREPARED_SEASONS = 4;
/** Section 12: while prepared, a drop from that topic is multiplied by this. */
export const PREPARED_FACTOR = 0.5;
