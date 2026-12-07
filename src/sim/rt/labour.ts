import { PRACTICE_PER_SEASON } from '../data/household.ts';
import { HAUL_LOAD, SEASON_TICKS } from '../data/rt.ts';
import { BASE_WORK, TASK_GROUP } from '../data/work.ts';
import type { DoingId, PracticeGroup, TaskId } from '../ids.ts';
import type { GameState } from '../types.ts';
import { practiceMultiplier, skillFactor, teamFactor, toolFactor, unityFactorOf } from '../work.ts';
import type { RtMember } from './types.ts';

/*
 * Rules section 9: work at a place is added tick by tick, so that a member who works a whole season
 * without a break does what tier 1 section 5 gives for a season, with the factors for practice, team,
 * unity, skill and tools, and without `travel` and `plan`. Practice counts time at work.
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
 * skill × tools`, divided by the ticks of a season. A task's own factor (FELL_FACTOR and the others)
 * multiplies it, as in tier 1.
 */
export function workPerTick(state: WorkFactors, practice: RtMember['practice'], task: TaskId, team: number): number {
  const group = TASK_GROUP[task];
  const points = group ? practice[group] : 0;
  const common = practiceMultiplier(points) * teamFactor(team) * unityFactorOf(state.unity) * skillFactor(state, task);
  return (BASE_WORK * common * toolFactor(state, task)) / SEASON_TICKS;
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
