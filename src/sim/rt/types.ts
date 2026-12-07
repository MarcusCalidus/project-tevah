import type {
  Cargo,
  DesignRefusal,
  DoingId,
  EventId,
  FocusRefusal,
  LoadCargo,
  MemberId,
  PracticeGroup,
  RegionId,
  RegionStatus,
  RoleId,
  RoleRefusal,
  RtEventId,
  SectionId,
  SkillId,
  StageId,
  ToolSet,
  WhyId,
} from '../ids.ts';
import type { SectionValues } from '../design.ts';
import type { DesignValues, Disagreement, Failure, FieldState, Params, Pile } from '../types.ts';
import type { Point } from './geometry.ts';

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
 * Where a member is (rules section 2): at a place (home, the building ground, a piece of land in a
 * zone, a settlement's edge), named by the hex it lies in; or on a way, on the stretch from the
 * centre of hex `from` to the centre of its neighbour `to`, `mm` whole millimetres gone along it. A
 * direction is the two hexes, never an angle (rules section 16).
 */
export type RtWhere =
  | { readonly kind: 'place'; readonly hex: number }
  | { readonly kind: 'way'; readonly from: number; readonly to: number; readonly mm: number };

/** What a member carries (rules sections 5 and 9): logs or raw tar for the site, the crop for home. */
export interface RtLoad {
  readonly cargo: LoadCargo;
  readonly amount: number;
}

/** A load a hauler has spoken for on setting out (rules section 5): the pile's hex, the cargo and the amount. */
export interface RtClaim {
  readonly hex: number;
  readonly cargo: Cargo;
  readonly amount: number;
}

/** What a member's loop remembers between ticks. Plain data. */
export interface RtJob {
  /** The load spoken for on the way to a pile, or null. */
  readonly claim: RtClaim | null;
  /**
   * The ticks walked so far for the load being fetched and brought in: practice in `haul` when it
   * arrives at the site (rules section 9). Back to 0 when the load arrives or the errand is dropped.
   */
  readonly walkTicks: number;
  /**
   * The field whose bundled crop a farmer carries home, or −1 (rules section 8). Written when the
   * crop is picked up; step 21's recall reads it, when a recalled farmer lays the crop back at that
   * field (rules section 6).
   */
  readonly field: number;
}

/** A member of the household (rules sections 2, 4, 5 and 9). Step 20 adds the direct order. */
export interface RtMember {
  readonly id: MemberId;
  /** Practice points per group (tier 1 section 3). Time at work adds 1 ÷ 300 a tick, so a value is a whole number of three-hundredths. */
  readonly practice: Readonly<Record<PracticeGroup, number>>;
  readonly where: RtWhere;
  /** The hexes still to pass after `where.to`, down to the walk's target; empty at a place. */
  readonly route: readonly number[];
  /** The standing role (rules section 4), or null: the member stays at home. */
  readonly role: RoleId | null;
  /** The point of the role's work zone in whole millimetres, or null. Its reach comes from the role; what it takes in follows the map and is never stored. */
  readonly zone: Point | null;
  /** What the member does in this tick (rules sections 5 and 17). */
  readonly doing: DoingId;
  /** Why the member is idle or waiting, or why they do a later line of their loop than the first; null otherwise. */
  readonly why: WhyId | null;
  readonly load: RtLoad | null;
  readonly job: RtJob;
}

/**
 * A field in real time (rules section 8): tier 1's `sown` and `tended`, and what was `reaped` of this
 * year's crop and still lies `bundled` at the field. Round 2 of step 19 reaps and carries; until then
 * both stay 0.
 */
export interface RtField extends FieldState {
  readonly reaped: number;
  readonly bundled: number;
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
 * place of `turn`, regions with `changeAt`, members with where they are, their role, zone, walk and
 * load, fields with their reaped and bundled crop, the two seasons named by their index in place of
 * the two turns, and no report.
 *
 * Left out until a later step adds them: the rest of the standing routine and what it counts,
 * `worshipNeglect`, `restNeglect`, `lastWorship`, `nextTopic` and `preparedUntil` (step 20); the
 * alert, the recall and the consent to a threatened region (step 21).
 */
export interface RtState {
  /** Campaign seed: drives every random draw (rules section 16). */
  readonly seed: number;
  /** Ticks since the campaign began: tick 0 is the first tick of the sowing season of year 1. */
  readonly tick: number;
  /** True once the end of tier 1 is reached (tier 1 section 19, rules section 10): checked on every tick. */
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
  readonly fields: readonly RtField[];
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
  /** Learning points per skill. Time at work adds 1 ÷ 300 a tick, so a value is a whole number of three-hundredths. */
  readonly skillPoints: Readonly<Record<SkillId, number>>;
  readonly learned: readonly SkillId[];
  /** The skill in focus (rules section 7, tier 1 section 6), or null. It is empty again once learned. */
  readonly focus: SkillId | null;
  readonly design: DesignValues;
  /** Design sections whose check has passed (locked). */
  readonly passed: readonly SectionId[];
  /** Material built into each stage. */
  readonly built: Readonly<Record<StageId, number>>;
  /** Material built into stages in each of the last four seasons, oldest first, kept at each season's end. */
  readonly recentBuilt: readonly number[];
  /** Material built into stages so far in the current season; moved into `recentBuilt` at its end. */
  readonly seasonBuilt: number;
  /**
   * Stages that a design change finished (a smaller amount reached by what was built): told as
   * `stage_finished` at the next tick, before their section is checked (rules section 10), then cleared.
   */
  readonly finishedUntold: readonly StageId[];
  /** The events of the tick that led to this state (at tick 0: the commission). */
  readonly lastEvents: readonly RtEvent[];
}

/** Result of `tick` and `endSeason`: the next state and the events it tells, or a failure and no state. */
export type TickResult =
  | { readonly ok: true; readonly state: RtState; readonly events: readonly RtEvent[] }
  | { readonly ok: false; readonly failure: Failure };

/**
 * An action of the player, carried out at once by `act` (rules section 4).
 * - `set_design`: a design change (tier 1 section 8).
 * - `set_role`: gives a member a role, with its zone where the role works in one (`zone` may be left
 *   out for a hauler, and for a farmer, who then gets the household's fields); `role: null` sends the
 *   member home.
 * - `set_zone`: moves the zone of the member's role; `null` takes it away where the role allows that.
 * - `set_focus`: the skill in focus, or none (rules section 7, tier 1 section 6).
 */
export type RtAction =
  | { readonly type: 'set_design'; readonly section: SectionId; readonly values: SectionValues }
  | { readonly type: 'set_role'; readonly member: MemberId; readonly role: RoleId | null; readonly zone?: Point | null }
  | { readonly type: 'set_zone'; readonly member: MemberId; readonly zone: Point | null }
  | { readonly type: 'set_focus'; readonly skill: SkillId | null };

/** Why an action is refused. */
export type ActRefusal = DesignRefusal | RoleRefusal | FocusRefusal;

/** Result of `act`: the state with the action carried out, or the reason it was refused (and no state). */
export type ActResult = { readonly ok: true; readonly state: RtState } | { readonly ok: false; readonly reason: ActRefusal };
