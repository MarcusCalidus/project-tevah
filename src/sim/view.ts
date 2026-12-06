import { currentStage, designMissingFor } from './design.ts';
import { PRACTICE_GROUPS, TOOL_SETS } from './ids.ts';
import type {
  HusbandId,
  MemberId,
  PracticeGroup,
  PrepareTopic,
  RegionId,
  RegionStatus,
  SeasonId,
  SectionId,
  StageId,
  ToolCondition,
  ToolSet,
  UnityWord,
  WorshipFormat,
} from './ids.ts';
import { getMap } from './mapgen.ts';
import { skillStatus, stageStatus, unityWord } from './queries.ts';
import type { SkillInfo, StageInfo } from './queries.ts';
import type { DesignValues, FieldState, GameEvent, GameState, Pile, ReportEntry } from './types.ts';
import { comfortPossible, practiceLevel, toolWordOf } from './work.ts';
import { isProtected, seasonOf, yearOf } from './world.ts';

/**
 * Section 21: what the player may see of a state. It holds everything the interface and the
 * renderer need, and none of the hidden values: no unity number, no violence level, no hidden
 * durations, no turn until which the household is prepared, no season of the last warning visit,
 * no seed.
 */
export interface PlayerView {
  readonly turn: number;
  readonly season: SeasonId;
  readonly year: number;
  readonly complete: boolean;
  /** Each member's position and practice level (0 to 3) per group. */
  readonly members: readonly {
    readonly id: MemberId;
    readonly position: number;
    readonly practice: Readonly<Record<PracticeGroup, number>>;
  }[];
  readonly regions: readonly { readonly id: RegionId; readonly status: RegionStatus; readonly protected: boolean }[];
  /** 1 where the hex is explored, by hex index. */
  readonly explored: readonly number[];
  readonly piles: readonly Pile[];
  /** Field states; `household` is false for fields that belong to a settlement. */
  readonly fields: readonly (FieldState & { readonly household: boolean })[];
  /** Logs standing on each forest hex. */
  readonly timber: readonly { readonly hex: number; readonly logs: number }[];
  readonly stock: GameState['stock'];
  /** Section 22: each set of tools as its word; the condition's number is not shown. */
  readonly tools: Readonly<Record<ToolSet, ToolCondition>>;
  readonly design: DesignValues;
  /** Sections whose check has passed; they can no longer be changed. */
  readonly lockedSections: readonly SectionId[];
  /** The first section that must be set before the current stage can be worked on (the hull first), or null. */
  readonly designNeeded: SectionId | null;
  /**
   * Every section that must still be set before the current stage can be worked on, the hull first;
   * empty when it can be worked on. While the frame waits: the hull, the entrance, or both (decision 91).
   */
  readonly designMissing: readonly SectionId[];
  readonly currentStage: StageId | null;
  readonly stages: readonly StageInfo[];
  readonly skills: readonly SkillInfo[];
  /** Family unity as a word; the number is never shown. */
  readonly unity: UnityWord;
  /** The format of the last worship evening that was held; `none` before the first. */
  readonly lastWorship: WorshipFormat | 'none';
  /** The open disagreement, by the husbands of the two couples. */
  readonly disagreement: { readonly a: HusbandId; readonly b: HusbandId } | null;
  readonly talkPossible: boolean;
  readonly comfortPossible: boolean;
  /** Whether the household is prepared for each topic this season (yes or no). */
  readonly prepared: Readonly<Record<PrepareTopic, boolean>>;
  readonly lastReport: readonly ReportEntry[];
  readonly lastEvents: readonly GameEvent[];
}

/**
 * Section 8: every section that must still be set before the current stage can be worked on, the
 * hull first. While the frame waits, this is the hull, the entrance, or both (decision 91).
 */
export function designMissing(state: GameState): SectionId[] {
  const stage = currentStage(state);
  return stage ? designMissingFor(state.design, stage) : [];
}

/** The first section that must be set before the current stage can be worked on (the hull first), or null. */
export function designNeeded(state: GameState): SectionId | null {
  return designMissing(state)[0] ?? null;
}

/** Section 4: whether `talk` can be chosen this season (a disagreement is open). */
export function talkPossible(state: GameState): boolean {
  return state.disagreement !== null;
}

/** Section 21: the player's view of a state. */
export function playerView(state: GameState): PlayerView {
  const map = getMap();
  return {
    turn: state.turn,
    season: seasonOf(state.turn),
    year: yearOf(state.turn),
    complete: state.complete,
    members: state.members.map((m) => ({
      id: m.id,
      position: m.position,
      practice: Object.fromEntries(PRACTICE_GROUPS.map((g) => [g, practiceLevel(m.practice[g])])) as Record<PracticeGroup, number>,
    })),
    regions: state.regions.map((r) => ({ id: r.id, status: r.status, protected: isProtected(r.id) })),
    explored: [...state.explored],
    piles: state.piles.map((p) => ({ ...p })),
    fields: state.fields.map((f) => ({ ...f, household: !map.settlementFields.includes(f.hex) })),
    timber: map.forests.map((hex) => ({ hex, logs: state.timber[hex] ?? 0 })),
    stock: { ...state.stock },
    tools: Object.fromEntries(TOOL_SETS.map((set) => [set, toolWordOf(state.tools[set])])) as Record<ToolSet, ToolCondition>,
    design: { ...state.design },
    lockedSections: [...state.passed],
    designNeeded: designNeeded(state),
    designMissing: designMissing(state),
    currentStage: currentStage(state),
    stages: stageStatus(state),
    skills: skillStatus(state),
    unity: unityWord(state),
    lastWorship: state.lastWorship,
    disagreement: state.disagreement ? { a: state.disagreement.a, b: state.disagreement.b } : null,
    talkPossible: talkPossible(state),
    comfortPossible: comfortPossible(state),
    prepared: { ridicule: state.preparedUntil.ridicule >= state.turn, violence: state.preparedUntil.violence >= state.turn },
    lastReport: state.lastReport.map((r) => ({ id: r.id, params: { ...r.params } })),
    lastEvents: state.lastEvents.map((e) => ({ id: e.id, params: { ...e.params } })),
  };
}
