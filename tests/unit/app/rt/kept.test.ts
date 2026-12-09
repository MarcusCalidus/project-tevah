import { describe, expect, it } from 'vitest';
import { indexedDbSaveStores } from '../../../../src/app/controller/idb.ts';
import { SAVE_KEYS } from '../../../../src/app/controller/idb.ts';
import { KEPT_KEYS, createRtController, formatOf, indexedDbKeptStore, isKeptBeforeWrite } from '../../../../src/app/rt/index.ts';
import { fakeIndexedDb } from '../fake-idb.ts';
import { SAVE_3, causes, harness } from './helpers.ts';

describe('the kept texts of the turn-based version in IndexedDB', () => {
  it('keeps a text in the first free record of its own, beside the slot, and never changes a record that holds one', async () => {
    const fake = fakeIndexedDb();
    const kept = indexedDbKeptStore(fake.factory);
    expect(await kept.list()).toEqual([]);
    await kept.keep('A');
    await kept.keep('A');
    expect([...fake.data.entries()]).toEqual([[KEPT_KEYS[0], 'A']]);
    await kept.keep('B');
    expect(await kept.list()).toEqual(['A', 'B']);
    expect(fake.data.get(KEPT_KEYS[1])).toBe('B');
    // The keys are not the slot's.
    for (const key of KEPT_KEYS) expect(Object.values(SAVE_KEYS)).not.toContain(key);
    await kept.keep('C');
    await kept.keep('D');
    await expect(kept.keep('E')).rejects.toThrow('kept_full');
    expect(await kept.list()).toEqual(['A', 'B', 'C', 'D']);
    expect(await kept.remove('B')).toBe('removed');
    expect(await kept.remove('B')).toBe('absent');
    expect(fake.data.has(KEPT_KEYS[1])).toBe(false);
    await kept.keep('E');
    expect(fake.data.get(KEPT_KEYS[1])).toBe('E');
  });

  it('rejects when IndexedDB refuses, and stores nothing', async () => {
    const fake = fakeIndexedDb();
    fake.failPut = 1;
    const kept = indexedDbKeptStore(fake.factory);
    await expect(kept.keep('A')).rejects.toThrow();
    expect(fake.data.size).toBe(0);
    await expect(indexedDbKeptStore(undefined).list()).rejects.toThrow('indexeddb_missing');
  });

  it('with the slot in the same database: a game of format 3 is kept before its first write in format 6, and is there after a reload', async () => {
    const fake = fakeIndexedDb();
    // The turn-based game's database is opened first, as a player's browser holds it.
    const stores = indexedDbSaveStores(fake.factory);
    await stores.campaign.save(SAVE_3);
    const h = harness({ stores, kept: indexedDbKeptStore(fake.factory) });
    const c = await createRtController(h.deps);
    expect(causes(c.clock().pausedBy)).toEqual(['carried_over']);
    // The page hidden is a save moment.
    h.visibility(true);
    await c.flush();
    expect(fake.data.get(KEPT_KEYS[0])).toBe(SAVE_3);
    expect(formatOf(String(fake.data.get(SAVE_KEYS.campaign)))).toBe(6);
    c.dispose();
    const again = await createRtController({ ...h.deps, stores: indexedDbSaveStores(fake.factory), kept: indexedDbKeptStore(fake.factory) });
    // Loaded in format 6, not carried over again. Saved before any tick of this engine, its state still holds the events the season
    // engine told at its start (a disagreement beginning, which always pauses): a load stands at the pauses they call for
    // (controller-load-pauses.test.ts), the game carried over itself never did.
    expect(causes(again.clock().pausedBy)).toEqual(['event:disagreement', 'loaded']);
    expect(again.kept()?.length).toBe(1);
    expect(fake.data.get(KEPT_KEYS[0])).toBe(SAVE_3);
  });

  it('knows which texts are kept before a write: every format before 6, and a text that cannot be read', () => {
    expect(formatOf(SAVE_3)).toBe(3);
    expect(formatOf('{ "formatVersion" : 6 , "current": {}}')).toBe(6);
    expect(formatOf('{"current":{},"formatVersion":5}')).toBe(5);
    expect(formatOf('nonsense')).toBeNull();
    expect(isKeptBeforeWrite(SAVE_3, 6)).toBe(true);
    expect(isKeptBeforeWrite('{"formatVersion":6,"current":{}}', 6)).toBe(false);
    expect(isKeptBeforeWrite('{"formatVersion":7}', 6)).toBe(false);
    expect(isKeptBeforeWrite('nonsense', 6)).toBe(true);
  });
});
