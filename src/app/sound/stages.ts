import { CATALOG } from '../../audio/catalog.ts';
import type { BuildPhase } from '../../audio/catalog.ts';
import type { StageId } from '../../sim/index.ts';

/**
 * Which phase of the build (and so which piece to plan and build to, `src/audio/catalog.ts`) each stage of the ark belongs
 * to (`docs/tier1-rules.md` section 7). The entrance has no piece of its own and takes the frame's (the lead's reading, docs/development.md "Readings" 4; it is part of the frame's
 * building: the walls go up with the opening left out, decision 91); the four deck stages are one phase.
 */
export const PHASE_OF_STAGE: Readonly<Record<StageId, BuildPhase>> = {
  frame: 'frame',
  door: 'frame',
  deck_1: 'decks',
  deck_2: 'decks',
  deck_3: 'decks',
  deck_4: 'decks',
  compartments: 'compartments',
  coating: 'coating',
  window: 'window',
};

/** What the interface says about the ark's building: the stage that is under way (null when every stage is finished) and whether any has been begun. */
export interface BuildState {
  readonly id: string | null;
  /** What each stage holds, as the view says (`built` material and `finished`); whether any stage was begun is worked out here, not in the interface. */
  readonly stages: readonly { readonly built: number; readonly finished: boolean }[];
}

/** Whether any stage of the ark has been begun. */
export const begun = (build: BuildState): boolean => build.stages.some((stage) => stage.built > 0 || stage.finished);

/**
 * The phase now (the lead's readings 3 and 5): before any stage is begun `before_frame` (felling and hewing); with every stage finished and the stores still to
 * be brought in `stores`; otherwise the phase of the stage under way. Nothing for a stage the table does not know.
 */
export function phaseOf(build: BuildState): BuildPhase | undefined {
  if (!begun(build)) return 'before_frame';
  if (build.id === null) return 'stores';
  return Object.hasOwn(PHASE_OF_STAGE, build.id) ? PHASE_OF_STAGE[build.id as StageId] : undefined;
}

/** The catalog's piece for a phase. */
export function pieceOfPhase(phase: BuildPhase): string | undefined {
  return CATALOG.find((entry) => entry.phase === phase)?.id;
}
