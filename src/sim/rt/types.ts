import type { DesignRefusal, EventId, MemberId, PracticeGroup, RegionId, RegionStatus, RtEventId, SectionId, SkillId, StageId, ToolSet } from '../ids.ts';
import type { SectionValues } from '../design.ts';
import type { DesignValues, Disagreement, Failure, FieldState, Params, Pile } from '../types.ts';

/*
 * The state of the engine in real time (docs/rtwp-rules.md). Plain JSON data: it survives
 * `JSON.parse(JSON.stringify(state))` unchanged, and the core freezes every state it returns, as it
 * does `GameState`.
 */

/** An event, in the shape of `GameEvent`: an id with parameters, never text. */
export interface RtEvent {
  readonly id: EventId | RtEventId;
  readonly params: Params;
}

/**
 * A member of the household. Step 19 adds the role, the zone, what the member is doing, the walk and
 * the load; step 20 the direct order.
 */
export interface RtMember {
  readonly id: MemberId;
  /** Practice points per group (tier 1 section 3). */
  readonly practice: Readonly<Record<PracticeGroup, number>>;
  /** The hex of the place the member is at (rules section 2). In step 18 everybody is at home. */
  readonly place: number;
}

/** A region and its state (rules section 11). */
export interface RtRegion {
  readonly id: RegionId;
  readonly status: RegionStatus;
  /**
   * The index of the season at whose end a `threatened` region becomes `unsafe`, or an `unsafe` one
   * `safe` again; −1 while `safe`. Hidden from the player (rules section 17): the window of a
   * threatened region is told by the calendar, never as a number.
   */
  readonly changeAt: number;
  /** True while a `threatened` region's unsafe time will be the long one of a named event. */
  readonly named: boolean;
}

/**
 * The whole state of a campaign in real time. It carries what `GameState` carries, with `tick` in
 * place of `turn`, regions with `changeAt`, members with their `place`, the two seasons named by
 * their index in place of the two turns, and no report.
 *
 * Left out until a later step adds them: roles, zones, walks and loads (step 19); the standing
 * routine and what it counts, `worshipNeglect`, `restNeglect`, `lastWorship`, `nextTopic` and
 * `preparedUntil` (step 20); the alert and the recall (step 21).
 */
export interface RtState {
  /** Campaign seed: drives every random draw (rules section 16). */
  readonly seed: number;
  /** Ticks since the campaign began: tick 0 is the first tick of the sowing season of year 1. */
  readonly tick: number;
  /** True once the end of tier 1 is reached (tier 1 section 19). Never set in step 18. */
  readonly complete: boolean;
  readonly members: readonly RtMember[];
  /** Stocks at the site and the home (tier 1 sections 5 and 9). */
  readonly stock: {
    readonly logs: number;
    readonly beams: number;
    readonly rawTar: number;
    readonly pitch: number;
    readonly larder: number;
    readonly stores: number;
  };
  /** Tier 1 section 22: the condition of each set of tools, 0 to 100; shown only as a word. */
  readonly tools: Readonly<Record<ToolSet, number>>;
  readonly piles: readonly Pile[];
  /** Logs standing on each hex (0 except on forest hexes), by hex index. */
  readonly timber: readonly number[];
  readonly fields: readonly FieldState[];
  /** 1 where the hex is explored, by hex index. */
  readonly explored: readonly number[];
  readonly regions: readonly RtRegion[];
  /** The world's violence level (tier 1 section 11). Hidden. */
  readonly violence: number;
  /** How many of the named events have happened (0 to 4). */
  readonly namedEvents: number;
  /** Family unity 0 to 100; never shown as a number (tier 1 section 12). */
  readonly unity: number;
  readonly disagreement: Disagreement | null;
  /** Index of the season at whose end Lamech's death was told; −1 before. Step 20 tells it. */
  readonly lamechDeathSeason: number;
  /** Tier 1 section 22 (decision 46): whether the smith's offer has been told. Not a count. */
  readonly smithOfferTold: boolean;
  /** Tier 1 section 13: index of the season of the last warning visit; −1 if none. Not a count. Hidden. */
  readonly lastWarnSeason: number;
  /** Learning points per skill. */
  readonly skillPoints: Readonly<Record<SkillId, number>>;
  readonly learned: readonly SkillId[];
  readonly design: DesignValues;
  /** Design sections whose check has passed (locked). */
  readonly passed: readonly SectionId[];
  /** Material built into each stage. */
  readonly built: Readonly<Record<StageId, number>>;
  /** Material built into stages in each of the last four seasons, oldest first. Step 19 fills it, when work is done. */
  readonly recentBuilt: readonly number[];
  /** The events of the tick that led to this state (at tick 0: the commission). */
  readonly lastEvents: readonly RtEvent[];
}

/** Result of `tick` and `endSeason`: the next state and the events it tells, or a failure and no state. */
export type TickResult =
  | { readonly ok: true; readonly state: RtState; readonly events: readonly RtEvent[] }
  | { readonly ok: false; readonly failure: Failure };

/** An action of the player, carried out at once by `act` (rules section 4). Step 18 has one. */
export type RtAction = { readonly type: 'set_design'; readonly section: SectionId; readonly values: SectionValues };

/** Why an action is refused. */
export type ActRefusal = DesignRefusal;

/** Result of `act`: the state with the action carried out, or the reason it was refused (and no state). */
export type ActResult = { readonly ok: true; readonly state: RtState } | { readonly ok: false; readonly reason: ActRefusal };
