import { describe, expect, it } from 'vitest';
import { createController, indexedDbSaveStores, SAVE_DATABASE, SAVE_OBJECT_STORE } from '../../../src/app/controller/index.ts';
import type {
  IdbDatabaseLike,
  IdbFactoryLike,
  IdbObjectStoreLike,
  IdbOpenRequestLike,
  IdbRequestLike,
  IdbTransactionLike,
} from '../../../src/app/controller/idb.ts';
import { newCampaign, serializeCampaign } from '../../../src/sim/index.ts';

/*
 * The IndexedDB save slot against a small stand-in for IndexedDB that answers asynchronously, as
 * the real one does. What this does not cover: the real browser's IndexedDB (its transactions,
 * quota and private mode). The browser tests of the interface step cover that.
 */

interface Fake {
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
  closed: number;
  db: IdbDatabaseLike | null;
}

function request(): IdbRequestLike & { result: unknown; error: unknown } {
  return { result: undefined, error: null, onsuccess: null, onerror: null };
}

const fire = (handler: ((event: never) => unknown) | null): void => {
  (handler as (() => unknown) | null)?.();
};

function fakeIndexedDb(): Fake {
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
        /** The value of each key before this transaction changed it (undefined: absent), to undo an abort. */
        const journal = new Map<string, unknown>();
        const remember = (key: string): void => {
          if (!journal.has(key)) journal.set(key, fake.data.get(key));
        };
        /** An abort undoes every change of the transaction and tells it through `onabort`; then the next one runs. */
        const abort = (error: Error, viaRequest: boolean): void => {
          aborted = true;
          pending.length = 0;
          for (const [key, value] of journal) {
            if (value === undefined) fake.data.delete(key);
            else fake.data.set(key, value);
          }
          tx.error = error;
          if (viaRequest) fire(tx.onerror);
          fire(tx.onabort);
          next();
        };
        const tx: IdbTransactionLike & { error: unknown } = {
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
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
            fire(tx.oncomplete);
            next();
          });
        };
        queue.push({
          run: () => {
            started = true;
            pump();
          },
        });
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

describe('IndexedDB save slot', () => {
  it('uses names with the prefix tevah, creates its store once, and keeps the two records apart', async () => {
    const fake = fakeIndexedDb();
    const stores = indexedDbSaveStores(fake.factory);
    expect(await stores.campaign.load()).toBeNull();
    await stores.campaign.save('campaign text');
    await stores.plan.save('plan text');
    expect(await stores.campaign.load()).toBe('campaign text');
    expect(await stores.plan.load()).toBe('plan text');
    await stores.plan.clear();
    expect(await stores.plan.load()).toBeNull();
    expect(await stores.campaign.load()).toBe('campaign text');
    expect(SAVE_DATABASE.startsWith('tevah')).toBe(true);
    expect(SAVE_OBJECT_STORE.startsWith('tevah')).toBe(true);
    expect(fake.opens).toEqual([{ name: SAVE_DATABASE, version: 1 }]);
  });

  it('a value that is not text reads as no save', async () => {
    const fake = fakeIndexedDb();
    const stores = indexedDbSaveStores(fake.factory);
    await stores.campaign.save('x');
    fake.data.set('campaign', 42);
    expect(await stores.campaign.load()).toBeNull();
  });

  it('rejects without IndexedDB, when opening fails or is blocked, and tries again on the next call', async () => {
    await expect(indexedDbSaveStores(undefined).campaign.load()).rejects.toThrow();
    const fake = fakeIndexedDb();
    const stores = indexedDbSaveStores(fake.factory);
    fake.failOpen = true;
    await expect(stores.campaign.save('a')).rejects.toThrow();
    fake.failOpen = false;
    fake.blockOpen = true;
    await expect(stores.campaign.save('a')).rejects.toThrow();
    fake.blockOpen = false;
    await stores.campaign.save('a');
    expect(await stores.campaign.load()).toBe('a');
    expect(fake.opens).toHaveLength(3);
  });

  it('a database that can no longer start a transaction, or that another tab upgrades, is opened again', async () => {
    const fake = fakeIndexedDb();
    const stores = indexedDbSaveStores(fake.factory);
    await stores.campaign.save('a');
    fake.failTransaction = true;
    await expect(stores.campaign.load()).rejects.toThrow();
    fake.failTransaction = false;
    expect(await stores.campaign.load()).toBe('a');
    expect(fake.opens).toHaveLength(2);
    fire(fake.db!.onversionchange);
    expect(fake.closed).toBe(1);
    expect(await stores.campaign.load()).toBe('a');
    expect(fake.opens).toHaveLength(3);
  });

  it('the controller saves through it, and reloads from it', async () => {
    const fake = fakeIndexedDb();
    const controller = await createController({ stores: indexedDbSaveStores(fake.factory), seed: 17 });
    expect(await controller.dispatch({ type: 'new_campaign' })).toEqual({ ok: true });
    await controller.flush();
    expect(fake.data.get('campaign')).toBe(serializeCampaign(newCampaign(17)));
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.flush();
    const again = await createController({ stores: indexedDbSaveStores(fake.factory) });
    expect(again.status()).toEqual({ kind: 'playing' });
    expect(again.plan().rest).toBe(true);
  });

  it('the controller goes on in memory when IndexedDB refuses', async () => {
    const fake = fakeIndexedDb();
    fake.failOpen = true;
    const controller = await createController({ stores: indexedDbSaveStores(fake.factory), seed: 17 });
    expect(await controller.dispatch({ type: 'new_campaign' })).toEqual({ ok: true });
    await controller.flush();
    expect(controller.saving()).toBe('unavailable');
    expect(controller.status()).toEqual({ kind: 'playing' });
  });
});

describe('IndexedDB compare and swap', () => {
  /** Two tabs on one database, both opened before the race starts. */
  async function twoTabs() {
    const fake = fakeIndexedDb();
    const a = indexedDbSaveStores(fake.factory).campaign;
    const b = indexedDbSaveStores(fake.factory).campaign;
    await a.load();
    await b.load();
    return { fake, a, b };
  }

  it('the stand-in lets another transaction come between two transactions: a read, then a write, loses a save', async () => {
    const { fake, a, b } = await twoTabs();
    // Not atomic: read in one transaction, write in another. B's save lands between them and is lost.
    const seen = a.load();
    const other = b.save('B');
    expect(await seen).toBeNull();
    await a.save('A');
    await other;
    expect(fake.data.get('campaign')).toBe('A');
  });

  it('replace reads, compares and writes in one transaction: nothing comes between, in either order', async () => {
    const first = await twoTabs();
    const swap = first.a.replace(null, 'A');
    const other = first.b.save('B');
    expect(await swap).toEqual({ outcome: 'written' });
    await other;
    // B's write came after A's whole transaction, so it was not lost unseen: it is the stored text.
    expect(first.fake.data.get('campaign')).toBe('B');

    const second = await twoTabs();
    const before = second.b.save('B');
    const late = second.a.replace(null, 'A');
    await before;
    expect(await late).toEqual({ outcome: 'changed', current: 'B' });
    expect(second.fake.data.get('campaign')).toBe('B');
  });

  it('replace with null deletes only what it expects', async () => {
    const { fake, a } = await twoTabs();
    await a.save('A');
    expect(await a.replace('other', null)).toEqual({ outcome: 'changed', current: 'A' });
    expect(fake.data.get('campaign')).toBe('A');
    expect(await a.replace('A', null)).toEqual({ outcome: 'written' });
    expect(fake.data.has('campaign')).toBe(false);
  });

  it('two controllers on one database: the later writer gets a conflict and writes nothing', async () => {
    const fake = fakeIndexedDb();
    const first = await createController({ stores: indexedDbSaveStores(fake.factory) });
    await first.dispatch({ type: 'new_campaign', seed: 3 });
    await first.flush();
    const second = await createController({ stores: indexedDbSaveStores(fake.factory) });
    await first.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
    await first.flush();
    const stored = fake.data.get('campaign');
    await second.dispatch({ type: 'set_design', section: 'window', values: { window_gap: 1 } });
    await second.flush();
    expect(second.saving()).toBe('conflict');
    expect(fake.data.get('campaign')).toBe(stored);
  });

  it('a plan write looks at the campaign in the same transaction', async () => {
    const fake = fakeIndexedDb();
    const stores = indexedDbSaveStores(fake.factory);
    await stores.campaign.save('C');
    expect(await stores.replacePlan('other', 'P')).toEqual({ outcome: 'changed', current: 'C' });
    expect(fake.data.has('plan')).toBe(false);
    expect(await stores.replacePlan('C', 'P')).toEqual({ outcome: 'written' });
    expect(fake.data.get('plan')).toBe('P');
    expect(await stores.replacePlan('C', null)).toEqual({ outcome: 'written' });
    expect(fake.data.has('plan')).toBe(false);
    // The same text already there is no conflict.
    expect(await stores.campaign.replace('old', 'C')).toEqual({ outcome: 'written' });
  });
});

describe('IndexedDB failures inside a write', () => {
  it('a put that fails (quota) rejects and stores nothing', async () => {
    const fake = fakeIndexedDb();
    const stores = indexedDbSaveStores(fake.factory);
    await stores.campaign.save('A');
    fake.failPut = 1;
    await expect(stores.campaign.replace('A', 'B')).rejects.toThrow();
    expect(fake.data.get('campaign')).toBe('A');
    expect(await stores.campaign.replace('A', 'B')).toEqual({ outcome: 'written' });
  });

  it('written is reported only once the transaction completes: an abort after the put stores nothing and rejects', async () => {
    const fake = fakeIndexedDb();
    const stores = indexedDbSaveStores(fake.factory);
    await stores.campaign.save('A');
    fake.abortAtCommit = 1;
    await expect(stores.campaign.replace('A', 'B')).rejects.toThrow();
    expect(fake.data.get('campaign')).toBe('A');
    fake.abortAtCommit = 1;
    await expect(stores.replacePlan('A', 'P')).rejects.toThrow();
    expect(fake.data.has('plan')).toBe(false);
  });

  it('the controller keeps the record state and holds the write back for a retry', async () => {
    for (const failure of ['failPut', 'abortAtCommit'] as const) {
      const fake = fakeIndexedDb();
      const controller = await createController({ stores: indexedDbSaveStores(fake.factory) });
      await controller.dispatch({ type: 'new_campaign', seed: 4 });
      await controller.flush();
      const before = fake.data.get('campaign');
      fake[failure] = 1;
      await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
      await controller.flush();
      expect(fake.data.get('campaign')).toBe(before);
      expect(controller.saving()).toBe('unavailable');
      // The next write sends the held-back campaign, compared against the text that is really stored.
      await controller.dispatch({ type: 'set_rest', on: true });
      await controller.flush();
      expect(controller.saving()).toBe('ok');
      expect(fake.data.get('campaign')).not.toBe(before);
      expect(JSON.parse(fake.data.get('campaign') as string)).toMatchObject({ current: { design: { door_position: 'side' } } });
      expect(JSON.parse(fake.data.get('plan') as string)).toMatchObject({ plan: { rest: true } });
    }
  });
});

describe('opening IndexedDB', () => {
  it('a connection that arrives after the open was given up (blocked) is closed', async () => {
    const fake = fakeIndexedDb();
    fake.blockThenOpen = true;
    const stores = indexedDbSaveStores(fake.factory);
    await expect(stores.campaign.load()).rejects.toThrow('indexeddb_blocked');
    await new Promise((resolve) => setImmediate(resolve));
    expect(fake.closed).toBe(1);
  });

  it('an open that never answers times out: play goes on in memory, and a late connection is closed', async () => {
    const fake = fakeIndexedDb();
    fake.hangOpen = true;
    const controller = await createController({ stores: indexedDbSaveStores(fake.factory, { openTimeoutMs: 10 }) });
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: null });
    expect(controller.saving()).toBe('unavailable');
    expect(await controller.dispatch({ type: 'new_campaign', seed: 2 })).toEqual({ ok: true });
    expect(controller.status()).toEqual({ kind: 'playing' });
    // The write tries to open again and times out too; then the last open answers after all.
    await controller.flush();
    expect(controller.saving()).toBe('unavailable');
    fake.finishOpen!();
    expect(fake.closed).toBe(1);
  });
});
