import type { RoleId, SkillId, TaskId, TerrainId } from '../ids.ts';
import { PREPARED_SEASONS } from './unity.ts';
import { BASE_WORK, FELL_FACTOR } from './work.ts';

/*
 * Rule values of the engine in real time (steps 18 to 20). Section numbers refer to docs/rtwp-rules.md.
 * Every number is provisional and is tuned by the balance pass (rules section 19).
 */

/** Section 1: the simulation advances in ticks of one tenth of a second of game time. */
export const TICKS_PER_SECOND = 10;
/**
 * Section 1 (decision 192, which replaces the 30 seconds of decision 168): a season lasts 60 seconds at
 * 1×, a year four minutes. What the rules give for a season (a member's work, sowing, growth, meals,
 * spoilage, wear, practice, regrowth) stays the same for a season and so is half as much a tick; what
 * they give in seasons (the alert's window, the calendar of comings home, the comfort's stay, how long a
 * region stays unsafe, the restore points) stays in seasons; what they give in seconds (walking, a
 * warning, the evening, the rest, a talk) stays in seconds.
 */
export const SEASON_SECONDS = 60;
/** Section 1: the ticks of one season (600), from the two values above. */
export const SEASON_TICKS = TICKS_PER_SECOND * SEASON_SECONDS;

/** Section 2: a hex is 20 m across (flat side to flat side), in millimetres. */
export const HEX_MM = 20000;
/** Section 2: the distance between the centres of two rows of hexes, 20 m × √3 ÷ 2, as a whole number of millimetres. */
export const ROW_MM = 17321;
/** Section 2: a hex's radius (centre to corner), 20 m ÷ √3, as a whole number of millimetres. The map's north edge lies this far above the first row's centres. */
export const HEX_RADIUS_MM = 11547;

/** Section 3: a member walks 4 m a second on open ground: 400 mm a tick. */
export const WALK_MM_PER_TICK = 400;
/**
 * Section 3: the walking pace on each terrain, as a share of WALK_MM_PER_TICK: 0.85 in a wood, 0.75
 * on a hill and at a ford, 1 on open ground; `null` where nobody walks (water).
 */
export const PACE: Readonly<Record<TerrainId, number | null>> = {
  plain: 1,
  field: 1,
  forest: 0.85,
  hill: 0.75,
  water: null,
  ford: 0.75,
  tarpit: 1,
  settlement: 1,
  home: 1,
  ark: 1,
};
/** Section 3: the pace with a load, as a factor on the terrain's pace. */
export const LOADED_PACE = 0.9;
/** Section 3: the pace of a member hurrying home after a recall, as a factor on the terrain's pace. */
export const HURRY_PACE = 1.5;

/** Section 2: land within 40 m of a member is explored as the member walks. */
export const SIGHT_MM = 40000;
/** Sections 2 and 6: an `explore` order explores everything within 80 m of its target. */
export const EXPLORE_REACH_MM = 80000;

/** Section 11: a `threatened` region becomes `unsafe` at the end of the second season after the alert. */
export const THREAT_WINDOW_SEASONS = 2;

/*
 * Step 19: roles, zones, loads.
 */

/** Section 4: the reach of a zone in a wood: it takes in the land whose centre lies within 50 m of its point. */
export const WOOD_ZONE_REACH_MM = 50000;
/** Section 4: the reach of a zone of fields: 60 m. */
export const FIELD_ZONE_REACH_MM = 60000;
/**
 * Section 4: a tar pit's zone is its whole group. The lead's contract leaves open which group a point
 * names: every group with a pit whose centre lies within this reach of the point (the reach of a zone
 * in a wood). The game's two groups lie far apart, so a point names one at most.
 */
export const TAR_ZONE_REACH_MM = 50000;
/**
 * Section 4: a hauler's zone ("a zone may say where from") takes in the piles within this reach of
 * its point. The rules give no reach for it; this is the reach of a zone in a wood, where most piles lie.
 */
export const HAUL_ZONE_REACH_MM = 50000;

/**
 * Decision 193 (section 3): the longest line a member walks straight across a zone. Both ends lie in
 * the zone, so no farther apart than twice the largest reach of a zone with land of its own (wood, tar,
 * fields: a hauler walks the ways); a saved line longer than this is refused.
 */
export const LINE_MAX_MM = 2 * Math.max(WOOD_ZONE_REACH_MM, TAR_ZONE_REACH_MM, FIELD_ZONE_REACH_MM);

/** Section 4: whether a role works in a zone: `needed`, `optional` (the hauler), `fields` (the farmer, the household's fields when none is given), or `none`. */
export const ROLE_ZONE: Readonly<Record<RoleId, 'needed' | 'optional' | 'fields' | 'none'>> = {
  feller: 'needed',
  hauler: 'optional',
  hewer: 'none',
  joiner: 'none',
  tar_gatherer: 'needed',
  pitch_worker: 'none',
  farmer: 'fields',
  storekeeper: 'none',
};

/** Section 4: the skill a role can be given once (`storekeeper` also needs the compartments finished). */
export const ROLE_SKILL: Readonly<Record<RoleId, SkillId | null>> = {
  feller: null,
  hauler: null,
  hewer: null,
  joiner: 'carpentry',
  tar_gatherer: null,
  pitch_worker: 'tar_boiling',
  farmer: null,
  storekeeper: 'food_drying',
};

/**
 * Section 9 (the lead's balance of step 22b): the tick engine's own factor on the work of a task at a
 * place, on top of tier 1 section 5's rate: a member who works a whole season does this many times
 * what tier 1 gives for a season. 1.5 for every task but farming, which stays at tier 1's rate, so
 * that one farmer brings tier 1's crop and the household needs its farmers (balance pass 4,
 * `docs/balance/2026-12-08-fourth-pass-proposals.md`: with 3 for the tar's tasks all the pitch was
 * boiled before the coating's skill could be learned, and with 1.5 for farming the build ran short).
 * Only the tasks worked at a place read it (`fell`, `hew`, `join`, `gather_tar`, `boil_tar`, `coat`,
 * `farm`, `store`); a hauler's load is HAUL_LOAD, and an errand is no work. Each value is exact in
 * binary, so the work of a season stays exact.
 * The entries for `haul`, `explore`, `warn`, `visit_smith` and `stay` are read by no rule: they stand
 * because the table is keyed by every task (a narrower key would need its own type of task), and the
 * campaign harness's copy (tools/campaign/rt-rules.ts) and its test compare the whole table.
 */
export const RT_WORK_FACTOR: Readonly<Record<TaskId, number>> = {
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
};

/**
 * Section 9: a load is 45 logs or 45 raw tar, times the factors for practice, unity and `log_sledges`;
 * it has no team factor (30 until the lead's balance of step 22b).
 */
export const HAUL_LOAD = 45;
/** Section 8 (the lead's contract for step 19): what a farmer carries home from the bundled crop in one walk. */
export const CROP_LOAD = 30;
/** Section 5: the food a storekeeper (and a farmer who stores) keeps in the larder for the household's meal and the smith. */
export const STORE_RESERVE = 20;
/**
 * Section 5 (decision 203; a game assumption of the engine in real time): the ticks a storing load is
 * sized short by, near a moment the member must be elsewhere, for the tick in which they arrive at the
 * ark (they work from the next) and the tick in which the last of the load goes in.
 */
export const STORE_SLACK_TICKS = 2;
/**
 * Section 7 (decision 204; a game assumption of the engine in real time): the most seasons after the one
 * under way that the answer to "what would this stay cost" plays: comfort's two seasons, the walk home
 * and a margin.
 */
export const STAY_HORIZON_SEASONS = 6;

/**
 * Section 5 (the lead's reading of 2026-12-07): a feller goes first to the nearest piece of its zone
 * that holds at least a season's work for one member without practice (tier 1 section 5:
 * BASE_WORK × FELL_FACTOR logs, times the tick engine's factor for `fell`, so it follows the balance
 * pass), and stays there until it is felled bare; only when no piece holds that much, to the nearest
 * with any timber. So a feller does not walk for the regrowth of a log or two.
 */
export const FELL_MIN_LOGS = BASE_WORK * FELL_FACTOR * RT_WORK_FACTOR.fell;

/**
 * Section 9: a set of tools' condition is kept on a grid of 1 ÷ 3000 of a point, so that a tick's wear
 * (tier 1 section 22: 1 or 0.8 a season, divided by the ticks of a season) is a whole number of steps
 * (5 and 4 at 600 ticks a season) and a season's wear comes out exactly.
 */
export const WEAR_GRID = 3000;

/*
 * Step 20: direct orders, the standing routine, unity.
 */

/** Section 6 (the lead's contract for step 20): a warning lasts 10 seconds at the settlement's edge. */
export const WARN_TICKS = 10 * TICKS_PER_SECOND;

/** Section 7 (decision 170): with the evening arranged or rest days on, the family comes home every 12 seasons (three years). */
export const COMING_HOME_SEASONS = 12;
/**
 * Section 7 (the lead's reading of 2026-12-08, for the maintainer): every coming home after the first
 * is due at the start of the `fallow` season of every third year, a fixed calendar: the season indices
 * 11, 23, 35 and so on (this value, plus COMING_HOME_SEASONS at a time). The fields need nothing then,
 * so the family never stays home through a sowing.
 */
export const COMING_HOME_FIRST_SEASON = 11;
/**
 * Section 7 (the lead's reading of 2026-12-08): after a stay that was held late (put off) or was an
 * evening arranged later, the next date on the calendar is skipped when it falls less than this many
 * seasons after the stay's end, and the one after it holds.
 */
export const COMING_HOME_GAP_SEASONS = 4;
/** Section 7: the worship evening takes 12 seconds. */
export const EVENING_TICKS = 12 * TICKS_PER_SECOND;
/**
 * Section 7 (decision 171; the lead's reading of 2026-12-08): with rest days on, the family rests at
 * home for 17 seconds after the evening, so that the evening and the rest together (290 ticks) end
 * before the `sowing` season begins when the evening began on time at the start of `fallow`. In
 * seconds, by decision 192 ("what the rules give in seconds stays"): a season of 600 ticks leaves 310
 * ticks of `fallow` after the stay.
 */
export const REST_TICKS = 17 * TICKS_PER_SECOND;
/** Section 7 (decision 173): the two couples sit together for 20 seconds to talk a disagreement through. */
export const TALK_TICKS = 20 * TICKS_PER_SECOND;
/** Section 7 (decision 173): after Lamech's death the family stays together for two seasons, counted from when the last one is home. */
export const COMFORT_STAY_SEASONS = 2;
/**
 * Section 7: an evening with `prepare` makes the household prepared for its topic for the 48 seasons
 * after it: tier 1's four seasons (PREPARED_SEASONS) times the span between two comings home.
 */
export const PREPARED_SPAN_SEASONS = PREPARED_SEASONS * COMING_HOME_SEASONS;

/**
 * Section 12: a member counts as working near a settlement when they worked within 40 m of one in a
 * season (tier 1's two steps of 20 m): the centre of the hex they worked in lies within this reach of
 * a settlement's centre.
 */
export const SETTLEMENT_NEAR_MM = 40000;

/*
 * Step 21: restore points.
 */

/** Section 13: the game keeps the state at the start of each of the last four seasons (and of every year, for good). */
export const RESTORE_SEASONS = 4;
/**
 * Section 13: after `food_out` or `unity_lost` the panel offers, beside the start of that season, the
 * start of this year and of the year before: this many years' starts, counted back from this one
 * (since the review of step 21 also after `member_in_danger`, from the year returned into).
 */
export const OFFERED_YEARS = 2;

/**
 * Section 18 (the review of step 21, the lead's decision of 2026-12-08): the latest tick a saved state
 * may stand at: a thousand years of four seasons. No campaign comes near it (the building took perhaps
 * 40 to 50 years); it keeps every count of ticks, and of thousandths of a tick, exact, and refuses a
 * save whose tick no campaign can reach. A game assumption.
 */
export const RT_TICK_LIMIT = 1000 * 4 * SEASON_TICKS;

/**
 * Not a rule: tuning of the careful players. The harvest a careful player aims for is what the
 * household eats from one harvest to the next (with the larder's spoilage), times this margin: the
 * season engine's reference strategy (strategy.ts) and the careful player in ticks of the campaign
 * harness (tools/campaign/rt-policy.ts, which copies it in rt-rules.ts). Kept here since step 32a, so
 * that it outlives the season engine; data/strategy.ts takes it from here.
 */
export const REFERENCE_FOOD_MARGIN = 1.25;
