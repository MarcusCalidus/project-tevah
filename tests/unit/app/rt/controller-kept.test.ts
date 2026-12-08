import { describe, expect, it } from 'vitest';
import { rt } from '../../../../src/sim/index.ts';
import { tokenOf } from '../../../../src/app/controller/slot.ts';
import type { ReplaceResult, SaveStores } from '../../../../src/app/controller/store.ts';
import { createRtController, memoryKeptStore } from '../../../../src/app/rt/index.ts';
import type { KeptStore, RtControllerDeps } from '../../../../src/app/rt/index.ts';
import { SAVE_3, harness } from './helpers.ts';

const S = rt.SEASON_TICKS;

/** Another game of the turn-based version: the same text with another seed (each its own token). */
const otherGame = (seed: number): string => SAVE_3.replace('"seed":5', `"seed":${seed}`);

/** The harness's stores with campaign writes that fail while `fails()` holds. */
function failingWrites(stores: SaveStores, fails: () => boolean): SaveStores {
  return {
    ...stores,
    campaign: {
      ...stores.campaign,
      replace: (expected: string | null, next: string | null): Promise<ReplaceResult> =>
        fails() ? Promise.reject(new Error('storage')) : stores.campaign.replace(expected, next),
    },
  };
}

describe('the kept texts of the turn-based version', () => {
  it('kept() names each kept game as stored() names one, and reads each text once', async () => {
    const real = memoryKeptStore([otherGame(6), 'not a campaign']);
    let reads = 0;
    const kept: KeptStore = {
      list: () => {
        reads += 1;
        return real.list();
      },
      keep: (text) => real.keep(text),
      remove: (text) => real.remove(text),
    };
    const h = harness({ campaignText: SAVE_3, kept });
    const c = await createRtController(h.deps);
    const first = c.kept();
    expect(first).toEqual([
      { token: tokenOf(otherGame(6)), kind: 'readable', tick: 22 * S, year: rt.yearOfTick(22 * S), season: rt.seasonOfTick(22 * S) },
      { token: tokenOf('not a campaign'), kind: 'unreadable' },
    ]);
    // Asked again, the same answers, not read again.
    expect(c.kept()?.[0]).toBe(first?.[0]);
    expect(reads).toBe(1);
  });

  it('with all four records taken, a write over a fifth old game fails as keep_failed and leaves it; delete_kept alone gets the player out', async () => {
    const four = [6, 7, 8, 9].map(otherGame);
    const h = harness({ campaignText: SAVE_3 });
    for (const [i, text] of four.entries()) h.kept.texts[i] = text;
    const c = await createRtController(h.deps);
    await c.step(1);
    h.visibility(true);
    await c.flush();
    // The copy found no free record: nothing was written, the fifth game stands as it was, and the reason is named.
    expect(c.saving()).toBe('keep_failed');
    expect(h.campaign.peek()).toBe(SAVE_3);
    expect(h.writes).toEqual([]);
    expect(h.kept.texts).toEqual(four);
    // Deleting one kept game frees a record, and the save is tried again at once: no other save moment is needed.
    expect(await c.dispatch({ type: 'delete_kept', token: tokenOf(four[0]!) })).toEqual({ ok: true });
    await c.flush();
    expect(c.saving()).toBe('ok');
    expect(h.kept.texts).toEqual([SAVE_3, four[1], four[2], four[3]]);
    expect(h.campaign.peek()?.startsWith('{"formatVersion":6,')).toBe(true);
    expect(c.kept()?.map((k) => k.token)).toEqual([SAVE_3, four[1]!, four[2]!, four[3]!].map(tokenOf));
  });

  it('keep_failed is said only while the last failure was the copy; a later failure of another write is `unavailable`', async () => {
    let copyFails = true;
    let writesFail = false;
    const real = memoryKeptStore();
    const kept: KeptStore = { list: () => real.list(), keep: (t) => (copyFails ? Promise.reject(new Error('quota')) : real.keep(t)), remove: (t) => real.remove(t) };
    const h = harness({ campaignText: SAVE_3, kept });
    const deps: RtControllerDeps = { ...h.deps, stores: failingWrites(h.deps.stores, () => writesFail) };
    const c = await createRtController(deps);
    await c.step(1);
    h.visibility(true);
    await c.flush();
    expect(c.saving()).toBe('keep_failed');
    // The player deletes the old save with its token: no copy is needed for a delete, and the write succeeds.
    expect(await c.dispatch({ type: 'delete_save', token: tokenOf(SAVE_3) })).toEqual({ ok: true });
    await c.flush();
    expect(h.campaign.peek()).toBeNull();
    // Now storage fails a write that needs no copy: that is storage's failure, not the copy's.
    copyFails = false;
    writesFail = true;
    expect(await c.dispatch({ type: 'new_campaign', seed: 3, replace: true })).toEqual({ ok: true });
    await c.flush();
    expect(c.saving()).toBe('unavailable');
  });

  it('a copy that succeeds before a write that fails is `unavailable`, not keep_failed', async () => {
    let writesFail = true;
    const h = harness({ campaignText: SAVE_3 });
    const c = await createRtController({ ...h.deps, stores: failingWrites(h.deps.stores, () => writesFail) });
    await c.step(1);
    h.visibility(true);
    await c.flush();
    expect(h.kept.texts[0]).toBe(SAVE_3);
    expect(c.saving()).toBe('unavailable');
    writesFail = false;
    h.visibility(false);
    h.visibility(true);
    await c.flush();
    expect(c.saving()).toBe('ok');
  });

  it('kept records that never answer cost one time limit: the game starts, kept() is null, and delete_kept is refused, not blocked', async () => {
    const never = <T,>(): Promise<T> => new Promise<T>(() => undefined);
    const kept: KeptStore = { list: never, keep: never, remove: never };
    const h = harness({ campaignText: SAVE_3, kept, storageTimeoutMs: 20 });
    const c = await createRtController(h.deps);
    expect(c.view()?.tick).toBe(22 * S);
    expect(c.kept()).toBeNull();
    expect(await c.dispatch({ type: 'delete_kept', token: tokenOf(SAVE_3) })).toEqual({ ok: false, reason: 'no_kept' });
  });
});
