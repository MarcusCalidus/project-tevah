import { SAVE_DATABASE, SAVE_DATABASE_VERSION, SAVE_OBJECT_STORE } from '../controller/idb.ts';
import type { IdbDatabaseLike, IdbFactoryLike, IdbTransactionLike } from '../controller/idb.ts';
import type { ReplaceResult, SaveStores } from '../controller/store.ts';

/*
 * The saved games of the turn-based game, kept (decision 175, docs/rtwp-rules.md section 18,
 * docs/rtwp-plan.md section 7). Before a text of format 1 to 5 in the campaign record is first written
 * over by a text of the game in real time, it is copied, byte for byte, to a record of its own, and that
 * record is never touched again until the player deletes it. So a flaw in the carry-over can cost
 * nobody a campaign. The save slot itself (`slot.ts`, `store.ts`, `idb.ts`) is used unchanged: the
 * copy is made by a wrapper round its campaign record (`keepingStores`).
 */

/**
 * Where the kept texts live: in the save slot's own IndexedDB object store, beside `campaign` and `plan`,
 * under these keys. One text a key, the first free key taken; more than one is kept only where several
 * different games of the turn-based version were carried over in one browser. Never the key of the slot.
 */
export const KEPT_KEYS = Object.freeze(['turn_based_campaign_1', 'turn_based_campaign_2', 'turn_based_campaign_3', 'turn_based_campaign_4'] as const);

/** The records that hold kept texts. */
export interface KeptStore {
  /** Every text kept, in the order of the keys. Rejects when storage cannot be reached. */
  list(): Promise<readonly string[]>;
  /**
   * Keeps `text` in a record of its own unless it is kept already; resolves once it is stored. Never
   * changes a record that holds a text. Rejects when storage refuses, and when every record is taken.
   */
  keep(text: string): Promise<void>;
  /** Removes the kept text that is exactly `text`; `absent` when none is. */
  remove(text: string): Promise<'removed' | 'absent'>;
}

/** Kept texts in memory: for the unit tests, `?nosave=1` and fixtures. */
export function memoryKeptStore(initial: readonly string[] = []): KeptStore & { texts: (string | null)[] } {
  const texts: (string | null)[] = KEPT_KEYS.map((_, i) => initial[i] ?? null);
  return {
    texts,
    list: () => Promise.resolve(texts.filter((t): t is string => t !== null)),
    keep: (text: string) => {
      if (texts.includes(text)) return Promise.resolve();
      const free = texts.indexOf(null);
      if (free < 0) return Promise.reject(new Error('kept_full'));
      texts[free] = text;
      return Promise.resolve();
    },
    remove: (text: string) => {
      const i = texts.indexOf(text);
      if (i < 0) return Promise.resolve('absent' as const);
      texts[i] = null;
      return Promise.resolve('removed' as const);
    },
  };
}

/**
 * The kept records with a time limit on listing and removing, as the slot has on its records: storage
 * that never answers costs one time limit and counts as failed, and never blocks the controller (found
 * by the model of the saves, review of step 28). `keep` runs inside the slot's write, under its limit.
 */
export function limitedKeptStore(store: KeptStore, ms: number): KeptStore {
  const limit = <T,>(operation: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('storage_timeout')), ms);
      let pending: Promise<T>;
      try {
        pending = operation();
      } catch (error) {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error('storage_failed'));
        return;
      }
      pending.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error instanceof Error ? error : new Error('storage_failed'));
        },
      );
    });
  return { list: () => limit(() => store.list()), keep: (text) => store.keep(text), remove: (text) => limit(() => store.remove(text)) };
}

/**
 * The format a stored text says it has, read from its start (`{"formatVersion":6,…` as the simulation
 * writes it) and, where the start does not say, from the whole text; null when it is not a campaign text.
 */
export function formatOf(text: string): number | null {
  const head = /^\s*\{\s*"formatVersion"\s*:\s*(-?\d+)\s*[,}]/.exec(text.slice(0, 64));
  if (head) return Number(head[1]);
  try {
    const data: unknown = JSON.parse(text);
    const version = typeof data === 'object' && data !== null ? (data as { formatVersion?: unknown }).formatVersion : undefined;
    return typeof version === 'number' ? version : null;
  } catch {
    return null;
  }
}

/**
 * Whether a stored text is kept before it is written over: every text that does not say it has the
 * format of the game in real time or a newer one. That is a game of the turn-based version, or a text
 * that cannot be read at all (written over only with the player's token; kept all the same, since a
 * copy costs nothing and a text that cannot be read today might be read by a later version).
 */
export function isKeptBeforeWrite(text: string, rtFormat: number): boolean {
  const version = formatOf(text);
  return version === null || version < rtFormat;
}

/**
 * The save slot's records with the copy in front of the campaign record's compare and swap: a write that
 * would replace a text to be kept (`isKeptBeforeWrite`) by another text first keeps it, and is not made
 * when that fails (the write rejects, as a write that storage refused; the slot keeps it waiting and
 * tries again). A delete is not preceded by a copy: it is the player's word, given with the text's
 * token. `onKeep` hears, for every write, whether its copy failed, was made, or was not needed.
 */
export function keepingStores(stores: SaveStores, kept: KeptStore, rtFormat: number, onKeep: (outcome: 'failed' | 'copied' | 'not_needed') => void): SaveStores {
  const replace = async (expected: string | null, next: string | null): Promise<ReplaceResult> => {
    if (expected !== null && next !== null && expected !== next && isKeptBeforeWrite(expected, rtFormat)) {
      try {
        await kept.keep(expected);
      } catch (error) {
        onKeep('failed');
        throw error instanceof Error ? error : new Error('keep_failed');
      }
      onKeep('copied');
    } else {
      onKeep('not_needed');
    }
    return stores.campaign.replace(expected, next);
  };
  return {
    campaign: {
      load: () => stores.campaign.load(),
      save: (text: string) => stores.campaign.save(text),
      clear: () => stores.campaign.clear(),
      replace,
    },
    plan: stores.plan,
    replacePlan: (campaign: string | null, plan: string | null) => stores.replacePlan(campaign, plan),
  };
}

/** How long an open or a transaction of the kept records may take (milliseconds), as the slot's own (IDB_TIMEOUT_MS). */
export const KEPT_TIMEOUT_MS = 4000;

/** The browser's IndexedDB, or undefined where there is none. */
function browserFactory(): IdbFactoryLike | undefined {
  try {
    return (globalThis as unknown as { indexedDB?: IdbFactoryLike }).indexedDB;
  } catch {
    return undefined;
  }
}

const failure = (reason: unknown): Error => (reason instanceof Error ? reason : new Error('indexeddb_failed'));

/**
 * The kept records in the save slot's IndexedDB database (the same database, version and object store
 * as `indexedDbSaveStores`, so no upgrade is needed). Every call opens the database, runs one
 * transaction and closes it again: a copy is made once in a game's life, and a list is read once at the
 * start. A call rejects when IndexedDB is missing, refuses or does not answer in time.
 */
export function indexedDbKeptStore(factory: IdbFactoryLike | undefined = browserFactory(), timeoutMs: number = KEPT_TIMEOUT_MS): KeptStore {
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
  const run = async <T>(mode: 'readonly' | 'readwrite', work: (tx: IdbTransactionLike, done: (value: T) => void, fail: (error: Error) => void) => void): Promise<T> => {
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

  /** Reads the kept records one after the other in one transaction, and calls `each` with the key and its text (null: none). */
  const walk = (tx: IdbTransactionLike, each: (key: string, text: string | null, next: () => void) => void, end: () => void): void => {
    const store = tx.objectStore(SAVE_OBJECT_STORE);
    const at = (i: number): void => {
      const key = KEPT_KEYS[i];
      if (key === undefined) {
        end();
        return;
      }
      const request = store.get(key);
      request.onsuccess = () => each(key, typeof request.result === 'string' ? request.result : null, () => at(i + 1));
    };
    at(0);
  };

  return {
    list: () =>
      run<readonly string[]>('readonly', (tx, done) => {
        const texts: string[] = [];
        walk(
          tx,
          (_key, text, next) => {
            if (text !== null) texts.push(text);
            next();
          },
          () => done(texts),
        );
      }),
    keep: (text: string) =>
      run<void>('readwrite', (tx, done, fail) => {
        let free: string | null = null;
        walk(
          tx,
          (key, found, next) => {
            if (found === text) {
              done(undefined);
              return;
            }
            if (found === null && free === null) free = key;
            next();
          },
          () => {
            if (free === null) {
              fail(new Error('kept_full'));
              return;
            }
            tx.objectStore(SAVE_OBJECT_STORE).put(text, free);
            done(undefined);
          },
        );
      }),
    remove: (text: string) =>
      run<'removed' | 'absent'>('readwrite', (tx, done) => {
        let removed = false;
        walk(
          tx,
          (key, found, next) => {
            if (!removed && found === text) {
              tx.objectStore(SAVE_OBJECT_STORE).delete(key);
              removed = true;
            }
            next();
          },
          () => done(removed ? 'removed' : 'absent'),
        );
      }),
  };
}
