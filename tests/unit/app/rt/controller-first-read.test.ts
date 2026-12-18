import { describe, expect, it, vi } from 'vitest';
import type { SaveStores } from '../../../../src/app/controller/store.ts';
import { createRtController, memoryKeptStore } from '../../../../src/app/rt/index.ts';
import type { KeptStore, RtControllerDeps } from '../../../../src/app/rt/index.ts';
import { titleModel } from '../../../../src/ui/title/flow.ts';
import { titleSaving, titleStored } from '../../../../src/ui/rt/shell-logic.ts';
import { SAVE_3, harness } from './helpers.ts';
import type { Harness } from './helpers.ts';

/*
 * Step 32c: the page reads the player's real save slot, and on a slow device its first read can run out of its time limit (the main thread
 * busy for seconds while the map is built). Then the stored game is not known: the title says it cannot be reached and offers Continue,
 * which reads again; nothing is written over the stored text, by a new game or at a save moment, until a read has found it and, for a
 * text that is not this game's, the player has consented with its token, and an old text is kept before the first text of format 6.
 */

const LIMIT = 20;

/** The four kept records, all free. */
const NONE_KEPT = [null, null, null, null];

/** A harness on a stored game of format 3 whose first `reads` reads of the campaign record never answer. */
function slowStart(reads: number): Harness {
  const h = harness({ campaignText: SAVE_3, storageTimeoutMs: LIMIT });
  const base = h.deps.stores;
  let left = reads;
  const stores: SaveStores = {
    ...base,
    campaign: {
      ...base.campaign,
      load: () => {
        if (left > 0) {
          left -= 1;
          return new Promise<string | null>(() => undefined);
        }
        return base.campaign.load();
      },
    },
  };
  (h.deps as { stores: RtControllerDeps['stores'] }).stores = stores;
  return h;
}

describe('the first read of the real save slot runs out of time (step 32c)', () => {
  it('the game starts with nothing known and nothing written; the title says the save cannot be reached and offers Continue', async () => {
    const h = slowStart(1);
    const c = await createRtController(h.deps);
    expect(c.view()).toBeNull();
    expect(c.status().kind).toBe('no_campaign');
    expect(c.stored()).toEqual({ state: 'unknown' });
    const model = titleModel({ current: null, stored: titleStored(c.stored()), notice: c.notice(), saving: titleSaving(c.saving()) });
    expect(model.stored).toEqual({ kind: 'unreachable' });
    expect(model.canContinue).toBe(true);
    expect(h.campaign.peek()).toBe(SAVE_3);
    expect(h.writes).toEqual([]);
    expect(h.kept.texts).toEqual(NONE_KEPT);
  });

  it('a new game then is played in memory: the stored game, found by the next read, is neither written over nor kept, at a save moment either', async () => {
    const h = slowStart(1);
    const c = await createRtController(h.deps);
    expect((await c.dispatch({ type: 'new_campaign', seed: 3 })).ok).toBe(true);
    expect(c.view()?.tick).toBe(0);
    expect(c.stored()).toMatchObject({ state: 'present', kind: 'readable' });
    // A save moment: the page hidden.
    h.visibility(true);
    await c.flush();
    expect(c.saving()).toBe('conflict');
    expect(h.campaign.peek()).toBe(SAVE_3);
    expect(h.plan.peek()).toBeNull();
    expect(h.writes).toEqual([]);
    expect(h.kept.texts).toEqual(NONE_KEPT);
  });

  it('a new game while every read runs out is played in memory and writes nothing, also at a save moment', async () => {
    const h = slowStart(1000);
    const c = await createRtController(h.deps);
    expect((await c.dispatch({ type: 'new_campaign', seed: 3 })).ok).toBe(true);
    expect(c.view()?.tick).toBe(0);
    h.visibility(true);
    await c.flush();
    expect(c.saving()).toBe('unavailable');
    expect(h.campaign.peek()).toBe(SAVE_3);
    expect(h.writes).toEqual([]);
    expect(h.kept.texts).toEqual(NONE_KEPT);
  });

  it('Continue reads again and carries the stored game over; its first write in format 6 comes after the old text is kept', async () => {
    const h = slowStart(1);
    // What stood in the slot, and how many writes had been made, at the moment each copy was made: the order, not only the outcome.
    const atCopy: { stored: string | null; writes: number }[] = [];
    const keep = h.kept.keep.bind(h.kept);
    h.kept.keep = (text: string) => {
      atCopy.push({ stored: h.campaign.peek(), writes: h.writes.length });
      return keep(text);
    };
    const c = await createRtController(h.deps);
    expect(await c.dispatch({ type: 'load_save' })).toEqual({ ok: true });
    expect(c.rtNotice()).toBe('carried_over');
    expect(h.writes).toEqual([]);
    h.visibility(true);
    await c.flush();
    expect(c.saving()).toBe('ok');
    expect(atCopy).toEqual([{ stored: SAVE_3, writes: 0 }]);
    expect(h.kept.texts[0]).toBe(SAVE_3);
    expect(h.writes).toHaveLength(1);
    expect(h.campaign.peek()).not.toBe(SAVE_3);
  });
});

describe('a read of the kept records that runs out of time (step 32c)', () => {
  it('after the copy, a list that does not answer is read again at the next save moment, so that the menu lists the kept game', async () => {
    const real = memoryKeptStore();
    let lists = 0;
    // The second list (the one after the copy) never answers, as IndexedDB under a busy main thread; the others do.
    const kept: KeptStore = {
      list: () => {
        lists += 1;
        return lists === 2 ? new Promise(() => undefined) : real.list();
      },
      keep: (text) => real.keep(text),
      remove: (text) => real.remove(text),
    };
    const h = harness({ campaignText: SAVE_3, kept, storageTimeoutMs: LIMIT });
    const c = await createRtController(h.deps);
    expect(c.kept()).toEqual([]);
    h.visibility(true);
    await c.flush();
    expect(h.campaign.peek()).not.toBe(SAVE_3);
    await vi.waitFor(() => expect(lists).toBe(2));
    await new Promise((resolve) => setTimeout(resolve, LIMIT * 3));
    expect(c.kept()).toBeNull();
    // The next save moment reads the kept records again.
    h.visibility(false);
    h.visibility(true);
    await c.flush();
    await vi.waitFor(() => expect(c.kept()?.map((game) => game.kind)).toEqual(['readable']));
  });
});
