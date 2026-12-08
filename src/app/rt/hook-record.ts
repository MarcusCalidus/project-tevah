import { SAVE_OBJECT_STORE } from '../controller/idb.ts';
import type { IdbFactoryLike } from '../controller/idb.ts';
import { memorySaveStore } from '../controller/store.ts';
import type { ReplaceResult, SaveStore, SaveStores } from '../controller/store.ts';
import { SESSION_TIMEOUT_MS, browserFactory, idbSession } from './idb-session.ts';

/*
 * The record of the game in real time behind `?rt=1`, while the hook is a test bed (review of step 28, S4).
 * The page keeps its game here, in the save slot's database and object store but under a key of its own,
 * and neither reads nor writes the turn-based game's `campaign` and `plan` records: a player who opens
 * `?rt=1` cannot change, carry over or lose the game they play without it. Step 32 gives the controller
 * the slot's own records instead (see `page.ts`). Games stored under this key were never published.
 */

/** The key of the hook's campaign record. Never a key of the slot (`SAVE_KEYS`) or of a kept text (`KEPT_KEYS`). */
export const HOOK_CAMPAIGN_KEY = 'rt_hook_campaign';

/**
 * The hook's record as the save slot's stores: a campaign record written only by compare and swap in one
 * transaction, as `indexedDbSaveStores` does, and a plan record that is always empty and never written (the
 * controller in ticks writes no plan). Every call rejects when IndexedDB is missing, refuses or does not
 * answer in time; the controller then goes on in memory.
 */
export function indexedDbHookStores(factory: IdbFactoryLike | undefined = browserFactory(), timeoutMs: number = SESSION_TIMEOUT_MS): SaveStores {
  const run = idbSession(factory, timeoutMs);
  const textOf = (value: unknown): string | null => (typeof value === 'string' ? value : null);
  const refuse = (): Promise<never> => Promise.reject(new Error('the hook record is written only by compare and swap'));
  const campaign: SaveStore = {
    load: () =>
      run<string | null>('readonly', (tx, done) => {
        const request = tx.objectStore(SAVE_OBJECT_STORE).get(HOOK_CAMPAIGN_KEY);
        request.onsuccess = () => done(textOf(request.result));
      }),
    save: refuse,
    clear: refuse,
    replace: (expected: string | null, next: string | null) =>
      run<ReplaceResult>('readwrite', (tx, done) => {
        const store = tx.objectStore(SAVE_OBJECT_STORE);
        const request = store.get(HOOK_CAMPAIGN_KEY);
        request.onsuccess = () => {
          const current = textOf(request.result);
          if (current !== expected && current !== next) {
            done({ outcome: 'changed', current });
            return;
          }
          if (current !== next) {
            if (next === null) store.delete(HOOK_CAMPAIGN_KEY);
            else store.put(next, HOOK_CAMPAIGN_KEY);
          }
          done({ outcome: 'written' });
        };
      }),
  };
  return {
    campaign,
    plan: memorySaveStore(),
    replacePlan: () => Promise.reject(new Error('the controller in ticks writes no plan')),
  };
}
