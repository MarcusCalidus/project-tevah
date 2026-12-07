import { SKILL_DEFS } from './data/skills.ts';
import { STAGE_DEFS } from './data/stages.ts';
import { currentStage, designMissingFor, stageAmount, stageFinished, stageList } from './design.ts';
import { SKILLS } from './ids.ts';
import type { MaterialId, SectionId, SkillBranch, SkillId, StageId } from './ids.ts';
import type { GameState } from './types.ts';
import { canFocus } from './work.ts';

/*
 * Sections 6 and 7 of docs/tier1-rules.md: the progress of the skills and the stages as the player
 * may see it. Both engines read it here (the season engine through queries.ts, which re-exports it),
 * so each function takes only the fields it reads.
 */

export interface SkillInfo {
  readonly skill: SkillId;
  readonly branch: SkillBranch;
  readonly requires: SkillId | null;
  readonly cost: number;
  readonly points: number;
  readonly learned: boolean;
  /** Can be chosen as `focusSkill` now. */
  readonly canFocus: boolean;
}

/** Section 6: every skill with its progress and whether it can be the focus. */
export function skillStatus(state: Pick<GameState, 'skillPoints' | 'learned'>): SkillInfo[] {
  return SKILLS.map((skill) => ({
    skill,
    branch: SKILL_DEFS[skill].branch,
    requires: SKILL_DEFS[skill].requires,
    cost: SKILL_DEFS[skill].cost,
    points: state.skillPoints[skill],
    learned: state.learned.includes(skill),
    canFocus: canFocus(state, skill),
  }));
}

export interface StageInfo {
  readonly stage: StageId;
  readonly section: SectionId;
  readonly skill: SkillId;
  readonly material: MaterialId;
  /** `null` while its design section (or the hull) is not set. */
  readonly amount: number | null;
  readonly built: number;
  readonly finished: boolean;
  readonly current: boolean;
  /**
   * Section 8: the sections that must still be set before the stage can be worked on, the hull
   * first; empty once it can be. The frame waits for the hull and the entrance (decision 91).
   */
  readonly designMissing: readonly SectionId[];
}

/** Section 7: the stages of the current design, with their progress; `current` marks the stage being built. */
export function stageStatus(state: Pick<GameState, 'design' | 'built'>): StageInfo[] {
  const current = currentStage(state);
  return stageList(state.design).map((stage) => ({
    stage,
    section: STAGE_DEFS[stage].section,
    skill: STAGE_DEFS[stage].skill,
    material: STAGE_DEFS[stage].material,
    amount: stageAmount(state.design, stage),
    built: state.built[stage],
    finished: stageFinished(state, stage),
    current: stage === current,
    designMissing: designMissingFor(state.design, stage),
  }));
}
