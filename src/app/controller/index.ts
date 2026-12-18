/**
 * The save slot of the game in real time and the lists and types of the controllers' interfaces (docs/development.md, "How the layers
 * talk"): the stores, the slot's timeout and token, the seeds, and what the interface may name of a stored game. The turn-based controller
 * that lived here was deleted in step 32d.
 */
export { CONTROLLER_REFUSALS, LOAD_NOTICES, RAISED_NOTICES, SAVING_STATUSES, STATUS_KINDS, STORED_KINDS } from './types.ts';
export type {
  ControllerRefusal,
  LoadNotice,
  RaisedNotice,
  SavingStatus,
  Stored,
  StoredKind,
} from './types.ts';
export { memorySaveStore, memorySaveStores } from './store.ts';
export type { ReplaceResult, SaveStore, SaveStores } from './store.ts';
export { indexedDbSaveStores, SAVE_DATABASE, SAVE_OBJECT_STORE } from './idb.ts';
export { randomSeed } from './seed.ts';
export { STORAGE_TIMEOUT_MS, tokenOf } from './slot.ts';
