import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createController, indexedDbSaveStores, memorySaveStore, tokenOf } from '../../../src/app/controller/index.ts';
import type { ReplaceResult, SaveStore } from '../../../src/app/controller/index.ts';
import { newCampaign, serializeCampaign } from '../../../src/sim/index.ts';
import { pair, storedToken } from './helpers.ts';
import { fakeIndexedDb } from './fake-idb.ts';

/*
 * Every storage operation the controller waits for has a time limit. These tests run on fake
 * timers: nothing really waits.
 */

const LIMIT = 50;
const OTHER = serializeCampaign(newCampaign(30));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** Lets fake time pass until the promise settles. */
async function settle<T>(promise: Promise<T>): Promise<T> {
  let done = false;
  promise.then(
    () => (done = true),
    () => (done = true),
  );
  for (let i = 0; i < 1000 && !done; i++) await vi.advanceTimersByTimeAsync(10);
  if (!done) throw new Error('did not settle: the queue is blocked');
  return promise;
}

const never = <T,>(): Promise<T> => new Promise<T>(() => undefined);

/** A memory store whose operations can be made to hang, or to land late. */
function hangingStore(initial: string | null = null) {
  const store = {
    text: initial,
    hangLoads: 0,
    hangWrites: 0,
    /** The next write lands after this many milliseconds (0: at once). */
    lateBy: 0,
    load(): Promise<string | null> {
      if (store.hangLoads > 0) {
        store.hangLoads -= 1;
        return never();
      }
      return Promise.resolve(store.text);
    },
    save(text: string): Promise<void> {
      store.text = text;
      return Promise.resolve();
    },
    clear(): Promise<void> {
      store.text = null;
      return Promise.resolve();
    },
    replace(expected: string | null, next: string | null): Promise<ReplaceResult> {
      if (store.hangWrites > 0) {
        store.hangWrites -= 1;
        return never();
      }
      const apply = (): ReplaceResult => {
        if (store.text !== expected && store.text !== next) return { outcome: 'changed', current: store.text };
        store.text = next;
        return { outcome: 'written' };
      };
      if (store.lateBy > 0) {
        const delay = store.lateBy;
        store.lateBy = 0;
        return new Promise((resolve) => setTimeout(() => resolve(apply()), delay));
      }
      return Promise.resolve(apply());
    },
  };
  return store satisfies SaveStore;
}

async function controllerOn(campaign: ReturnType<typeof hangingStore>, plan: SaveStore = memorySaveStore()) {
  return settle(createController({ stores: pair(campaign, plan), storageTimeoutMs: LIMIT }));
}

describe('a storage operation that never answers', () => {
  it('a read: the start goes on with the record unknown; new_campaign plays in memory; the queue goes on', async () => {
    const campaign = hangingStore(OTHER);
    campaign.hangLoads = 2;
    const controller = await controllerOn(campaign);
    expect(controller.stored()).toEqual({ state: 'unknown' });
    expect(controller.saving()).toBe('unavailable');
    // Its own read hangs too; the write after it reads again, and finds the stored game.
    expect(await settle(controller.dispatch({ type: 'new_campaign', seed: 3 }))).toEqual({ ok: true, notice: 'save_conflict' });
    expect(controller.status()).toEqual({ kind: 'playing' });
    expect(await settle(controller.dispatch({ type: 'set_rest', on: true }))).toEqual({ ok: true });
    expect(await settle(controller.dispatch({ type: 'load_save', replace: true }))).toEqual({ ok: true });
    expect(controller.stored()).toMatchObject({ kind: 'ours', token: tokenOf(OTHER) });
    expect(campaign.text).toBe(OTHER);
  });

  it('a read inside load_save: refused with save_unreachable', async () => {
    const campaign = hangingStore(OTHER);
    const controller = await controllerOn(campaign);
    campaign.hangLoads = 1;
    expect(await settle(controller.dispatch({ type: 'load_save', replace: true }))).toEqual({ ok: false, refusal: 'save_unreachable' });
    expect(controller.stored()).toEqual({ state: 'unknown' });
  });

  it('a write: new_campaign returns ok and plays in memory; the record is unknown; later actions are not blocked', async () => {
    const campaign = hangingStore(null);
    const controller = await controllerOn(campaign);
    campaign.hangWrites = 1;
    expect(await settle(controller.dispatch({ type: 'new_campaign', seed: 3 }))).toEqual({ ok: true });
    expect(controller.stored()).toEqual({ state: 'unknown' });
    expect(controller.saving()).toBe('unavailable');
    expect(await settle(controller.dispatch({ type: 'set_rest', on: true }))).toEqual({ ok: true });
    await settle(controller.flush());
    // The next write read first, found the record empty, and saved the game.
    expect(campaign.text).toBe(serializeCampaign(newCampaign(3)));
    expect(controller.saving()).toBe('ok');
  });

  it('a delete, and a keep_this_game: refused with save_unreachable', async () => {
    const campaign = hangingStore(OTHER);
    const controller = await controllerOn(campaign);
    campaign.hangWrites = 1;
    expect(await settle(controller.dispatch({ type: 'delete_save', token: storedToken(controller) }))).toEqual({ ok: false, refusal: 'save_unreachable' });
    expect(campaign.text).toBe(OTHER);

    const other = hangingStore(OTHER);
    const playing = await controllerOn(other);
    await settle(playing.dispatch({ type: 'new_campaign', seed: 4, replace: true }));
    expect(playing.saving()).toBe('conflict');
    other.hangWrites = 1;
    expect(await settle(playing.dispatch({ type: 'keep_this_game', token: storedToken(playing) }))).toEqual({ ok: false, refusal: 'save_unreachable' });
    expect(other.text).toBe(OTHER);
  });

  it('a plan write: the record becomes unknown and the next write reads first', async () => {
    const campaign = hangingStore(null);
    const stores = pair(campaign, memorySaveStore());
    let hangPlan = false;
    const controller = await settle(
      createController({
        stores: { ...stores, replacePlan: (a, b) => (hangPlan ? never() : stores.replacePlan(a, b)) },
        storageTimeoutMs: LIMIT,
      }),
    );
    await settle(controller.dispatch({ type: 'new_campaign', seed: 3 }));
    hangPlan = true;
    await settle(controller.dispatch({ type: 'set_rest', on: true }));
    await settle(controller.flush());
    expect(controller.stored()).toEqual({ state: 'unknown' });
    hangPlan = false;
    await settle(controller.dispatch({ type: 'set_rest', on: false }));
    await settle(controller.flush());
    expect(controller.stored()).toMatchObject({ kind: 'ours' });
    expect(controller.saving()).toBe('ok');
  });
});

describe('a write that lands after its time limit', () => {
  it('then a read finds this controller`s own text: no conflict', async () => {
    const campaign = hangingStore(null);
    const controller = await controllerOn(campaign);
    campaign.lateBy = LIMIT * 3;
    expect(await settle(controller.dispatch({ type: 'new_campaign', seed: 3 }))).toEqual({ ok: true });
    expect(controller.stored()).toEqual({ state: 'unknown' });
    // The late write lands.
    await vi.advanceTimersByTimeAsync(LIMIT * 3);
    expect(campaign.text).toBe(serializeCampaign(newCampaign(3)));
    await settle(controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } }));
    await settle(controller.flush());
    expect(controller.saving()).toBe('ok');
    expect(controller.notice()).toBeNull();
    expect(controller.stored()).toMatchObject({ kind: 'ours' });
  });

  it('then a read finds another text: conflict', async () => {
    const campaign = hangingStore(null);
    const controller = await controllerOn(campaign);
    campaign.lateBy = LIMIT * 3;
    await settle(controller.dispatch({ type: 'new_campaign', seed: 3 }));
    await vi.advanceTimersByTimeAsync(LIMIT * 3);
    // Another tab writes after it.
    campaign.text = OTHER;
    await settle(controller.dispatch({ type: 'set_rest', on: true }));
    await settle(controller.flush());
    expect(controller.saving()).toBe('conflict');
    expect(controller.notice()).toMatchObject({ id: 'save_conflict', token: tokenOf(OTHER) });
    expect(campaign.text).toBe(OTHER);
  });

  it('a write that ran out of time and never landed: the text from before is still the controller`s own', async () => {
    const campaign = hangingStore(null);
    const controller = await controllerOn(campaign);
    await settle(controller.dispatch({ type: 'new_campaign', seed: 3 }));
    await settle(controller.flush());
    campaign.hangWrites = 1;
    await settle(controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } }));
    await settle(controller.flush());
    expect(controller.stored()).toEqual({ state: 'unknown' });
    await settle(controller.dispatch({ type: 'set_rest', on: true }));
    await settle(controller.flush());
    expect(controller.saving()).toBe('ok');
    expect(controller.notice()).toBeNull();
  });
});

describe('IndexedDB transactions have a time limit', () => {
  it('a transaction that never runs is aborted, the call rejects, and the next transaction runs', async () => {
    const fake = fakeIndexedDb();
    const stores = indexedDbSaveStores(fake.factory, { timeoutMs: LIMIT });
    await settle(stores.campaign.save('A'));
    fake.hangTransactions = 1;
    await expect(settle(stores.campaign.replace('A', 'B'))).rejects.toThrow('indexeddb_timeout');
    expect(fake.data.get('campaign')).toBe('A');
    expect(await settle(stores.campaign.replace('A', 'B'))).toEqual({ outcome: 'written' });
  });

  it('a commit that comes after its limit is tolerated: the controller recognises its own text', async () => {
    const fake = fakeIndexedDb();
    fake.lateCommitMs = LIMIT * 3;
    const controller = await settle(createController({ stores: indexedDbSaveStores(fake.factory, { timeoutMs: LIMIT }), storageTimeoutMs: LIMIT * 2 }));
    fake.lateCommits = 1;
    expect(await settle(controller.dispatch({ type: 'new_campaign', seed: 5 }))).toEqual({ ok: true });
    await vi.advanceTimersByTimeAsync(LIMIT * 3);
    expect(fake.abortsIgnored).toBe(1);
    expect(fake.data.get('campaign')).toBe(serializeCampaign(newCampaign(5)));
    await settle(controller.dispatch({ type: 'set_rest', on: true }));
    await settle(controller.flush());
    expect(controller.saving()).toBe('ok');
    expect(controller.notice()).toBeNull();
  });
});
