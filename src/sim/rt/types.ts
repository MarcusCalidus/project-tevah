import type {
  DesignRefusal,
  DoingId,
  EventId,
  FocusRefusal,
  GatheringStage,
  LoadCargo,
  MemberId,
  OrderNote,
  OrderRefusal,
  OrderStage,
  OrderWait,
  PracticeGroup,
  PrepareTopic,
  RecallRefusal,
  RegionId,
  RegionStatus,
  RoleId,
  RoleNote,
  RoleRefusal,
  RoutineRefusal,
  RtEventId,
  SectionId,
  SkillId,
  StageId,
  StayStage,
  ToolSet,
  WhyId,
  WorshipFormat,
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
 * centre of hex `from` to the centre of its neighbour `to`, `mm` whole millimetres gone along it; or
 * (decision 193) on a line, straight across their zone from the centre of hex `from` to the centre of
 * hex `to`, any two hexes of it, `mm` whole millimetres gone along it (line.ts); or (step 22e) leaving
 * such a line after a recall: from the point `at` millimetres along the line from `lineFrom` to `lineTo`
 * straight to the middle of the land under that point, `gone` whole millimetres of the way there walked
 * (line.ts `offLength`). A direction is the two hexes, never an angle (rules section 16).
 */
export type RtWhere =
  | { readonly kind: 'place'; readonly hex: number }
  | { readonly kind: 'way'; readonly from: number; readonly to: number; readonly mm: number }
  | { readonly kind: 'line'; readonly from: number; readonly to: number; readonly mm: number }
  | { readonly kind: 'off_line'; readonly lineFrom: number; readonly lineTo: number; readonly at: number; readonly gone: number };

/**
 * What a member carries (rules sections 5 and 9): logs or raw tar for the site, the crop for home, and
 * (decision 203) food from the larder for the ark's stores; the two kinds of food are told apart by
 * `RtJob.field` (loops.ts `storesLoad`).
 */
export interface RtLoad {
  readonly cargo: LoadCargo;
  readonly amount: number;
}

/**
 * A load a hauler has spoken for on setting out (rules section 5): the pile's hex, the cargo and the
 * amount. Decision 203: a member who stores speaks for a load of food at home (`hex` home, `food`, the
 * most the trip may take), which they take up at once, in the same step: a claim of food never stands
 * in a state between two ticks.
 */
export interface RtClaim {
  readonly hex: number;
  readonly cargo: LoadCargo;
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
   * field (rules section 6). Decision 203: a load of food with −1 here was taken from the larder for
   * the ark's stores.
   */
  readonly field: number;
}

/**
 * A direct order as the player gives it (rules section 6): `warn` and `visit_smith` name a settlement
 * by its hex, `visit_smith` one or both sets of tools, `explore` a point in whole millimetres.
 */
export type RtOrder =
  | { readonly kind: 'warn'; readonly settlement: number }
  | { readonly kind: 'visit_smith'; readonly settlement: number; readonly sets: readonly ToolSet[] }
  | { readonly kind: 'explore'; readonly x: number; readonly y: number };

/** A member's direct order and how far it has come (rules section 6). */
export interface RtErrand {
  readonly order: RtOrder;
  readonly stage: OrderStage;
  /** Why it waits, while `waiting`; null otherwise. */
  readonly waits: OrderWait | null;
  /** The hex walked to: the settlement, or the explored land nearest the point; −1 until the order begins. */
  readonly target: number;
  /** While `there`: the tick at which the time there ends; −1 otherwise. */
  readonly until: number;
  /**
   * Step 21 (the lead's decision of 2026-12-08, rules section 5): the `threatened` regions the player's
   * yes (`confirmed`) opened for this order. The yes belongs to the order: it opens them while the
   * order is under way (not while it waits, when the member works the role), and ends with the order
   * (done, taken back or replaced), on a recall, and for a region when it stops being threatened.
   */
  readonly consent: readonly RegionId[];
}

/** A member of the household (rules sections 2, 4, 5, 6 and 9). */
export interface RtMember {
  readonly id: MemberId;
  /** Practice points per group (tier 1 section 3). Time at work adds 1 ÷ SEASON_TICKS a tick, so a value is a whole number of SEASON_TICKS-ths. */
  readonly practice: Readonly<Record<PracticeGroup, number>>;
  readonly where: RtWhere;
  /** The hexes still to pass after `where.to`, down to the walk's target, each a neighbour of the one before; empty at a place. */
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
  /** The direct order, or null (rules section 6). It sets the role aside while it is under way. */
  readonly order: RtErrand | null;
  /** Sets of tools paid for at the smith's that the member brings home: in full condition again when the member is home. */
  readonly repairs: readonly ToolSet[];
  /**
   * Index of the season in which this member last arrived at a settlement to warn; −1 if never. Not
   * a count; hidden (tier 1 section 21). Read for the note of decision 64 ("another has warned in the
   * same season").
   */
  readonly lastWarnSeason: number;
  /**
   * Step 21 (rules sections 4 to 6): the `threatened` regions the player sent this member into with a
   * role or a zone given after being asked (`confirmed`). The member has ways into and out of them
   * while they stay threatened; the yes covers that one threat and belongs to the role and zone (the
   * lead's decision of 2026-12-08): it ends when the region stops being threatened, when the member is
   * given another role or zone, and on a recall. A yes given with an order is the order's (`RtErrand`).
   */
  readonly consent: readonly RegionId[];
  /**
   * Step 21 (rules sections 6 and 11): the recall, or null. A recalled member has put everything down,
   * hurries home and stays there, and takes the role up again unasked when every region in `from` is
   * `safe` again, or at once when the player gives a role, a zone or an order.
   */
  readonly recall: RtRecall | null;
}

/** Step 21: a member's recall: the regions they were recalled from (empty: from no region; then only a role or an order ends it). */
export interface RtRecall {
  readonly from: readonly RegionId[];
}

/**
 * Step 21 (rules section 11): an open alert: a region that became `threatened`, and the members it
 * concerns: who would be in danger from it if nothing were done (`inDangerFrom` in `danger.ts`, the
 * lead's decisions of 2026-12-08), from the tick it comes, brought up to date after every action and at
 * the end of every tick. It stays open while the region is threatened.
 */
export interface RtAlert {
  readonly region: RegionId;
  /** In the household's order; empty when the alert concerns nobody. */
  readonly members: readonly MemberId[];
}

/** One entry of the worship evening's rotation (rules section 7): a format, and for `prepare` its topic. */
export interface RtWorship {
  readonly format: WorshipFormat;
  /** The topic of `prepare` (`ridicule` or `violence`); null for every other format. */
  readonly topic: PrepareTopic | null;
}

/**
 * The household's standing routine and where its coming home stands (rules section 7). It keeps no
 * count of evenings: only the places in the two cycles, the season the next coming home is due, the
 * last evening held (its format and season, for the different format and for being prepared) and
 * whether the worship evening and rest are kept since the last coming home.
 */
export interface RtRoutine {
  /** The worship evening's rotation; empty: no evening is arranged. */
  readonly rotation: readonly RtWorship[];
  /** Where the rotation stands: the index of the entry the next evening called takes. */
  readonly next: number;
  /** Where the cycle of topics for `account` and `retell` stands (WORSHIP_TOPICS), as tier 1's `nextTopic`. */
  readonly topic: number;
  /** Rest days on or off. */
  readonly rest: boolean;
  /** The index of the season at whose start the next coming home on the calendar is due (11, 23, 35 …). */
  readonly dueSeason: number;
  /** Where the coming home under way stands. */
  readonly stay: StayStage;
  /**
   * While a coming home is under way: the tick it was called for, by which every member is to be home
   * (the calendar's due moment, or the tick an evening arranged later called the family at once; 0
   * for the evening of the start, which has no rest stay); −1 while nothing is under way.
   */
  readonly callDue: number;
  /**
   * Whether the coming home under way is off the calendar: an evening arranged later, or one held
   * after its due moment (put off). After such a stay the next date is skipped when it falls less than
   * COMING_HOME_GAP_SEASONS after the stay's end.
   */
  readonly offCalendar: boolean;
  /** While `evening` or `rest`: the tick at which it ends; −1 otherwise. */
  readonly ends: number;
  /** The evening of the coming home under way (taken from the rotation when it was called), or null: it has none. */
  readonly evening: RtWorship | null;
  /** Whether the coming home under way ends with rest: rest days as they are set until the rest begins. */
  readonly withRest: boolean;
  /** The last evening held, or null before the first. */
  readonly last: RtWorship | null;
  /** The index of the season in which the last evening was held; −1 before the first. */
  readonly lastSeason: number;
  /** Whether the last evening held had another format than the one before it (the first counts as different). */
  readonly different: boolean;
  /** Whether the seasons count as a worship evening kept (rules section 7): from the season an evening is called until a coming home is due without one. */
  readonly worshipKept: boolean;
  /**
   * How rest is counted (the lead's decisions of 2026-12-08: rest that is taken counts; third review
   * of step 20): null at the start, while it counts by the switch (kept in a season at whose end rest
   * days are on) until the first coming home; true from the end of a stay's whole rest; false from the
   * season of a stay held without its rest or whose rest the switch cut short, from the season a coming
   * home would have been due when none is, from the moment rest days are switched off at or after the
   * due moment of a coming home called without an evening, and from the first date on while its stay
   * waits (unless it is put off).
   */
  readonly restKept: boolean | null;
  /** Whether the coming home under way, or waiting to be called, is for the rest alone: rest days turned on again while rest counts as neglected. */
  readonly restAlone: boolean;
  /** Whether a call at once (an evening arranged later, or rest turned on again while neglected) waits for a member's errand to end. */
  readonly atOnce: boolean;
}

/** Talking a disagreement through, or comforting one another, once taken (rules section 7). */
export interface RtGathering {
  readonly stage: GatheringStage;
  /** While `together`: the tick at which the time together ends; −1 while `called`. */
  readonly ends: number;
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
 * Step 20 adds the standing routine and what unity counts at a season's end; step 21 the alerts, each
 * member's yes for a threatened region (`consent`) and the recall.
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
  /** Step 21: the open alerts, one for each `threatened` region, in the order of the regions. */
  readonly alerts: readonly RtAlert[];
  /** The world's violence level (tier 1 section 11). Hidden. */
  readonly violence: number;
  /** How many of the named events have happened (0 to 4). */
  readonly namedEvents: number;
  /** Family unity 0 to 100; never shown as a number (tier 1 section 12). */
  readonly unity: number;
  /** The standing routine (rules section 7). */
  readonly routine: RtRoutine;
  /** Tier 1 section 12: seasons in a row counted as worship neglected. Hidden. */
  readonly worshipNeglect: number;
  /** Tier 1 section 12: seasons in a row counted as rest neglected. Hidden. */
  readonly restNeglect: number;
  /** Rules section 7: the last season (inclusive) for which the household is prepared for each topic; −1 if never. Hidden. */
  readonly preparedUntil: Readonly<Record<PrepareTopic, number>>;
  /** Whether a warning visit met ridicule in the current season (rules section 6: it weighs once in a season). Back to false at each season's end. */
  readonly ridiculed: boolean;
  /**
   * Whether a member other than a warner worked within 40 m of a settlement in the current season, or
   * arrived at a smith's (rules section 12). A yes or no for the season, back to false at its end. Hidden.
   */
  readonly nearSettlement: boolean;
  readonly disagreement: Disagreement | null;
  /** Talking the open disagreement through, once taken; null otherwise (rules section 7). */
  readonly talk: RtGathering | null;
  /** Whether a disagreement was talked through in the current season (+2 and no loss at its end). Back to false at each season's end. */
  readonly talked: boolean;
  /** Comforting one another after Lamech's death, once taken (rules section 7); null before. */
  readonly comfort: RtGathering | null;
  /** Index of the season at whose end Lamech's death was told; −1 before. */
  readonly lamechDeathSeason: number;
  /** Tier 1 section 22 (decision 46): whether the smith's offer has been told. Not a count. */
  readonly smithOfferTold: boolean;
  /** Tier 1 section 13: index of the season of the last warning visit; −1 if none. Not a count. Hidden. */
  readonly lastWarnSeason: number;
  /** Learning points per skill. Time at work adds 1 ÷ SEASON_TICKS a tick, so a value is a whole number of SEASON_TICKS-ths. */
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
 *   member home. `confirmed`: the player's yes for a zone whose land lies in a `threatened` region
 *   (step 21; the interface asks when `checkRole` gives the note `region_threatened`).
 * - `set_zone`: moves the zone of the member's role; `null` takes it away where the role allows that;
 *   `confirmed` as for `set_role`.
 * - `set_focus`: the skill in focus, or none (rules section 7, tier 1 section 6).
 * - `order`: a direct order for a member (rules section 6), or `null` to end the one under way;
 *   `confirmed`: the player's yes for a place in a `threatened` region (step 21; the interface asks
 *   when `checkOrder` gives the note `region_threatened`).
 * - `set_worship`: the worship evening's rotation; an empty list: not arranged (rules section 7).
 * - `set_rest`: rest days on or off.
 * - `talk`: takes the offer to talk the open disagreement through; `comfort`: takes the offer to
 *   comfort one another after Lamech's death (rules section 7, decision 173).
 * - `recall` (step 21, rules sections 6 and 11): recalls the members named, or everybody the open
 *   alert for `region` concerns; exactly one of the two is given.
 */
export type RtAction =
  | { readonly type: 'set_design'; readonly section: SectionId; readonly values: SectionValues }
  | { readonly type: 'set_role'; readonly member: MemberId; readonly role: RoleId | null; readonly zone?: Point | null; readonly confirmed?: boolean }
  | { readonly type: 'set_zone'; readonly member: MemberId; readonly zone: Point | null; readonly confirmed?: boolean }
  | { readonly type: 'set_focus'; readonly skill: SkillId | null }
  | { readonly type: 'order'; readonly member: MemberId; readonly order: RtOrder | null; readonly confirmed?: boolean }
  | { readonly type: 'set_worship'; readonly rotation: readonly RtWorship[] }
  | { readonly type: 'set_rest'; readonly on: boolean }
  | { readonly type: 'talk' }
  | { readonly type: 'comfort' }
  | { readonly type: 'recall'; readonly members?: readonly MemberId[]; readonly region?: RegionId };

/** Why an action is refused. */
export type ActRefusal = DesignRefusal | RoleRefusal | FocusRefusal | OrderRefusal | RoutineRefusal | RecallRefusal;

/** Result of `act`: the state with the action carried out, or the reason it was refused (and no state). */
export type ActResult = { readonly ok: true; readonly state: RtState } | { readonly ok: false; readonly reason: ActRefusal };

/**
 * Result of `checkOrder` (rules section 6, decision 64): the refusal, or the notes the game says
 * before it takes the order. Step 22c: `consentFor`, the `threatened` regions the player's yes would be
 * given for (with the note `region_threatened`; empty without it), in the regions' fixed order: for an
 * order, the region its place lies in (an `explore` order's point, a settlement).
 */
export type OrderCheck = { readonly ok: true; readonly notes: readonly OrderNote[]; readonly consentFor: readonly RegionId[] } | { readonly ok: false; readonly reason: OrderRefusal };

/**
 * Result of `checkRole` (step 21, rules section 4): the refusal, or the notes the game says before
 * it takes the role or zone (`region_threatened`: it is taken only with the player's yes). Step 22c:
 * `consentFor`, the `threatened` regions the yes would be given for (the regions the zone's land lies
 * in, which need not be the region of the zone's point; empty without the note), in the regions'
 * fixed order.
 */
export type RoleCheck = { readonly ok: true; readonly notes: readonly RoleNote[]; readonly consentFor: readonly RegionId[] } | { readonly ok: false; readonly reason: RoleRefusal };
