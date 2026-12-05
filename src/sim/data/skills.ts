import type { SkillBranch, SkillId, TaskId } from '../ids.ts';

export interface SkillDef {
  /** Section 6: the skill that must be learned first, or `null`. */
  readonly requires: SkillId | null;
  /** Section 6: tasks that give a learning point while this skill is the focus. */
  readonly practiceTasks: readonly TaskId[];
  /** Section 6: learning points needed. */
  readonly cost: number;
  /** Section 6: branch of the skill tree. */
  readonly branch: SkillBranch;
}

/** Section 6: the ten skills. */
export const SKILL_DEFS: Readonly<Record<SkillId, SkillDef>> = {
  carpentry: { requires: null, practiceTasks: ['hew'], cost: 6, branch: 'building' },
  joinery: { requires: 'carpentry', practiceTasks: ['hew', 'join'], cost: 14, branch: 'building' },
  scaffolding: { requires: 'joinery', practiceTasks: ['join', 'hew'], cost: 18, branch: 'building' },
  felling_craft: { requires: null, practiceTasks: ['fell'], cost: 8, branch: 'timber' },
  log_sledges: { requires: 'felling_craft', practiceTasks: ['haul'], cost: 12, branch: 'timber' },
  tar_boiling: { requires: null, practiceTasks: ['gather_tar'], cost: 8, branch: 'tar' },
  hull_coating: { requires: 'tar_boiling', practiceTasks: ['boil_tar', 'coat'], cost: 12, branch: 'tar' },
  field_care: { requires: null, practiceTasks: ['farm'], cost: 8, branch: 'food' },
  food_drying: { requires: 'field_care', practiceTasks: ['farm'], cost: 10, branch: 'food' },
  store_keeping: { requires: 'food_drying', practiceTasks: ['store'], cost: 12, branch: 'food' },
};

/** Section 6: learning points per member doing a practice task of the focus skill. */
export const LEARNING_PER_MEMBER = 1;

/** Section 6: `fell` × this with `felling_craft`. */
export const FELLING_CRAFT_FACTOR = 1.25;
/** Section 6: `haul` × this with `log_sledges`. */
export const LOG_SLEDGES_FACTOR = 1.4;
/** Section 6: `join` × this with `joinery`. */
export const JOINERY_FACTOR = 1.2;
/** Section 6: `join` × this with `scaffolding`, on top of joinery. */
export const SCAFFOLDING_FACTOR = 1.15;
/** Section 6: `coat` × this with `hull_coating`. */
export const HULL_COATING_FACTOR = 1.25;
/** Sections 6 and 9: crop × this with `field_care`. */
export const FIELD_CARE_FACTOR = 1.25;
