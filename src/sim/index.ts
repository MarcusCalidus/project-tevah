/**
 * The public surface of the simulation core. Other layers import only from this file.
 * Everything here is pure: no DOM, no clock, no Math.random. States are plain JSON data.
 * Section numbers refer to docs/tier1-rules.md.
 */

// Saved-game format and the campaign wrapper (section 15).
/** Version of the saved-game format. Raised, with a migration, whenever the format changes. */
export { FORMAT_VERSION } from './campaign.ts';
/** Campaign: current state, state at the season's start, one restore point per year. */
export type { Campaign, EndSeasonResult, LoadResult } from './campaign.ts';
/** newCampaign(seed): a new campaign at turn 0. campaignFromState(state): a campaign that starts from a state. */
export { newCampaign, campaignFromState } from './campaign.ts';
/** endSeason(campaign, plan): resolves the season; on a failure (or the refusal campaign_complete) the campaign is returned unchanged. */
export { endSeason } from './campaign.ts';
/** changeDesign(campaign, section, values): a design change on the current state (section 8). */
export { changeDesign } from './campaign.ts';
/** restartSeason(campaign): back to the state at the start of the current season. */
export { restartSeason } from './campaign.ts';
/** returnToYear(campaign, year): back to the start of an earlier year; later restore points are discarded. restoreYears lists the years. */
export { returnToYear, restoreYears } from './campaign.ts';
/** serializeCampaign / deserializeCampaign: versioned JSON text; MIGRATIONS[v] turns format v into v + 1. */
export { serializeCampaign, deserializeCampaign, MIGRATIONS } from './campaign.ts';

// The game state and season resolution (sections 4, 5, 16, 20).
/** The game state and everything a season takes and gives: plain JSON data. */
export type {
  GameState,
  SeasonPlan,
  Order,
  OrderCheck,
  ReportEntry,
  GameEvent,
  Failure,
  SeasonResult,
  Params,
  DesignValues,
  MemberState,
  RegionState,
  Pile,
  FieldState,
  Disagreement,
} from './types.ts';
/** newGame(seed): the state at turn 0; the commission is in `lastEvents`. */
export { newGame } from './newgame.ts';
/** resolveSeason(state, plan): pure; the next state with report and events, or a failure and no state. */
export { resolveSeason } from './resolve.ts';
/** What one member's order produced or is expected to produce. */
export type { Output } from './resolve.ts';
/** emptyPlan(): a plan with nothing set (no worship, no rest, everybody stays). */
export { emptyPlan } from './work.ts';

// The map (section 2).
/** getMap(): the one fixed map (terrain, regions, fertility, full timber, axial coordinates). Not part of the state. */
export { getMap } from './mapgen.ts';
export type { GameMap, MapHex } from './mapgen.ts';
/** Hex helpers: hexIndex(col, row), neighbours(index), distance(a, b), hexesWithin(centre, radius). */
export { hexIndex, neighbours, distance, hexesWithin } from './hex.ts';

// The design (sections 7 and 8).
/** setDesign(state, section, values): sets parameters of one section; refused once its check has passed. */
export { setDesign, stageAmount, stageList, currentStage } from './design.ts';
export type { DesignResult, SectionValues } from './design.ts';
/** Every design parameter with its section, options and commanded value. */
export { DESIGN_PARAMETERS } from './data/design.ts';
export type { DesignOption, DesignParameterDef } from './data/design.ts';

// Questions the interface asks before the season ends (all pure and cheap).
/** checkOrder(state, member, order): possible (with path cost d) or a refusal reason. ordersAt: the orders that fit a hex. */
export { checkOrder, ordersAt } from './orders.ts';
/** isThreatened(state, hex): the hex lies in a threatened region (warn before accepting the order). */
export { isThreatened } from './queries.ts';
/** pathTo(state, hex): the cheapest path from the site and its cost d, or null. seasonOf / yearOf: the season and year of a turn. */
export { pathTo, seasonOf, yearOf } from './world.ts';
/** forecast(state, plan): expected outputs, refused orders, food seasons, current stage's need, years left. */
export { forecast } from './queries.ts';
export type { Forecast, SkillInfo, StageInfo } from './queries.ts';
/** unityWord(state) and workFactor(state): the word for unity (never the number) and its work factor. */
export { unityWord, workFactor } from './queries.ts';
/** skillStatus(state): each skill's progress and whether it can be the focus. stageStatus(state): each stage's progress. */
export { skillStatus, stageStatus } from './queries.ts';

// Reference strategy and fixtures.
/** referenceTurn(state): the design changes and plan of a careful player. referenceSeason(campaign): plays them. */
export { referenceTurn, referenceSeason } from './strategy.ts';
export type { ReferenceTurn, DesignChange } from './strategy.ts';
/** fixtureCampaign(name) / fixtureState(name): prepared states played with the reference strategy from a fixed seed. */
export { fixtureCampaign, fixtureState } from './fixtures.ts';

// Id lists, so that other layers can prove every id has a text in each language.
export {
  MEMBERS,
  HUSBANDS,
  TERRAINS,
  REGIONS,
  REGION_STATUSES,
  SEASONS,
  TASKS,
  PRACTICE_GROUPS,
  CARGOS,
  RESOURCES,
  MATERIALS,
  SKILLS,
  SKILL_BRANCHES,
  STAGES,
  DESIGN_SECTIONS,
  DESIGN_PARAMETER_IDS,
  WORSHIP_FORMATS,
  WORSHIP_TOPICS,
  PREPARE_TOPICS,
  UNITY_WORDS,
  FAILURES,
  REFUSAL_REASONS,
  DESIGN_REFUSALS,
  SEASON_REFUSALS,
  WARN_RESPONSE_KINDS,
  VARIANT_COUNT,
  REPORT_IDS,
  EVENT_IDS,
  FIXTURES,
} from './ids.ts';
export type {
  MemberId,
  HusbandId,
  TerrainId,
  RegionId,
  RegionStatus,
  SeasonId,
  TaskId,
  PracticeGroup,
  Cargo,
  ResourceId,
  MaterialId,
  SkillId,
  SkillBranch,
  StageId,
  SectionId,
  DesignParameterId,
  WorshipFormat,
  WorshipTopic,
  PrepareTopic,
  UnityWord,
  FailureId,
  RefusalReason,
  DesignRefusal,
  SeasonRefusal,
  WarnResponseKind,
  ReportId,
  EventId,
  FixtureName,
} from './ids.ts';
