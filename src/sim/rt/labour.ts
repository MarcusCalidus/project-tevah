import { HARVEST_FACTOR } from '../data/food.ts';
import { PRACTICE_PER_SEASON } from '../data/household.ts';
import { HAUL_LOAD, RT_WORK_FACTOR, SEASON_TICKS, WEAR_GRID } from '../data/rt.ts';
import { LEARNING_PER_MEMBER, SKILL_DEFS } from '../data/skills.ts';
import { TOOL_WEAR } from '../data/tools.ts';
import { BASE_WORK, BOIL_FACTOR, COAT_FACTOR, FARM_FACTOR, FELL_FACTOR, GATHER_FACTOR, HEW_FACTOR, JOIN_FACTOR, STORE_FACTOR, TASK_GROUP } from '../data/work.ts';
import type { DoingId, PracticeGroup, SkillId, TaskId, ToolSet } from '../ids.ts';
import type { GameState } from '../types.ts';
import { practiceMultiplier, skillFactor, teamFactor, toolFactor, unityFactorOf } from '../work.ts';
import type { WorkDoing } from './loops.ts';
import type { RtMember } from './types.ts';

/*
 * Rules section 9: work at a place is added tick by tick, so that a member who works a whole season
 * without a break does what tier 1 section 5 gives for a season, with the factors for practice, team,
 * unity, skill and tools, and without `travel` and `plan`. Practice, learning and wear count time at
 * work.
 */

/** The tier 1 task of each kind of work at a place. */
export const TASK_OF: Readonly<Partial<Record<DoingId, TaskId>>> = {
  fell: 'fell',
  hew: 'hew',
  join: 'join',
  gather_tar: 'gather_tar',
  boil_tar: 'boil_tar',
  coat: 'coat',
  sow: 'farm',
  tend: 'farm',
  reap: 'farm',
  store: 'store',
};

/** What the work of one tick reads of the state. */
export type WorkFactors = Pick<GameState, 'learned' | 'tools' | 'unity'>;

/**
 * Rules section 9: one tick of a member's `work` (tier 1 section 5): `10 × practice × team × unity ×
 * skill × tools`, times the tick engine's factor for the task (RT_WORK_FACTOR), divided by the ticks of
 * a season. A task's own factor (FELL_FACTOR and the others) multiplies it, as in tier 1.
 */
export function workPerTick(state: WorkFactors, practice: RtMember['practice'], task: TaskId, team: number): number {
  const group = TASK_GROUP[task];
  const points = group ? practice[group] : 0;
  const common = practiceMultiplier(points) * teamFactor(team) * unityFactorOf(state.unity) * skillFactor(state, task);
  return (BASE_WORK * RT_WORK_FACTOR[task] * common * toolFactor(state, task)) / SEASON_TICKS;
}

/**
 * Tier 1 section 5's table, tick by tick (rules section 9): what one tick of `rate` work (`workPerTick`)
 * yields at each kind of work, before any limit (the standing timber, a stock, the stage, a field):
 * logs felled, beams hewn, beams joined, raw tar gathered, pitch boiled, pitch coated, `sown` or
 * `tended` added, the crop reaped (HARVEST_FACTOR × the farming work), food stored. The tick
 * (members.ts) and the outlook of a role (outlook.ts) both take it from here.
 */
export function yieldOf(doing: WorkDoing, rate: number): number {
  switch (doing) {
    case 'fell':
      return FELL_FACTOR * rate;
    case 'hew':
      return HEW_FACTOR * rate;
    case 'join':
      return JOIN_FACTOR * rate;
    case 'coat':
      return COAT_FACTOR * rate;
    case 'gather_tar':
      return GATHER_FACTOR * rate;
    case 'boil_tar':
      return BOIL_FACTOR * rate;
    case 'sow':
    case 'tend':
      return FARM_FACTOR * rate;
    case 'reap':
      return HARVEST_FACTOR * (FARM_FACTOR * rate);
    case 'store':
      return STORE_FACTOR * rate;
  }
}

/**
 * Rules section 9: a load is HAUL_LOAD logs or raw tar times the factors for practice (the `haul`
 * group), unity and `log_sledges`. It has no team factor and no tools.
 */
export function loadSize(state: Pick<GameState, 'learned' | 'unity'>, practice: RtMember['practice']): number {
  return HAUL_LOAD * practiceMultiplier(practice.haul) * unityFactorOf(state.unity) * skillFactor(state, 'haul');
}

/**
 * Rules section 9: practice for `ticks` ticks of productive work in a group: PRACTICE_PER_SEASON
 * points for every SEASON_TICKS ticks. Points are kept as whole numbers of SEASON_TICKS-ths (rounded
 * to that grid each time), so that a level's threshold is reached exactly when its ticks are done.
 */
export function withPractice(practice: RtMember['practice'], group: PracticeGroup, ticks: number): RtMember['practice'] {
  const points = Math.round(practice[group] * SEASON_TICKS + ticks * PRACTICE_PER_SEASON) / SEASON_TICKS;
  return { ...practice, [group]: points };
}

/**
 * Rules section 9: learning points for `ticks` ticks of productive work at one of the skill's practice
 * tasks: LEARNING_PER_MEMBER for every SEASON_TICKS ticks, on the same grid as practice, so that a
 * skill is learned exactly when its cost in member-seasons is done.
 */
export function withLearning(points: Readonly<Record<SkillId, number>>, skill: SkillId, ticks: number): number {
  return Math.round(points[skill] * SEASON_TICKS + ticks * LEARNING_PER_MEMBER) / SEASON_TICKS;
}

/** Whether a task teaches the skill in focus (tier 1 section 6: one of its practice tasks). */
export function teaches(focus: SkillId | null, task: TaskId): focus is SkillId {
  return focus !== null && SKILL_DEFS[focus].practiceTasks.includes(task);
}

/**
 * Rules section 9 and tier 1 section 22: a set's condition after `ticks` ticks of productive work that
 * wears it (TOOL_WEAR a season), kept on the grid WEAR_GRID; never below 0.
 */
export function wornBy(condition: number, set: ToolSet, ticks: number): number {
  const step = Math.round((TOOL_WEAR[set] * WEAR_GRID) / SEASON_TICKS);
  return Math.max(0, (Math.round(condition * WEAR_GRID) - step * ticks) / WEAR_GRID);
}
