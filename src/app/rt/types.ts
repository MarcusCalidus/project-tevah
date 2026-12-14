import type {
  Failure,
  FailureId,
  MemberId,
  RtActRefusal,
  RtAction,
  RtEvent,
  RtOrder,
  RtOrderCheck,
  RtOutlookResult,
  RtPoint,
  RtRestorePoint,
  RtRoleCheck,
  RtRoleId,
  RtStayCost,
  RtView,
  RtWorship,
  SeasonId,
} from '../../sim/index.ts';
import type { RaisedNotice } from '../controller/types.ts';
import type { Speed } from './clock.ts';

/*
 * The controller of the game in real time (docs/rtwp-plan.md section 6, "The seam first"). Like the
 * turn-based controller it holds the campaign, takes actions and saves; it adds the clock, the speeds
 * and the pauses. Everything it hands out is ids, numbers and the player's view: no text, and never the
 * state (rules section 17).
 */

export type { Speed } from './clock.ts';
export { SPEEDS } from './clock.ts';

/**
 * What stopped the game (rules section 15, decisions 200 and 201):
 * - `start`: a new campaign starts paused, after the commission (rules section 1);
 * - `player`: the player paused, or returned to a restore point;
 * - `hidden`: the page was hidden while the game ran; on return it stays paused;
 * - `event`: an event that always pauses (`PAUSE_RULES`);
 * - `alert`: a region became threatened and its alert concerns a member, with the player's switch on;
 * - `season_end`: a season's end was carried out, with the player's switch on (decisions 200 and 201);
 * - `failure`: a failure returned the game to a restore point (rules section 13);
 * - `complete`: the ark is complete;
 * - `loaded`: a saved game was loaded (rules section 18);
 * - `carried_over`: a saved game of the turn-based version was loaded and carried over (decision 175).
 */
export const PAUSE_CAUSES = Object.freeze(['start', 'player', 'hidden', 'event', 'alert', 'season_end', 'failure', 'complete', 'loaded', 'carried_over'] as const);
export type PauseCause = (typeof PAUSE_CAUSES)[number];

/** One thing that stopped the game: what, at which tick (the state's tick after it), and the event that did it where there is one. */
export interface Pause {
  readonly cause: PauseCause;
  readonly tick: number;
  readonly event: RtEvent | null;
}

/**
 * The clock as the interface reads it. `speed` is the one last chosen, also while paused. `pausedBy`
 * lists, in order, what stopped the game since it last ran; it is empty while it runs, and only the
 * player's `resume` clears it (reading or closing a text never does, rules section 15). Each entry is
 * the same object for as long as it stands, and each new game, load or return makes new ones: the play
 * screen tells another game by its `start`, `loaded` or `carried_over` entry, also at the same tick.
 */
export interface ClockView {
  readonly running: boolean;
  readonly speed: Speed;
  readonly pausedBy: readonly Pause[];
  /** The tick now (null without a campaign), so that a listener of time can draw the calendar without the view; its season and year come from `rt`. */
  readonly tick: number | null;
}

/** A kept text of the turn-based version, as `stored()` describes a game: its token, and where a readable one stands (read once per text). */
export interface KeptGame {
  readonly token: string;
  readonly kind: 'readable' | 'unreadable' | 'newer';
  readonly tick?: number;
  readonly year?: number;
  readonly season?: SeasonId;
}

/** An event with the tick that told it (the tick it was told in, before it advanced the state). */
export interface TickedEvent {
  readonly tick: number;
  readonly event: RtEvent;
}

/**
 * The events of the season that is running and of the season that just ended, as the simulation told
 * them (decision 201: the small panel at a season's end). A season's end belongs to the season that
 * ends: its events are told at that season's last tick.
 */
export interface SeasonEvents {
  readonly running: readonly TickedEvent[];
  readonly ended: readonly TickedEvent[];
}

/** A failure held for the interface (rules section 13): its id and parameters, and the restore points the panel offers besides the one the game returned to. */
export interface HeldFailure {
  readonly failure: Failure;
  readonly offers: readonly RtRestorePoint[];
}

/** The options of the game in real time that the player switches (stored apart from saved games, `src/app/options.ts`). */
export const RT_OPTIONS = Object.freeze(['pause_on_alert', 'pause_at_season_end'] as const);
export type RtOption = (typeof RT_OPTIONS)[number];

/** Notices of the controller that are not about the stored text: a game of the turn-based version was carried over (decision 175). */
export const RT_NOTICES = Object.freeze(['carried_over'] as const);
export type RtNotice = (typeof RT_NOTICES)[number];

/** The controller's own actions; every `RtAction` of the simulation is dispatched beside them. */
export type ControllerAction =
  /** The speed; it does not start time. */
  | { readonly type: 'set_speed'; readonly speed: Speed }
  /** Stops time (`pausedBy` gets `player`). While paused nothing changes. */
  | { readonly type: 'pause' }
  /** Starts time and clears `pausedBy` and a held failure. Refused once the campaign is complete. */
  | { readonly type: 'resume' }
  /**
   * Starts a new campaign, paused. The seed: `seed`, else the seed of `?seed=` once, else the injected
   * seed source. `replace` must be true while a game is held; `token` lets the new game go over the
   * stored text it names (as in the turn-based controller).
   */
  | { readonly type: 'new_campaign'; readonly seed?: number; readonly replace?: boolean; readonly token?: string | undefined }
  /**
   * Back to the start of this season or of a kept year (rules section 13), paused (`player`). From a
   * completed campaign it writes over the completed game, so it carries the stored text's token.
   */
  | { readonly type: 'return_to'; readonly point: RtRestorePoint; readonly token?: string | undefined }
  /** Reads the save slot and plays the game stored there, paused. While a game is held, `replace` must be true. */
  | { readonly type: 'load_save'; readonly replace?: boolean }
  /** Deletes the stored text named by `token` (as in the turn-based controller). A kept text of the turn-based version stays. */
  | { readonly type: 'delete_save'; readonly token?: string | undefined }
  /** The game held is saved over the other text stored, named by `token`. */
  | { readonly type: 'keep_this_game'; readonly token?: string | undefined }
  /** Deletes the kept text of the turn-based version that `token` names (`kept()`). */
  | { readonly type: 'delete_kept'; readonly token: string }
  /** Sets one of the player's switches; it holds from the next event on. */
  | { readonly type: 'set_option'; readonly option: RtOption; readonly on: boolean }
  /** Closes a notice of the controller. It never starts time. */
  | { readonly type: 'dismiss'; readonly notice: RtNotice };

/** Every action: the controller's own and the simulation's (carried out at once by `actCampaign`, also while paused). */
export type RtControllerAction = ControllerAction | RtAction;
export type RtControllerActionType = RtControllerAction['type'];

/** The controller's own action types, in a fixed order. */
export const CONTROLLER_ACTION_TYPES = Object.freeze([
  'set_speed',
  'pause',
  'resume',
  'new_campaign',
  'return_to',
  'load_save',
  'delete_save',
  'keep_this_game',
  'delete_kept',
  'set_option',
  'dismiss',
] as const satisfies readonly ControllerAction['type'][]);

/** The simulation's action types (`RtAction`), in a fixed order; a type error if one is missing or one of them is the controller's own. */
export const SIM_ACTION_TYPES = Object.freeze([
  'set_design',
  'set_role',
  'set_zone',
  'set_focus',
  'order',
  'set_worship',
  'set_rest',
  'talk',
  'comfort',
  'recall',
] as const satisfies readonly RtAction['type'][]);

/** Why the controller refuses an action, besides the simulation's own reasons (`RtActRefusal`). */
export const RT_CONTROLLER_REFUSALS = Object.freeze([
  'unknown_action',
  'no_campaign',
  'replace_needed',
  'invalid_seed',
  'invalid_speed',
  'invalid_option',
  'campaign_complete',
  'no_restore_point',
  'nothing_to_dismiss',
  'no_save',
  'no_kept',
  'save_unreachable',
  'save_unreadable',
  'save_newer',
  'save_conflict',
  'no_conflict',
] as const);
export type RtControllerRefusal = (typeof RT_CONTROLLER_REFUSALS)[number];

/** Any reason an action is refused: the controller's or the simulation's. */
export type RtRefusal = RtControllerRefusal | RtActRefusal;

/** The answer to an action. An action that succeeded may carry the notice about the stored text it raised (as in the turn-based controller). */
export type RtActionResult = { readonly ok: true; readonly notice?: RaisedNotice['id'] } | { readonly ok: false; readonly reason: RtRefusal };

/**
 * Whether the game is being saved: `ok`, `unavailable` (storage does not answer, play goes on in
 * memory), `conflict` (another text is stored; nothing is written until the player chooses, as in the
 * turn-based controller), or `keep_failed`: the text of the turn-based version could not be copied
 * to its own record, so nothing of the new format is written over it (decision 175); it is tried again
 * at the next save moment.
 */
export const RT_SAVING_STATUSES = Object.freeze(['ok', 'unavailable', 'conflict', 'keep_failed'] as const);
export type RtSavingStatus = (typeof RT_SAVING_STATUSES)[number];

/**
 * What is in the campaign record, as the turn-based controller's `stored()` says it, with the tick and
 * year of a readable game, and whether it is a game of the turn-based version (`turnBased`).
 */
export type RtStored =
  | { readonly state: 'unknown' }
  | { readonly state: 'empty' }
  | {
      readonly state: 'present';
      readonly token: string;
      readonly kind: 'ours' | 'readable' | 'unreadable' | 'newer';
      readonly tick?: number;
      readonly year?: number;
      readonly turnBased?: boolean;
    };

export type RtStatus =
  | { readonly kind: 'no_campaign'; readonly notice: 'save_unreadable' | 'save_newer' | null }
  | { readonly kind: 'playing' }
  | { readonly kind: 'failed'; readonly failure: FailureId }
  | { readonly kind: 'complete' };

/**
 * Step 22k: an answer of decision 204 as the controller hands it out (`eveningCost`, `comfortCost`, `restCost`): the engine's answer, or
 * `dropped` where a newer ask of the same question came before it was given (nothing was worked out for it, or what was is not handed out).
 */
export type RtStayAnswer = RtStayCost | null | 'dropped';

/** The answer of the test hook's `step`: how many ticks ran, the tick now, and what stopped it early (empty: it ran them all). */
export interface StepResult {
  readonly ran: number;
  readonly tick: number;
  readonly stoppedBy: readonly Pause[];
}

/**
 * The controller of the game in real time. Every query returns null while there is no campaign.
 */
export interface RtController {
  /** The player's view (`rtEngine.view`), worked out at most once per change of the state. Never the state. */
  view(): RtView | null;
  clock(): ClockView;
  status(): RtStatus;
  /** The failure held until the player resumes or returns to a point, or null. */
  failure(): HeldFailure | null;
  /** The events of the running season and of the season that just ended. */
  seasonEvents(): SeasonEvents;
  /** The player's switches as they stand. */
  options(): Readonly<Record<RtOption, boolean>>;
  /** The controller's notice (a carried-over game) until dismissed, or null. */
  rtNotice(): RtNotice | null;
  saving(): RtSavingStatus;
  stored(): RtStored;
  /** The notice about the stored text, as the turn-based controller raises it. */
  notice(): RaisedNotice | null;
  /** The kept texts of the turn-based version (null until read, or when they could not be read). */
  kept(): readonly KeptGame[] | null;
  /** The years whose start can be returned to (rules section 13). */
  returnYears(): readonly number[] | null;
  checkOrder(member: MemberId, order: RtOrder): RtOrderCheck | null;
  checkRole(member: MemberId, role: RtRoleId | null, zone: RtPoint | null): RtRoleCheck | null;
  /**
   * Step 22c: what `role` with `zone` would bring the member in a season at the present pace, before it
   * is given (`rtEngine.outlook`): the view's `brings` once the role is given, or the refusal `checkRole`
   * gives; null without a campaign.
   */
  outlook(member: MemberId, role: RtRoleId | null, zone: RtPoint | null): RtOutlookResult | null;
  /**
   * Decision 204: what arranging the worship evening with `rotation` would cost now of a harvest, a sowing and tending
   * (`rtEngine.eveningCost`), or null where it costs none of them or nothing would call the family home; null without a campaign.
   * The engine plays the stay forward and takes some tenths of a second, so (step 22k) the answer is worked out off the main thread
   * where a worker runs (`stay-asker.ts`), and on it otherwise, and comes as a promise of the answer for the state as it stood when
   * asked. It is kept for that state, so a second place that asks on the same state gets the same promise without working it out
   * again. The newest ask of a question wins: an older ask of it still open is answered `dropped` and is not worked out. The interface
   * asks only when the choice comes into view, never on a tick.
   */
  eveningCost(rotation: readonly RtWorship[]): Promise<RtStayAnswer>;
  /** Decision 204: the same for comforting one another after Lamech's death (`rtEngine.comfortCost`); null where comfort cannot be taken. */
  comfortCost(): Promise<RtStayAnswer>;
  /**
   * Decision 234 (step 22i): the same for switching the rest days on while rest has been neglected (`rtEngine.restCost`): null while they
   * are on, where the switch would call nobody home (rest kept, or not yet judged before the first date; a coming home already under way),
   * or where the stay costs none of the three; null without a campaign. Kept with the other two answers for the state.
   */
  restCost(): Promise<RtStayAnswer>;

  /** Called after anything changed but time alone (an action, a pause, the saving status, a notice, a loaded game). */
  subscribe(listener: () => void): () => void;
  /** Called at most once a frame when only time moved on: the interface updates its time-driven parts in place. */
  subscribeTime(listener: () => void): () => void;
  /** Called with the events of the ticks just run, in order, each with its tick. */
  subscribeEvents(listener: (events: readonly TickedEvent[]) => void): () => void;

  /** Actions run one after the other, in the order they were dispatched. */
  dispatch(action: RtControllerAction): Promise<RtActionResult>;
  /** Resolves once every write started is done. */
  flush(): Promise<void>;
  /** Stops the frames and the page's visibility subscription. */
  dispose(): void;

  /**
   * Tests (`?rt=1` only, through `window.__tevahRt`): runs up to `n` ticks at once, through the very path
   * the clock takes (events, pauses, save moments), also while paused, and stops after a tick that pauses.
   */
  step(n: number): Promise<StepResult>;
}
