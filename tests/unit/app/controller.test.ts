import { describe, expect, it, vi } from 'vitest';
import { CONTROLLER_REFUSALS, memorySaveStore, memorySaveStores, randomSeed } from '../../../src/app/controller/index.ts';
import { RT_CONTROLLER_REFUSALS } from '../../../src/app/rt/index.ts';
import { DESIGN_REFUSALS, REFUSAL_REASONS, rtEngine, rtSaves } from '../../../src/sim/index.ts';
import { DESIGN_WRITE, brokenStore, newController, pair, rtController, rtText, switchableStore } from './helpers.ts';

/*
 * What is left of the turn-based controller's test, run through the controller of the game in real time (step 32d). Gone with the
 * turn-based controller: its plan, the report, the forecast, the restart and the return to a year of a season, the failures by id,
 * the plan record on a reload, and the whole campaign played through its actions. The real-time controller's own tests are in
 * tests/unit/app/rt/.
 */

describe('controller: starting', () => {
  it('without a save and without hooks there is no campaign; every query returns null', async () => {
    const controller = await rtController(memorySaveStores());
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: null });
    expect(controller.view()).toBeNull();
    expect(controller.checkOrder('noah', { task: 'stay' } as never)).toBeNull();
    expect(controller.returnYears()).toBeNull();
    expect(await controller.dispatch({ type: 'set_rest', on: true })).toEqual({ ok: false, reason: 'no_campaign' });
    expect(await controller.dispatch({ type: 'load_save' })).toEqual({ ok: false, reason: 'no_save' });
  });

  it('a new campaign from a seed is the simulation`s new campaign, saved at once', async () => {
    const stores = memorySaveStores();
    const controller = await rtController(stores);
    expect(await controller.dispatch({ type: 'new_campaign', seed: 42 })).toEqual({ ok: true });
    await controller.flush();
    expect(await stores.campaign.load()).toBe(rtText(42));
    expect(controller.status()).toEqual({ kind: 'playing' });
    expect(controller.view()?.tick).toBe(0);
  });

  it('?fixture= starts from a fixture on a slot of its own: the player`s save is neither read nor written', async () => {
    const saved = rtText(30);
    const campaign = switchableStore(() => false, saved);
    const plan = switchableStore(() => false, null);
    const controller = await rtController(pair(campaign, plan), { fixture: 'midgame' });
    expect(controller.view()).not.toBeNull();
    expect(controller.saving()).toBe('ok');
    await controller.dispatch(DESIGN_WRITE);
    await controller.dispatch({ type: 'new_campaign', seed: 3, replace: true });
    await controller.dispatch({ type: 'delete_save' });
    await controller.flush();
    expect(campaign.calls + plan.calls).toBe(0);
    expect(campaign.text).toBe(saved);
  });

  it('?seed= never replaces a stored campaign; it is the seed of the next new campaign, once', async () => {
    const saved = rtText(30);
    const stores = memorySaveStores(saved);
    const controller = await rtController(stores, { seed: 99 });
    expect(controller.status()).toEqual({ kind: 'playing' });
    expect(controller.view()).toEqual(rtEngine.view(rtEngine.newRtCampaign(30).current));
    await controller.flush();
    expect(await stores.campaign.load()).toBe(saved);

    const empty = memorySaveStores();
    const fresh = await rtController(empty, { seed: 99 });
    expect(fresh.status()).toEqual({ kind: 'no_campaign', notice: null });
    expect(await fresh.dispatch({ type: 'new_campaign' })).toEqual({ ok: true });
    await fresh.flush();
    expect(await empty.campaign.load()).toBe(rtText(99));
  });

  it('randomSeed draws whole numbers from the platform', () => {
    const seeds = Array.from({ length: 20 }, () => randomSeed());
    for (const seed of seeds) expect(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32).toBe(true);
    expect(new Set(seeds).size).toBeGreaterThan(1);
  });
});

describe('controller: saving', () => {
  it('storage that is not available does not stop play', async () => {
    const stores = pair(brokenStore(), brokenStore());
    const controller = await rtController(stores, { seed: 6 });
    expect(controller.saving()).toBe('unavailable');
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: null });
    // Nothing is written while the slot is unknown, so the new campaign needs no replace.
    expect(await controller.dispatch({ type: 'new_campaign' })).toEqual({ ok: true });
    expect(controller.status()).toEqual({ kind: 'playing' });
    expect(await controller.dispatch(DESIGN_WRITE)).toEqual({ ok: true });
    await controller.flush();
    expect(controller.saving()).toBe('unavailable');
    // Reading the slot again fails, and the campaign in memory stays.
    const view = controller.view();
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: false, reason: 'save_unreachable' });
    expect(controller.view()).toBe(view);
  });

  it('storage that comes back is used again, and listeners hear of the change', async () => {
    let failing = true;
    const inner = memorySaveStore();
    const flaky = {
      load: () => inner.load(),
      save: (text: string) => (failing ? Promise.reject(new Error('quota')) : inner.save(text)),
      clear: () => inner.clear(),
      replace: (expected: string | null, next: string | null) => (failing ? Promise.reject(new Error('quota')) : inner.replace(expected, next)),
    };
    const controller = await newController(pair(flaky, memorySaveStore()), 2);
    await controller.flush();
    expect(controller.saving()).toBe('unavailable');
    const listener = vi.fn();
    controller.subscribe(listener);
    failing = false;
    await controller.dispatch(DESIGN_WRITE);
    await controller.flush();
    expect(controller.saving()).toBe('ok');
    // Once for the design change; the change of the saving status is told with it or right after it.
    expect(listener.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(listener.mock.calls.length).toBeLessThanOrEqual(2);
    expect(await inner.load()).not.toBeNull();
  });

  it('the state the controller saves survives a JSON round trip', async () => {
    const stores = memorySaveStores();
    const controller = await newController(stores, 21);
    await controller.dispatch(DESIGN_WRITE);
    await controller.flush();
    const text = (await stores.campaign.load())!;
    expect(JSON.stringify(JSON.parse(text))).toBe(text);
    expect(rtSaves.loadRtCampaign(text).ok).toBe(true);
    expect(await stores.plan.load()).toBeNull();
  });
});

describe('controller: ids', () => {
  it('its refusal ids are new ids, lowercase words joined by _, and do not clash with the simulation`s', () => {
    const simulation = new Set<string>([...REFUSAL_REASONS, ...DESIGN_REFUSALS]);
    for (const id of CONTROLLER_REFUSALS) {
      expect(id).toMatch(/^[a-z]+(_[a-z]+)*$/);
      expect(simulation.has(id)).toBe(false);
    }
    expect(new Set(CONTROLLER_REFUSALS).size).toBe(CONTROLLER_REFUSALS.length);
    expect(new Set(RT_CONTROLLER_REFUSALS).size).toBe(RT_CONTROLLER_REFUSALS.length);
  });
});
