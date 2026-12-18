import { describe, expect, it } from 'vitest';
import { memorySaveStore, memorySaveStores, tokenOf } from '../../../src/app/controller/index.ts';
import type { SaveStore } from '../../../src/app/controller/index.ts';
import { rtEngine, rtSaves } from '../../../src/sim/index.ts';
import { DESIGN_WRITE, DESIGN_WRITE_2, newController, pair, rtController, rtText, switchableStore } from './helpers.ts';

/*
 * The save slot's behaviour, through the controller of the game in real time (step 32d: these tests were written for the
 * turn-based controller, which is gone; the slot they test, src/app/controller/slot.ts, is the one the real-time controller uses).
 * Left with the turn-based controller: the stored plan record (plan.ts), "lastPlan", the saves of formats 1 and 2 played on by it
 * (the loaders are held by tests/unit/sim/campaign.test.ts, format4.test.ts and format5.test.ts, the carry-over by
 * tests/unit/app/rt/controller-saves.test.ts).
 */

const SAVED = rtText(30);
const viewOf = (seed: number) => rtEngine.view(rtEngine.newRtCampaign(seed).current);

/** A store that fails on its first `n` calls, then keeps its text in memory. */
function failingFirst(n: number, initial: string | null): SaveStore & { text: string | null; calls: number } {
  let left = n;
  return switchableStore(() => left-- > 0, initial);
}

describe('a read of the slot that fails is "unknown", never "empty"', () => {
  it('throws once, then recovers: a new campaign finds the stored one and leaves it; its token is then consent', async () => {
    const campaign = failingFirst(1, SAVED);
    const controller = await rtController(pair(campaign, memorySaveStore()));
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: null });
    expect(controller.stored()).toEqual({ state: 'unknown' });
    expect(controller.saving()).toBe('unavailable');
    expect(await controller.dispatch({ type: 'new_campaign', seed: 9 })).toEqual({ ok: true, notice: 'save_conflict' });
    expect(controller.view()).toEqual(viewOf(9));
    expect(controller.stored()).toMatchObject({ state: 'present', token: tokenOf(SAVED), tick: 0, year: 1 });
    await controller.flush();
    expect(campaign.text).toBe(SAVED);
    expect(controller.saving()).toBe('conflict');
    expect(await controller.dispatch({ type: 'keep_this_game', token: tokenOf(SAVED) })).toEqual({ ok: true });
    expect(campaign.text).toBe(rtText(9));
    expect(controller.saving()).toBe('ok');
  });

  it('throws once with ?seed=: no campaign starts and nothing is written', async () => {
    const campaign = failingFirst(1, SAVED);
    const controller = await rtController(pair(campaign, memorySaveStore()), { seed: 5 });
    await controller.flush();
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: null });
    expect(campaign.text).toBe(SAVED);
  });

  it('while unknown, play goes on in memory; when storage comes back, a save found is kept, not written over', async () => {
    let failing = true;
    const campaign = switchableStore(() => failing, SAVED);
    const controller = await rtController(pair(campaign, memorySaveStore()));
    // No read has succeeded: nothing would be written, so no replace is needed.
    expect(await controller.dispatch({ type: 'new_campaign', seed: 9 })).toEqual({ ok: true });
    await controller.dispatch(DESIGN_WRITE);
    await controller.flush();
    expect(controller.saving()).toBe('unavailable');
    failing = false;
    await controller.dispatch(DESIGN_WRITE_2);
    await controller.flush();
    expect(campaign.text).toBe(SAVED);
    // Storage works again, but holds another game: a conflict, told once.
    expect(controller.saving()).toBe('conflict');
    expect(controller.notice()).toEqual({ id: 'save_conflict', token: tokenOf(SAVED), serial: 1 });
    expect(controller.status()).toEqual({ kind: 'playing' });
    // The player may replace it explicitly, with its token.
    expect(await controller.dispatch({ type: 'new_campaign', seed: 9 })).toEqual({ ok: false, reason: 'replace_needed' });
    expect(await controller.dispatch({ type: 'new_campaign', seed: 9, replace: true, token: controller.notice()!.token })).toEqual({ ok: true });
    await controller.flush();
    expect(campaign.text).toBe(rtText(9));
    expect(controller.saving()).toBe('ok');
  });

  it('while unknown with an empty slot, the first write reads it first and then saves', async () => {
    let failing = true;
    const campaign = switchableStore(() => failing, null);
    const controller = await rtController(pair(campaign, memorySaveStore()));
    await controller.dispatch({ type: 'new_campaign', seed: 9 });
    failing = false;
    await controller.dispatch(DESIGN_WRITE);
    await controller.flush();
    const written = rtSaves.loadRtCampaign(campaign.text ?? '');
    expect(written.ok && written.campaign.current.design.hull_length).toBe(300);
    expect(controller.saving()).toBe('ok');
  });

  it('a failed read of the plan record alone does not block the campaign, and never leads to a write over it', async () => {
    const campaign = memorySaveStore(SAVED);
    const planStore = switchableStore(() => true, null);
    const controller = await rtController(pair(campaign, planStore));
    expect(controller.status()).toEqual({ kind: 'playing' });
    expect(await controller.dispatch({ type: 'new_campaign', seed: 9 })).toEqual({ ok: false, reason: 'replace_needed' });
    await controller.dispatch(DESIGN_WRITE);
    await controller.flush();
    // The game in real time keeps no plan record: the campaign is saved, and the plan record is never touched.
    const written = rtSaves.loadRtCampaign((await campaign.load()) ?? '');
    expect(written.ok && written.campaign.current.design.hull_length).toBe(300);
    expect(planStore.text).toBeNull();
    expect(controller.saving()).toBe('ok');
  });

  it('deleting needs a slot that answers', async () => {
    const controller = await rtController(pair(switchableStore(() => true, SAVED), memorySaveStore()));
    expect(await controller.dispatch({ type: 'delete_save' })).toEqual({ ok: false, reason: 'save_unreachable' });
  });
});

describe('a listener that throws affects nothing else', () => {
  it('other listeners are called, the result stands, writes land and saving() is ok', async () => {
    let failing = false;
    const campaign = switchableStore(() => failing, null);
    const plan = memorySaveStore();
    const errors: unknown[] = [];
    const controller = await rtController(pair(campaign, plan), { onListenerError: (e) => errors.push(e) });
    let calls = 0;
    controller.subscribe(() => {
      throw new Error('listener');
    });
    controller.subscribe(() => {
      calls += 1;
    });
    expect(await controller.dispatch({ type: 'new_campaign', seed: 4 })).toEqual({ ok: true });
    expect(errors).toHaveLength(1);
    expect(calls).toBe(1);
    // A change of the saving status, told while the listener throws.
    failing = true;
    await controller.dispatch(DESIGN_WRITE);
    await controller.flush();
    expect(controller.saving()).toBe('unavailable');
    failing = false;
    expect(await controller.dispatch(DESIGN_WRITE_2)).toEqual({ ok: true });
    await controller.flush();
    expect(controller.saving()).toBe('ok');
    const written = rtSaves.loadRtCampaign(campaign.text ?? '');
    expect(written.ok && written.campaign.current.design.hull_length).toBe(250);
    expect(errors.length).toBe(calls);
  });
});

describe('load_save while a campaign is held', () => {
  it('needs replace; an unreadable or newer stored text never replaces the held campaign', async () => {
    const stores = memorySaveStores();
    const controller = await newController(stores, 3);
    const view = controller.view();
    expect(await controller.dispatch({ type: 'load_save' })).toEqual({ ok: false, reason: 'replace_needed' });
    await stores.campaign.save('{"broken');
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: false, reason: 'save_unreadable' });
    expect(controller.view()).toBe(view);
    // The text found is not written over without the player's word.
    await controller.dispatch(DESIGN_WRITE);
    await controller.flush();
    expect(await stores.campaign.load()).toBe('{"broken');
    const newer = JSON.stringify({ ...JSON.parse(SAVED), formatVersion: (JSON.parse(SAVED) as { formatVersion: number }).formatVersion + 1 });
    await stores.campaign.save(newer);
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: false, reason: 'save_newer' });
    expect(controller.status()).toEqual({ kind: 'playing' });
    expect(await stores.campaign.load()).toBe(newer);
  });

  it('with replace, a readable stored campaign is loaded', async () => {
    const stores = memorySaveStores();
    const controller = await newController(stores, 3);
    await stores.campaign.save(SAVED);
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: true });
    expect(controller.view()).toEqual(viewOf(30));
  });

  it('a campaign write that failed is retried with the next write of any kind', async () => {
    let failing = false;
    const campaign = switchableStore(() => failing, null);
    const controller = await newController(pair(campaign, memorySaveStore()), 5);
    await controller.flush();
    failing = true;
    await controller.dispatch(DESIGN_WRITE);
    await controller.flush();
    expect(campaign.text).toBe(rtText(5));
    failing = false;
    await controller.dispatch(DESIGN_WRITE_2);
    await controller.flush();
    const written = rtSaves.loadRtCampaign(campaign.text ?? '');
    expect(written.ok && written.campaign.current.design.hull_length).toBe(250);
  });
});
