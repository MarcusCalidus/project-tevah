import type { DesignParameterId, SectionId } from '../ids.ts';

export type DesignOption = string | number;

export interface DesignParameterDef {
  readonly id: DesignParameterId;
  /** Section 8: the design section the parameter belongs to. */
  readonly section: SectionId;
  /** Section 8: the options the player can choose. */
  readonly options: readonly DesignOption[];
  /** Section 8: the value as commanded. */
  readonly commanded: DesignOption;
}

/**
 * Section 8: every design parameter with its options and its commanded value, in the order of the
 * design sections (the entrance second, decision 91). Frozen throughout: the public surface exports it.
 */
export const DESIGN_PARAMETERS: readonly DesignParameterDef[] = Object.freeze(
  (
    [
      { id: 'hull_material', section: 'hull', options: ['resinous', 'any_wood'], commanded: 'resinous' },
      { id: 'hull_length', section: 'hull', options: [200, 250, 300, 350], commanded: 300 },
      { id: 'hull_width', section: 'hull', options: [40, 50, 60], commanded: 50 },
      { id: 'hull_height', section: 'hull', options: [20, 30, 40], commanded: 30 },
      { id: 'door_position', section: 'door', options: ['side', 'end', 'top'], commanded: 'side' },
      { id: 'deck_count', section: 'decks', options: [1, 2, 3, 4], commanded: 3 },
      { id: 'compartments_layout', section: 'compartments', options: ['compartments', 'open_holds'], commanded: 'compartments' },
      { id: 'coating_sides', section: 'coating', options: ['inside', 'outside', 'both'], commanded: 'both' },
      { id: 'window_gap', section: 'window', options: [1, 2, 3], commanded: 1 },
    ] as const satisfies readonly DesignParameterDef[]
  ).map((p) => Object.freeze({ ...p, options: Object.freeze([...p.options]) })),
);

/** Section 8: the length, width and height that give a size factor of 1. */
export const SIZE_REFERENCE = Object.freeze({ length: 300, width: 50, height: 30 } as const);

/** Section 8: `any_wood` multiplies every timber amount by this. */
export const ANY_WOOD_FACTOR = 0.85;
/** Section 8: `open_holds` multiplies the compartments' amount by this. */
export const OPEN_HOLDS_FACTOR = 0.4;
/** Section 8: coating one side only multiplies the coating's amount by this. */
export const ONE_SIDE_FACTOR = 0.5;
