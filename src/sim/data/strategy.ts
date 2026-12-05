import type { SkillId, WorshipFormat } from '../ids.ts';

/*
 * Tuning of the reference strategy (a careful player used by tests, fixtures and the campaign
 * harness). These are not rules of the game; they live here so that every number has one place.
 */

/** Worship formats in turn, one per season, so the format always differs from last season's. */
export const REFERENCE_WORSHIP_CYCLE: readonly WorshipFormat[] = ['account', 'retell', 'prayer', 'prepare'];

/** Skills in the order the reference strategy prefers them as focus. Scaffolding must come before deck_3. */
export const REFERENCE_SKILL_PRIORITY: readonly SkillId[] = [
  'carpentry',
  'joinery',
  'scaffolding',
  'felling_craft',
  'log_sledges',
  'field_care',
  'tar_boiling',
  'hull_coating',
  'food_drying',
  'store_keeping',
];

/** Food the reference strategy aims to harvest per year in normal years, less half the voyage stores … */
export const REFERENCE_HARVEST_TARGET = 70;
/** … but at least this much. */
export const REFERENCE_HARVEST_MIN = 45;
/** Food kept in the larder (not stored) before the final phase. */
export const REFERENCE_LARDER_KEEP = 70;
/** Margin over the full voyage stores that the final phase aims for. */
export const REFERENCE_STORES_MARGIN = 30;
/** Most fields farmed in a year. */
export const REFERENCE_MAX_FIELDS = 4;
/** Farmers per field when sowing and tending. */
export const REFERENCE_FARMERS_PER_FIELD = 2;
/** Most farmers per field at harvest. */
export const REFERENCE_MAX_HARVESTERS = 4;
/** Most members storing food in one season. */
export const REFERENCE_MAX_STORERS = 3;
/** Members on the tar work while the timber stages are built. */
export const REFERENCE_TAR_WORKERS = 2;
/** Members kept on timber while the coating is built and beams are still short. */
export const REFERENCE_TIMBER_WORKERS_LATE = 2;
/** Smallest stock worth a member's season (logs, beams, tar, pitch, food). */
export const REFERENCE_MIN_BATCH = 3;
/** Weight of unexplored places when choosing where to explore. */
export const REFERENCE_EXPLORE_WEIGHTS = { settlement: 6, tarpit: 4, forest: 1 } as const;
/** Steps beyond an explore's radius over which an unexplored place still draws the explorer (its pull fades to 0). */
export const REFERENCE_EXPLORE_REACH = 10;
/** Known reachable timber below which the reference strategy explores for more forest. */
export const REFERENCE_TIMBER_KNOWN_MIN = 600;
