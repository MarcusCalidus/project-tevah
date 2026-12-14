import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rt, rtSaves } from '../../../../src/sim/index.ts';
import { tokenOf } from '../../../../src/app/controller/slot.ts';
import type { ReplaceResult, SaveStores } from '../../../../src/app/controller/store.ts';
import { memoryPair, memorySaveStore } from '../../../../src/app/controller/store.ts';
import type { RtController } from '../../../../src/app/rt/index.ts';
import { harness, started, stepThrough } from './helpers.ts';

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

/*
 * Step 28b, round 2: a late answer of an older write never undoes what the player asked for after it. The store here does not run its
 * operations one after the other, as IndexedDB does: the write of the player's action is made at once and answers later (in flight), and
 * the older write answers in between, late, that it was written (it finds the action's text and so writes nothing: `changed`) or that it
 * failed. Until round 2 that answer scheduled the game held over the action's write, and marked the record unknown.
 */
describe('a late answer of an older write never schedules over what the player asked for since (step 28b)', () => {
  type Late = 'late_written' | 'late_failed';
  type Plan = { readonly kind: 'late_written' } | { readonly kind: 'late_failed' } | { readonly kind: 'answered_after'; readonly ms: number };

  /** A harness whose campaign record's next writes follow `plans`: late (answered at LIMIT * 3, written or failed), or made at once and answered after `ms`. */
  function inFlightHarness() {
    const campaign = memorySaveStore();
    const pair = memoryPair(campaign, memorySaveStore());
    const plans: Plan[] = [];
    const writes: (string | null)[] = [];
    const stores: SaveStores = {
      ...pair,
      campaign: {
        ...campaign,
        replace: (expected: string | null, next: string | null): Promise<ReplaceResult> => {
          writes.push(next);
          const plan = plans.shift();
          if (!plan) return campaign.replace(expected, next);
          if (plan.kind === 'late_failed') return new Promise((_, reject) => setTimeout(() => reject(new Error('indexeddb_timeout')), LIMIT * 3));
          if (plan.kind === 'late_written') return new Promise((resolve) => setTimeout(() => resolve(campaign.replace(expected, next)), LIMIT * 3));
          const made = campaign.replace(expected, next);
          return new Promise((resolve) => setTimeout(() => resolve(made), plan.ms));
        },
      },
    };
    return { h: harness({ stores, storageTimeoutMs: LIMIT }), campaign, plans, writes };
  }

  /**
   * The save of the page hidden answers late (`kind`) while the player's action is in flight: it runs out of time at LIMIT, the action is
   * asked at LIMIT * 2.4 and its write answers at LIMIT * 3.2, the older one at LIMIT * 3. Gives the action's result, the text stored
   * before, the writes the action made, and what is stored at the end.
   */
  async function lateDuring(kind: Late, prepare: (c: RtController) => Promise<void>, action: (c: RtController, stored: string) => Promise<unknown>) {
    const setup = inFlightHarness();
    const c = await started(setup.h);
    await prepare(c);
    await c.flush();
    const stored = setup.campaign.peek() ?? '';
    setup.plans.push(kind === 'late_written' ? { kind } : { kind });
    setup.h.visibility(true);
    setup.h.visibility(false);
    await vi.advanceTimersByTimeAsync(LIMIT * 2.4);
    await c.flush();
    expect(c.saving()).toBe('unavailable');
    setup.plans.push({ kind: 'answered_after', ms: LIMIT * 0.8 });
    const before = setup.writes.length;
    const result = action(c, stored);
    await vi.advanceTimersByTimeAsync(LIMIT * 100);
    await c.flush();
    return { c, result: await result, writes: setup.writes.slice(before), now: setup.campaign.peek() };
  }

  for (const kind of ['late_written', 'late_failed'] as const) {
    it(`a delete stands: the record stays empty and the game held is not written back (${kind})`, async () => {
      const run = await lateDuring(kind, async () => undefined, (c, stored) => c.dispatch({ type: 'delete_save', token: tokenOf(stored) }));
      expect(run.result).toEqual({ ok: true });
      expect(run.writes).toEqual([null]);
      expect(run.now).toBeNull();
      expect(run.c.view()).toBeNull();
      expect(run.c.saving()).toBe('ok');
    });

    it(`a return to an earlier year stands: its restore points are what is stored, none lost and none brought back (${kind})`, async () => {
      const S = rt.SEASON_TICKS;
      const run = await lateDuring(
        kind,
        async (c) => {
          await stepThrough(c, 4 * S + 2);
        },
        (c) => c.dispatch({ type: 'return_to', point: { kind: 'year', year: 1 } }),
      );
      expect(run.result).toEqual({ ok: true });
      expect(run.writes).toHaveLength(1);
      expect(run.now).toBe(run.writes[0]);
      const stored = rtSaves.loadRtCampaign(run.now ?? '');
      expect(stored.ok && stored.campaign.current.tick).toBe(run.c.view()?.tick);
      expect(stored.ok && stored.campaign.current.tick).toBe(0);
      expect(run.c.saving()).toBe('ok');
      expect(run.c.notice()).toBeNull();
    });

    it(`a new game stands: it is what is stored, and the old one is not in its way (${kind})`, async () => {
      const run = await lateDuring(kind, async () => undefined, (c, stored) => c.dispatch({ type: 'new_campaign', seed: 7, replace: true, token: tokenOf(stored) }));
      expect(run.result).toMatchObject({ ok: true });
      expect(run.writes).toHaveLength(1);
      expect(run.now).toBe(run.writes[0]);
      const stored = rtSaves.loadRtCampaign(run.now ?? '');
      expect(stored.ok && stored.campaign.current.seed).toBe(7);
      expect(run.c.saving()).toBe('ok');
      expect(run.c.notice()).toBeNull();
    });
  }
});

/*
 * Step 28b, round 3: a save moment that comes while a slow write runs waits for that run, which ends on the write's timeout; or its own
 * read runs out of time behind the slow write. The slow write's late answer then starts what waits. In round 2 it only told the page, and
 * the newer save waited for the next save moment.
 */
describe('a save moment during a slow write is sent when the slow write answers late (step 28b)', () => {
  /** The campaign record: the next write answers at LIMIT * 3 (written then, or failed), the next reads hang while `hangLoads`; the texts sent. */
  function slowHarness(kind: 'late_written' | 'late_failed') {
    const campaign = memorySaveStore();
    const pair = memoryPair(campaign, memorySaveStore());
    const slow = { writes: 0, hangLoads: 0 };
    const sent: (string | null)[] = [];
    const stores: SaveStores = {
      ...pair,
      campaign: {
        ...campaign,
        load: () => {
          if (slow.hangLoads > 0) {
            slow.hangLoads -= 1;
            return new Promise<string | null>(() => undefined);
          }
          return campaign.load();
        },
        replace: (expected: string | null, next: string | null): Promise<ReplaceResult> => {
          sent.push(next);
          if (slow.writes === 0) return campaign.replace(expected, next);
          slow.writes -= 1;
          if (kind === 'late_failed') return new Promise((_, reject) => setTimeout(() => reject(new Error('indexeddb_timeout')), LIMIT * 3));
          return new Promise((resolve) => setTimeout(() => resolve(campaign.replace(expected, next)), LIMIT * 3));
        },
      },
    };
    return { h: harness({ stores, storageTimeoutMs: LIMIT }), campaign, slow, sent };
  }

  for (const kind of ['late_written', 'late_failed'] as const) {
    for (const readHangs of [false, true]) {
      it(`${readHangs ? 'its read runs out of time behind the slow write' : 'it comes while the slow write runs'} (${kind})`, async () => {
        const { h, campaign, slow, sent } = slowHarness(kind);
        const c = await started(h);
        slow.writes = 1;
        // The first tick pauses (a design section must be set): a save moment, whose write is slow.
        await c.step(1);
        const first = sent.at(-1);
        if (readHangs) {
          await vi.advanceTimersByTimeAsync(LIMIT * 1.2);
          slow.hangLoads = 1;
        } else {
          await vi.advanceTimersByTimeAsync(LIMIT * 0.5);
        }
        // A design change is a save moment too.
        expect(await c.dispatch({ type: 'set_design', section: 'hull', values: { hull_length: 300 } })).toEqual({ ok: true });
        // Just before the slow write answers: its run has ended on its timeout, and the newer moment waits.
        await vi.advanceTimersByTimeAsync(LIMIT * (readHangs ? 1.6 : 2.3));
        expect(c.saving()).toBe('unavailable');
        await vi.advanceTimersByTimeAsync(LIMIT * 100);
        await c.flush();
        const newer = sent.at(-1);
        expect(newer).not.toBe(first);
        expect(campaign.peek()).toBe(newer);
        expect(c.saving()).toBe('ok');
        expect(c.notice()).toBeNull();
      });
    }
  }
});
