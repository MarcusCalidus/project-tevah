import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rtSaves } from '../../../../src/sim/index.ts';
import type { ReplaceResult, SaveStores } from '../../../../src/app/controller/store.ts';
import { memoryPair, memorySaveStore } from '../../../../src/app/controller/store.ts';
import type { RtController } from '../../../../src/app/rt/index.ts';
import { harness, started } from './helpers.ts';

/*
 * Step 28b: a write of the game in real time that runs out of time (`storageTimeoutMs`) and then fails after all, as IndexedDB's own
 * limit fails it. Until step 28b nothing tried again until the next save moment, and the page said that saving was unavailable meanwhile
 * (the browser test `rt-controller.spec.ts`, a reload at a season's start, once found it so on CI). Fake timers: nothing really waits.
 */

const LIMIT = 50;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** A harness whose campaign record can be made to fail its next writes after their limit, or to answer them late; counts what is tried. */
function lateHarness() {
  const campaign = memorySaveStore();
  const pair = memoryPair(campaign, memorySaveStore());
  const late = { rejected: 0, resolved: 0, replaces: 0, loads: 0 };
  const stores: SaveStores = {
    ...pair,
    campaign: {
      ...campaign,
      load: () => {
        late.loads += 1;
        return campaign.load();
      },
      replace: (expected: string | null, next: string | null): Promise<ReplaceResult> => {
        late.replaces += 1;
        if (late.rejected > 0) {
          late.rejected -= 1;
          return new Promise((_, reject) => setTimeout(() => reject(new Error('indexeddb_timeout')), LIMIT * 3));
        }
        if (late.resolved > 0) {
          late.resolved -= 1;
          return new Promise((resolve) => setTimeout(() => resolve(campaign.replace(expected, next)), LIMIT * 3));
        }
        return campaign.replace(expected, next);
      },
    },
  };
  const h = harness({ stores, storageTimeoutMs: LIMIT });
  return { h, campaign, late };
}

/** The status as the page writes it onto its root: read at every call of the controller's listeners. */
function shownSaving(c: RtController): string[] {
  const shown: string[] = [];
  c.subscribe(() => shown.push(c.saving()));
  return shown;
}

describe('a write of the game in real time that fails after its time limit (step 28b)', () => {
  it('the game is saved again, reading first, and saving() says ok again, as the page shows it', async () => {
    const { h, campaign, late } = lateHarness();
    const c = await started(h);
    const shown = shownSaving(c);
    late.rejected = 1;
    // The first tick pauses (a design section must be set): a save moment.
    await c.step(1);
    await vi.advanceTimersByTimeAsync(LIMIT);
    await c.flush();
    expect(c.saving()).toBe('unavailable');
    expect(shown.at(-1)).toBe('unavailable');
    const loads = late.loads;
    await vi.advanceTimersByTimeAsync(LIMIT * 3);
    await c.flush();
    expect(late.loads).toBeGreaterThan(loads);
    expect(c.saving()).toBe('ok');
    expect(shown.at(-1)).toBe('ok');
    const stored = rtSaves.loadRtCampaign(campaign.peek() ?? '');
    expect(stored.ok && stored.campaign.current.tick).toBe(c.view()?.tick);
  });

  it('it ends: where every write fails late, two writes for one save moment, and saving() stays unavailable until the next', async () => {
    const { h, late } = lateHarness();
    const c = await started(h);
    late.rejected = Number.POSITIVE_INFINITY;
    late.replaces = 0;
    await c.step(1);
    await vi.advanceTimersByTimeAsync(LIMIT * 100);
    await c.flush();
    expect(late.replaces).toBe(2);
    expect(c.saving()).toBe('unavailable');
    // The player's pause is the next save moment.
    late.rejected = 0;
    await c.dispatch({ type: 'resume' });
    await c.dispatch({ type: 'pause' });
    await c.flush();
    expect(c.saving()).toBe('ok');
  });

  it('after dispose, a write that fails late, or answers late, starts nothing more', async () => {
    for (const kind of ['rejected', 'resolved'] as const) {
      const { h, late } = lateHarness();
      const c = await started(h);
      late[kind] = 1;
      await c.step(1);
      await vi.advanceTimersByTimeAsync(LIMIT);
      await c.flush();
      expect(c.saving(), kind).toBe('unavailable');
      const tried = [late.replaces, late.loads];
      c.dispose();
      await vi.advanceTimersByTimeAsync(LIMIT * 100);
      await c.flush();
      expect([late.replaces, late.loads], kind).toEqual(tried);
    }
  });
});
