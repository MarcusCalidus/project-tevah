/**
 * The public surface of the simulation core. Other layers import only from this file.
 * Everything here is pure: no DOM, no clock, no Math.random. States are plain JSON data.
 * Section numbers refer to docs/tier1-rules.md.
 */

// Saved-game format and the campaign wrapper (section 15).
/** Version of the saved-game format. Raised, with a migration, whenever the format changes. */
export { FORMAT_VERSION } from './campaign.ts';
/** Campaign: current state, state at the season's start, one restore point per year. */
export type { Campaign, LoadResult } from './campaign.ts';
export type { EndSeasonResult } from './season-campaign.ts';
/** newCampaign(seed): a new campaign at turn 0. campaignFromState(state): a campaign that starts from a state. */
export { campaignFromState } from './campaign.ts';
export { newCampaign } from './season-campaign.ts';
/** endSeason(campaign, plan): resolves the season; on a failure (or the refusal campaign_complete) the campaign is returned unchanged. */
export { endSeason } from './season-campaign.ts';
/** changeDesign(campaign, section, values): a design change on the current state (section 8). */
export { changeDesign } from './season-campaign.ts';
/** restartSeason(campaign): back to the state at the start of the current season. */
export { restartSeason } from './season-campaign.ts';
/** returnToYear(campaign, year): back to the start of an earlier year; later restore points are discarded. restoreYears lists the years. */
export { returnToYear, restoreYears } from './season-campaign.ts';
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
/** emptyPlan(): a plan with only rest days kept (decision 89): no worship evening, no focus, everybody stays. */
export { emptyPlan } from './api.ts';
/**
 * seasonPlan(source, previous): the plan a new season starts with (decision 123): emptyPlan() with
 * the skill in focus of `previous` kept while it can still be the focus (not yet learned). Null
 * `previous`: no focus. Never picks a skill of its own.
 */
export { seasonPlan } from './api.ts';

// The map (section 2).
/**
 * getMap(): the one fixed map (terrain, regions, fertility, full timber, axial coordinates, the settlements with a smith or tents,
 * and the ark's footprint: `arkFootprint`, its 24 hexes, and `arkRow`, the 8 hexes the ark stands on from west to east;
 * `ark` is the build site at the row's end next to `home`). Not part of the state; it holds no hidden value.
 */
export { getMap } from './mapgen.ts';
export type { GameMap, MapHex } from './mapgen.ts';
/** Hex helpers: hexIndex(col, row), neighbours(index), distance(a, b), hexesWithin(centre, radius). */
export { hexIndex, neighbours, distance, hexesWithin } from './hex.ts';

// The design (sections 7 and 8).
/** setDesign(state, section, values): sets parameters of one section; refused once its check has passed. */
export { setDesign } from './design.ts';
/**
 * stageAmount(design, stage), stageList(design), currentStage(source): the stages in build order
 * (the entrance right after the frame, decision 91). designNeeded(source): the first section that
 * must be set before the current stage can be worked on; designMissing(source): all of them, the
 * hull first (the frame waits for the hull and the entrance).
 */
export { stageAmount, stageList, currentStage, designNeeded, designMissing } from './api.ts';
export type { DesignResult, SectionValues } from './design.ts';
/** Every design parameter with its section, options and commanded value. */
export { DESIGN_PARAMETERS } from './data/design.ts';
export type { DesignOption, DesignParameterDef } from './data/design.ts';

// Questions the interface asks before the season ends: pure, cheap, from a state or a campaign (Source).
export type { Source } from './api.ts';
/** playerView(source): what the player may see (section 21); the interface and the renderer work from it. */
export { playerView } from './api.ts';
export type { PlayerView } from './view.ts';
/** checkOrder(source, member, order): possible (with path cost d) or a refusal reason. ordersAt: the orders that fit a hex. */
export { checkOrder, ordersAt } from './api.ts';
/** normalizeOrder(order): the order as the season's resolution reads it (the footprint is one place, decision 79). Read-only, for the map's layout (decision 131). */
export { normalizeOrder } from './orders.ts';
/**
 * orderOutlook(source, plan, member, order): what the order is expected to give and take this
 * season with the rest of the plan as it stands (decision 104): gives and takes as resource ids
 * with plain amounts (each says whether it is exact or an expectation), the way's cost, the limit
 * that cut it, the practice group and the set of tools it wears. A refused order gives its reason.
 */
export { orderOutlook } from './api.ts';
export type { OrderOutlook, OutlookAmount, OutlookResult } from './outlook.ts';
/** isThreatened(source, hex): the hex lies in a threatened region (warn before accepting the order). */
export { isThreatened } from './api.ts';
/** pathTo(source, hex): the cheapest path from the site and its cost d, or null. */
export { pathTo } from './api.ts';
/** seasonOf / yearOf: the season and year of a turn. */
export { seasonOf, yearOf } from './world.ts';
/**
 * owned(value): plain data as the core keeps it: the value itself if the core sealed it, otherwise a sealed copy (the
 * caller's value is never frozen or changed). Step 22k: the worker of the stay's answers (src/app/rt/stay-work.ts) seals
 * the state it was sent with it, so that the answers asked on that state share what staycost.ts keeps beside a sealed one.
 */
export { owned } from './world.ts';
/**
 * forecast(source, plan): expected outputs (with the tools as they are), refused orders, the food
 * (seasons it lasts, the expected crop, whether it lasts to the next harvest), worn or blunt tools,
 * the current stage's need, years left, and whether several members warn while the household is not
 * prepared for ridicule (decision 64).
 */
export { forecast } from './api.ts';
export type { Forecast, SkillInfo, StageInfo } from './queries.ts';
/** unityWord(source): the word for unity (never the number). */
export { unityWord } from './api.ts';
/** comfortPossible(source) and talkPossible(source): whether comfort and talk can be chosen this season. */
export { comfortPossible, talkPossible } from './api.ts';
/** skillStatus(source): each skill's progress and whether it can be the focus. stageStatus(source): each stage's progress. */
export { skillStatus, stageStatus } from './api.ts';

// The engine in real time (docs/rtwp-rules.md), beside the season engine until it carries a whole
// campaign: two frozen objects and the types with the prefix `Rt`. `rtEngine` and the types that hold
// the state (RtState, RtRegion, RtTickResult, RtActResult; step 21: RtCampaign and the results that
// carry it, RtCampaignTickResult, RtCampaignActResult, RtLoadResult, and `rtSaves`) hold the whole
// state, hidden values included: the interface, the map, the art and the sound may not import them
// (tools/eslint-rules/hidden.ts, HOLDERS).
/**
 * rt: the calendar (TICKS_PER_SECOND, SEASON_TICKS, seasonIndexOf, seasonOfTick, yearOfTick,
 * ticksIntoSeason, endsSeason), the ground (centreOf, hexAt, distanceMm), the ways (buildNetwork,
 * wayHome, wayBetween, wayTicks) and the engine's id lists (RT_EVENT_IDS, ROLES, MEMBER_DOINGS,
 * IDLE_REASONS, LOAD_CARGOS, ROLE_REFUSALS, FOCUS_REFUSALS, ORDER_KINDS, ORDER_STAGES, ORDER_WAITS,
 * ORDER_REFUSALS, ORDER_NOTES, STAY_STAGES, GATHERING_STAGES, ROUTINE_REFUSALS, ROLE_NOTES,
 * RECALL_REFUSALS); step 22c: what a role takes, zoneRuleOf(role), zoneKindOf(role) and
 * workPlaceOf(role) (RtZoneRule, RtZoneKind). Nothing in it holds or advances a state.
 * rtEngine: newRtGame(seed), tick(state), act(state, action), checkOrder(state, member, order),
 * checkRole(state, member, role, zone), view(state); step 22c: outlook(state, member, role, zone),
 * what a role would bring in a season (RtRoleOutlook, RtOutlookAmount, RtOutlookResult), and in the
 * view the food forecast (RtFoodForecast) and each member's `brings`; decision 204: eveningCost(state,
 * rotation), comfortCost(state) and (decision 234) restCost(state), what a stay at home would cost of
 * a harvest, a sowing or tending
 * (RtStayCost, RtStayLoss: ids and numbers, no hidden value); step 21: newRtCampaign(seed),
 * tickCampaign(campaign), actCampaign(campaign, action), returnTo(campaign, point),
 * returnYears(campaign). RtView, the view, holds no hidden value and may be read by every layer; it
 * has the open alerts (RtViewAlert).
 * rtSaves (step 21): serializeRtCampaign(campaign), loadRtCampaign(text); apart from rtEngine because
 * reading an old save runs through the season engine's loader (src/sim/rt/saves.ts).
 */
export { rt, rtEngine } from './rt/index.ts';
export { rtSaves } from './rt/saves.ts';
export type { RtLoadResult } from './rt/saves.ts';
export type {
  RtState,
  RtMember,
  RtWhere,
  RtLoad,
  RtClaim,
  RtJob,
  RtField,
  RtView,
  RtViewMember,
  RtViewOrder,
  RtViewRoutine,
  RtViewAlert,
  RtFoodForecast,
  RtRoleOutlook,
  RtOutlookAmount,
  RtOutlookResult,
  RtStayCost,
  RtStayLoss,
  RtRegion,
  RtAlert,
  RtEvent,
  RtAction,
  RtOrder,
  RtErrand,
  RtWorship,
  RtRoutine,
  RtGathering,
  RtCampaign,
  RtCampaignTickResult,
  RtCampaignActResult,
  RtRestorePoint,
  RtSuggestion,
  ActRefusal as RtActRefusal,
  ActResult as RtActResult,
  TickResult as RtTickResult,
  OrderCheck as RtOrderCheck,
  RoleCheck as RtRoleCheck,
  Point as RtPoint,
  Network as RtNetwork,
  RegionLike as RtRegionLike,
  ZoneKind as RtZoneKind,
  ZoneRule as RtZoneRule,
  RtEventId,
  RoleId as RtRoleId,
  DoingId as RtDoingId,
  WhyId as RtWhyId,
  LoadCargo as RtLoadCargo,
  RoleRefusal as RtRoleRefusal,
  FocusRefusal as RtFocusRefusal,
  OrderKind as RtOrderKind,
  OrderStage as RtOrderStage,
  OrderWait as RtOrderWait,
  OrderRefusal as RtOrderRefusal,
  OrderNote as RtOrderNote,
  RoleNote as RtRoleNote,
  StayStage as RtStayStage,
  GatheringStage as RtGatheringStage,
  RoutineRefusal as RtRoutineRefusal,
  RecallRefusal as RtRecallRefusal,
} from './rt/index.ts';

// Reference strategy and fixtures.
/** referenceTurn(state, options?): the design changes and plan of a careful player. referenceSeason(campaign, options?): plays them. */
export { referenceTurn, referenceSeason, REFERENCE_DEFAULTS } from './strategy.ts';
export type { ReferenceTurn, DesignChange, ReferenceOptions } from './strategy.ts';
/**
 * fixtureCampaign(name) / fixtureState(name): prepared states played with the reference strategy from a fixed seed.
 * fixturePlan(name): the plan a fixture comes with for its season (`stage_end`, `lamech`), or null.
 */
export { fixtureCampaign, fixturePlan, fixtureState } from './fixtures.ts';
/**
 * The fixtures as recorded data (step 32a): fixtureText(name) loads, on demand, the recorded campaign of a fixture
 * as the text of a stored game (format 5), to be read with deserializeCampaign or rtSaves.loadRtCampaign.
 * isFixtureName(name): whether a name is one of FIXTURES (for `?fixture=`).
 */
export { fixtureText, isFixtureName } from './fixture-records.ts';

// Id lists, so that other layers can prove every id has a text in each language.
export {
  MEMBERS,
  HUSBANDS,
  TERRAINS,
  REGIONS,
  REGION_STATUSES,
  SEASONS,
  TASKS,
  TOOL_SETS,
  TOOL_CONDITIONS,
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
  LOAD_REFUSALS,
  WARN_RESPONSE_KINDS,
  VARIANT_COUNT,
  REPORT_IDS,
  EVENT_IDS,
  FIXTURES,
  OUTLOOK_RESOURCES,
  OUTLOOK_LIMITS,
} from './ids.ts';
export type {
  MemberId,
  HusbandId,
  TerrainId,
  RegionId,
  RegionStatus,
  SeasonId,
  TaskId,
  ToolSet,
  ToolCondition,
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
  LoadRefusal,
  WarnResponseKind,
  ReportId,
  EventId,
  FixtureName,
  OutlookResource,
  OutlookLimit,
} from './ids.ts';
