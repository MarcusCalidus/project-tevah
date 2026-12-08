import { describe, expect, it } from 'vitest';
import { SAVE_DATABASE, SAVE_DATABASE_VERSION, SAVE_KEYS, indexedDbSaveStores } from '../../../../src/app/controller/idb.ts';
import { HOOK_CAMPAIGN_KEY, KEPT_KEYS, createRtController, formatOf, indexedDbHookStores, memoryKeptStore } from '../../../../src/app/rt/index.ts';
import { fakeIndexedDb } from '../fake-idb.ts';
import { SAVE_3, causes, harness, started } from './helpers.ts';

/*
 * The record of `?rt=1` (review of step 28, S4): the page keeps its game under a key of its own in the save
 * slot's database, and never reads or writes the turn-based game's `campaign` and `plan` records.
 */
describe('the hook’s own record', () => {
  it('is a key of its own in the slot’s database and object store, at the slot’s version', async () => {
    expect(Object.values(SAVE_KEYS)).not.toContain(HOOK_CAMPAIGN_KEY);
    expect(KEPT_KEYS as readonly string[]).not.toContain(HOOK_CAMPAIGN_KEY);
    const fake = fakeIndexedDb();
    const stores = indexedDbHookStores(fake.factory);
    expect(await stores.campaign.load()).toBeNull();
    expect(fake.opens).toEqual([{ name: SAVE_DATABASE, version: SAVE_DATABASE_VERSION }]);
  });

  it('writes only by compare and swap: over what it expects, or where the same text stands', async () => {
    const fake = fakeIndexedDb();
    const stores = indexedDbHookStores(fake.factory);
    expect(await stores.campaign.replace(null, 'A')).toEqual({ outcome: 'written' });
    expect(fake.data.get(HOOK_CAMPAIGN_KEY)).toBe('A');
    expect(await stores.campaign.replace(null, 'B')).toEqual({ outcome: 'changed', current: 'A' });
    expect(await stores.campaign.replace('X', 'A')).toEqual({ outcome: 'written' });
    expect(await stores.campaign.replace('A', 'B')).toEqual({ outcome: 'written' });
    expect(await stores.campaign.load()).toBe('B');
    expect(await stores.campaign.replace('B', null)).toEqual({ outcome: 'written' });
    expect(fake.data.has(HOOK_CAMPAIGN_KEY)).toBe(false);
    await expect(stores.campaign.save('C')).rejects.toThrow();
    await expect(stores.campaign.clear()).rejects.toThrow();
    await expect(stores.replacePlan(null, 'plan')).rejects.toThrow();
    expect(await stores.plan.load()).toBeNull();
    fake.failPut = 1;
    await expect(stores.campaign.replace(null, 'D')).rejects.toThrow();
    expect(fake.data.has(HOOK_CAMPAIGN_KEY)).toBe(false);
    await expect(indexedDbHookStores(undefined).campaign.load()).rejects.toThrow('indexeddb_missing');
  });

  it('beside a stored turn-based game: the controller on it neither reads nor writes the slot’s records, and loads its own game again', async () => {
    const fake = fakeIndexedDb();
    const slot = indexedDbSaveStores(fake.factory);
    await slot.campaign.save(SAVE_3);
    await slot.plan.save('a plan of the turn-based game');
    const h = harness({ stores: indexedDbHookStores(fake.factory), kept: memoryKeptStore() });
    // Nothing in the hook's record: the turn-based game is not seen, and a new game starts there.
    const c = await started(h, 3);
    expect(c.view()?.tick).toBe(0);
    expect(c.rtNotice()).toBeNull();
    await c.step(1);
    h.visibility(true);
    h.visibility(false);
    await c.flush();
    expect(formatOf(String(fake.data.get(HOOK_CAMPAIGN_KEY)))).toBe(6);
    // The slot's records are as the turn-based game left them, and nothing else was added.
    expect(fake.data.get(SAVE_KEYS.campaign)).toBe(SAVE_3);
    expect(fake.data.get(SAVE_KEYS.plan)).toBe('a plan of the turn-based game');
    expect([...fake.data.keys()].sort()).toEqual([HOOK_CAMPAIGN_KEY, SAVE_KEYS.campaign, SAVE_KEYS.plan].sort());
    c.dispose();
    // A reload loads the hook's own game.
    const again = await createRtController({ ...h.deps, stores: indexedDbHookStores(fake.factory) });
    // Saved at the first tick's pause (a design section to set), it stands there again (controller-load-pauses.test.ts).
    expect(causes(again.clock().pausedBy)).toEqual(['event:design_needed', 'loaded']);
    expect(again.view()?.tick).toBe(1);
    expect(again.stored()).toMatchObject({ state: 'present', kind: 'ours', turnBased: false });
    // And the turn-based game reads its own records as before.
    expect(await slot.campaign.load()).toBe(SAVE_3);
  });
});
