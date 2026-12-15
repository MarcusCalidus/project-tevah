import type { RtRoleId, SkillId, TaskId } from '../../src/sim/index.ts';

/*
 * The rule values the careful player of the engine in ticks reasons with, as a player knows them from the rules
 * (docs/rtwp-rules.md and docs/tier1-rules.md). The harness imports only `src/sim/index.ts` (docs/development.md, the
 * lint rule of layers), which does not export the values of `src/sim/data/`, so each is written here once, under the
 * name it has there. `tests/unit/campaign/rt-rules.test.ts` holds every one to its source: when the balance pass changes
 * a value, that test fails until this copy follows. Nothing here is a tuning of the policy's own.
 */
export const RULES = Object.freeze({
  /** data/work.ts: a member's work in a season, before the factors. */
  BASE_WORK: 10,
  /** data/work.ts: what one unit of work gives, by task. */
  FELL_FACTOR: 1,
  HEW_FACTOR: 1,
  JOIN_FACTOR: 0.8,
  GATHER_FACTOR: 0.6,
  BOIL_FACTOR: 0.8,
  COAT_FACTOR: 0.6,
  STORE_FACTOR: 1.5,
  /** data/rt.ts: a load is 45 logs or raw tar (before practice, unity and sledges). */
  HAUL_LOAD: 45,
  /** data/rt.ts: the walking pace on open ground, in millimetres a tick. */
  WALK_MM_PER_TICK: 400,
  /** data/rt.ts: the pace with a load, a factor on the terrain's pace. */
  LOADED_PACE: 0.9,
  /** data/rt.ts: what a storekeeper leaves in the larder for the meal and the smith. */
  STORE_RESERVE: 20,
  /** data/rt.ts: the reach of a zone in a wood and at a tar pit. */
  WOOD_ZONE_REACH_MM: 50000,
  TAR_ZONE_REACH_MM: 50000,
  /** data/rt.ts: the reach of a zone of fields. */
  FIELD_ZONE_REACH_MM: 60000,
  /** data/rt.ts: the worship evening takes this many ticks. */
  EVENING_TICKS: 120,
  /** data/rt.ts: the two couples sit together this many ticks to talk a disagreement through. */
  TALK_TICKS: 200,
  /** data/rt.ts: an `explore` order explores everything within this reach of its point. */
  EXPLORE_REACH_MM: 80000,
  /** data/food.ts: the household eats this much at each season's end. */
  FOOD_PER_SEASON: 8,
  /** data/food.ts: the share of the larder and the stores that spoils at each season's end, without and with `store_keeping`. */
  LARDER_SPOILAGE: 0.1,
  LARDER_SPOILAGE_KEPT: 0.06,
  STORES_SPOILAGE: 0.04,
  STORES_SPOILAGE_KEPT: 0.015,
  /** data/food.ts: the most a field can be sown. */
  SOWN_MAX: 20,
  /** data/skills.ts: the crop's factor once `field_care` is learned. */
  FIELD_CARE_FACTOR: 1.25,
  /** data/work.ts: what one unit of work adds to a field's sown or tended. */
  FARM_FACTOR: 1,
  /** data/work.ts: the team factor `1 + TEAM_STEP × (n − 1)`, at most TEAM_MAX. */
  TEAM_STEP: 0.1,
  TEAM_MAX: 1.3,
  /** data/food.ts: in `harvest` a unit of work reaps this much of the crop. */
  HARVEST_FACTOR: 3,
  /** data/food.ts: what the ark's stores must hold for the end of tier 1. */
  STORES_TARGET: 240,
  /** data/tools.ts: the smith's price for one set, in food. */
  SMITH_PRICE: 6,
  /** data/warning.ts: a year that begins after this many seasons without a warning visit shows the reminder. */
  WARN_REMINDER_SEASONS: 4,
  /** data/rt.ts (step 32a; it was data/strategy.ts's): a careful player aims for a harvest of a year's need times this margin. */
  REFERENCE_FOOD_MARGIN: 1.25,
});

/**
 * data/rt.ts (decision 192, the lead's balance of step 22b): the tick engine's own factor on the work of a task at a
 * place, on top of BASE_WORK and the task's factor above: a member who works a whole season at `fell` fells
 * BASE_WORK × RT_WORK_FACTOR.fell × FELL_FACTOR logs. A hauler's load is HAUL_LOAD and has no such factor.
 */
export const RT_WORK_FACTOR: Readonly<Record<TaskId, number>> = Object.freeze({
  fell: 1.5,
  haul: 1.5,
  hew: 1.5,
  join: 1.5,
  gather_tar: 1.5,
  boil_tar: 1.5,
  coat: 1.5,
  farm: 1,
  store: 1.5,
  explore: 1.5,
  warn: 1.5,
  visit_smith: 1.5,
  stay: 1.5,
});

/** What one member does in a whole season at `task`, before practice, team, skills and tools: BASE_WORK × RT_WORK_FACTOR. */
export function seasonWork(task: TaskId): number {
  return RULES.BASE_WORK * RT_WORK_FACTOR[task];
}

/**
 * Not a rule value: what one member of a line brings in a member-season, as a share of a season's work at its task
 * (`seasonWork` × the task's factor), measured on the bench (`node tools/campaign/bench.ts`, 2026-12-08, candidate A,
 * 16 seasons a case): a feller of the near wood's chain 13.0 logs of 15 (walks to the pieces and home), a hewer alone
 * 14.1 of 15, a joiner alone 11.3 of 12, a tar gatherer of the nearest pit's chain 7.6 of 9, a pitch worker alone
 * 11.3 of 12 (the routine's evenings and rest in each). The careful player shares members out by it (`workLeft`);
 * `tests/unit/campaign/rt-bench.test.ts` holds it to the bench.
 */
export const LINE_SHARE = Object.freeze({ feller: 0.87, hewer: 0.94, joiner: 0.94, tar_gatherer: 0.85, pitch_worker: 0.94 });

/** data/skills.ts: the tasks that give a skill its learning points while it is the focus. */
export const SKILL_PRACTICE: Readonly<Record<SkillId, readonly TaskId[]>> = Object.freeze({
  carpentry: ['hew'],
  joinery: ['hew', 'join'],
  scaffolding: ['join', 'hew'],
  felling_craft: ['fell'],
  log_sledges: ['haul'],
  tar_boiling: ['gather_tar'],
  hull_coating: ['boil_tar', 'coat'],
  field_care: ['farm'],
  food_drying: ['farm'],
  store_keeping: ['store'],
});

/**
 * docs/rtwp-rules.md section 5: the tasks a role's loop does (its first task, then the later lines that are work): a
 * feller hauls from its piles when its zone is bare, a joiner hews while nothing can be joined, a pitch worker boils
 * while the coating is not under way, a farmer stores or hews in `fallow`.
 */
export const ROLE_TASKS: Readonly<Record<RtRoleId, readonly TaskId[]>> = Object.freeze({
  feller: ['fell', 'haul'],
  hauler: ['haul'],
  hewer: ['hew'],
  joiner: ['join', 'hew'],
  tar_gatherer: ['gather_tar'],
  pitch_worker: ['boil_tar', 'coat'],
  farmer: ['farm', 'store', 'hew'],
  storekeeper: ['store'],
});
