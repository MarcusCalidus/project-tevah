import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createController, indexedDbSaveStores, memorySaveStore, tokenOf } from '../../../src/app/controller/index.ts';
import type { ReplaceResult, SaveStore } from '../../../src/app/controller/index.ts';
import { memoryPair } from '../../../src/app/controller/store.ts';
import { deserializeCampaign, newCampaign, serializeCampaign } from '../../../src/sim/index.ts';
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
/** An operation that fails after its time limit, as IndexedDB's own limit fails it (`indexeddb_timeout`). */
const lateFailure = <T,>(): Promise<T> => new Promise<T>((_, reject) => setTimeout(() => reject(new Error('indexeddb_timeout')), LIMIT * 3));

/** A memory store whose operations can be made to hang, or to land late. */
function hangingStore(initial: string | null = null) {
  const store = {
    text: initial,
    hangLoads: 0,
    hangWrites: 0,
    /** The next write lands after this many milliseconds (0: at once). */
    lateBy: 0,
    /** How many of the next writes, and of the next reads, fail at LIMIT * 3, after their time limit (step 28b). */
    lateRejectedWrites: 0,
    lateRejectedLoads: 0,
    /** The reads and the writes tried, and the texts the writes sent. */
    loads: 0,
    replaces: 0,
    sent: [] as (string | null)[],
    load(): Promise<string | null> {
      store.loads += 1;
      if (store.lateRejectedLoads > 0) {
        store.lateRejectedLoads -= 1;
        return lateFailure();
      }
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
      store.replaces += 1;
      store.sent.push(next);
      if (store.lateRejectedWrites > 0) {
        store.lateRejectedWrites -= 1;
        return lateFailure();
      }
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

describe('a write that fails after its time limit (step 28b)', () => {
  it('the controller is told: it saves its game again, reading first, and saving() says ok again, as the page shows it', async () => {
    const campaign = hangingStore(null);
    const controller = await controllerOn(campaign);
    await settle(controller.dispatch({ type: 'new_campaign', seed: 3 }));
    await settle(controller.flush());
    const shown: string[] = [];
    controller.subscribe(() => shown.push(controller.saving()));
    const before = campaign.text;
    campaign.lateRejectedWrites = 1;
    await settle(controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } }));
    await settle(controller.flush());
    expect(controller.saving()).toBe('unavailable');
    expect(shown.at(-1)).toBe('unavailable');
    const loads = campaign.loads;
    // The write fails after its limit (IndexedDB's own): the game is saved again, after a read.
    await vi.advanceTimersByTimeAsync(LIMIT * 3);
    await settle(controller.flush());
    expect(campaign.loads).toBeGreaterThan(loads);
    expect(controller.saving()).toBe('ok');
    expect(shown.at(-1)).toBe('ok');
    expect(controller.stored()).toMatchObject({ kind: 'ours' });
    expect(controller.notice()).toBeNull();
    // What is stored is the game with the design change.
    expect(campaign.text).not.toBe(before);
    const held = deserializeCampaign(campaign.text ?? '');
    expect(held.ok && serializeCampaign(held.campaign)).toBe(campaign.text);
  });

  it('it ends: a store whose every write fails late is tried twice for one save moment, and saving() stays unavailable until the next', async () => {
    const campaign = hangingStore(null);
    const controller = await controllerOn(campaign);
    await settle(controller.dispatch({ type: 'new_campaign', seed: 3 }));
    await settle(controller.flush());
    campaign.lateRejectedWrites = Number.POSITIVE_INFINITY;
    campaign.replaces = 0;
    await settle(controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } }));
    await vi.advanceTimersByTimeAsync(LIMIT * 100);
    await settle(controller.flush());
    expect(campaign.replaces).toBe(2);
    expect(controller.saving()).toBe('unavailable');
    // The next save moment tries again, as often, and storage that works again saves the game.
    await settle(controller.dispatch({ type: 'set_rest', on: true }));
    await vi.advanceTimersByTimeAsync(LIMIT * 100);
    expect(campaign.replaces).toBe(4);
    expect(controller.saving()).toBe('unavailable');
    campaign.lateRejectedWrites = 0;
    await settle(controller.dispatch({ type: 'set_rest', on: false }));
    await settle(controller.flush());
    expect(controller.saving()).toBe('ok');
  });

  it('it ends where every read fails late too: one write and one read for the save moment', async () => {
    const campaign = hangingStore(null);
    const controller = await controllerOn(campaign);
    await settle(controller.dispatch({ type: 'new_campaign', seed: 3 }));
    await settle(controller.flush());
    campaign.lateRejectedWrites = Number.POSITIVE_INFINITY;
    campaign.lateRejectedLoads = Number.POSITIVE_INFINITY;
    campaign.replaces = 0;
    campaign.loads = 0;
    await settle(controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } }));
    await vi.advanceTimersByTimeAsync(LIMIT * 100);
    await settle(controller.flush());
    expect([campaign.replaces, campaign.loads]).toEqual([1, 1]);
    expect(controller.saving()).toBe('unavailable');
  });
});

describe('a save moment during a slow write is sent when the slow write answers late (step 28b)', () => {
  for (const kind of ['late_written', 'late_failed'] as const) {
    for (const readHangs of [false, true]) {
      it(`${readHangs ? 'its read runs out of time behind the slow write' : 'it comes while the slow write runs'} (${kind})`, async () => {
        const campaign = hangingStore(null);
        const controller = await controllerOn(campaign);
        await settle(controller.dispatch({ type: 'new_campaign', seed: 3 }));
        await settle(controller.flush());
        if (kind === 'late_written') campaign.lateBy = LIMIT * 3;
        else campaign.lateRejectedWrites = 1;
        await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
        const first = campaign.sent.at(-1);
        await vi.advanceTimersByTimeAsync(LIMIT * (readHangs ? 1.2 : 0.5));
        if (readHangs) campaign.hangLoads = 1;
        expect(await controller.dispatch({ type: 'set_design', section: 'hull', values: { hull_length: 300 } })).toEqual({ ok: true });
        // Just before the slow write answers: its run has ended on its timeout, and the newer moment waits.
        await vi.advanceTimersByTimeAsync(LIMIT * (readHangs ? 1.6 : 2.3));
        expect(controller.saving()).toBe('unavailable');
        await vi.advanceTimersByTimeAsync(LIMIT * 100);
        await settle(controller.flush());
        const newer = campaign.sent.at(-1);
        expect(newer).not.toBe(first);
        expect(campaign.text).toBe(newer);
        expect(controller.saving()).toBe('ok');
        expect(controller.notice()).toBeNull();
      });
    }
  }
});

describe('a late plan write never schedules over a delete asked for since (step 28b)', () => {
  for (const kind of ['late_written', 'late_failed'] as const) {
    it(`the delete stands: both records stay empty and the game is not written back (${kind})`, async () => {
      // Not one operation after the other, as IndexedDB runs them: the delete's campaign write is made at once and answers after
      // LIMIT * 0.8, and the plan write of set_rest answers in between, late.
      const campaign = memorySaveStore();
      const plan = memorySaveStore();
      const memory = memoryPair(campaign, plan);
      const slow = { plan: false, campaignAfter: 0 };
      const controller = await settle(
        createController({
          stores: {
            campaign: {
              ...campaign,
              replace: (expected: string | null, next: string | null): Promise<ReplaceResult> => {
                const made = campaign.replace(expected, next);
                if (slow.campaignAfter === 0) return made;
                const ms = slow.campaignAfter;
                slow.campaignAfter = 0;
                return new Promise((resolve) => setTimeout(() => resolve(made), ms));
              },
            },
            plan,
            replacePlan: (expected: string | null, next: string | null): Promise<ReplaceResult> => {
              if (!slow.plan) return memory.replacePlan(expected, next);
              slow.plan = false;
              if (kind === 'late_failed') return new Promise((_, reject) => setTimeout(() => reject(new Error('indexeddb_timeout')), LIMIT * 3));
              return new Promise((resolve) => setTimeout(() => resolve(memory.replacePlan(expected, next)), LIMIT * 3));
            },
          },
          storageTimeoutMs: LIMIT,
        }),
      );
      await settle(controller.dispatch({ type: 'new_campaign', seed: 3 }));
      await settle(controller.flush());
      slow.plan = true;
      await controller.dispatch({ type: 'set_rest', on: true });
      await vi.advanceTimersByTimeAsync(LIMIT * 2.4);
      expect(controller.saving()).toBe('unavailable');
      slow.campaignAfter = LIMIT * 0.8;
      const deleted = controller.dispatch({ type: 'delete_save', token: tokenOf(campaign.peek() ?? '') });
      await vi.advanceTimersByTimeAsync(LIMIT * 100);
      expect(await deleted).toEqual({ ok: true });
      await settle(controller.flush());
      expect([campaign.peek(), plan.peek()]).toEqual([null, null]);
      expect(controller.status()).toMatchObject({ kind: 'no_campaign' });
      expect(controller.saving()).toBe('ok');
    });
  }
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

  it('a commit that gets past the abort of a write the store rejected after the slot\'s limit: the retry reads it and knows it as its own (step 28b)', async () => {
    const fake = fakeIndexedDb();
    const controller = await settle(createController({ stores: indexedDbSaveStores(fake.factory, { timeoutMs: LIMIT * 2 }), storageTimeoutMs: LIMIT }));
    await settle(controller.dispatch({ type: 'new_campaign', seed: 5 }));
    await settle(controller.flush());
    fake.lateCommitMs = LIMIT * 3;
    fake.lateCommits = 1;
    // The slot's limit runs out at LIMIT; IndexedDB's own at LIMIT * 2 rejects the write (late, to the slot) and aborts it, and the
    // commit gets past the abort.
    await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
    await vi.advanceTimersByTimeAsync(LIMIT * 1.5);
    expect(controller.saving()).toBe('unavailable');
    await vi.advanceTimersByTimeAsync(LIMIT * 100);
    await settle(controller.flush());
    expect(fake.abortsIgnored).toBe(1);
    const stored = fake.data.get('campaign');
    const held = deserializeCampaign(typeof stored === 'string' ? stored : '');
    expect(held.ok && serializeCampaign(held.campaign)).toBe(stored);
    expect(held.ok && held.campaign.current.design.door_position).toBe('side');
    expect(controller.saving()).toBe('ok');
    expect(controller.notice()).toBeNull();
    expect(controller.stored()).toMatchObject({ kind: 'ours' });
  });
});
