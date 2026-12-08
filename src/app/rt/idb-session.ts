import { SAVE_DATABASE, SAVE_DATABASE_VERSION, SAVE_OBJECT_STORE } from '../controller/idb.ts';
import type { IdbDatabaseLike, IdbFactoryLike, IdbTransactionLike } from '../controller/idb.ts';

/*
 * One IndexedDB transaction at a time on the save slot's database, object store and version (the same as
 * `indexedDbSaveStores`, so no upgrade is ever needed), for the records of the controller in ticks: the
 * kept texts of the turn-based game (`kept.ts`) and the record of the `?rt=1` hook (`hook-record.ts`).
 * Every call opens the database, runs one transaction and closes it again; a call rejects when IndexedDB
 * is missing, refuses or does not answer within the time limit.
 */

/** How long an open or a transaction may take (milliseconds), as the slot's own (IDB_TIMEOUT_MS). */
export const SESSION_TIMEOUT_MS = 4000;

/** The browser's IndexedDB, or undefined where there is none. */
export function browserFactory(): IdbFactoryLike | undefined {
  try {
    return (globalThis as unknown as { indexedDB?: IdbFactoryLike }).indexedDB;
  } catch {
    return undefined;
  }
}

const failure = (reason: unknown): Error => (reason instanceof Error ? reason : new Error('indexeddb_failed'));

/** `work` makes the transaction's requests, and calls `done` with the result or `fail` to abort it. */
export type TransactionWork<T> = (tx: IdbTransactionLike, done: (value: T) => void, fail: (error: Error) => void) => void;

/** Runs one transaction on the save slot's object store; the result is given once the transaction has completed. */
export function idbSession(factory: IdbFactoryLike | undefined = browserFactory(), timeoutMs: number = SESSION_TIMEOUT_MS): <T>(mode: 'readonly' | 'readwrite', work: TransactionWork<T>) => Promise<T> {
  const open = (): Promise<IdbDatabaseLike> =>
    new Promise<IdbDatabaseLike>((resolve, reject) => {
      if (!factory) {
        reject(new Error('indexeddb_missing'));
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        settled = true;
        reject(new Error('indexeddb_timeout'));
      }, timeoutMs);
      const request = factory.open(SAVE_DATABASE, SAVE_DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result as IdbDatabaseLike;
        if (!db.objectStoreNames.contains(SAVE_OBJECT_STORE)) db.createObjectStore(SAVE_OBJECT_STORE);
      };
      request.onsuccess = () => {
        const db = request.result as IdbDatabaseLike;
        if (settled) {
          db.close();
          return;
        }
        settled = true;
        clearTimeout(timer);
        db.onversionchange = () => db.close();
        resolve(db);
      };
      request.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(failure(request.error));
      };
      request.onblocked = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error('indexeddb_blocked'));
      };
    });

  /** One transaction: `work` makes its requests; the result is given once the transaction has completed. */
  const run = async <T>(mode: 'readonly' | 'readwrite', work: TransactionWork<T>): Promise<T> => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction(SAVE_OBJECT_STORE, mode);
        let result: { value: T } | null = null;
        let failed: Error | null = null;
        const timer = setTimeout(() => {
          reject(new Error('indexeddb_timeout'));
          try {
            tx.abort();
          } catch {
            // Finished meanwhile.
          }
        }, timeoutMs);
        tx.oncomplete = () => {
          clearTimeout(timer);
          if (failed) reject(failed);
          else if (result) resolve(result.value);
          else reject(new Error('indexeddb_failed'));
        };
        tx.onerror = () => {
          clearTimeout(timer);
          reject(failure(tx.error));
        };
        tx.onabort = () => {
          clearTimeout(timer);
          reject(failed ?? failure(tx.error));
        };
        work(
          tx,
          (value) => {
            result = { value };
          },
          (error) => {
            failed = error;
            try {
              tx.abort();
            } catch {
              // Already finished: `oncomplete` rejects with `failed`.
            }
          },
        );
      });
    } finally {
      db.close();
    }
  };

  return run;
}
