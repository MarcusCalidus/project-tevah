/** From the controller's ids to translation keys, in the same typed-table pattern as `src/i18n/keys.ts`. */
import type { ControllerRefusal, LoadNotice, RaisedNoticeId, SavingStatus, StatusKind } from '../app/controller-interface.ts';
import type { TextKey } from '../i18n/index.ts';

/** Ids that only a programming error can cause share one plain line. */
const INTERNAL: TextKey = 'ui.controller_refusal.internal';

const REFUSAL_KEYS: Readonly<Record<ControllerRefusal, TextKey>> = {
  no_campaign: 'ui.controller_refusal.no_campaign',
  season_failed: 'ui.controller_refusal.season_failed',
  replace_needed: 'ui.controller_refusal.replace_needed',
  invalid_seed: INTERNAL,
  unknown_member: INTERNAL,
  invalid_order: INTERNAL,
  invalid_setting: INTERNAL,
  talk_not_possible: 'ui.controller_refusal.talk_not_possible',
  comfort_not_possible: 'ui.controller_refusal.comfort_not_possible',
  skill_not_focusable: 'ui.controller_refusal.skill_not_focusable',
  no_restore_point: 'ui.controller_refusal.no_restore_point',
  no_save: 'ui.controller_refusal.no_save',
  save_unreadable: 'ui.controller_refusal.save_unreadable',
  save_unreachable: 'ui.controller_refusal.save_unreachable',
  save_conflict: 'ui.controller_refusal.save_conflict',
  // Only a programming error asks to keep a game when there is no conflict.
  no_conflict: INTERNAL,
  save_newer: 'ui.controller_refusal.save_newer',
};
export const controllerRefusalKey = (id: ControllerRefusal): TextKey => REFUSAL_KEYS[id];

const NOTICE_KEYS: Readonly<Record<LoadNotice, TextKey>> = {
  save_unreadable: 'ui.notice.save_unreadable',
  save_newer: 'ui.notice.save_newer',
};
/** The notice on the start screen when a stored game was not loaded. */
export const loadNoticeKey = (id: LoadNotice): TextKey => NOTICE_KEYS[id];

const RAISED_NOTICE_KEYS: Readonly<Record<RaisedNoticeId, TextKey>> = {
  save_conflict: 'ui.notice.save_conflict',
  // An unreadable or newer stored text is told with the same line as on the start screen.
  save_unreadable: 'ui.notice.save_unreadable',
  save_newer: 'ui.notice.save_newer',
};
/** A notice the controller raises while a game is played. */
export const raisedNoticeKey = (id: RaisedNoticeId): TextKey => RAISED_NOTICE_KEYS[id];

export type { StatusKind };
const STATUS_KEYS: Readonly<Record<StatusKind, TextKey>> = {
  no_campaign: 'ui.status.no_campaign',
  playing: 'ui.status.playing',
  // The failure headline is a fixed text (decision 18) and has one key.
  failed: 'failure.headline',
  complete: 'ui.status.complete',
};
export const statusKey = (kind: StatusKind): TextKey => STATUS_KEYS[kind];

const SAVING_KEYS: Readonly<Record<SavingStatus, TextKey>> = {
  ok: 'ui.saving.ok',
  unavailable: 'ui.saving.unavailable',
  conflict: 'ui.saving.conflict',
};
export const savingKey = (status: SavingStatus): TextKey => SAVING_KEYS[status];
