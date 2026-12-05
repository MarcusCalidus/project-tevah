import { expect } from 'vitest';
import { SAVE_OBJECT_STORE } from '../../../src/app/controller/index.ts';
import type {
  IdbDatabaseLike,
  IdbFactoryLike,
  IdbObjectStoreLike,
  IdbOpenRequestLike,
  IdbRequestLike,
  IdbTransactionLike,
} from '../../../src/app/controller/idb.ts';

/*
 * A small stand-in for IndexedDB that answers asynchronously, as the real one does, and runs one
 * transaction at a time. What it does not cover: the real browser's IndexedDB (its quota and
 * private mode). The browser tests of the interface step cover that.
 */

export interface Fake {
  factory: IdbFactoryLike;
  opens: { name: string; version: number }[];
  data: Map<string, unknown>;
  failOpen: boolean;
  blockOpen: boolean;
  failTransaction: boolean;
  /** How many of the next puts fail (as with a full quota): the request errs and its transaction aborts. */
  failPut: number;
  /** How many of the next writing transactions abort at commit, after their requests have succeeded. */
  abortAtCommit: number;
  /** The open is blocked, and then goes on and succeeds, as the real one does once other tabs let go. */
  blockThenOpen: boolean;
  /** The open never answers until `finishOpen` is called. */
  hangOpen: boolean;
  finishOpen: (() => void) | null;
  /** How many of the next transactions never run (until they are aborted). */
  hangTransactions: number;
  /** How many of the next writing transactions commit only after `lateCommitMs`, and ignore an abort (they commit anyway). */
  lateCommits: number;
  lateCommitMs: number;
  /** Aborts that came too late to stop a commit. */
  abortsIgnored: number;
  closed: number;
  db: IdbDatabaseLike | null;
}

export function request(): IdbRequestLike & { result: unknown; error: unknown } {
  return { result: undefined, error: null, onsuccess: null, onerror: null };
}

export const fire = (handler: ((event: never) => unknown) | null): void => {
  (handler as (() => unknown) | null)?.();
};

export function fakeIndexedDb(): Fake {
  const fake: Fake = {
    factory: null as unknown as IdbFactoryLike,
    opens: [],
    data: new Map(),
    failOpen: false,
    blockOpen: false,
    failTransaction: false,
    failPut: 0,
    abortAtCommit: 0,
    blockThenOpen: false,
    hangOpen: false,
    finishOpen: null,
    hangTransactions: 0,
    lateCommits: 0,
    lateCommitMs: 0,
    abortsIgnored: 0,
    closed: 0,
    db: null,
  };
  let created = false;

  /*
   * Transactions, as IndexedDB runs them on one object store: one at a time, in the order they were
   * made. A transaction's requests run one after another, each in a microtask of its own, and a
   * request made in a callback of the same transaction joins it. The transaction completes when it
   * has no request left; only then does the next one start. So nothing from another transaction
   * comes between a read and a write of the same transaction, while two transactions (a read, then
   * a write) can have a third one between them.
   */
  const transactions = (() => {
    const queue: { run: () => void }[] = [];
    let active = false;
    const next = (): void => {
      const head = queue.shift();
      if (head) {
        active = true;
        head.run();
      } else {
        active = false;
      }
    };
    return {
      begin(mode: 'readonly' | 'readwrite'): IdbTransactionLike {
        const pending: (() => void)[] = [];
        let started = false;
        let busy = false;
        let aborted = false;
        let finished = false;
        let head = false;
        const hung = fake.hangTransactions > 0;
        if (hung) fake.hangTransactions -= 1;
        let late = false;
        /** The value of each key before this transaction changed it (undefined: absent), to undo an abort. */
        const journal = new Map<string, unknown>();
        const remember = (key: string): void => {
          if (!journal.has(key)) journal.set(key, fake.data.get(key));
        };
        /** An abort undoes every change of the transaction and tells it through `onabort`; then the next one runs. */
        const abort = (error: Error, viaRequest: boolean): void => {
          aborted = true;
          finished = true;
          pending.length = 0;
          for (const [key, value] of journal) {
            if (value === undefined) fake.data.delete(key);
            else fake.data.set(key, value);
          }
          tx.error = error;
          if (viaRequest) fire(tx.onerror);
          fire(tx.onabort);
          if (head) next();
          else queue.splice(queue.indexOf(entry), 1);
        };
        const tx: IdbTransactionLike & { error: unknown } = {
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          abort(): void {
            if (finished) throw new Error('InvalidStateError');
            if (late) {
              // Too late: the commit goes ahead anyway.
              fake.abortsIgnored += 1;
              return;
            }
            abort(new Error('AbortError'), false);
          },
          objectStore(): IdbObjectStoreLike {
            const answer = (change: () => unknown): IdbRequestLike => {
              const r = request();
              pending.push(() => {
                r.result = change();
                fire(r.onsuccess);
              });
              if (started) pump();
              return r;
            };
            return {
              get: (key: string) => answer(() => fake.data.get(key)),
              put: (value: unknown, key: string) => {
                expect(mode).toBe('readwrite');
                if (fake.failPut > 0) {
                  fake.failPut -= 1;
                  const r = request();
                  pending.push(() => {
                    r.error = new Error('QuotaExceededError');
                    fire(r.onerror);
                    abort(new Error('QuotaExceededError'), true);
                  });
                  if (started) pump();
                  return r;
                }
                return answer(() => {
                  remember(key);
                  return fake.data.set(key, value);
                });
              },
              delete: (key: string) => {
                expect(mode).toBe('readwrite');
                return answer(() => {
                  remember(key);
                  return fake.data.delete(key);
                });
              },
            };
          },
        };
        const pump = (): void => {
          if (busy) return;
          busy = true;
          queueMicrotask(() => {
            busy = false;
            if (aborted) return;
            const step = pending.shift();
            if (step) {
              step();
              if (!aborted) pump();
              return;
            }
            if (journal.size > 0 && fake.abortAtCommit > 0) {
              fake.abortAtCommit -= 1;
              abort(new Error('AbortError'), false);
              return;
            }
            const commit = (): void => {
              finished = true;
              fire(tx.oncomplete);
              next();
            };
            if (journal.size > 0 && fake.lateCommits > 0) {
              fake.lateCommits -= 1;
              late = true;
              setTimeout(commit, fake.lateCommitMs);
              return;
            }
            commit();
          });
        };
        const entry = {
          run: () => {
            head = true;
            if (hung) return;
            started = true;
            pump();
          },
        };
        queue.push(entry);
        if (!active) next();
        return tx;
      },
    };
  })();

  const db: IdbDatabaseLike = {
    objectStoreNames: { contains: (name: string) => created && name === SAVE_OBJECT_STORE },
    createObjectStore: (name: string) => {
      expect(name).toBe(SAVE_OBJECT_STORE);
      created = true;
      return {};
    },
    transaction(store: string, mode: 'readonly' | 'readwrite'): IdbTransactionLike {
      if (fake.failTransaction) throw new Error('InvalidStateError');
      expect(store).toBe(SAVE_OBJECT_STORE);
      return transactions.begin(mode);
    },
    close: () => {
      fake.closed += 1;
    },
    onversionchange: null,
  };

  fake.factory = {
    open(name: string, version: number): IdbOpenRequestLike {
      fake.opens.push({ name, version });
      const r: IdbOpenRequestLike & { result: unknown; error: unknown } = { ...request(), onupgradeneeded: null, onblocked: null };
      const succeed = (): void => {
        r.result = db;
        if (!created) fire(r.onupgradeneeded);
        fake.db = db;
        fire(r.onsuccess);
      };
      queueMicrotask(() => {
        if (fake.failOpen) {
          r.error = new Error('denied');
          fire(r.onerror);
          return;
        }
        if (fake.hangOpen) {
          fake.finishOpen = succeed;
          return;
        }
        if (fake.blockOpen || fake.blockThenOpen) {
          fire(r.onblocked);
          if (fake.blockThenOpen) queueMicrotask(succeed);
          return;
        }
        succeed();
      });
      return r;
    },
  };
  return fake;
}
