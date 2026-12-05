import type { MaterialId, SectionId, SkillId, StageId } from '../ids.ts';

export interface StageDef {
  /** Section 7: skill needed to work on the stage. */
  readonly skill: SkillId;
  /** Section 7: material built into the stage. */
  readonly material: MaterialId;
  /** Section 7: amount for the commanded design. */
  readonly amount: number;
  /** Section 7: the design section the stage belongs to. */
  readonly section: SectionId;
}

/** Section 7: the build stages. Deck stages above the second need `scaffolding`. */
export const STAGE_DEFS: Readonly<Record<StageId, StageDef>> = {
  frame: { skill: 'carpentry', material: 'beams', amount: 600, section: 'hull' },
  deck_1: { skill: 'joinery', material: 'beams', amount: 230, section: 'decks' },
  deck_2: { skill: 'joinery', material: 'beams', amount: 230, section: 'decks' },
  deck_3: { skill: 'scaffolding', material: 'beams', amount: 230, section: 'decks' },
  deck_4: { skill: 'scaffolding', material: 'beams', amount: 230, section: 'decks' },
  compartments: { skill: 'joinery', material: 'beams', amount: 360, section: 'compartments' },
  coating: { skill: 'hull_coating', material: 'pitch', amount: 400, section: 'coating' },
  window: { skill: 'scaffolding', material: 'beams', amount: 30, section: 'window' },
  door: { skill: 'joinery', material: 'beams', amount: 50, section: 'door' },
};

/** Section 7: the deck stages, in order. A design with n decks uses the first n. */
export const DECK_STAGES: readonly StageId[] = ['deck_1', 'deck_2', 'deck_3', 'deck_4'];

/** Section 7: tolerance when comparing built material with a stage's amount (floating point). */
export const STAGE_EPSILON = 1e-6;
