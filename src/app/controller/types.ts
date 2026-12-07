import type {
  DesignRefusal,
  Failure,
  FailureId,
  Forecast,
  GameEvent,
  MemberId,
  Order,
  OrderCheck,
  OutlookResult,
  PlayerView,
  PrepareTopic,
  RefusalReason,
  ReportEntry,
  SeasonPlan,
  SectionId,
  SectionValues,
  SeasonRefusal,
  SkillId,
  SkillInfo,
  StageInfo,
  UnityWord,
  WorshipFormat,
} from '../../sim/index.ts';

/** What the player can do. Each action returns ok or a refusal id. */
export type Action =
  /**
   * Starts a new campaign. Without `seed`, the seed of `?seed=` is used once; without either the
   * action is refused. `replace` must be true while a game is being played: that game is dropped.
   * `token` (from `stored()` or `notice()`) lets the new game go over the stored text it names;
   * without a token that matches what is stored, the new game is played in memory, the stored text
   * stays, and the result carries the notice.
   */
  | { readonly type: 'new_campaign'; readonly seed?: number; readonly replace?: boolean; readonly token?: string | undefined }
  | { readonly type: 'set_order'; readonly member: MemberId; readonly order: Order }
  | { readonly type: 'clear_order'; readonly member: MemberId }
  /** The worship evening: `none` or a format; the topic counts only with `prepare`. */
  | { readonly type: 'set_worship'; readonly format: WorshipFormat | 'none'; readonly topic: PrepareTopic | null }
  | { readonly type: 'set_rest'; readonly on: boolean }
  | { readonly type: 'set_talk'; readonly on: boolean }
  | { readonly type: 'set_comfort'; readonly on: boolean }
  | { readonly type: 'set_focus'; readonly skill: SkillId | null }
  /** Section 8: parameters of one design section; takes effect at once. */
  | { readonly type: 'set_design'; readonly section: SectionId; readonly values: SectionValues }
  | { readonly type: 'end_season' }
  /** While playing: back to the start of the season, design changes discarded. After a failure: on from the start of the failed season, design changes kept (section 15). */
  | { readonly type: 'restart_season' }
  /**
   * Back to the start of an earlier year. Once the campaign is complete, the action carries the
   * `token` of the stored text (the completed game is written over); otherwise it is refused.
   */
  | { readonly type: 'return_to_year'; readonly year: number; readonly token?: string | undefined }
  /** Reads the save slot and plays the game stored there. While a game is being played, `replace` must be true: that game is dropped. */
  | { readonly type: 'load_save'; readonly replace?: boolean }
  /**
   * Deletes the stored text named by `token`. If it was the game being played, the campaign ends;
   * if it was another game, the game being played is kept and saved in its place.
   */
  | { readonly type: 'delete_save'; readonly token?: string | undefined }
  /** The game being played is saved over the other game stored, named by `token`. */
  | { readonly type: 'keep_this_game'; readonly token?: string | undefined };

export type ActionType = Action['type'];

/** Every action type, in a fixed order. */
export const ACTION_TYPES: readonly ActionType[] = Object.freeze([
  'new_campaign',
  'set_order',
  'clear_order',
  'set_worship',
  'set_rest',
  'set_talk',
  'set_comfort',
  'set_focus',
  'set_design',
  'end_season',
  'restart_season',
  'return_to_year',
  'load_save',
  'delete_save',
  'keep_this_game',
] as const);

/** Why the controller refuses an action, besides the simulation's own refusal ids. */
export const CONTROLLER_REFUSALS = Object.freeze([
  'no_campaign',
  'season_failed',
  'replace_needed',
  'invalid_seed',
  'unknown_member',
  'invalid_order',
  'invalid_setting',
  'talk_not_possible',
  'comfort_not_possible',
  'skill_not_focusable',
  'no_restore_point',
  'no_save',
  'save_unreachable',
  'save_unreadable',
  'save_newer',
  'save_conflict',
  'no_conflict',
] as const);
export type ControllerRefusal = (typeof CONTROLLER_REFUSALS)[number];

/** Any refusal: the controller's own, an order's (section 5), a design change's (section 8), the campaign's (section 19). */
export type Refusal = ControllerRefusal | RefusalReason | DesignRefusal | SeasonRefusal;

/**
 * The result of an action. An action that succeeded may carry the notice it raised: a new game
 * that started in memory because the stored text was not named by its token.
 */
export type ActionResult =
  | { readonly ok: true; readonly notice?: RaisedNotice['id'] }
  | { readonly ok: false; readonly refusal: Refusal };

/**
 * What the controller knows to be in the campaign record of the save slot. `unknown`: no read has
 * succeeded, or the last one failed. `present`: a text is stored; `token` names exactly that text
 * and is the consent an action carries to write over it or delete it. `kind`: `ours` (the game
 * being played), `readable` (another game; `turn` and `year` say where it stands), `unreadable`,
 * or `newer` (a newer format).
 */
export type Stored =
  | { readonly state: 'unknown' }
  | { readonly state: 'empty' }
  | {
      readonly state: 'present';
      readonly token: string;
      readonly kind: StoredKind;
      readonly turn?: number;
      readonly year?: number;
    };
export const STORED_KINDS = Object.freeze(['ours', 'readable', 'unreadable', 'newer'] as const);
export type StoredKind = (typeof STORED_KINDS)[number];

/** Why a stored save was not loaded. The stored text is kept until the player replaces or deletes it. */
export const LOAD_NOTICES = Object.freeze(['save_unreadable', 'save_newer'] as const);
export type LoadNotice = (typeof LOAD_NOTICES)[number];

export type ControllerStatus =
  | { readonly kind: 'no_campaign'; readonly notice: LoadNotice | null }
  | { readonly kind: 'playing' }
  | { readonly kind: 'failed'; readonly failure: FailureId }
  | { readonly kind: 'complete' };

export const STATUS_KINDS = Object.freeze(['no_campaign', 'playing', 'failed', 'complete'] as const);

/**
 * Whether the game is being saved. `unavailable`: storage does not answer (private mode, quota), and
 * play goes on in memory. `conflict`: storage works, but it holds another text than the game being
 * played (another game, an unreadable or a newer one); nothing is written until the player chooses,
 * with the stored text's token, `keep_this_game`, `delete_save` or `new_campaign`, or loads it.
 */
export const SAVING_STATUSES = Object.freeze(['ok', 'unavailable', 'conflict'] as const);
export type SavingStatus = (typeof SAVING_STATUSES)[number];

/**
 * Notices about the stored text, each matching what `stored()` says: `save_conflict` while a game is
 * played and another readable game is stored; `save_unreadable` or `save_newer` while such a text is
 * stored (with or without a game being played).
 */
export const RAISED_NOTICES = Object.freeze(['save_conflict', 'save_unreadable', 'save_newer'] as const);
/** A notice with the token of the stored text it speaks of; `serial` grows each time a new one begins. */
export interface RaisedNotice {
  readonly id: (typeof RAISED_NOTICES)[number];
  readonly token: string;
  readonly serial: number;
}

/** The last resolved season: report entries and events, or the failure (then without entries). */
export interface SeasonReport {
  readonly entries: readonly ReportEntry[];
  readonly events: readonly GameEvent[];
  readonly failure: Failure | null;
}

/**
 * The controller: holds the campaign and the plan, takes actions, saves. The interface and the
 * map renderer work from what it returns; none of it holds a hidden value (section 21). Every
 * query returns null while there is no campaign.
 */
export interface Controller {
  view(): PlayerView | null;
  plan(): SeasonPlan;
  /** The plan of the last season resolved in this session, or null; read only, never applied by the controller. */
  lastPlan(): SeasonPlan | null;
  report(): SeasonReport;
  status(): ControllerStatus;
  saving(): SavingStatus;
  /** What the controller knows to be stored, with the token that consents to replacing it. */
  stored(): Stored;
  /** The notice about the stored text that holds now, or null; it always matches `stored()`. */
  notice(): RaisedNotice | null;
  /** The action types that can be dispatched now (for example only restart and return after a failure). */
  available(): readonly ActionType[];
  /**
   * Listeners are called once after each action that changed something, and when `saving()`
   * changes. A listener that throws affects nothing else: the error goes to `onListenerError`.
   */
  subscribe(listener: () => void): () => void;
  /** Actions run one after the other, in the order they were dispatched. */
  dispatch(action: Action): Promise<ActionResult>;
  /** Resolves once every write that has been started is done. */
  flush(): Promise<void>;

  checkOrder(member: MemberId, order: Order): OrderCheck | null;
  /** What the order would give and take this season, with the plan as it stands (the member's own order replaced): the simulation's own arithmetic. */
  outlookAt(member: MemberId, order: Order): OutlookResult | null;
  ordersAt(member: MemberId, hex: number): readonly { readonly order: Order; readonly check: OrderCheck }[] | null;
  /** The forecast for the plan as it stands. */
  forecast(): Forecast | null;
  skillStatus(): readonly SkillInfo[] | null;
  stageStatus(): readonly StageInfo[] | null;
  designNeeded(): SectionId | null;
  comfortPossible(): boolean | null;
  talkPossible(): boolean | null;
  unityWord(): UnityWord | null;
  restoreYears(): readonly number[] | null;
  pathTo(hex: number): { readonly cost: number; readonly path: readonly number[] } | null;
  isThreatened(hex: number): boolean | null;
}
