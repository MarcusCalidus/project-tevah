/**
 * From the ids of the controller of the game in real time to translation keys (the pause causes, the controller's refusals, the saving
 * status), as `src/ui/controller-keys.ts` is for the turn-based one. Typed tables over the id lists of `src/app/rt-interface.ts`: a new id
 * without a line is a type error. A line that is put together from parts is a `Said`: a key with named parts, each a value or another
 * `Said`, so that a test can read what the screen says as keys, and `say()` turns it into the current language.
 */
import type { PauseCause, RtControllerRefusal, RtSavingStatus } from '../../app/rt-interface.ts';
import { t } from '../../i18n/index.ts';
import type { TextKey } from '../../i18n/index.ts';

/** A line as keys: a key with its named parts, each a number, a string the code did not write (never), or another line. */
export interface Said {
  readonly key: TextKey;
  readonly params?: Readonly<Record<string, number | Said>>;
}

/** A line with no parts. */
export const said = (key: TextKey, params?: Readonly<Record<string, number | Said>>): Said => (params ? { key, params } : { key });

/** The line in the current language: every part that is a line is said first, a number goes in as it is (formatted by `t`). */
export function say(line: Said): string {
  if (!line.params) return t(line.key);
  const values: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(line.params)) values[name] = typeof value === 'number' ? value : say(value);
  return t(line.key, values);
}

/** Every key a line uses, its parts' keys included, in order: what a test compares. */
export function keysOf(line: Said): readonly TextKey[] {
  return [line.key, ...Object.values(line.params ?? {}).flatMap((value) => (typeof value === 'number' ? [] : keysOf(value)))];
}

/**
 * Why the game is paused, by cause. `event`, `alert` and `failure` name what did it in a part of the line (the event's heading, the
 * region, the failure's headline), which `pauseLine` in `logic.ts` fills.
 */
const PAUSE_KEYS: Readonly<Record<PauseCause, TextKey>> = {
  start: 'ui.rt.paused.start',
  player: 'ui.rt.paused.player',
  hidden: 'ui.rt.paused.hidden',
  event: 'ui.rt.paused.event',
  alert: 'ui.rt.paused.alert',
  season_end: 'ui.rt.paused.season_end',
  failure: 'ui.rt.paused.failure',
  complete: 'ui.rt.paused.complete',
  loaded: 'ui.rt.paused.loaded',
  carried_over: 'ui.rt.paused.carried_over',
};
export const pauseKey = (cause: PauseCause): TextKey => PAUSE_KEYS[cause];

/** Ids that only a programming error can cause share one plain line. */
const INTERNAL: TextKey = 'ui.controller_refusal.internal';

const CONTROLLER_REFUSAL_KEYS: Readonly<Record<RtControllerRefusal, TextKey>> = {
  unknown_action: INTERNAL,
  no_campaign: 'ui.controller_refusal.no_campaign',
  replace_needed: 'ui.controller_refusal.replace_needed',
  invalid_seed: INTERNAL,
  invalid_speed: INTERNAL,
  invalid_option: INTERNAL,
  campaign_complete: 'ui.refusal.season_campaign_complete',
  no_restore_point: 'ui.controller_refusal.no_restore_point',
  nothing_to_dismiss: INTERNAL,
  no_save: 'ui.controller_refusal.no_save',
  no_kept: 'ui.rt.refusal.no_kept',
  save_unreachable: 'ui.controller_refusal.save_unreachable',
  save_unreadable: 'ui.controller_refusal.save_unreadable',
  save_newer: 'ui.controller_refusal.save_newer',
  save_conflict: 'ui.controller_refusal.save_conflict',
  no_conflict: INTERNAL,
};
export const rtControllerRefusalKey = (reason: RtControllerRefusal): TextKey => CONTROLLER_REFUSAL_KEYS[reason];

/** The strip's short word for a saving status that needs the player's eye (`ok` shows nothing, as on the turn-based screen). */
const SAVING_WORDS: Readonly<Record<RtSavingStatus, TextKey | null>> = {
  ok: null,
  unavailable: 'ui.bar.saving_off',
  conflict: 'ui.bar.saving_conflict',
  keep_failed: 'ui.bar.saving_off',
};
export const savingWordKey = (status: RtSavingStatus): TextKey | null => SAVING_WORDS[status];

/** The saving status in a full sentence, in the card the strip's word opens. */
const SAVING_LINES: Readonly<Record<RtSavingStatus, TextKey>> = {
  ok: 'ui.saving.ok',
  unavailable: 'ui.saving.unavailable',
  conflict: 'ui.saving.conflict',
  keep_failed: 'ui.rt.saving.keep_failed',
};
export const savingLineKey = (status: RtSavingStatus): TextKey => SAVING_LINES[status];
