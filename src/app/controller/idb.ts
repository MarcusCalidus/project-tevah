import type { ReplaceResult, SaveStore, SaveStores } from './store.ts';

/*
 * The save slot on IndexedDB, written without a library. The few parts of the IndexedDB API that
 * are used are described by the structural types below, so that this file compiles without the
 * DOM library (the unit tests type-check under Node) and can be tested with a small stand-in.
 */

/** Name of the database. */
export const SAVE_DATABASE = 'tevah-game';
/** Version of the database's layout (not of the save format: that is FORMAT_VERSION in the simulation). */
export const SAVE_DATABASE_VERSION = 1;
/** Name of the object store that holds the records. */
export const SAVE_OBJECT_STORE = 'tevah-saves';
/** Keys of the two records in the object store. */
export const SAVE_KEYS = Object.freeze({ campaign: 'campaign', plan: 'plan' } as const);

/** The handlers take `never`, so that the real IndexedDB objects (whose handlers take an Event) fit these types. */
type Handler = ((event: never) => unknown) | null;

export interface IdbRequestLike {
  readonly result: unknown;
  readonly error: unknown;
  onsuccess: Handler;
  onerror: Handler;
}

export interface IdbOpenRequestLike extends IdbRequestLike {
  onupgradeneeded: Handler;
  onblocked: Handler;
}

export interface IdbObjectStoreLike {
  get(key: string): IdbRequestLike;
  put(value: unknown, key: string): IdbRequestLike;
  delete(key: string): IdbRequestLike;
}

export interface IdbTransactionLike {
  readonly error: unknown;
  objectStore(name: string): IdbObjectStoreLike;
  oncomplete: Handler;
  onerror: Handler;
  onabort: Handler;
}

export interface IdbDatabaseLike {
  readonly objectStoreNames: { contains(name: string): boolean };
  createObjectStore(name: string): unknown;
  transaction(store: string, mode: 'readonly' | 'readwrite'): IdbTransactionLike;
  close(): void;
  onversionchange: Handler;
}

export interface IdbFactoryLike {
  open(name: string, version: number): IdbOpenRequestLike;
}

/** The browser's IndexedDB, or undefined where there is none (or it cannot be reached). */
function browserFactory(): IdbFactoryLike | undefined {
  try {
    return (globalThis as unknown as { indexedDB?: IdbFactoryLike }).indexedDB;
  } catch {
    return undefined;
  }
}

function failure(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error('indexeddb_failed');
}

/**
 * Both records of the save slot in one IndexedDB database. Every call rejects when IndexedDB is
 * missing or refuses (private mode, quota, a blocked upgrade); the controller then goes on in
 * memory. A database that was closed under it (another tab upgraded it) is opened again on the
 * next call.
 */
export function indexedDbSaveStores(factory: IdbFactoryLike | undefined = browserFactory()): SaveStores {
  let opening: Promise<IdbDatabaseLike> | null = null;

  const open = (): Promise<IdbDatabaseLike> => {
    if (opening) return opening;
    const attempt = new Promise<IdbDatabaseLike>((resolve, reject) => {
      if (!factory) {
        reject(new Error('indexeddb_missing'));
        return;
      }
      const request = factory.open(SAVE_DATABASE, SAVE_DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result as IdbDatabaseLike;
        if (!db.objectStoreNames.contains(SAVE_OBJECT_STORE)) db.createObjectStore(SAVE_OBJECT_STORE);
      };
      request.onsuccess = () => {
        const db = request.result as IdbDatabaseLike;
        db.onversionchange = () => {
          db.close();
          opening = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(failure(request.error));
      request.onblocked = () => reject(new Error('indexeddb_blocked'));
    });
    opening = attempt;
    // A failed open is not kept: the next call tries again.
    attempt.catch(() => {
      if (opening === attempt) opening = null;
    });
    return attempt;
  };

  /** A transaction on the open database; a database that can no longer start one is opened again next time. */
  const transaction = (db: IdbDatabaseLike, mode: 'readonly' | 'readwrite'): IdbTransactionLike => {
    try {
      return db.transaction(SAVE_OBJECT_STORE, mode);
    } catch (error) {
      opening = null;
      throw failure(error);
    }
  };

  /** A stored value as text; anything that is not text reads as no save. */
  const textOf = (value: unknown): string | null => (typeof value === 'string' ? value : null);

  const read = async (key: string): Promise<string | null> => {
    const db = await open();
    return new Promise<string | null>((resolve, reject) => {
      const tx = transaction(db, 'readonly');
      const request = tx.objectStore(SAVE_OBJECT_STORE).get(key);
      request.onsuccess = () => resolve(textOf(request.result));
      request.onerror = () => reject(failure(request.error));
      tx.onabort = () => reject(failure(tx.error));
    });
  };

  /** Resolves once the transaction has completed, so that a write is on disk before the next one starts. */
  const write = async (change: (store: IdbObjectStoreLike) => IdbRequestLike): Promise<void> => {
    const db = await open();
    return new Promise<void>((resolve, reject) => {
      const tx = transaction(db, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(failure(tx.error));
      tx.onabort = () => reject(failure(tx.error));
      change(tx.objectStore(SAVE_OBJECT_STORE));
    });
  };

  /**
   * Compare and swap in one `readwrite` transaction: the read, the comparison and the put (or the
   * delete) are requests of the same transaction, so no other write can come between them. Resolves
   * once the transaction has completed.
   */
  const replace = async (key: string, expected: string | null, next: string | null): Promise<ReplaceResult> => {
    const db = await open();
    return new Promise<ReplaceResult>((resolve, reject) => {
      const tx = transaction(db, 'readwrite');
      const store = tx.objectStore(SAVE_OBJECT_STORE);
      let result: ReplaceResult = { outcome: 'written' };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(failure(tx.error));
      tx.onabort = () => reject(failure(tx.error));
      const request = store.get(key);
      request.onsuccess = () => {
        const current = textOf(request.result);
        if (current !== expected) {
          result = { outcome: 'changed', current };
          return;
        }
        if (next === null) store.delete(key);
        else store.put(next, key);
      };
    });
  };

  const record = (key: string): SaveStore => ({
    load: () => read(key),
    save: (text: string) => write((store) => store.put(text, key)),
    clear: () => write((store) => store.delete(key)),
    replace: (expected: string | null, next: string | null) => replace(key, expected, next),
  });

  return { campaign: record(SAVE_KEYS.campaign), plan: record(SAVE_KEYS.plan) };
}
