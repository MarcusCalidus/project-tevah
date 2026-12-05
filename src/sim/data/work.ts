import type { PracticeGroup, TaskId } from '../ids.ts';

/** Section 5: base work of one member in one season. */
export const BASE_WORK = 10;

/** Section 5: team factor `1 + TEAM_STEP × (n − 1)`, at most TEAM_MAX. */
export const TEAM_STEP = 0.1;
/** Section 5: upper limit of the team factor. */
export const TEAM_MAX = 1.3;

/** Section 5: travel factor `1 − TRAVEL_STEP × d`, at least TRAVEL_MIN (every task but `haul`). */
export const TRAVEL_STEP = 0.02;
/** Section 5: lower limit of the travel factor. */
export const TRAVEL_MIN = 0.5;

/** Section 5: `haul` brings `HAUL_BASE × … ÷ (1 + HAUL_DISTANCE × d)` units. */
export const HAUL_BASE = 30;
/** Section 5: distance divisor of `haul`. */
export const HAUL_DISTANCE = 0.25;

/** Section 5: `join` builds JOIN_FACTOR × work beams into the current timber stage. */
export const JOIN_FACTOR = 0.8;
/** Section 5: `gather_tar` yields GATHER_FACTOR × work raw tar. */
export const GATHER_FACTOR = 0.6;
/** Section 5: `boil_tar` turns BOIL_FACTOR × work raw tar into pitch. */
export const BOIL_FACTOR = 0.8;
/** Section 5: `coat` applies COAT_FACTOR × work pitch. */
export const COAT_FACTOR = 0.6;
/** Section 5: `store` turns STORE_FACTOR × work larder food into ark stores. */
export const STORE_FACTOR = 1.5;
/** Section 5: `hew` turns HEW_FACTOR × work logs into beams (one beam per log). */
export const HEW_FACTOR = 1;
/** Section 5: `fell` yields FELL_FACTOR × work logs. */
export const FELL_FACTOR = 1;
/** Section 9: `farm` adds FARM_FACTOR × work to `sown` or `tended`. */
export const FARM_FACTOR = 1;

/** Section 4: share of work that a worship evening costs. */
export const WORSHIP_COST = 0.04;
/** Section 4: share of work that rest days cost. */
export const REST_COST = 0.06;
/** Section 4: share of work that talking a disagreement through costs each of the four members of the two couples. */
export const TALK_COST = 0.2;
/** Section 4: share of work that comfort after a death costs. */
export const COMFORT_COST = 0.05;

/** Section 3: the practice group of each task (`null`: the task gives no practice). */
export const TASK_GROUP: Readonly<Record<TaskId, PracticeGroup | null>> = {
  fell: 'fell',
  haul: 'haul',
  hew: 'hew',
  join: 'join',
  gather_tar: 'tar',
  boil_tar: 'tar',
  coat: 'tar',
  farm: 'farm',
  store: 'store',
  explore: null,
  warn: null,
  visit_smith: null,
  stay: null,
};

/**
 * Section 16: the order in which tasks are resolved. Section 16 does not list `visit_smith`
 * (section 22 came later); it comes last, so the smith is paid from the larder after the harvest
 * and the storing of the same season, and repairs the tools after the season's wear.
 */
export const TASK_ORDER: readonly TaskId[] = [
  'explore',
  'fell',
  'gather_tar',
  'haul',
  'hew',
  'boil_tar',
  'join',
  'coat',
  'farm',
  'store',
  'warn',
  'visit_smith',
];
