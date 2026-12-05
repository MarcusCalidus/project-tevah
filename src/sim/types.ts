import type { DesignOption } from './data/design.ts';
import type {
  Cargo,
  DesignParameterId,
  EventId,
  FailureId,
  HusbandId,
  MemberId,
  PracticeGroup,
  PrepareTopic,
  RefusalReason,
  RegionId,
  RegionStatus,
  ReportId,
  SectionId,
  SkillId,
  StageId,
  TaskId,
  ToolSet,
  WorshipFormat,
} from './ids.ts';

/** Parameters of a report entry, event or failure: ids, numbers and yes/no values only, never text. */
export type Params = Readonly<Record<string, string | number | boolean>>;

/** One line of a season's report (section 20). The interface looks up `report.<id>`. */
export interface ReportEntry {
  readonly id: ReportId;
  readonly params: Params;
}

/** An event told in a text panel. The interface looks up `event.<id>`. */
export interface GameEvent {
  readonly id: EventId;
  readonly params: Params;
}

/** Why a season failed (section 15). The game shows "not yet as commanded" with this reason. */
export interface Failure {
  readonly id: FailureId;
  /** design_mismatch {section}; member_in_danger {member, region, count}; food_out {needed, available}; unity_lost {}. */
  readonly params: Params;
}

/**
 * An order for one member (section 5). Every order except `stay` names a target hex by index.
 * `haul` names its cargo; `visit_smith` names the sets of tools to repair (one or both, section 22).
 */
export type Order =
  | { readonly task: 'stay' }
  | { readonly task: 'haul'; readonly hex: number; readonly cargo: Cargo }
  | { readonly task: 'visit_smith'; readonly hex: number; readonly sets: readonly ToolSet[] }
  | {
      readonly task: Exclude<TaskId, 'stay' | 'haul' | 'visit_smith'>;
      readonly hex: number;
    };

/** The settings of section 4 and one order per member. A member without an order stays. */
export interface SeasonPlan {
  readonly worship: WorshipFormat | 'none';
  /** Only with `prepare`. */
  readonly prepareTopic: PrepareTopic | null;
  readonly rest: boolean;
  /** Only while a disagreement is open; otherwise ignored. */
  readonly talk: boolean;
  /** Only in the two seasons after a death; otherwise ignored. */
  readonly comfort: boolean;
  /** A skill that can be learned now, or `null`. Any other skill is ignored. */
  readonly focusSkill: SkillId | null;
  readonly orders: Readonly<Partial<Record<MemberId, Order>>>;
}

/** The design as the player has set it. `null`: not set yet. */
export type DesignValues = Readonly<Record<DesignParameterId, DesignOption | null>>;

export interface MemberState {
  readonly id: MemberId;
  /** Practice points per group (section 3). */
  readonly practice: Readonly<Record<PracticeGroup, number>>;
  /** Hex index where the member ended the last season. */
  readonly position: number;
}

export interface RegionState {
  readonly id: RegionId;
  readonly status: RegionStatus;
  /** While `unsafe`: the turn at whose end the region becomes safe again (hidden from the player); −1 otherwise. */
  readonly safeAfter: number;
  /** While `threatened`: true if a named event caused it (longer unsafe time). */
  readonly named: boolean;
}

export interface Pile {
  readonly hex: number;
  readonly logs: number;
  readonly rawTar: number;
}

export interface FieldState {
  readonly hex: number;
  readonly sown: number;
  readonly tended: number;
}

export interface Disagreement {
  readonly a: HusbandId;
  readonly b: HusbandId;
  readonly variant: number;
}

/**
 * The whole game state. Plain JSON data: it survives `JSON.parse(JSON.stringify(state))` unchanged.
 * The fixed map is not part of it (see `getMap`).
 */
export interface GameState {
  /** Campaign seed: drives every random draw (section 18). */
  readonly seed: number;
  /** Turn number, 0 = sowing of year 1. */
  readonly turn: number;
  /** True once the end of tier 1 is reached (section 19). */
  readonly complete: boolean;
  readonly members: readonly MemberState[];
  /** Stocks at the site and the home (section 5, 9). */
  readonly stock: {
    readonly logs: number;
    readonly beams: number;
    readonly rawTar: number;
    readonly pitch: number;
    readonly larder: number;
    readonly stores: number;
  };
  /** Section 22: the condition of each set of tools, 0 to 100; shown only as a word. */
  readonly tools: Readonly<Record<ToolSet, number>>;
  readonly piles: readonly Pile[];
  /** Logs standing on each hex (0 except on forest hexes), by hex index. */
  readonly timber: readonly number[];
  readonly fields: readonly FieldState[];
  /** 1 where the hex is explored, by hex index. */
  readonly explored: readonly number[];
  readonly regions: readonly RegionState[];
  /** The world's violence level (section 11). */
  readonly violence: number;
  /** How many of the named events have happened (0 to 4). */
  readonly namedEvents: number;
  /** Family unity 0 to 100; never shown as a number (section 12). */
  readonly unity: number;
  /** Seasons in a row without worship / without rest. */
  readonly worshipNeglect: number;
  readonly restNeglect: number;
  /** The format of the last worship evening that was held (section 12); `none` before the first. A season without worship leaves it unchanged. */
  readonly lastWorship: WorshipFormat | 'none';
  /** Index of the next topic for `account` and `retell` (cycles through WORSHIP_TOPICS). */
  readonly nextTopic: number;
  /** Last turn (inclusive) for which the household is prepared for each topic; −1 if never. */
  readonly preparedUntil: Readonly<Record<PrepareTopic, number>>;
  readonly disagreement: Disagreement | null;
  /** Turn at whose end Lamech's death was told; −1 before. */
  readonly lamechDeathTurn: number;
  /** Section 22 (decision 46): whether the smith's offer has been told (on the first visit to a smith). Not a count. */
  readonly smithOfferTold: boolean;
  /** Section 13: turn of the last warning visit by anyone of the household; −1 if none. Not a count. */
  readonly lastWarnTurn: number;
  /** Learning points per skill. */
  readonly skillPoints: Readonly<Record<SkillId, number>>;
  readonly learned: readonly SkillId[];
  readonly design: DesignValues;
  /** Design sections whose check has passed (locked). */
  readonly passed: readonly SectionId[];
  /** Material built into each stage. */
  readonly built: Readonly<Record<StageId, number>>;
  /** Material built into stages in each of the last four seasons, oldest first. */
  readonly recentBuilt: readonly number[];
  /** The report and events of the season that led to this state (at turn 0: the commission). */
  readonly lastReport: readonly ReportEntry[];
  readonly lastEvents: readonly GameEvent[];
}

/** Result of `resolveSeason`. */
export type SeasonResult =
  | {
      readonly ok: true;
      readonly state: GameState;
      readonly report: readonly ReportEntry[];
      readonly events: readonly GameEvent[];
    }
  | { readonly ok: false; readonly failure: Failure };

/** Result of checking an order. `cost` is the path cost `d` from the site to the target. */
export type OrderCheck = { readonly ok: true; readonly cost: number } | { readonly ok: false; readonly reason: RefusalReason };
