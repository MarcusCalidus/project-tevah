import { SEASON_TICKS } from '../data/rt.ts';
import { currentStage, designMissingFor } from '../design.ts';
import { PRACTICE_GROUPS, TOOL_SETS } from '../ids.ts';
import type {
  DoingId,
  GatheringStage,
  HusbandId,
  MemberId,
  OrderKind,
  OrderStage,
  OrderWait,
  PracticeGroup,
  PrepareTopic,
  RegionId,
  RegionStatus,
  RoleId,
  SeasonId,
  SectionId,
  SkillId,
  StageId,
  StayStage,
  ToolCondition,
  ToolSet,
  UnityWord,
  WhyId,
} from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { skillStatus, stageStatus } from '../status.ts';
import type { SkillInfo, StageInfo } from '../status.ts';
import type { DesignValues, Pile } from '../types.ts';
import { practiceLevel, toolWordOf, unityWordOf } from '../work.ts';
import { deepFreeze, isProtected, seasonOf, yearOf } from '../world.ts';
import { working } from './draft.ts';
import type { Working, WorkingMember } from './draft.ts';
import { centreOf } from './geometry.ts';
import type { Point } from './geometry.ts';
import { setsAway } from './errands.ts';
import { foodForecast } from './food.ts';
import { fieldsNeed, waitingFarmerWhy } from './loops.ts';
import type { RtFoodForecast } from './food.ts';
import { householdOutlook } from './outlook.ts';
import type { RtRoleOutlook } from './outlook.ts';
import { seenState } from './seen.ts';
import { comfortPossible } from './routine.ts';
import { seasonIndexOf, seasonOfTick, ticksIntoSeason, yearOfTick } from './time.ts';
import type { RtEvent, RtField, RtLoad, RtMember, RtState, RtWorship } from './types.ts';
import { consentOf, cutOff } from './walk.ts';
import { lineHexAt, linePoint, offPoint } from './line.ts';
import { hexOfMember } from './zones.ts';

/** A member's direct order as the player may see it (rules section 6): what it is and how far it has come. */
export interface RtViewOrder {
  readonly kind: OrderKind;
  /** The settlement's hex for `warn` and `visit_smith`; null for `explore`. */
  readonly settlement: number | null;
  /** The point of an `explore` order; null otherwise. */
  readonly point: Point | null;
  /** The sets of tools a `visit_smith` order names; empty otherwise. */
  readonly sets: readonly ToolSet[];
  readonly stage: OrderStage;
  /** Why it waits, while `waiting`, once that is known; null otherwise. */
  readonly waits: OrderWait | null;
}

/** The standing routine as the player may see it (rules sections 7 and 17). */
export interface RtViewRoutine {
  /** The worship evening's rotation; empty: not arranged. */
  readonly rotation: readonly RtWorship[];
  /** The entry the next evening called will take, or null when none is arranged. */
  readonly next: RtWorship | null;
  readonly arranged: boolean;
  readonly rest: boolean;
  /** The index of the season at whose start the next coming home is due. */
  readonly dueSeason: number;
  /** Whether the family is called, gathered, at its evening or resting, or nothing is under way. */
  readonly stay: StayStage;
  /**
   * Whether rest counts as neglected now (yes or no, told in words; not a hidden value): rest that is
   * taken counts, so the switch may be on while it is not being kept.
   */
  readonly restNeglected: boolean;
}

/** A member as the player may see them (rules section 17). */
export interface RtViewMember {
  readonly id: MemberId;
  /** Where the member is, in whole millimetres: a place's hex centre (the layout places the figure inside it), or the point on the way or the line. */
  readonly point: Point;
  /** The hex of the place the member is at, or null on a way or a line. */
  readonly place: number | null;
  /** On a way, the direction as the two hexes of the stretch; on a line straight across a zone (decision 193), its two end hexes, which need not be neighbours; null at a place. */
  readonly heading: { readonly from: number; readonly to: number } | null;
  readonly role: RoleId | null;
  readonly zone: Point | null;
  readonly doing: DoingId;
  readonly why: WhyId | null;
  readonly load: RtLoad | null;
  /** The practice level (0 to 3) per group. */
  readonly practice: Readonly<Record<PracticeGroup, number>>;
  /** The direct order and how far it has come, or null. */
  readonly order: RtViewOrder | null;
  /** Step 21: the `threatened` regions the player has said yes to for the member, with the role or zone and with the order (rules sections 4 to 6). */
  readonly consent: readonly RegionId[];
  /** Step 21: whether the member cannot come home without crossing land that is threatened or unsafe, and waits where they are (rules section 11). */
  readonly cutOff: boolean;
  /**
   * Step 21: whether the member is recalled (rules section 6): they hurry home and stay there until
   * the regions they left are safe again or the player gives a role, a zone or an order.
   */
  readonly recalled: boolean;
  /**
   * Step 22c (rules section 17): what the member's role brings in a season at the present pace, worked
   * out from this view alone (outlook.ts), which is also where unity's work factor shows, as an effect on
   * the amounts and never as a number of its own; null with no role.
   */
  readonly brings: RtRoleOutlook | null;
}

/**
 * Step 21 (rules sections 11 and 17): an open alert, with everybody in danger from it now (none: it
 * concerns nobody). There is one for every `threatened` region, whether it lists members or not.
 */
export interface RtViewAlert {
  readonly region: RegionId;
  readonly members: readonly MemberId[];
  /**
   * Step 22c (rules sections 11 and 17): the season and the year at whose end the region becomes
   * `unsafe`, so that the window is told by the calendar, never as ticks or seconds. How long the region
   * then stays `unsafe` is not told.
   */
  readonly unsafeAfter: { readonly season: SeasonId; readonly year: number };
}

/**
 * Rules section 17 and tier 1 section 21: what the player may see of a state in real time. It holds
 * everything the interface and the map need, and none of the hidden values: no unity number, no
 * violence level, no time at which a region changes, no season of the last warning visit, no seed.
 */
export interface RtView {
  readonly tick: number;
  readonly season: SeasonId;
  readonly year: number;
  /** How far the season has run: the ticks of it that have passed, 0 to SEASON_TICKS − 1. */
  readonly seasonTicks: number;
  /** The ticks of a season, so that `seasonTicks` can be shown as a share. */
  readonly seasonLength: number;
  readonly complete: boolean;
  readonly members: readonly RtViewMember[];
  readonly regions: readonly { readonly id: RegionId; readonly status: RegionStatus; readonly protected: boolean }[];
  /**
   * Step 21: the open alerts, one for each `threatened` region, in the order of the regions. How long is
   * left of a window is never told as time: each alert names the season at whose end it closes (step 22c).
   */
  readonly alerts: readonly RtViewAlert[];
  /** 1 where the hex is explored, by hex index. */
  readonly explored: readonly number[];
  /** The piles on explored land (rules section 17: the view shows only explored land). */
  readonly piles: readonly Pile[];
  /** The fields on explored land; `household` is false for a settlement's. */
  readonly fields: readonly (RtField & { readonly household: boolean })[];
  /** Logs standing on each explored forest hex. */
  readonly timber: readonly { readonly hex: number; readonly logs: number }[];
  readonly stock: RtState['stock'];
  /** Each set of tools as its word; the condition's number is not shown. */
  readonly tools: Readonly<Record<ToolSet, ToolCondition>>;
  readonly design: DesignValues;
  /** Sections whose check has passed; they can no longer be changed. */
  readonly lockedSections: readonly SectionId[];
  /** The first section that must be set before the current stage can be worked on, or null. */
  readonly designNeeded: SectionId | null;
  /** Every section that must still be set before the current stage can be worked on, the hull first. */
  readonly designMissing: readonly SectionId[];
  readonly currentStage: StageId | null;
  readonly stages: readonly StageInfo[];
  /** Each skill with its learning points and cost (tier 1 section 6). */
  readonly skills: readonly SkillInfo[];
  /** The skill in focus, or null: no skill is in focus (rules section 7). */
  readonly focus: SkillId | null;
  /** Family unity as a word; the number is never shown. */
  readonly unity: UnityWord;
  /** The open disagreement, by the husbands of the two couples. */
  readonly disagreement: { readonly a: HusbandId; readonly b: HusbandId } | null;
  /** The standing routine and where the coming home stands (rules section 7). */
  readonly routine: RtViewRoutine;
  /** Whether talking the open disagreement through can be taken now (decision 173). */
  readonly talkPossible: boolean;
  /** Where talking it through stands once taken (`called`, `together`, `put_off` while a member it calls is cut off), or null. */
  readonly talk: GatheringStage | null;
  /** Whether comforting one another can be taken now: the two seasons after Lamech's death, once. */
  readonly comfortPossible: boolean;
  /** Where comforting one another stands once taken (`called`, `together`, `done`, `put_off` while a member is cut off), or null. */
  readonly comfort: GatheringStage | null;
  /** Whether the household is prepared for each topic in this season (yes or no); until when stays hidden. */
  readonly prepared: Readonly<Record<PrepareTopic, boolean>>;
  /** The sets of tools on their way to a smith with a member, or brought home from one (rules section 6). */
  readonly toolsAway: readonly ToolSet[];
  /** Step 22c (rules section 8): whether the food lasts until the next harvest, from the stocks and the fields as they stand (food.ts). */
  readonly food: RtFoodForecast;
  readonly lastEvents: readonly RtEvent[];
}

function orderView(m: RtMember): RtViewOrder | null {
  const e = m.order;
  if (!e) return null;
  const o = e.order;
  return {
    kind: o.kind,
    settlement: o.kind === 'explore' ? null : o.settlement,
    point: o.kind === 'explore' ? { x: o.x, y: o.y } : null,
    sets: o.kind === 'visit_smith' ? [...o.sets] : [],
    stage: e.stage,
    waits: e.waits,
  };
}

function routineView(state: RtState): RtViewRoutine {
  const r = state.routine;
  const n = r.rotation.length;
  const next = n > 0 ? (r.rotation[r.next % n] ?? null) : null;
  return {
    rotation: r.rotation.map((e) => ({ format: e.format, topic: e.topic })),
    next: next ? { format: next.format, topic: next.topic } : null,
    arranged: n > 0,
    rest: r.rest,
    dueSeason: r.dueSeason,
    stay: r.stay,
    restNeglected: !(r.restKept === null ? r.rest : r.restKept),
  };
}

/**
 * The point of a member in whole millimetres: at a place its hex's centre; on a way the point `mm`
 * along the stretch, on a line the point `mm` along it, worked out with whole numbers (rules section 16);
 * leaving a line (step 22e), the point on the straight walk from the line's point to the middle of the
 * land under it.
 */
export function pointOf(m: Pick<RtMember, 'where'>): Point {
  const w = m.where;
  if (w.kind === 'place') return centreOf(w.hex);
  if (w.kind === 'off_line') return offPoint(w.lineFrom, w.lineTo, w.at, w.gone);
  return linePoint(w.from, w.to, w.mm);
}

/** The two hexes a member walks between, for the view: none at a place; leaving a line (step 22e), the land under the point, which they walk to the middle of. */
function headingOf(w: RtMember['where']): { readonly from: number; readonly to: number } | null {
  if (w.kind === 'place') return null;
  if (w.kind === 'off_line') {
    const hex = lineHexAt(w.lineFrom, w.lineTo, w.at);
    return { from: hex, to: hex };
  }
  return { from: w.from, to: w.to };
}

/**
 * Rules section 5: why a member waits or walks, as the view tells it: the state's own reason, except one
 * that a new season has made untrue. At a season's first tick a farmer holds the reason of the last
 * season's step until their own step in this tick; where it was `fields_need_nothing` and the fields need
 * them now (`fieldsNeed`, from where they stand), it is not told (step 22h, the review of step 22g).
 * Step 22i (decision 235): where it was `fields_need_nothing` or `fields_out_of_reach` and the fields do
 * not need them now, the one of the two that this season's fields make true. What the member does is
 * not changed.
 */
function whyNow(state: RtState, w: Working, k: number): WhyId | null {
  const m = w.members[k] as WorkingMember;
  if ((m.why !== 'fields_need_nothing' && m.why !== 'fields_out_of_reach') || ticksIntoSeason(state.tick) !== 0) return m.why;
  if (fieldsNeed(w, m, hexOfMember(m))) return null;
  // Step 22i (decision 235): the reason as this season's fields give it. Work left out of reach is told
  // by a farmer who waits; one who works or walks tells no reason then (step 22h).
  const now = waitingFarmerWhy(w, m) ?? m.why;
  return now === 'fields_out_of_reach' && m.doing !== 'idle' ? null : now;
}

/** Rules section 17: the player's view of a state in real time. Frozen. */
export function view(state: RtState): RtView {
  const map = getMap();
  const stage = currentStage(state);
  const missing = stage ? designMissingFor(state.design, stage) : [];
  const season = seasonIndexOf(state.tick);
  const w = working(state);
  // Rules section 17: land that is not explored lies under the mist. Neither its terrain nor what stands,
  // grows or lies on it is shown, nor the region it belongs to (the regions' states are listed, and the
  // renderer draws them on explored land only); nothing the view tells is worked out from it.
  const seen = (hex: number): boolean => state.explored[hex] === 1;
  // Step 22c: the food forecast and what each role brings, worked out from what the player sees (seen.ts).
  const sight = working(seenState(state));
  const brings = householdOutlook(sight);
  return deepFreeze({
    tick: state.tick,
    season: seasonOfTick(state.tick),
    year: yearOfTick(state.tick),
    seasonTicks: ticksIntoSeason(state.tick),
    seasonLength: SEASON_TICKS,
    complete: state.complete,
    members: state.members.map((m, k) => ({
      id: m.id,
      point: pointOf(m),
      place: m.where.kind === 'place' ? m.where.hex : null,
      heading: headingOf(m.where),
      role: m.role,
      zone: m.zone ? { x: m.zone.x, y: m.zone.y } : null,
      doing: m.doing,
      why: whyNow(state, w, k),
      load: m.load ? { cargo: m.load.cargo, amount: m.load.amount } : null,
      practice: Object.fromEntries(PRACTICE_GROUPS.map((g) => [g, practiceLevel(m.practice[g])])) as Record<PracticeGroup, number>,
      order: orderView(m),
      consent: consentOf(m),
      cutOff: cutOff(w, w.members[k] as WorkingMember),
      recalled: m.recall !== null,
      brings: brings[k] ?? null,
    })),
    regions: state.regions.map((r) => ({ id: r.id, status: r.status, protected: isProtected(r.id) })),
    alerts: state.alerts.map((a) => {
      // The state's own record of the window: the index of the season at whose end the region becomes unsafe.
      const end = state.regions.find((r) => r.id === a.region)?.changeAt ?? season;
      return { region: a.region, members: [...a.members], unsafeAfter: { season: seasonOf(end), year: yearOf(end) } };
    }),
    explored: [...state.explored],
    piles: state.piles.filter((p) => seen(p.hex)).map((p) => ({ hex: p.hex, logs: p.logs, rawTar: p.rawTar })),
    fields: state.fields.filter((f) => seen(f.hex)).map((f) => ({ hex: f.hex, sown: f.sown, tended: f.tended, reaped: f.reaped, bundled: f.bundled, household: !map.settlementFields.includes(f.hex) })),
    timber: map.forests.filter(seen).map((hex) => ({ hex, logs: state.timber[hex] ?? 0 })),
    stock: { ...state.stock },
    tools: Object.fromEntries(TOOL_SETS.map((set) => [set, toolWordOf(state.tools[set])])) as Record<ToolSet, ToolCondition>,
    design: { ...state.design },
    lockedSections: [...state.passed],
    designNeeded: missing[0] ?? null,
    designMissing: missing,
    currentStage: stage,
    stages: stageStatus(state),
    skills: skillStatus(state),
    focus: state.focus,
    unity: unityWordOf(state.unity),
    disagreement: state.disagreement ? { a: state.disagreement.a, b: state.disagreement.b } : null,
    routine: routineView(state),
    talkPossible: state.disagreement !== null && state.talk === null,
    talk: state.talk ? state.talk.stage : null,
    comfortPossible: comfortPossible(state),
    comfort: state.comfort ? state.comfort.stage : null,
    prepared: { ridicule: state.preparedUntil.ridicule >= season, violence: state.preparedUntil.violence >= season },
    toolsAway: TOOL_SETS.filter((set) => state.members.some((m) => setsAway(m).includes(set))),
    food: foodForecast(sight),
    lastEvents: state.lastEvents.map((e) => ({ id: e.id, params: { ...e.params } })),
  });
}
