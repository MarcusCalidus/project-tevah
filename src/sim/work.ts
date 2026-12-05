import { PRACTICE_LEVELS } from './data/household.ts';
import {
  FELLING_CRAFT_FACTOR,
  HULL_COATING_FACTOR,
  JOINERY_FACTOR,
  LOG_SLEDGES_FACTOR,
  SCAFFOLDING_FACTOR,
  SKILL_DEFS,
} from './data/skills.ts';
import { UNITY_LEVELS } from './data/unity.ts';
import { COMFORT_COST, REST_COST, TALK_COST, TEAM_MAX, TEAM_STEP, TRAVEL_MIN, TRAVEL_STEP, WORSHIP_COST } from './data/work.ts';
import { COMFORT_SEASONS } from './data/unity.ts';
import { PREPARE_TOPICS, SKILLS, WORSHIP_FORMATS } from './ids.ts';
import type { MemberId, SkillId, TaskId, UnityWord } from './ids.ts';
import type { GameState, SeasonPlan } from './types.ts';
import { hasSkill } from './world.ts';

/** Section 3: practice level (0 to 3) for a number of practice points. */
export function practiceLevel(points: number): number {
  let level = 0;
  PRACTICE_LEVELS.forEach((l, k) => {
    if (points >= l.points) level = k;
  });
  return level;
}

/** Section 3: work multiplier for a number of practice points. */
export function practiceMultiplier(points: number): number {
  return PRACTICE_LEVELS[practiceLevel(points)]?.multiplier ?? 1;
}

/** Section 12: the word for a unity value. */
export function unityWordOf(unity: number): UnityWord {
  return (UNITY_LEVELS.find((l) => unity >= l.min) ?? UNITY_LEVELS[UNITY_LEVELS.length - 1])?.word ?? 'breaking';
}

/** Section 12: the work factor for a unity value. */
export function unityFactorOf(unity: number): number {
  return (UNITY_LEVELS.find((l) => unity >= l.min) ?? UNITY_LEVELS[UNITY_LEVELS.length - 1])?.factor ?? 1;
}

/** Section 12: the work factor that belongs to a unity word. */
export function unityFactorOfWord(word: UnityWord): number {
  return UNITY_LEVELS.find((l) => l.word === word)?.factor ?? 1;
}

/** Section 5: team factor for n members with the same task on the same hex. */
export function teamFactor(n: number): number {
  return Math.min(TEAM_MAX, 1 + TEAM_STEP * (n - 1));
}

/** Section 5: travel factor for path cost d (not used for `haul`). */
export function travelFactor(d: number): number {
  return Math.max(TRAVEL_MIN, 1 - TRAVEL_STEP * d);
}

/** Section 6: whether a skill can be chosen as focus now. */
export function canFocus(state: GameState, skill: SkillId): boolean {
  if (!SKILLS.includes(skill) || hasSkill(state, skill)) return false;
  const requires = SKILL_DEFS[skill].requires;
  return requires === null || hasSkill(state, requires);
}

/** Section 4: whether `comfort` is possible this season (one of the two seasons after a death). */
export function comfortPossible(state: GameState): boolean {
  return state.lamechDeathTurn >= 0 && state.turn > state.lamechDeathTurn && state.turn <= state.lamechDeathTurn + COMFORT_SEASONS;
}

/** The plan with every setting that is not possible this season switched off. */
export function normalizePlan(state: GameState, plan: SeasonPlan): SeasonPlan {
  const worship = plan.worship === 'none' || WORSHIP_FORMATS.includes(plan.worship) ? plan.worship : 'none';
  const prepareTopic =
    worship === 'prepare' && plan.prepareTopic !== null && PREPARE_TOPICS.includes(plan.prepareTopic) ? plan.prepareTopic : null;
  return {
    worship,
    prepareTopic,
    rest: plan.rest === true,
    talk: plan.talk === true && state.disagreement !== null,
    comfort: plan.comfort === true && comfortPossible(state),
    focusSkill: plan.focusSkill !== null && canFocus(state, plan.focusSkill) ? plan.focusSkill : null,
    orders: plan.orders,
  };
}

/** A plan with nothing set: no worship, no rest, everybody stays. */
export function emptyPlan(): SeasonPlan {
  return { worship: 'none', prepareTopic: null, rest: false, talk: false, comfort: false, focusSkill: null, orders: {} };
}

/** Section 5: the plan factor of one member (1 minus the costs of section 4). Expects a normalized plan. */
export function planFactor(state: GameState, plan: SeasonPlan, member: MemberId): number {
  let cost = 0;
  if (plan.worship !== 'none') cost += WORSHIP_COST;
  if (plan.rest) cost += REST_COST;
  if (plan.comfort) cost += COMFORT_COST;
  const d = state.disagreement;
  if (plan.talk && d && [d.a, d.b, `${d.a}_wife`, `${d.b}_wife`].includes(member)) cost += TALK_COST;
  return 1 - cost;
}

/** Section 6: the skill multiplier of a task. */
export function skillFactor(state: GameState, task: TaskId): number {
  switch (task) {
    case 'fell':
      return hasSkill(state, 'felling_craft') ? FELLING_CRAFT_FACTOR : 1;
    case 'haul':
      return hasSkill(state, 'log_sledges') ? LOG_SLEDGES_FACTOR : 1;
    case 'join':
      return (hasSkill(state, 'joinery') ? JOINERY_FACTOR : 1) * (hasSkill(state, 'scaffolding') ? SCAFFOLDING_FACTOR : 1);
    case 'coat':
      return hasSkill(state, 'hull_coating') ? HULL_COATING_FACTOR : 1;
    default:
      return 1;
  }
}
