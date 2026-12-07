/**
 * From the simulation's ids to translation keys. A screen never builds a key by hand: it asks one of the
 * functions here. Every key is written out in full in a table typed `Record<Id, TextKey>`, so that a new id
 * in the simulation or a key without text fails the type check, and `npm run strings` finds every key.
 *
 * Report entries, events, failures and forecast notes are templates with named placeholders. The `describe*`
 * functions fill the placeholders with the translated names (members, regions, stages ...), and the types
 * `ReportParams` and `EventParams` name the parameters the simulation sends (docs/tier1-rules.md section 20).
 * Nothing here reads a hidden value: the parameters are the ones the simulation hands to the interface.
 */
import { WORSHIP_TOPICS } from '../sim/index.ts';
import type {
  Cargo,
  DesignParameterId,
  EventId,
  FailureId,
  Forecast,
  GameEvent,
  HusbandId,
  LoadRefusal,
  MaterialId,
  MemberId,
  DesignRefusal,
  OutlookAmount,
  OutlookLimit,
  OutlookResource,
  PrepareTopic,
  RefusalReason,
  RegionId,
  RegionStatus,
  ReportEntry,
  ReportId,
  ResourceId,
  SeasonId,
  SeasonRefusal,
  SectionId,
  SkillBranch,
  SkillId,
  StageId,
  TaskId,
  TerrainId,
  ToolCondition,
  ToolSet,
  UnityWord,
  WarnResponseKind,
  WorshipFormat,
  WorshipTopic,
  Failure,
  DesignOption,
} from '../sim/index.ts';
import { formatNumber, t } from './index.ts';
import type { Params, TextKey } from './index.ts';

/** A key with the values for its placeholders. */
export interface Line {
  readonly key: TextKey;
  readonly params?: Params;
}

/** The text of a line in the current language. */
export function lineText(line: Line): string {
  return t(line.key, line.params);
}

const line = (key: TextKey, params?: Params): Line => (params ? { key, params } : { key });

// ---------------------------------------------------------------- Names

const MEMBER_KEYS: Readonly<Record<MemberId, TextKey>> = {
  noah: 'member.noah',
  noah_wife: 'member.noah_wife',
  shem: 'member.shem',
  shem_wife: 'member.shem_wife',
  ham: 'member.ham',
  ham_wife: 'member.ham_wife',
  japheth: 'member.japheth',
  japheth_wife: 'member.japheth_wife',
};
export const memberKey = (id: MemberId): TextKey => MEMBER_KEYS[id];

const COUPLE_KEYS: Readonly<Record<HusbandId, TextKey>> = {
  noah: 'couple.noah',
  shem: 'couple.shem',
  ham: 'couple.ham',
  japheth: 'couple.japheth',
};
/** "Noah and his wife": a couple is named by the husband's id. */
export const coupleKey = (id: HusbandId): TextKey => COUPLE_KEYS[id];

const RESOURCE_KEYS: Readonly<Record<ResourceId, TextKey>> = {
  logs: 'resource.logs',
  beams: 'resource.beams',
  raw_tar: 'resource.raw_tar',
  pitch: 'resource.pitch',
  larder: 'resource.larder',
  stores: 'resource.stores',
};
export const resourceKey = (id: ResourceId): TextKey => RESOURCE_KEYS[id];
/** What a stage is built from: beams or prepared tar. */
export const materialKey = (id: MaterialId): TextKey => RESOURCE_KEYS[id];
/** What a `haul` order carries. */
export const cargoKey = (id: Cargo): TextKey => RESOURCE_KEYS[id];
/** The one-line explanation of the ark stores. */
export const STORES_NOTE_KEY: TextKey = 'resource.stores.note';

const SEASON_KEYS: Readonly<Record<SeasonId, TextKey>> = {
  sowing: 'season.sowing',
  growing: 'season.growing',
  harvest: 'season.harvest',
  fallow: 'season.fallow',
};
export const seasonKey = (id: SeasonId): TextKey => SEASON_KEYS[id];

const STAGE_KEYS: Readonly<Record<StageId, TextKey>> = {
  frame: 'stage.frame',
  deck_1: 'stage.deck_1',
  deck_2: 'stage.deck_2',
  deck_3: 'stage.deck_3',
  deck_4: 'stage.deck_4',
  compartments: 'stage.compartments',
  coating: 'stage.coating',
  window: 'stage.window',
  door: 'stage.door',
};
export const stageKey = (id: StageId): TextKey => STAGE_KEYS[id];

const SECTION_KEYS: Readonly<Record<SectionId, TextKey>> = {
  hull: 'design.section.hull',
  decks: 'design.section.decks',
  compartments: 'design.section.compartments',
  coating: 'design.section.coating',
  window: 'design.section.window',
  door: 'design.section.door',
};
export const sectionKey = (id: SectionId): TextKey => SECTION_KEYS[id];

/** The commission's panel for a design section: its title and body (`instruction.<section>.*`), and the content item that holds them. */
const INSTRUCTION_KEYS: Readonly<Record<SectionId, { readonly title: TextKey; readonly body: TextKey; readonly content: string }>> = {
  hull: { title: 'instruction.hull.title', body: 'instruction.hull.body', content: 'instruction.hull' },
  decks: { title: 'instruction.decks.title', body: 'instruction.decks.body', content: 'instruction.decks' },
  compartments: { title: 'instruction.compartments.title', body: 'instruction.compartments.body', content: 'instruction.compartments' },
  coating: { title: 'instruction.coating.title', body: 'instruction.coating.body', content: 'instruction.coating' },
  window: { title: 'instruction.window.title', body: 'instruction.window.body', content: 'instruction.window' },
  door: { title: 'instruction.door.title', body: 'instruction.door.body', content: 'instruction.door' },
};
export const instructionKeys = (id: SectionId): { readonly title: TextKey; readonly body: TextKey; readonly content: string } => INSTRUCTION_KEYS[id];

const REGION_NAME_KEYS: Readonly<Record<RegionId, TextKey>> = {
  home_valley: 'region.home_valley.name',
  western_woods: 'region.western_woods.name',
  northern_hills: 'region.northern_hills.name',
  southern_hills: 'region.southern_hills.name',
  upper_river: 'region.upper_river.name',
  lower_river: 'region.lower_river.name',
  river_bend: 'region.river_bend.name',
  eastern_plain: 'region.eastern_plain.name',
  far_uplands: 'region.far_uplands.name',
};
/** The region's name, for a heading or a label. */
export const regionNameKey = (id: RegionId): TextKey => REGION_NAME_KEYS[id];

const REGION_IN_KEYS: Readonly<Record<RegionId, TextKey>> = {
  home_valley: 'region.home_valley.in',
  western_woods: 'region.western_woods.in',
  northern_hills: 'region.northern_hills.in',
  southern_hills: 'region.southern_hills.in',
  upper_river: 'region.upper_river.in',
  lower_river: 'region.lower_river.in',
  river_bend: 'region.river_bend.in',
  eastern_plain: 'region.eastern_plain.in',
  far_uplands: 'region.far_uplands.in',
};
/** The region as a place in a sentence: "in the western woods". */
export const regionInKey = (id: RegionId): TextKey => REGION_IN_KEYS[id];

/** What a player sees of a region: its state, or that it is unexplored. */
export type RegionShown = RegionStatus | 'unexplored';

const REGION_STATE_KEYS: Readonly<Record<RegionShown, TextKey>> = {
  safe: 'ui.region_state.safe',
  threatened: 'ui.region_state.threatened',
  unsafe: 'ui.region_state.unsafe',
  unexplored: 'ui.region_state.unexplored',
};
export const regionStateKey = (state: RegionShown): TextKey => REGION_STATE_KEYS[state];

const REGION_STATE_HINT_KEYS: Readonly<Record<RegionShown, TextKey>> = {
  safe: 'ui.region_state_hint.safe',
  threatened: 'ui.region_state_hint.threatened',
  unsafe: 'ui.region_state_hint.unsafe',
  unexplored: 'ui.region_state_hint.unexplored',
};
export const regionStateHintKey = (state: RegionShown): TextKey => REGION_STATE_HINT_KEYS[state];

const TERRAIN_KEYS: Readonly<Record<TerrainId, TextKey>> = {
  plain: 'ui.terrain.plain',
  field: 'ui.terrain.field',
  forest: 'ui.terrain.forest',
  hill: 'ui.terrain.hill',
  water: 'ui.terrain.water',
  ford: 'ui.terrain.ford',
  tarpit: 'ui.terrain.tarpit',
  settlement: 'ui.terrain.settlement',
  home: 'ui.terrain.home',
  ark: 'ui.terrain.ark',
};
export const terrainKey = (id: TerrainId): TextKey => TERRAIN_KEYS[id];

const ORDER_KEYS: Readonly<Record<TaskId, TextKey>> = {
  fell: 'ui.order.fell',
  haul: 'ui.order.haul',
  hew: 'ui.order.hew',
  join: 'ui.order.join',
  gather_tar: 'ui.order.gather_tar',
  boil_tar: 'ui.order.boil_tar',
  coat: 'ui.order.coat',
  farm: 'ui.order.farm',
  store: 'ui.order.store',
  explore: 'ui.order.explore',
  warn: 'ui.order.warn',
  visit_smith: 'ui.order.visit_smith',
  stay: 'ui.order.stay',
};
export const orderKey = (task: TaskId): TextKey => ORDER_KEYS[task];

const SKILL_KEYS: Readonly<Record<SkillId, TextKey>> = {
  carpentry: 'ui.skill.carpentry',
  joinery: 'ui.skill.joinery',
  scaffolding: 'ui.skill.scaffolding',
  felling_craft: 'ui.skill.felling_craft',
  log_sledges: 'ui.skill.log_sledges',
  tar_boiling: 'ui.skill.tar_boiling',
  hull_coating: 'ui.skill.hull_coating',
  field_care: 'ui.skill.field_care',
  food_drying: 'ui.skill.food_drying',
  store_keeping: 'ui.skill.store_keeping',
};
export const skillKey = (id: SkillId): TextKey => SKILL_KEYS[id];

const SKILL_EFFECT_KEYS: Readonly<Record<SkillId, TextKey>> = {
  carpentry: 'ui.skill_effect.carpentry',
  joinery: 'ui.skill_effect.joinery',
  scaffolding: 'ui.skill_effect.scaffolding',
  felling_craft: 'ui.skill_effect.felling_craft',
  log_sledges: 'ui.skill_effect.log_sledges',
  tar_boiling: 'ui.skill_effect.tar_boiling',
  hull_coating: 'ui.skill_effect.hull_coating',
  field_care: 'ui.skill_effect.field_care',
  food_drying: 'ui.skill_effect.food_drying',
  store_keeping: 'ui.skill_effect.store_keeping',
};
export const skillEffectKey = (id: SkillId): TextKey => SKILL_EFFECT_KEYS[id];

const SKILL_BRANCH_KEYS: Readonly<Record<SkillBranch, TextKey>> = {
  building: 'ui.skill_branch.building',
  timber: 'ui.skill_branch.timber',
  tar: 'ui.skill_branch.tar',
  food: 'ui.skill_branch.food',
};
export const skillBranchKey = (id: SkillBranch): TextKey => SKILL_BRANCH_KEYS[id];

/** The heading for the family's unity: the word beneath it comes from `unityKey`. */
export const UNITY_TITLE_KEY: TextKey = 'ui.unity.title';

const UNITY_KEYS: Readonly<Record<UnityWord, TextKey>> = {
  close: 'ui.unity.close',
  steady: 'ui.unity.steady',
  strained: 'ui.unity.strained',
  tense: 'ui.unity.tense',
  divided: 'ui.unity.divided',
  breaking: 'ui.unity.breaking',
};
/** Unity is shown as this word, never as a number or a bar. */
export const unityKey = (word: UnityWord): TextKey => UNITY_KEYS[word];

const UNITY_HINT_KEYS: Readonly<Record<UnityWord, TextKey>> = {
  close: 'ui.unity_hint.close',
  steady: 'ui.unity_hint.steady',
  strained: 'ui.unity_hint.strained',
  tense: 'ui.unity_hint.tense',
  divided: 'ui.unity_hint.divided',
  breaking: 'ui.unity_hint.breaking',
};
/** One sentence that says what the player should take from the word. */
export const unityHintKey = (word: UnityWord): TextKey => UNITY_HINT_KEYS[word];

const TOOL_SET_KEYS: Readonly<Record<ToolSet, TextKey>> = {
  felling: 'tools.felling',
  shaping: 'tools.shaping',
};
export const toolSetKey = (set: ToolSet): TextKey => TOOL_SET_KEYS[set];

const TOOL_CONDITION_KEYS: Readonly<Record<ToolCondition, TextKey>> = {
  sharp: 'tools.condition.sharp',
  worn: 'tools.condition.worn',
  blunt: 'tools.condition.blunt',
};
export const toolConditionKey = (condition: ToolCondition): TextKey => TOOL_CONDITION_KEYS[condition];

/** The smith's repair buttons, one per set of tools. */
const SMITH_REPAIR_KEYS: Readonly<Record<ToolSet, TextKey>> = {
  felling: 'smith.repair.felling',
  shaping: 'smith.repair.shaping',
};
export const smithRepairKey = (set: ToolSet): TextKey => SMITH_REPAIR_KEYS[set];

// ---------------------------------------------------------------- Design

const PARAMETER_KEYS: Readonly<Record<DesignParameterId, TextKey>> = {
  hull_material: 'design.hull_material.label',
  hull_length: 'design.hull_length.label',
  hull_width: 'design.hull_width.label',
  hull_height: 'design.hull_height.label',
  deck_count: 'design.deck_count.label',
  compartments_layout: 'design.compartments_layout.label',
  coating_sides: 'design.coating_sides.label',
  window_gap: 'design.window_gap.label',
  door_position: 'design.door_position.label',
};
export const designParameterKey = (id: DesignParameterId): TextKey => PARAMETER_KEYS[id];

/** Parameters whose options are words. The others are numbers (see `designOptionLine`). */
const OPTION_KEYS: Readonly<Partial<Record<DesignParameterId, Readonly<Record<string, TextKey>>>>> = {
  hull_material: { resinous: 'design.hull_material.option.resinous', any_wood: 'design.hull_material.option.any_wood' },
  compartments_layout: {
    compartments: 'design.compartments_layout.option.compartments',
    open_holds: 'design.compartments_layout.option.open_holds',
  },
  coating_sides: {
    inside: 'design.coating_sides.option.inside',
    outside: 'design.coating_sides.option.outside',
    both: 'design.coating_sides.option.both',
  },
  door_position: {
    side: 'design.door_position.option.side',
    end: 'design.door_position.option.end',
    top: 'design.door_position.option.top',
  },
};

/** The parameters whose options are lengths in cubits. */
const CUBIT_PARAMETERS: ReadonlySet<DesignParameterId> = new Set<DesignParameterId>(['hull_length', 'hull_width', 'hull_height', 'window_gap']);

/**
 * The line for one option of a design parameter: a word, or a length in cubits ("300 cubits").
 * `null` for the number of decks, which shows as the bare number (`formatNumber`).
 */
export function designOptionLine(parameter: DesignParameterId, option: DesignOption): Line | null {
  if (CUBIT_PARAMETERS.has(parameter)) {
    const count = Number(option);
    return line(count === 1 ? 'design.unit.cubit' : 'design.unit.cubits', { count });
  }
  const words = OPTION_KEYS[parameter];
  if (!words) return null;
  const key = words[String(option)];
  if (!key) throw new Error(`unknown_design_option:${parameter}:${String(option)}`);
  return line(key);
}

/** The text of one option of a design parameter. */
export function designOptionText(parameter: DesignParameterId, option: DesignOption): string {
  const found = designOptionLine(parameter, option);
  return found ? lineText(found) : formatNumber(Number(option));
}

// ---------------------------------------------------------------- Worship

const WORSHIP_FORMAT_KEYS: Readonly<Record<WorshipFormat, TextKey>> = {
  account: 'worship.format.account',
  retell: 'worship.format.retell',
  prayer: 'worship.format.prayer',
  prepare: 'worship.format.prepare',
};
export const worshipFormatKey = (format: WorshipFormat): TextKey => WORSHIP_FORMAT_KEYS[format];

/** The heading of a worship evening. */
export const WORSHIP_TITLE_KEY: TextKey = 'worship.title';

const WORSHIP_TOPIC_KEYS: Readonly<Record<WorshipTopic, { readonly title: TextKey; readonly body: TextKey }>> = {
  creation: { title: 'worship.topic.creation.title', body: 'worship.topic.creation.body' },
  garden: { title: 'worship.topic.garden.title', body: 'worship.topic.garden.body' },
  promise: { title: 'worship.topic.promise.title', body: 'worship.topic.promise.body' },
  abel: { title: 'worship.topic.abel.title', body: 'worship.topic.abel.body' },
  enoch: { title: 'worship.topic.enoch.title', body: 'worship.topic.enoch.body' },
  ark_instructions: { title: 'worship.topic.ark_instructions.title', body: 'worship.topic.ark_instructions.body' },
};
export const worshipTopicKeys = (topic: WorshipTopic): { readonly title: TextKey; readonly body: TextKey } => WORSHIP_TOPIC_KEYS[topic];

const PREPARE_TOPIC_KEYS: Readonly<Record<PrepareTopic, { readonly title: TextKey; readonly body: TextKey }>> = {
  ridicule: { title: 'ui.prepare_topic.ridicule', body: 'worship.prepare.ridicule.body' },
  violence: { title: 'ui.prepare_topic.violence', body: 'worship.prepare.violence.body' },
};
/** `title` names the topic on the plan screen; `body` is the evening's text. */
export const prepareTopicKeys = (topic: PrepareTopic): { readonly title: TextKey; readonly body: TextKey } => PREPARE_TOPIC_KEYS[topic];

const PRAYER_BODY_KEY: TextKey = 'worship.prayer.body';

function isWorshipTopic(value: unknown): value is WorshipTopic {
  return typeof value === 'string' && (WORSHIP_TOPICS as readonly string[]).includes(value);
}
function isPrepareTopic(value: unknown): value is PrepareTopic {
  return value === 'ridicule' || value === 'violence';
}

// ---------------------------------------------------------------- Failures

const FAILURE_BODY_KEYS: Readonly<Record<FailureId, TextKey>> = {
  food_out: 'failure.food_out.body',
  member_in_danger: 'failure.member_in_danger.body',
  design_mismatch: 'failure.design_mismatch.body',
  unity_lost: 'failure.unity_lost.body',
};
/** "Not yet as commanded". */
export const FAILURE_HEADLINE_KEY: TextKey = 'failure.headline';
export const failureBodyKey = (id: FailureId): TextKey => FAILURE_BODY_KEYS[id];

/** Parameters of a failure, as the simulation sends them (docs/tier1-rules.md section 15). */
export interface FailureParams {
  readonly food_out: { readonly needed: number; readonly available: number };
  readonly member_in_danger: { readonly member: MemberId; readonly region: RegionId; readonly count: number };
  readonly design_mismatch: { readonly section: SectionId };
  readonly unity_lost: Record<string, never>;
}

/** The lines of a failure: the headline, the reason, and, where the simulation names it, the detail. */
export function describeFailure(failure: Failure): readonly Line[] {
  const lines: Line[] = [line(FAILURE_HEADLINE_KEY), line(failureBodyKey(failure.id))];
  switch (failure.id) {
    case 'food_out': {
      const p = failure.params as unknown as FailureParams['food_out'];
      lines.push(line('ui.failure.food_out.detail', { needed: p.needed, available: p.available }));
      break;
    }
    case 'member_in_danger': {
      const p = failure.params as unknown as FailureParams['member_in_danger'];
      lines.push(line('ui.failure.member_in_danger.detail', { member: t(memberKey(p.member)), region_in: t(regionInKey(p.region)) }));
      break;
    }
    case 'design_mismatch': {
      const p = failure.params as unknown as FailureParams['design_mismatch'];
      lines.push(line('ui.failure.design_mismatch.detail', { section: t(sectionKey(p.section)) }));
      break;
    }
    case 'unity_lost':
      break;
  }
  return lines;
}

// ---------------------------------------------------------------- Refusals

const REFUSAL_KEYS: Readonly<Record<RefusalReason, TextKey>> = {
  unexplored: 'ui.refusal.unexplored',
  path_blocked: 'ui.refusal.path_blocked',
  region_unsafe: 'ui.refusal.region_unsafe',
  wrong_place: 'ui.refusal.wrong_place',
  skill_missing: 'ui.refusal.skill_missing',
  wrong_season: 'ui.refusal.wrong_season',
  wrong_stage: 'ui.refusal.wrong_stage',
  design_not_set: 'ui.refusal.design_not_set',
  settlement_field: 'ui.refusal.settlement_field',
  no_smith: 'ui.refusal.no_smith',
  nothing_to_repair: 'ui.refusal.nothing_to_repair',
  price_not_spare: 'ui.refusal.price_not_spare',
  compartments_not_built: 'ui.refusal.compartments_not_built',
};
/** Why `checkOrder` or `ordersAt` refuses an order, and what would help. */
export const refusalKey = (reason: RefusalReason): TextKey => REFUSAL_KEYS[reason];

const DESIGN_REFUSAL_KEYS: Readonly<Record<DesignRefusal, TextKey>> = {
  section_locked: 'ui.refusal.design_section_locked',
  invalid_value: 'ui.refusal.design_invalid_value',
};
/** Why `changeDesign` refuses. */
export const designRefusalKey = (reason: DesignRefusal): TextKey => DESIGN_REFUSAL_KEYS[reason];

const SEASON_REFUSAL_KEYS: Readonly<Record<SeasonRefusal, TextKey>> = {
  campaign_complete: 'ui.refusal.season_campaign_complete',
};
/** Why `endSeason` refuses. */
export const seasonRefusalKey = (reason: SeasonRefusal): TextKey => SEASON_REFUSAL_KEYS[reason];

const LOAD_REFUSAL_KEYS: Readonly<Record<LoadRefusal, TextKey>> = {
  invalid: 'ui.refusal.load_invalid',
  unknown_version: 'ui.refusal.load_unknown_version',
  invalid_state: 'ui.refusal.load_invalid_state',
};
/** Why a saved game cannot be loaded. */
export const loadRefusalKey = (reason: LoadRefusal): TextKey => LOAD_REFUSAL_KEYS[reason];

// ---------------------------------------------------------------- Report entries

/** Parameters of each report entry, as the simulation sends them (`src/sim/ids.ts`, REPORT_IDS). `hex` is an index and is never shown. */
export interface ReportParams {
  readonly order_refused: { readonly member: MemberId; readonly task: TaskId; readonly reason: RefusalReason };
  readonly explored: { readonly member: MemberId; readonly hexes: number };
  readonly felled: { readonly member: MemberId; readonly hex: number; readonly logs: number };
  readonly hauled: { readonly member: MemberId; readonly hex: number; readonly cargo: Cargo; readonly amount: number };
  readonly hewn: { readonly member: MemberId; readonly beams: number };
  readonly gathered_tar: { readonly member: MemberId; readonly hex: number; readonly raw_tar: number };
  readonly boiled_tar: { readonly member: MemberId; readonly pitch: number };
  readonly joined: { readonly member: MemberId; readonly stage: StageId; readonly beams: number };
  readonly coated: { readonly member: MemberId; readonly pitch: number };
  readonly sown: { readonly member: MemberId; readonly hex: number; readonly amount: number };
  readonly tended: { readonly member: MemberId; readonly hex: number; readonly amount: number };
  readonly harvested: { readonly member: MemberId; readonly hex: number; readonly food: number };
  readonly stored: { readonly member: MemberId; readonly food: number };
  readonly warned: { readonly member: MemberId; readonly hex: number };
  readonly stayed: { readonly member: MemberId };
  readonly tools_repaired: { readonly member: MemberId; readonly set: ToolSet; readonly food: number };
  readonly tools_unpaid: { readonly member: MemberId; readonly set: ToolSet; readonly price: number };
  readonly tools_worn: { readonly set: ToolSet; readonly condition: ToolCondition };
  readonly stage_finished: { readonly stage: StageId };
  readonly section_passed: { readonly section: SectionId };
  readonly skill_learned: { readonly skill: SkillId };
  readonly skill_progress: { readonly skill: SkillId; readonly points: number; readonly cost: number };
  readonly food_eaten: { readonly larder: number; readonly stores: number };
  readonly food_spoiled: { readonly larder: number; readonly stores: number };
  readonly fields_cleared: Record<string, never>;
  readonly region_threatened: { readonly region: RegionId };
  readonly region_unsafe: { readonly region: RegionId };
  readonly region_safe: { readonly region: RegionId };
  readonly unity_word: { readonly word: UnityWord };
}

const name = (key: TextKey): string => t(key);

type ReportBuilders = { readonly [K in ReportId]: (p: ReportParams[K]) => Line };

const REPORT: ReportBuilders = {
  order_refused: (p) =>
    line('ui.report.order_refused', { member: name(memberKey(p.member)), task: name(orderKey(p.task)), reason: name(refusalKey(p.reason)) }),
  explored: (p) => line('ui.report.explored', { member: name(memberKey(p.member)), hexes: p.hexes }),
  felled: (p) => line('ui.report.felled', { member: name(memberKey(p.member)), logs: p.logs }),
  hauled: (p) =>
    line(p.cargo === 'logs' ? 'ui.report.hauled.logs' : 'ui.report.hauled.raw_tar', { member: name(memberKey(p.member)), amount: p.amount }),
  hewn: (p) => line('ui.report.hewn', { member: name(memberKey(p.member)), beams: p.beams }),
  gathered_tar: (p) => line('ui.report.gathered_tar', { member: name(memberKey(p.member)), raw_tar: p.raw_tar }),
  boiled_tar: (p) => line('ui.report.boiled_tar', { member: name(memberKey(p.member)), pitch: p.pitch }),
  joined: (p) => line('ui.report.joined', { member: name(memberKey(p.member)), beams: p.beams, stage: name(stageKey(p.stage)) }),
  coated: (p) => line('ui.report.coated', { member: name(memberKey(p.member)), pitch: p.pitch }),
  sown: (p) => line('ui.report.sown', { member: name(memberKey(p.member)), amount: p.amount }),
  tended: (p) => line('ui.report.tended', { member: name(memberKey(p.member)), amount: p.amount }),
  harvested: (p) => line('ui.report.harvested', { member: name(memberKey(p.member)), food: p.food }),
  stored: (p) => line('ui.report.stored', { member: name(memberKey(p.member)), food: p.food }),
  warned: (p) => line('ui.report.warned', { member: name(memberKey(p.member)) }),
  stayed: (p) => line('ui.report.stayed', { member: name(memberKey(p.member)) }),
  tools_repaired: (p) => line('ui.report.tools_repaired', { member: name(memberKey(p.member)), set: name(toolSetKey(p.set)), food: p.food }),
  tools_unpaid: (p) => line('ui.report.tools_unpaid', { member: name(memberKey(p.member)), set: name(toolSetKey(p.set)), price: p.price }),
  tools_worn: (p) => line('ui.report.tools_worn', { set: name(toolSetKey(p.set)), condition: name(toolConditionKey(p.condition)) }),
  stage_finished: (p) => line('ui.report.stage_finished', { stage: name(stageKey(p.stage)) }),
  section_passed: (p) => line('ui.report.section_passed', { section: name(sectionKey(p.section)) }),
  skill_learned: (p) => line('ui.report.skill_learned', { skill: name(skillKey(p.skill)) }),
  skill_progress: (p) => line('ui.report.skill_progress', { skill: name(skillKey(p.skill)), points: p.points, cost: p.cost }),
  food_eaten: (p) => line('ui.report.food_eaten', { larder: p.larder, stores: p.stores }),
  food_spoiled: (p) => line('ui.report.food_spoiled', { larder: p.larder, stores: p.stores }),
  fields_cleared: () => line('ui.report.fields_cleared'),
  region_threatened: (p) => line('ui.report.region_threatened', { region_in: name(regionInKey(p.region)) }),
  region_unsafe: (p) => line('ui.report.region_unsafe', { region_in: name(regionInKey(p.region)) }),
  region_safe: (p) => line('ui.report.region_safe', { region_in: name(regionInKey(p.region)) }),
  unity_word: (p) => line('ui.report.unity_word', { word: name(unityKey(p.word)) }),
};

/** The line for one report entry of a season. The entry's parameters are the ones the simulation sends (`ReportParams`). */
export function describeReport(entry: ReportEntry): Line {
  const build = REPORT[entry.id] as (p: unknown) => Line;
  return build(entry.params);
}

/** The same, from typed parameters. */
export function reportLine<K extends ReportId>(id: K, params: ReportParams[K]): Line {
  return REPORT[id](params);
}

// ---------------------------------------------------------------- Events

/** Parameters of each event, as the simulation sends them (`src/sim/ids.ts`, EVENT_IDS). `variant` is 0 to 2. */
export interface EventParams {
  readonly commission: Record<string, never>;
  readonly worship: { readonly format: WorshipFormat; readonly topic?: string };
  readonly warn_response: { readonly kind: WarnResponseKind; readonly variant: number; readonly hex: number; readonly member: MemberId };
  readonly settlement_ridicule: { readonly variant: number };
  readonly disagreement: { readonly variant: number; readonly couple_a: HusbandId; readonly couple_b: HusbandId };
  readonly disagreement_resolved: { readonly couple_a: HusbandId; readonly couple_b: HusbandId };
  readonly nephilim_event_1: { readonly region: RegionId };
  readonly nephilim_event_2: { readonly region: RegionId };
  readonly nephilim_event_3: { readonly region: RegionId };
  readonly nephilim_event_4: { readonly region: RegionId };
  readonly lamech_death: Record<string, never>;
  readonly warn_reminder: { readonly ever_warned: boolean };
  readonly smith_offer: Record<string, never>;
  readonly complete: Record<string, never>;
}

type Triple = readonly [TextKey, TextKey, TextKey];

function pick(triple: Triple, variant: number): TextKey {
  const key = triple[variant];
  if (key === undefined) throw new Error(`unknown_text_variant:${variant}`);
  return key;
}

const RESPONSE_KEYS: Readonly<Record<WarnResponseKind, Triple>> = {
  ridicule: ['response.ridicule.0', 'response.ridicule.1', 'response.ridicule.2'],
  indifference: ['response.indifference.0', 'response.indifference.1', 'response.indifference.2'],
};
/** The text of the response to one warning visit, in one of its three variants. */
export const responseKey = (kind: WarnResponseKind, variant: number): TextKey => pick(RESPONSE_KEYS[kind], variant);

const SETTLEMENT_RIDICULE_KEYS: Triple = [
  'event.settlement_ridicule.0.body',
  'event.settlement_ridicule.1.body',
  'event.settlement_ridicule.2.body',
];
const DISAGREEMENT_KEYS: Triple = ['event.disagreement.0.body', 'event.disagreement.1.body', 'event.disagreement.2.body'];

const NEPHILIM_KEYS = {
  nephilim_event_1: { title: 'event.nephilim_event_1.title', body: 'event.nephilim_event_1.body' },
  nephilim_event_2: { title: 'event.nephilim_event_2.title', body: 'event.nephilim_event_2.body' },
  nephilim_event_3: { title: 'event.nephilim_event_3.title', body: 'event.nephilim_event_3.body' },
  nephilim_event_4: { title: 'event.nephilim_event_4.title', body: 'event.nephilim_event_4.body' },
} as const satisfies Record<string, { title: TextKey; body: TextKey }>;

interface EventBuilder<P> {
  readonly title: (p: P) => TextKey;
  readonly body: (p: P) => Line;
}
type EventBuilders = { readonly [K in EventId]: EventBuilder<EventParams[K]> };

const regionBody =
  (id: keyof typeof NEPHILIM_KEYS) =>
  (p: { readonly region: RegionId }): Line =>
    line(NEPHILIM_KEYS[id].body, { region_in: name(regionInKey(p.region)) });

const EVENTS: EventBuilders = {
  commission: { title: () => 'event.commission.title', body: () => line('event.commission.intro') },
  worship: {
    title: (p) => {
      if (p.format === 'prayer' || p.format === 'prepare') return worshipFormatKey(p.format);
      return isWorshipTopic(p.topic) ? worshipTopicKeys(p.topic).title : worshipFormatKey(p.format);
    },
    body: (p) => {
      if (p.format === 'prayer') return line(PRAYER_BODY_KEY);
      if (p.format === 'prepare') {
        if (!isPrepareTopic(p.topic)) throw new Error(`unknown_prepare_topic:${String(p.topic)}`);
        return line(prepareTopicKeys(p.topic).body);
      }
      if (!isWorshipTopic(p.topic)) throw new Error(`unknown_worship_topic:${String(p.topic)}`);
      return line(worshipTopicKeys(p.topic).body);
    },
  },
  warn_response: { title: () => 'ui.event.warn_response.title', body: (p) => line(responseKey(p.kind, p.variant), { member: name(memberKey(p.member)) }) },
  settlement_ridicule: { title: () => 'event.settlement_ridicule.title', body: (p) => line(pick(SETTLEMENT_RIDICULE_KEYS, p.variant)) },
  disagreement: {
    title: () => 'event.disagreement.title',
    body: (p) => line(pick(DISAGREEMENT_KEYS, p.variant), { couple_a: name(coupleKey(p.couple_a)), couple_b: name(coupleKey(p.couple_b)) }),
  },
  disagreement_resolved: { title: () => 'event.disagreement_resolved.title', body: () => line('event.disagreement_resolved.body') },
  nephilim_event_1: { title: () => NEPHILIM_KEYS.nephilim_event_1.title, body: regionBody('nephilim_event_1') },
  nephilim_event_2: { title: () => NEPHILIM_KEYS.nephilim_event_2.title, body: regionBody('nephilim_event_2') },
  nephilim_event_3: { title: () => NEPHILIM_KEYS.nephilim_event_3.title, body: regionBody('nephilim_event_3') },
  nephilim_event_4: { title: () => NEPHILIM_KEYS.nephilim_event_4.title, body: regionBody('nephilim_event_4') },
  lamech_death: { title: () => 'event.lamech_death.title', body: () => line('event.lamech_death.body') },
  warn_reminder: {
    title: () => 'event.warn_reminder.title',
    body: (p) => line(p.ever_warned ? 'event.warn_reminder.body' : 'event.warn_reminder.first.body'),
  },
  smith_offer: { title: () => 'event.smith_offer.title', body: () => line('event.smith_offer.body') },
  complete: { title: () => 'event.complete.title', body: () => line('event.complete.body') },
};

/** The heading and the text of an event. The event's parameters are the ones the simulation sends (`EventParams`). */
export function describeEvent(event: GameEvent): { readonly title: Line; readonly body: Line } {
  const builder = EVENTS[event.id] as EventBuilder<unknown>;
  return { title: line(builder.title(event.params)), body: builder.body(event.params) };
}

/** The same, from typed parameters. */
export function eventLines<K extends EventId>(id: K, params: EventParams[K]): { readonly title: Line; readonly body: Line } {
  const builder = EVENTS[id] as EventBuilder<EventParams[K]>;
  return { title: line(builder.title(params)), body: builder.body(params) };
}

// ---------------------------------------------------------------- Forecast

/** The parts of the forecast that become a note. */
export type ForecastNotesInput = Pick<
  Forecast,
  | 'foodLastsToHarvest'
  | 'foodSeasons'
  | 'foodSeasonsWithCrop'
  | 'expectedCrop'
  | 'wornTools'
  | 'stage'
  | 'yearsLeft'
  | 'severalWarnUnprepared'
>;

/**
 * Forecast notes that the simulation names by id (decision 64). `several_warn_unprepared` has no parameters.
 * The forecast's `severalWarnUnprepared` flag becomes this note.
 */
export type ForecastNoteId = 'several_warn_unprepared';
const FORECAST_NOTE_KEYS: Readonly<Record<ForecastNoteId, TextKey>> = {
  several_warn_unprepared: 'ui.forecast.several_warn_unprepared',
};
export const forecastNoteKey = (id: ForecastNoteId): TextKey => FORECAST_NOTE_KEYS[id];

/**
 * The notes under a forecast: the food, worn tools, what the current stage still needs and how long the
 * building takes at this pace. A refused order is not here; its reason comes from `refusalKey`.
 */
export function forecastNotes(forecast: ForecastNotesInput): readonly Line[] {
  const notes: Line[] = [];
  if (forecast.foodLastsToHarvest) {
    notes.push(line('ui.forecast.food_lasts'));
  } else {
    notes.push(line('ui.forecast.food_short', { seasons: forecast.foodSeasons }));
    if (forecast.expectedCrop > 0) notes.push(line('ui.forecast.food_short_crop', { seasons: forecast.foodSeasonsWithCrop }));
  }
  for (const worn of forecast.wornTools) {
    notes.push(line('ui.forecast.tools_worn', { set: name(toolSetKey(worn.set)), condition: name(toolConditionKey(worn.condition)) }));
  }
  if (forecast.severalWarnUnprepared) notes.push(line(forecastNoteKey('several_warn_unprepared')));
  const stage = forecast.stage;
  if (stage === null) {
    notes.push(line('ui.forecast.all_stages_done'));
  } else if (stage.remaining === null) {
    const [first, second] = stage.designMissing;
    notes.push(
      first !== undefined && second !== undefined
        ? line('ui.forecast.stage_needs_design_two', { stage: name(stageKey(stage.stage)), first: name(sectionKey(first)), second: name(sectionKey(second)) })
        : line('ui.forecast.stage_needs_design', { stage: name(stageKey(stage.stage)), part: first !== undefined ? name(sectionKey(first)) : '' }),
    );
  } else if (stage.remaining > 0) {
    notes.push(
      line(stage.material === 'beams' ? 'ui.forecast.stage_needs.beams' : 'ui.forecast.stage_needs.pitch', {
        stage: name(stageKey(stage.stage)),
        remaining: Math.round(stage.remaining * 10) / 10,
      }),
    );
  } else {
    notes.push(line('ui.forecast.stage_complete', { stage: name(stageKey(stage.stage)) }));
  }
  notes.push(forecast.yearsLeft === null ? line('ui.forecast.years_unknown') : line('ui.forecast.years_left', { years: forecast.yearsLeft }));
  return notes;
}

// ---------------------------------------------------------------- The outlook of an order

const OUTLOOK_KEYS: Readonly<Record<OutlookResource, TextKey>> = {
  logs: 'ui.outlook.res.logs',
  beams: 'ui.outlook.res.beams',
  raw_tar: 'ui.outlook.res.raw_tar',
  pitch: 'ui.outlook.res.pitch',
  larder: 'ui.outlook.res.larder',
  stores: 'ui.outlook.res.stores',
  pile_logs: 'ui.outlook.res.pile_logs',
  pile_raw_tar: 'ui.outlook.res.pile_raw_tar',
  timber: 'ui.outlook.res.timber',
  sown: 'ui.outlook.res.sown',
  tended: 'ui.outlook.res.tended',
  crop: 'ui.outlook.res.crop',
  explored: 'ui.outlook.res.explored',
  stage: 'ui.outlook.res.stage',
  tools_repaired: 'ui.outlook.res.tools_repaired',
  skill_points: 'ui.outlook.res.skill_points',
};
/** The sentence part for one amount that an order gives or takes ("{amount} logs"). */
export const outlookKey = (resource: OutlookResource): TextKey => OUTLOOK_KEYS[resource];

const OUTLOOK_LIMIT_KEYS: Readonly<Record<OutlookLimit, TextKey>> = {
  timber: 'ui.outlook.limit.timber',
  pile: 'ui.outlook.limit.pile',
  stock: 'ui.outlook.limit.stock',
  stage: 'ui.outlook.limit.stage',
  field: 'ui.outlook.limit.field',
  price: 'ui.outlook.limit.price',
};
const STOCK_NAME_KEYS = {
  logs: 'ui.outlook.stock.logs',
  beams: 'ui.outlook.stock.beams',
  raw_tar: 'ui.outlook.stock.raw_tar',
  pitch: 'ui.outlook.stock.pitch',
  larder: 'ui.outlook.stock.larder',
} as const satisfies Partial<Record<OutlookResource, TextKey>>;
const STOCK_HELP_KEYS = {
  logs: 'ui.outlook.stock_help.logs',
  beams: 'ui.outlook.stock_help.beams',
  raw_tar: 'ui.outlook.stock_help.raw_tar',
  pitch: 'ui.outlook.stock_help.pitch',
} as const satisfies Partial<Record<OutlookResource, TextKey>>;

/**
 * The line for a stock that is short: it names the stock the order takes from (read from the order's own takes), and, where
 * the stock is made by one kind of work, what to do first. An empty stock counts like any other. Without a stock among the takes, the general line.
 */
export function stockLimitLines(takes: readonly OutlookAmount[]): readonly string[] {
  const taken = takes.find((amount) => amount.resource in STOCK_NAME_KEYS)?.resource as keyof typeof STOCK_NAME_KEYS | undefined;
  if (taken === undefined) return [t('ui.outlook.limit.stock')];
  const lines = [t('ui.outlook.limit.stock_named', { stock: t(STOCK_NAME_KEYS[taken]) })];
  const help = (STOCK_HELP_KEYS as Partial<Record<string, TextKey>>)[taken];
  if (help) lines.push(t(help));
  return lines;
}

/** What a screen reader hears when a refusal's notice appears: the notice's title and its line; nothing when there is none. */
export function refusalAnnouncement(line: string | null): string {
  return line ? `${t('ui.hud.notice_refused')}. ${line}` : '';
}

/** What cut an order's yield, in words. */
export const outlookLimitKey = (limit: OutlookLimit): TextKey => OUTLOOK_LIMIT_KEYS[limit];

/** One amount of an outlook as a phrase; "about" is said only where the amount is not exact. Names stand without an article. */
export function outlookText(amount: OutlookAmount): string {
  const phrase = t(outlookKey(amount.resource), {
    amount: Math.round(amount.amount * 10) / 10,
    stage: amount.stage ? t(stageKey(amount.stage)) : '',
    set: amount.set ? t(toolSetKey(amount.set)) : '',
    skill: amount.skill ? t(skillKey(amount.skill)) : '',
  });
  return amount.exact ? phrase : t('ui.outlook.about', { line: phrase });
}
