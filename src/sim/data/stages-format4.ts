import type { StageId } from '../ids.ts';

/**
 * Saves, format 4 to 5: the stage amounts of the commanded design as formats 1 to 4 had them
 * (section 7 before decision 90). The migration reads them to keep each stage's built share: a
 * stage built to a share of its old amount is built to the same share of its new amount. Not a rule
 * value: the record of what old saves were made under. Never change it.
 */
export const FORMAT4_STAGE_AMOUNTS: Readonly<Record<StageId, number>> = Object.freeze({
  frame: 600,
  door: 50,
  deck_1: 230,
  deck_2: 230,
  deck_3: 230,
  deck_4: 230,
  compartments: 360,
  coating: 400,
  window: 30,
});
