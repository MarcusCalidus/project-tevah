import { SEASON_TICKS } from '../data/rt.ts';
import { currentStage, designMissingFor } from '../design.ts';
import { PRACTICE_GROUPS, TOOL_SETS } from '../ids.ts';
import type {
  DoingId,
  HusbandId,
  MemberId,
  PracticeGroup,
  RegionId,
  RegionStatus,
  RoleId,
  SeasonId,
  SectionId,
  SkillId,
  StageId,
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
import { deepFreeze, isProtected } from '../world.ts';
import { centreOf } from './geometry.ts';
import type { Point } from './geometry.ts';
import { seasonOfTick, ticksIntoSeason, yearOfTick } from './time.ts';
import type { RtEvent, RtField, RtLoad, RtMember, RtState } from './types.ts';
import { stretchLength } from './zones.ts';

/**
 * A member as the player may see them (rules section 17). What the member's role brings in a season
 * at the present pace (rules section 17) comes with the step that builds the controller's seam.
 */
export interface RtViewMember {
  readonly id: MemberId;
  /** Where the member is, in whole millimetres: a place's hex centre (the layout places the figure inside it), or the point on the way. */
  readonly point: Point;
  /** The hex of the place the member is at, or null on a way. */
  readonly place: number | null;
  /** On a way, the direction as the two hexes of the stretch; null at a place. */
  readonly heading: { readonly from: number; readonly to: number } | null;
  readonly role: RoleId | null;
  readonly zone: Point | null;
  readonly doing: DoingId;
  readonly why: WhyId | null;
  readonly load: RtLoad | null;
  /** The practice level (0 to 3) per group. */
  readonly practice: Readonly<Record<PracticeGroup, number>>;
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
  /** 1 where the hex is explored, by hex index. */
  readonly explored: readonly number[];
  readonly piles: readonly Pile[];
  /** The fields; `household` is false for a settlement's. */
  readonly fields: readonly (RtField & { readonly household: boolean })[];
  /** Logs standing on each forest hex. */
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
  readonly lastEvents: readonly RtEvent[];
}

/**
 * The point of a member in whole millimetres: at a place its hex's centre; on a way the point `mm`
 * along the stretch, worked out with whole numbers (rules section 16).
 */
export function pointOf(m: Pick<RtMember, 'where'>): Point {
  const w = m.where;
  if (w.kind === 'place') return centreOf(w.hex);
  const a = centreOf(w.from);
  const b = centreOf(w.to);
  const length = stretchLength(w.from, w.to);
  return { x: a.x + Math.round(((b.x - a.x) * w.mm) / length), y: a.y + Math.round(((b.y - a.y) * w.mm) / length) };
}

/** Rules section 17: the player's view of a state in real time. Frozen. */
export function view(state: RtState): RtView {
  const map = getMap();
  const stage = currentStage(state);
  const missing = stage ? designMissingFor(state.design, stage) : [];
  return deepFreeze({
    tick: state.tick,
    season: seasonOfTick(state.tick),
    year: yearOfTick(state.tick),
    seasonTicks: ticksIntoSeason(state.tick),
    seasonLength: SEASON_TICKS,
    complete: state.complete,
    members: state.members.map((m) => ({
      id: m.id,
      point: pointOf(m),
      place: m.where.kind === 'place' ? m.where.hex : null,
      heading: m.where.kind === 'way' ? { from: m.where.from, to: m.where.to } : null,
      role: m.role,
      zone: m.zone ? { x: m.zone.x, y: m.zone.y } : null,
      doing: m.doing,
      why: m.why,
      load: m.load ? { cargo: m.load.cargo, amount: m.load.amount } : null,
      practice: Object.fromEntries(PRACTICE_GROUPS.map((g) => [g, practiceLevel(m.practice[g])])) as Record<PracticeGroup, number>,
    })),
    regions: state.regions.map((r) => ({ id: r.id, status: r.status, protected: isProtected(r.id) })),
    explored: [...state.explored],
    piles: state.piles.map((p) => ({ hex: p.hex, logs: p.logs, rawTar: p.rawTar })),
    fields: state.fields.map((f) => ({ hex: f.hex, sown: f.sown, tended: f.tended, reaped: f.reaped, bundled: f.bundled, household: !map.settlementFields.includes(f.hex) })),
    timber: map.forests.map((hex) => ({ hex, logs: state.timber[hex] ?? 0 })),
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
    lastEvents: state.lastEvents.map((e) => ({ id: e.id, params: { ...e.params } })),
  });
}
