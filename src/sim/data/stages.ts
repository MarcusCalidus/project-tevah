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
  /**
   * Section 8: the design sections that must be set before the stage can be worked on, in the
   * order the interface names them. Always the hull (every amount follows its size) and the stage's
   * own section; the frame also waits for the entrance (decision 91), so that the walls go up with
   * the opening left out.
   */
  readonly needs: readonly SectionId[];
}

/**
 * Section 7: the build stages. Deck stages above the second need `scaffolding`. The amounts are
 * those of decision 90 (every amount times 1.2; it lifts decision 53). The entrance keeps `joinery`
 * now that it comes before the decks (decision 91; the lead's reading, measured with the harness).
 */
export const STAGE_DEFS: Readonly<Record<StageId, StageDef>> = {
  frame: { skill: 'carpentry', material: 'beams', amount: 720, section: 'hull', needs: ['hull', 'door'] },
  door: { skill: 'joinery', material: 'beams', amount: 60, section: 'door', needs: ['hull', 'door'] },
  deck_1: { skill: 'joinery', material: 'beams', amount: 276, section: 'decks', needs: ['hull', 'decks'] },
  deck_2: { skill: 'joinery', material: 'beams', amount: 276, section: 'decks', needs: ['hull', 'decks'] },
  deck_3: { skill: 'scaffolding', material: 'beams', amount: 276, section: 'decks', needs: ['hull', 'decks'] },
  deck_4: { skill: 'scaffolding', material: 'beams', amount: 276, section: 'decks', needs: ['hull', 'decks'] },
  compartments: { skill: 'joinery', material: 'beams', amount: 432, section: 'compartments', needs: ['hull', 'compartments'] },
  coating: { skill: 'hull_coating', material: 'pitch', amount: 480, section: 'coating', needs: ['hull', 'coating'] },
  window: { skill: 'scaffolding', material: 'beams', amount: 36, section: 'window', needs: ['hull', 'window'] },
};

/** Section 7: the deck stages, in order. A design with n decks uses the first n. */
export const DECK_STAGES: readonly StageId[] = ['deck_1', 'deck_2', 'deck_3', 'deck_4'];

/** Section 7: tolerance when comparing built material with a stage's amount (floating point). */
export const STAGE_EPSILON = 1e-6;
