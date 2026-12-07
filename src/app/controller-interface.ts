/**
 * What `src/ui` may import from `src/app` (lint rule `tevah/layers`): the controller's id lists and types,
 * never the controller itself.
 */
export { CONTROLLER_REFUSALS, LOAD_NOTICES, SAVING_STATUSES, STATUS_KINDS, STORED_KINDS } from './controller/index.ts';
export type { ControllerRefusal, LoadNotice, SavingStatus, Stored, StoredKind } from './controller/index.ts';
import type { STATUS_KINDS } from './controller/index.ts';
/** The kinds of status the controller reports, from its own list. */
export type StatusKind = (typeof STATUS_KINDS)[number];
import type { RAISED_NOTICES } from './controller/index.ts';
/** The notices the controller raises while a game is played, from its own list. */
export type RaisedNoticeId = (typeof RAISED_NOTICES)[number];
export { RAISED_NOTICES as RAISED_NOTICE_IDS } from './controller/index.ts';

/** The controller's own types, for the interface to name what it is handed (never the controller itself). */
export type {
  Action,
  ActionResult,
  ActionType,
  Controller,
  ControllerStatus,
  RaisedNotice,
  Refusal,
  SeasonReport,
} from './controller/index.ts';

/** What the interface may use of the sound (`src/app/sound`): to report what is on the screen, and the player's switch. */
import type { Sound } from './sound/index.ts';
export type { SoundSituation } from './sound/index.ts';
export type { ShortSound } from './sound/situation.ts';
export type SoundPort = Pick<Sound, 'situation' | 'enabled' | 'setEnabled' | 'sound'>;
