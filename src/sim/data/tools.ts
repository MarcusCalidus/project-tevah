import type { TaskId, ToolCondition, ToolSet } from '../ids.ts';

/** Section 22: the condition of each set at the start, and the highest it can be (a repair brings it back here). */
export const TOOL_FULL = 100;

/** Section 22: the words for a set's condition, from the top. A word applies from `min` upwards; `factor` is the `tools` factor of section 5. */
export const TOOL_LEVELS: readonly { readonly word: ToolCondition; readonly min: number; readonly factor: number }[] = Object.freeze([
  Object.freeze({ word: 'sharp', min: 60, factor: 1.0 }),
  Object.freeze({ word: 'worn', min: 30, factor: 0.9 }),
  Object.freeze({ word: 'blunt', min: 0, factor: 0.75 }),
] as const);

/** Section 22: the set each task uses; tasks not listed use no tools (factor 1). */
export const TOOL_OF_TASK: Readonly<Partial<Record<TaskId, ToolSet>>> = Object.freeze({
  fell: 'felling',
  hew: 'shaping',
  join: 'shaping',
});

/** Section 22: how much one member-season of work that produced something lowers the set it used. */
export const TOOL_WEAR: Readonly<Record<ToolSet, number>> = Object.freeze({
  felling: 1,
  shaping: 0.8,
});

/** Section 22: the smith's price for repairing one set, in food from the larder. */
export const SMITH_PRICE = 6;

/** Section 22: a set's condition is kept to this many decimals, so that repeated wear of 0.8 cannot drift across a word's limit. */
export const TOOL_DECIMALS = 3;
