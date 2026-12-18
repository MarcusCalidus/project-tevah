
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
