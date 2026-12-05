/**
 * The controller: the one place that holds the campaign (docs/development.md, "How the layers
 * talk"). The interface and the map renderer read a PlayerView, the plan, the report and the
 * status from it, subscribe to changes and send actions. Nothing it returns holds a hidden value
 * (docs/tier1-rules.md section 21). Refusals, statuses and notices are ids, never text.
 */
export { createController, isFixtureName } from './controller.ts';
export type { ControllerOptions } from './controller.ts';
export { ACTION_TYPES, CONTROLLER_REFUSALS, LOAD_NOTICES, RAISED_NOTICES, SAVING_STATUSES, STATUS_KINDS, STORED_KINDS } from './types.ts';
export type {
  Action,
  ActionResult,
  ActionType,
  Controller,
  ControllerRefusal,
  ControllerStatus,
  LoadNotice,
  RaisedNotice,
  Refusal,
  SavingStatus,
  SeasonReport,
  Stored,
  StoredKind,
} from './types.ts';
export { memorySaveStore, memorySaveStores } from './store.ts';
export type { ReplaceResult, SaveStore, SaveStores } from './store.ts';
export { indexedDbSaveStores, SAVE_DATABASE, SAVE_OBJECT_STORE } from './idb.ts';
export { randomSeed } from './seed.ts';
export { STORAGE_TIMEOUT_MS, tokenOf } from './slot.ts';
