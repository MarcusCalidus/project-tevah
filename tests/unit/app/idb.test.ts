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
        const tx: IdbTransactionLike = {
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
                return answer(() => fake.data.set(key, value));
              },
              delete: (key: string) => {
                expect(mode).toBe('readwrite');
                return answer(() => fake.data.delete(key));
              },
            };
          },
        };
        const pump = (): void => {
          if (busy) return;
          busy = true;
          queueMicrotask(() => {
            busy = false;
            const step = pending.shift();
            if (step) {
              step();
              pump();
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
      queueMicrotask(() => {
        if (fake.failOpen) {
          r.error = new Error('denied');
          fire(r.onerror);
          return;
        }
        if (fake.blockOpen) {
          fire(r.onblocked);
          return;
        }
        r.result = db;
        if (!created) fire(r.onupgradeneeded);
        fake.db = db;
        fire(r.onsuccess);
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
});
