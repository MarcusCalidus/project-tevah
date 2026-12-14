/**
 * Every id the simulation core uses or emits, as constant arrays. Other layers
 * use these lists to prove that each id has a text in every language.
 * Ids are lowercase words joined by `_`. Section numbers refer to docs/tier1-rules.md.
 */

/** Section 3: the eight members of the household. */
export const MEMBERS = Object.freeze([
  'noah',
  'noah_wife',
  'shem',
  'shem_wife',
  'ham',
  'ham_wife',
  'japheth',
  'japheth_wife',
] as const);
export type MemberId = (typeof MEMBERS)[number];

/** Section 12: the husbands, whose ids name the couples in a disagreement. */
export const HUSBANDS = Object.freeze(['noah', 'shem', 'ham', 'japheth'] as const);
export type HusbandId = (typeof HUSBANDS)[number];

/** Section 2: terrain kinds. */
export const TERRAINS = Object.freeze([
  'plain',
  'field',
  'forest',
  'hill',
  'water',
  'ford',
  'tarpit',
  'settlement',
  'home',
  'ark',
] as const);
export type TerrainId = (typeof TERRAINS)[number];

/** Section 2: the nine regions of the map. */
export const REGIONS = Object.freeze([
  'home_valley',
  'western_woods',
  'northern_hills',
  'southern_hills',
  'upper_river',
  'lower_river',
  'river_bend',
  'eastern_plain',
  'far_uplands',
] as const);
export type RegionId = (typeof REGIONS)[number];

/** Section 11: the states of a region. */
export const REGION_STATUSES = Object.freeze(['safe', 'threatened', 'unsafe'] as const);
export type RegionStatus = (typeof REGION_STATUSES)[number];

/** Section 1: the four seasons of a year, in order. */
export const SEASONS = Object.freeze(['sowing', 'growing', 'harvest', 'fallow'] as const);
export type SeasonId = (typeof SEASONS)[number];

/** Section 5: the tasks a member can be given. */
export const TASKS = Object.freeze([
  'fell',
  'haul',
  'hew',
  'join',
  'gather_tar',
  'boil_tar',
  'coat',
  'farm',
  'store',
  'explore',
  'warn',
  'visit_smith',
  'stay',
] as const);
export type TaskId = (typeof TASKS)[number];

/** Section 22: the household's two sets of tools: felling tools (axes, for `fell`) and shaping tools (adzes and mallets, for `hew` and `join`). */
export const TOOL_SETS = Object.freeze(['felling', 'shaping'] as const);
export type ToolSet = (typeof TOOL_SETS)[number];

/** Section 22: the words for the condition of a set of tools. */
export const TOOL_CONDITIONS = Object.freeze(['sharp', 'worn', 'blunt'] as const);
export type ToolCondition = (typeof TOOL_CONDITIONS)[number];

/** Section 3: the practice groups. */
export const PRACTICE_GROUPS = Object.freeze(['fell', 'haul', 'hew', 'join', 'tar', 'farm', 'store'] as const);
export type PracticeGroup = (typeof PRACTICE_GROUPS)[number];

/** Section 5: what a `haul` order carries. */
export const CARGOS = Object.freeze(['logs', 'raw_tar'] as const);
export type Cargo = (typeof CARGOS)[number];

/** Sections 5, 9 and 10: the stocks the household keeps. */
export const RESOURCES = Object.freeze(['logs', 'beams', 'raw_tar', 'pitch', 'larder', 'stores'] as const);
export type ResourceId = (typeof RESOURCES)[number];

/** Section 7: the materials built into stages. */
export const MATERIALS = Object.freeze(['beams', 'pitch'] as const);
export type MaterialId = (typeof MATERIALS)[number];

/** Section 6: the ten skills. */
export const SKILLS = Object.freeze([
  'carpentry',
  'joinery',
  'scaffolding',
  'felling_craft',
  'log_sledges',
  'tar_boiling',
  'hull_coating',
  'field_care',
  'food_drying',
  'store_keeping',
] as const);
export type SkillId = (typeof SKILLS)[number];

/** Section 6: the four branches of the skill tree, drawn left to right. */
export const SKILL_BRANCHES = Object.freeze(['building', 'timber', 'tar', 'food'] as const);
export type SkillBranch = (typeof SKILL_BRANCHES)[number];

/**
 * Section 7: every build stage that a design can have (deck_4 only with four decks), in build
 * order. The entrance (`door`) comes right after the hull's frame (decision 91).
 */
export const STAGES = Object.freeze([
  'frame',
  'door',
  'deck_1',
  'deck_2',
  'deck_3',
  'deck_4',
  'compartments',
  'coating',
  'window',
] as const);
export type StageId = (typeof STAGES)[number];

/** Section 8: the design sections, in the order of their stages (the entrance second, decision 91). */
export const DESIGN_SECTIONS = Object.freeze(['hull', 'door', 'decks', 'compartments', 'coating', 'window'] as const);
export type SectionId = (typeof DESIGN_SECTIONS)[number];

/** Section 8: the design parameters. Their options are in `DESIGN_PARAMETERS` (data/design.ts). */
export const DESIGN_PARAMETER_IDS = Object.freeze([
  'hull_material',
  'hull_length',
  'hull_width',
  'hull_height',
  'door_position',
  'deck_count',
  'compartments_layout',
  'coating_sides',
  'window_gap',
] as const);
export type DesignParameterId = (typeof DESIGN_PARAMETER_IDS)[number];

/** Section 4: worship formats. */
export const WORSHIP_FORMATS = Object.freeze(['account', 'retell', 'prayer', 'prepare'] as const);
export type WorshipFormat = (typeof WORSHIP_FORMATS)[number];

/** Section 12: worship topics for the formats `account` and `retell`, taken in turn. */
export const WORSHIP_TOPICS = Object.freeze(['creation', 'garden', 'promise', 'abel', 'enoch', 'ark_instructions'] as const);
export type WorshipTopic = (typeof WORSHIP_TOPICS)[number];

/** Section 4: topics of the format `prepare`. */
export const PREPARE_TOPICS = Object.freeze(['ridicule', 'violence'] as const);
export type PrepareTopic = (typeof PREPARE_TOPICS)[number];

/** Section 12: the words for family unity. */
export const UNITY_WORDS = Object.freeze(['close', 'steady', 'strained', 'tense', 'divided', 'breaking'] as const);
export type UnityWord = (typeof UNITY_WORDS)[number];

/** Section 15: the four failures. */
export const FAILURES = Object.freeze(['food_out', 'member_in_danger', 'design_mismatch', 'unity_lost'] as const);
export type FailureId = (typeof FAILURES)[number];

/**
 * Section 5: why an order is not possible. `no_smith`: a `visit_smith` order to a settlement
 * without a smith; `nothing_to_repair`: it names no set, or only sets in full condition;
 * `price_not_spare`: the larder does not hold one set's price beyond this season's meal (section
 * 22). `compartments_not_built`: `store` before the compartments stage is finished and its design
 * check has passed (section 9, decision 51).
 */
export const REFUSAL_REASONS = Object.freeze([
  'unexplored',
  'path_blocked',
  'region_unsafe',
  'wrong_place',
  'skill_missing',
  'wrong_season',
  'wrong_stage',
  'design_not_set',
  'settlement_field',
  'no_smith',
  'nothing_to_repair',
  'price_not_spare',
  'compartments_not_built',
] as const);
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

/** Section 8: why a design change is refused. */
export const DESIGN_REFUSALS = Object.freeze(['section_locked', 'invalid_value'] as const);
export type DesignRefusal = (typeof DESIGN_REFUSALS)[number];

/** Section 19: why the campaign refuses to end a season (no further season can be played). */
export const SEASON_REFUSALS = Object.freeze(['campaign_complete'] as const);
export type SeasonRefusal = (typeof SEASON_REFUSALS)[number];

/** Why a saved campaign cannot be loaded. */
export const LOAD_REFUSALS = Object.freeze(['invalid', 'unknown_version', 'invalid_state'] as const);
export type LoadRefusal = (typeof LOAD_REFUSALS)[number];

/** Section 13: the two kinds of response to a warning visit. */
export const WARN_RESPONSE_KINDS = Object.freeze(['ridicule', 'indifference'] as const);
export type WarnResponseKind = (typeof WARN_RESPONSE_KINDS)[number];

/** Number of text variants of `warn_response` (per kind), `settlement_ridicule` and `disagreement`: variant 0 to 2. */
export const VARIANT_COUNT = 3;

/**
 * Section 20: report entries of a season. Parameters are listed with each id.
 * - order_refused {member, task, reason}: an order that was not possible became `stay`.
 * - explored {member, hexes}; felled {member, hex, logs}; hauled {member, hex, cargo, amount};
 *   hewn {member, beams}; gathered_tar {member, hex, raw_tar}; boiled_tar {member, pitch};
 *   joined {member, stage, beams}; coated {member, pitch}; sown {member, hex, amount};
 *   tended {member, hex, amount}; harvested {member, hex, food}; stored {member, food};
 *   warned {member, hex}; stayed {member}.
 * - Section 22: tools_repaired {member, set, food}: a set repaired at the smith's for that much
 *   food; tools_unpaid {member, set, price}: the larder did not hold the price, so the set was not
 *   repaired and nothing was paid; tools_worn {set, condition}: a set became `worn` or `blunt`.
 * - stage_finished {stage}; section_passed {section}; skill_learned {skill}; skill_progress {skill, points, cost}.
 * - food_eaten {larder, stores}; food_spoiled {larder, stores}; fields_cleared {}.
 * - region_threatened {region}; region_unsafe {region}; region_safe {region}.
 * - unity_word {word}: the word of family unity after the season, when it changed.
 */
export const REPORT_IDS = Object.freeze([
  'order_refused',
  'explored',
  'felled',
  'hauled',
  'hewn',
  'gathered_tar',
  'boiled_tar',
  'joined',
  'coated',
  'sown',
  'tended',
  'harvested',
  'stored',
  'warned',
  'stayed',
  'tools_repaired',
  'tools_unpaid',
  'tools_worn',
  'stage_finished',
  'section_passed',
  'skill_learned',
  'skill_progress',
  'food_eaten',
  'food_spoiled',
  'fields_cleared',
  'region_threatened',
  'region_unsafe',
  'region_safe',
  'unity_word',
] as const);
export type ReportId = (typeof REPORT_IDS)[number];

/**
 * Events: told in a text panel. Parameters are listed with each id.
 * - commission {}: shown once at turn 0 (in `lastEvents` of a new game).
 * - worship {format, topic?}: the season's worship evening; `topic` is a worship topic for
 *   `account` and `retell`, the prepare topic for `prepare`, and absent for `prayer`.
 * - warn_response {kind, variant, hex, member}: the response to one warning visit (section 13; any
 *   member may warn, decision 48); kind `ridicule` or `indifference`. One event per member who
 *   warned, in the order of MEMBERS. `member` since save format 3. The events carry no unity
 *   change: ridicule lowers unity once in a season however many responses were ridicule
 *   (decision 60), and only the word `unity_word` reports a change.
 * - settlement_ridicule {variant}; disagreement {variant, couple_a, couple_b}; disagreement_resolved {couple_a, couple_b}.
 * - nephilim_event_1 .. nephilim_event_4 {region}: the named violence events.
 * - lamech_death {}; complete {}.
 * - smith_offer {}: section 22 (decision 46): told once, in the season of the household's first
 *   visit to a smith that is carried out; the smith offers weapons and the household declines. No effect.
 * - warn_reminder {ever_warned}: `ever_warned` is true if anyone of the household has made a warning visit before
 *   (the season of the last visit stays hidden, section 21).
 */
export const EVENT_IDS = Object.freeze([
  'commission',
  'worship',
  'warn_response',
  'settlement_ridicule',
  'disagreement',
  'disagreement_resolved',
  'nephilim_event_1',
  'nephilim_event_2',
  'nephilim_event_3',
  'nephilim_event_4',
  'lamech_death',
  'warn_reminder',
  'smith_offer',
  'complete',
] as const);
export type EventId = (typeof EVENT_IDS)[number];

/**
 * Events of the engine in real time (docs/rtwp-rules.md) that the season engine tells as report
 * entries instead, or does not tell. Kept apart from EVENT_IDS so that the season engine's list, and
 * the texts and tests built on it, stay as they are until the season engine is removed. Parameters:
 * - region_threatened {region, concerns}: a region became threatened at a season's end, and whether
 *   its alert concerns a member (step 21, rules section 11; the members are in the view's alerts);
 *   region_unsafe {region}; region_safe {region}: a region changed its state at a season's end.
 * - stage_finished {stage}; section_passed {section}: a stage reached its amount, a design section
 *   passed its check (rules section 10). design_needed {stage, section}: the current stage began to
 *   wait for a design section that is not set; `section` is the first one missing (also at a
 *   campaign's first tick).
 * - skill_learned {skill}: the skill in focus was learned; tools_worn {set, condition}: a set of
 *   tools became `worn` or `blunt` (rules section 9).
 * - tools_repaired {member, set, food}: a set paid for at the smith's, in full condition again once
 *   the member is home; tools_unpaid {member, set, price}: the larder did not hold the price beyond
 *   the season's meal, so the set was not repaired and nothing was paid (rules section 6, tier 1
 *   section 22).
 * - explored {member, hexes}: an `explore` order arrived and explored this many hexes that were not
 *   explored before (rules section 6).
 * - unity_word {word}: the word of family unity after a season's end, when it changed (rules
 *   section 12).
 */
export const RT_EVENT_IDS = Object.freeze([
  'region_threatened',
  'region_unsafe',
  'region_safe',
  'stage_finished',
  'section_passed',
  'design_needed',
  'skill_learned',
  'tools_worn',
  'tools_repaired',
  'tools_unpaid',
  'explored',
  'unity_word',
] as const);
export type RtEventId = (typeof RT_EVENT_IDS)[number];

/*
 * The members of the engine in real time (docs/rtwp-rules.md sections 4 to 6). These lists belong to
 * that engine and are reached through `rt` (src/sim/rt/index.ts) until it replaces the season engine.
 */

/** docs/rtwp-rules.md section 4: the eight roles, in the order of its table. Every member can take every role. */
export const ROLES = Object.freeze(['feller', 'hauler', 'hewer', 'joiner', 'tar_gatherer', 'pitch_worker', 'farmer', 'storekeeper'] as const);
export type RoleId = (typeof ROLES)[number];

/**
 * docs/rtwp-rules.md sections 5 and 17: what a member is doing in a tick, so that the roster can say
 * it in words.
 * - `idle`: waiting where they are or at home; `why` says the reason.
 * - `walk_home`: walking home (no role, or to wait at home); `walk_to_work`: walking to the place of
 *   work (a zone, the building ground, home for a storekeeper); `walk_to_pile`: walking to a pile to
 *   fetch a load spoken for; `carry`: carrying a load (logs or raw tar to the site; the crop home).
 * - The work at a place, by its tier 1 task: `fell`, `hew`, `join`, `gather_tar`, `boil_tar`, `coat`,
 *   and for the farmer's one task `farm` the three steps of the year `sow`, `tend`, `reap`; `store`.
 * - Step 20, a direct order (rules section 6): `walk_to_errand`: walking to the place of the order;
 *   `warn`: warning at a settlement's edge. On the way home from an errand a member is `walk_home`.
 * - Step 20, the household at home (rules section 7): `worship`: at the family's worship evening;
 *   `rest`: resting at home after it; `talk`: one of the two couples sitting together to talk a
 *   disagreement through; `comfort`: the family together after Lamech's death.
 * - Step 21, the recall (rules sections 6 and 11): `hurry_home`: a recalled member hurrying home; at
 *   home a recalled member is `idle` with the reason `recalled`.
 */
export const MEMBER_DOINGS = Object.freeze([
  'idle',
  'walk_home',
  'walk_to_work',
  'walk_to_pile',
  'carry',
  'fell',
  'hew',
  'join',
  'gather_tar',
  'boil_tar',
  'coat',
  'sow',
  'tend',
  'reap',
  'store',
  'walk_to_errand',
  'warn',
  'worship',
  'rest',
  'talk',
  'comfort',
  'hurry_home',
] as const);
export type DoingId = (typeof MEMBER_DOINGS)[number];

/**
 * docs/rtwp-rules.md section 5: why a member is idle or waiting, or why they do a later line of their
 * role's loop than the first (a feller who hauls because no timber is left: `no_timber`).
 * - `no_role`: no role; the member stays at home.
 * - `no_way`: no way leads to the place of work, or a load cannot be brought in from where they are.
 * - Step 21, `cut_off` (rules section 11): the member cannot come home without crossing land that is
 *   `threatened` or `unsafe`; they wait where they are, in safety (working on if their work is
 *   there), and come home unasked when a way is open. One rule for every walk that has no way home:
 *   the role's, an errand's, coming home for the family, a talk or comfort, and a recall.
 * - `zone_unsafe`, `zone_threatened`: the zone's land lies in a region that is `unsafe`, or
 *   `threatened` while the member is not there; the member waits at home.
 * - `no_timber`: no standing timber left in a feller's zone; `no_pile`: no pile a hauler can fetch from.
 * - `no_logs`, `no_beams`, `no_raw_tar`, `no_pitch`: the material is not at hand at the site.
 * - `design_not_set`: the current stage waits for a design section; `skill_missing`: its skill is not
 *   learned; `not_timber_stage`, `not_coating_stage`: the current stage is not one the joiner or the
 *   pitch worker builds (or every stage is finished).
 * - `fields_need_nothing`: in `fallow`, or the household's fields need no sowing or tending.
 * - Step 22i (decision 235), `fields_out_of_reach`: a farmer waits (at a done field or at home) while
 *   the season's work is left on a field of the zone that cannot be reached and begun before the
 *   season ends.
 * - `stores_full`: the ark's stores hold their target; `larder_low`: the larder holds no more than
 *   the food kept back for the household's meal and the smith.
 * - Step 20 (rules section 7), with `walk_home` or with `idle` at home: `called_home`: the family is
 *   called home for its worship evening or its rest, and the member walks home or waits there for
 *   the others; `talk_called`: the two couples are called home to talk a disagreement through;
 *   `comfort_called`: the family is called home to comfort one another.
 * - Step 21, `recalled` (rules section 6): recalled, the member waits at home (or hurries there, as
 *   `hurry_home`) until the region they left is safe again or the player gives a role or an order.
 */
export const IDLE_REASONS = Object.freeze([
  'no_role',
  'no_way',
  'zone_unsafe',
  'zone_threatened',
  'no_timber',
  'no_pile',
  'no_logs',
  'no_beams',
  'no_raw_tar',
  'no_pitch',
  'design_not_set',
  'skill_missing',
  'not_timber_stage',
  'not_coating_stage',
  'fields_need_nothing',
  'fields_out_of_reach',
  'stores_full',
  'larder_low',
  'called_home',
  'talk_called',
  'comfort_called',
  'cut_off',
  'recalled',
] as const);
export type WhyId = (typeof IDLE_REASONS)[number];

/** docs/rtwp-rules.md sections 5, 8 and 9: what a member carries: logs or raw tar to the site, the crop home. */
export const LOAD_CARGOS = Object.freeze(['logs', 'raw_tar', 'food'] as const);
export type LoadCargo = (typeof LOAD_CARGOS)[number];

/**
 * docs/rtwp-rules.md section 4: why a role or a zone is refused.
 * - `invalid_value`: no such member or role, or a zone that is not a point on the map in whole millimetres.
 * - `skill_missing`: the role needs a skill that is not learned (`joiner`: `carpentry`,
 *   `pitch_worker`: `tar_boiling`, `storekeeper`: `food_drying`); `compartments_not_built`: the
 *   storekeeper needs the compartments finished and checked.
 * - `no_role`: a zone for a member who has no role.
 * - `zone_needed`: the role works in a zone and none was given; `zone_not_used`: a zone for a role
 *   that works at the building ground or at home.
 * - `zone_empty`: no land of the fitting kind lies within the zone's reach; `unexplored`: all of it
 *   is unexplored; `region_unsafe`: all that is explored lies in an `unsafe` region;
 *   `region_threatened`: all that is left lies in a `threatened` region the member is not in, and the
 *   player's yes was not given with it (`confirmed`, step 21): the interface asks first.
 */
export const ROLE_REFUSALS = Object.freeze([
  'invalid_value',
  'skill_missing',
  'compartments_not_built',
  'no_role',
  'zone_needed',
  'zone_not_used',
  'zone_empty',
  'unexplored',
  'region_unsafe',
  'region_threatened',
] as const);
export type RoleRefusal = (typeof ROLE_REFUSALS)[number];

/**
 * docs/rtwp-rules.md section 7 and tier 1 section 6: why a skill cannot be the focus. `invalid_value`:
 * no such skill; `already_learned`; `earlier_skill_missing`: the skill before it is not learned.
 */
export const FOCUS_REFUSALS = Object.freeze(['invalid_value', 'already_learned', 'earlier_skill_missing'] as const);
export type FocusRefusal = (typeof FOCUS_REFUSALS)[number];

/** docs/rtwp-rules.md section 6: the direct orders. The recall is an action of its own (`recall`, step 21), not an order. */
export const ORDER_KINDS = Object.freeze(['warn', 'visit_smith', 'explore'] as const);
export type OrderKind = (typeof ORDER_KINDS)[number];

/**
 * docs/rtwp-rules.md section 6: how far a direct order has come.
 * - `waiting`: given, not yet begun (ORDER_WAITS says why); the member goes on with the role meanwhile.
 * - `going`: walking to the place of the order.
 * - `there`: at the place, for the order's time there (the warning).
 * - `returning`: walking home; at home the member takes the role up again.
 */
export const ORDER_STAGES = Object.freeze(['waiting', 'going', 'there', 'returning'] as const);
export type OrderStage = (typeof ORDER_STAGES)[number];

/**
 * docs/rtwp-rules.md sections 5 and 7: why an order waits.
 * - `family_home`: the family is called home or together (an evening, rest, talking or comforting),
 *   and the order waits until that stay is over.
 * - `back_too_late`: the walk there and back and the time there could not be done before the next
 *   coming home is due; the order waits until after it.
 * - `no_way`: no way leads to the order's place now (its land lies in a region that is `unsafe`, or
 *   `threatened`); the order waits until one does.
 */
export const ORDER_WAITS = Object.freeze(['family_home', 'back_too_late', 'no_way'] as const);
export type OrderWait = (typeof ORDER_WAITS)[number];

/**
 * docs/rtwp-rules.md section 6: why a direct order is refused.
 * - `invalid_value`: no such member or order, a point that is not on the map in whole millimetres,
 *   or a `visit_smith` that names no set or one that does not exist.
 * - `not_a_settlement`: `warn` or `visit_smith` to a hex that is no settlement; `no_smith`: a
 *   `visit_smith` to a settlement without a smith.
 * - `nothing_to_repair`: no named set is below full condition; `set_on_its_way`: a named set is
 *   already on its way to a smith with another member.
 * - `water`: an `explore` point in water; `deep_unexplored`: an `explore` point with no explored land
 *   within one hex of it.
 * - `unexplored`: the settlement is not explored; `region_unsafe`, `region_threatened`: the place lies
 *   in an `unsafe` region, or in a `threatened` one and the player's yes was not given with the order
 *   (`confirmed`, step 21: `checkOrder` gives the note `region_threatened`, and the interface asks);
 *   `no_way`: no way leads there from where the member is (into a threatened place: with its region
 *   opened for the member).
 */
export const ORDER_REFUSALS = Object.freeze([
  'invalid_value',
  'not_a_settlement',
  'no_smith',
  'nothing_to_repair',
  'set_on_its_way',
  'water',
  'deep_unexplored',
  'unexplored',
  'region_unsafe',
  'region_threatened',
  'no_way',
] as const);
export type OrderRefusal = (typeof ORDER_REFUSALS)[number];

/**
 * docs/rtwp-rules.md section 6 (decision 64): what the game says before it takes an order that is
 * possible. `several_warners`: a member is sent to warn while another member is on that errand or
 * has warned in the same season, and the household is not prepared for ridicule. Step 21,
 * `region_threatened` (rules sections 5 and 6): the place lies in a `threatened` region the member is
 * not in; the interface asks, and the order is taken only with the player's yes (`confirmed`).
 */
export const ORDER_NOTES = Object.freeze(['several_warners', 'region_threatened'] as const);
export type OrderNote = (typeof ORDER_NOTES)[number];

/**
 * docs/rtwp-rules.md sections 4 and 5, step 21: what the game says before it takes a role or a zone
 * that is possible (`checkRole`). `region_threatened`: all the land the zone takes in lies in a
 * `threatened` region the member is not in; the interface asks, and the role or zone is taken only
 * with the player's yes (`confirmed`).
 */
export const ROLE_NOTES = Object.freeze(['region_threatened'] as const);
export type RoleNote = (typeof ROLE_NOTES)[number];

/**
 * docs/rtwp-rules.md sections 6 and 11, step 21: why a recall is refused.
 * - `invalid_value`: neither members nor a region named, or both; an unknown member or region; a
 *   member named twice.
 * - `no_alert`: a region with no open alert, or whose alert concerns nobody.
 * - `at_home`: every member named (or every member the alert concerns) is at home and holds no yes
 *   for a `threatened` region: nobody to bring home.
 */
export const RECALL_REFUSALS = Object.freeze(['invalid_value', 'no_alert', 'at_home'] as const);
export type RecallRefusal = (typeof RECALL_REFUSALS)[number];

/**
 * docs/rtwp-rules.md section 7: where the household's coming home stands.
 * - `none`: nothing is under way; `called`: the family is called home (members set off in time to be
 *   home when it is due); `gathered`: all eight are home and it is not yet due; `put_off`: a coming
 *   home was called and a member has no way home: nobody is called or held, everybody works on, and
 *   the family is called again once every member has a way; `evening`: the worship evening is held;
 *   `rest`: the family rests at home.
 */
export const STAY_STAGES = Object.freeze(['none', 'called', 'gathered', 'put_off', 'evening', 'rest'] as const);
export type StayStage = (typeof STAY_STAGES)[number];

/**
 * docs/rtwp-rules.md section 7: where talking a disagreement through, or comforting one another,
 * stands once taken: `called` (coming home), `together` (sitting together at home), `done` (comfort
 * only: it was taken and can be taken no more). Step 21 (rules section 11): `put_off`: a member it
 * calls is cut off from home; nobody is called or held, and it is called again once every member it
 * calls has a way home.
 */
export const GATHERING_STAGES = Object.freeze(['called', 'together', 'done', 'put_off'] as const);
export type GatheringStage = (typeof GATHERING_STAGES)[number];

/**
 * docs/rtwp-rules.md section 7: why an action of the routine is refused.
 * - `invalid_value`: a rotation that is not a list of formats, names a format twice, has `prepare`
 *   without a topic or a topic with another format; a rest setting that is not yes or no.
 * - `no_disagreement`: `talk` while no disagreement is open; `talk_under_way`: it was taken already.
 * - `comfort_not_possible`: `comfort` outside the two seasons after Lamech's death, or a second time.
 */
export const ROUTINE_REFUSALS = Object.freeze(['invalid_value', 'no_disagreement', 'talk_under_way', 'comfort_not_possible'] as const);
export type RoutineRefusal = (typeof ROUTINE_REFUSALS)[number];

/**
 * Section 20 (decision 104): what an order's outlook names as given or taken (`orderOutlook`).
 * Stocks at the site and home: `logs`, `beams`, `raw_tar`, `pitch`, `larder`, `stores`. On the
 * order's hex: `pile_logs`, `pile_raw_tar` (a pile), `timber` (standing logs), `sown`, `tended`,
 * `crop` (a field's), `explored` (hexes). `stage`: material built into the current stage (with
 * `stage`). `tools_repaired`: a set repaired at the smith's (with `set`). `skill_points`: learning
 * points for the season's focus (with `skill`).
 */
export const OUTLOOK_RESOURCES = Object.freeze([
  'logs',
  'beams',
  'raw_tar',
  'pitch',
  'larder',
  'stores',
  'pile_logs',
  'pile_raw_tar',
  'timber',
  'sown',
  'tended',
  'crop',
  'explored',
  'stage',
  'tools_repaired',
  'skill_points',
] as const);
export type OutlookResource = (typeof OUTLOOK_RESOURCES)[number];

/**
 * Section 20 (decision 104): what cut an order's yield below its work, under the plan as it stands.
 * `timber`: the hex holds less standing timber; `pile`: the pile holds less; `stock`: the stock it
 * works from (logs, raw tar, beams, pitch, larder food) holds less, other members' work in the same
 * season included; `stage`: the current stage needs less; `field`: the field takes no more (sowing
 * up to its limit, tending up to what is sown, harvesting up to its crop); `price`: the larder
 * cannot pay for every named set beyond this season's meal.
 */
export const OUTLOOK_LIMITS = Object.freeze(['timber', 'pile', 'stock', 'stage', 'field', 'price'] as const);
export type OutlookLimit = (typeof OUTLOOK_LIMITS)[number];

/**
 * Named prepared states (fixtures). `stage_end` and `lamech` come with a plan of their own
 * (`fixturePlan`): ending their season with it finishes a stage, or brings Lamech's death.
 */
export const FIXTURES = Object.freeze(['start', 'early', 'midgame', 'design', 'late', 'complete', 'stage_end', 'lamech'] as const);
export type FixtureName = (typeof FIXTURES)[number];
