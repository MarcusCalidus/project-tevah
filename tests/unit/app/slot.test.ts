import { describe, expect, it } from 'vitest';
import { createController, memorySaveStore, memorySaveStores, tokenOf } from '../../../src/app/controller/index.ts';
import type { SaveStore } from '../../../src/app/controller/index.ts';
import { readPlan, serializePlan } from '../../../src/app/controller/plan.ts';
import {
  FORMAT_VERSION,
  campaignFromState,
  changeDesign,
  deserializeCampaign,
  emptyPlan,
  getMap,
  newCampaign,
  playerView,
  referenceSeason,
  referenceTurn,
  serializeCampaign,
} from '../../../src/sim/index.ts';
import type { Campaign, SeasonPlan } from '../../../src/sim/index.ts';
import { exploreAll, patch, plan as simPlan, quietSeed } from '../sim/helpers.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { applyPlan, newController, switchableStore } from './helpers.ts';
import { pair } from './helpers.ts';

const map = getMap();
// Picked by their properties, so that a change of the map's layout does not move them out from under the tests.
const homeForest = map.forests.find((f) => map.hexes[f]!.region === map.hexes[map.home]!.region && newGame(1).explored[f] === 1)!;
const SAVED = serializeCampaign(newCampaign(30));

/** The campaign with a design change, as the controller would write it. */
function withDoor(campaign: Campaign): string {
  const result = changeDesign(campaign, 'door', { door_position: 'side' });
  if (!result.ok) throw new Error('door locked');
  return serializeCampaign(result.campaign);
}

/** A store that fails on its first `n` calls, then keeps its text in memory. */
function failingFirst(n: number, initial: string | null): SaveStore & { text: string | null; calls: number } {
  let left = n;
  return switchableStore(() => left-- > 0, initial);
}

describe('a read of the slot that fails is "unknown", never "empty"', () => {
  it('throws once, then recovers: a new campaign finds the stored one and leaves it; its token is then consent', async () => {
    const campaign = failingFirst(1, SAVED);
    const controller = await createController({ stores: pair(campaign, memorySaveStore()) });
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: null });
    expect(controller.stored()).toEqual({ state: 'unknown' });
    expect(controller.saving()).toBe('unavailable');
    expect(await controller.dispatch({ type: 'new_campaign', seed: 9 })).toEqual({ ok: true, notice: 'save_conflict' });
    expect(controller.view()).toEqual(playerView(newCampaign(9)));
    expect(controller.stored()).toEqual({ state: 'present', token: tokenOf(SAVED), kind: 'readable', turn: 0, year: 1 });
    await controller.flush();
    expect(campaign.text).toBe(SAVED);
    expect(controller.saving()).toBe('conflict');
    expect(await controller.dispatch({ type: 'keep_this_game', token: tokenOf(SAVED) })).toEqual({ ok: true });
    expect(campaign.text).toBe(serializeCampaign(newCampaign(9)));
    expect(controller.saving()).toBe('ok');
  });

  it('throws once with ?seed=: no campaign starts and nothing is written', async () => {
    const campaign = failingFirst(1, SAVED);
    const controller = await createController({ stores: pair(campaign, memorySaveStore()), seed: 5 });
    await controller.flush();
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: null });
    expect(campaign.text).toBe(SAVED);
  });

  it('while unknown, play goes on in memory; when storage comes back, a save found is kept, not written over', async () => {
    let failing = true;
    const campaign = switchableStore(() => failing, SAVED);
    const controller = await createController({ stores: pair(campaign, memorySaveStore()) });
    // No read has succeeded: nothing would be written, so no replace is needed.
    expect(await controller.dispatch({ type: 'new_campaign', seed: 9 })).toEqual({ ok: true });
    await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
    await controller.flush();
    expect(controller.saving()).toBe('unavailable');
    failing = false;
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.dispatch({ type: 'set_design', section: 'window', values: { window_gap: 1 } });
    await controller.flush();
    expect(campaign.text).toBe(SAVED);
    // Storage works again, but holds another game: a conflict, told once.
    expect(controller.saving()).toBe('conflict');
    expect(controller.notice()).toEqual({ id: 'save_conflict', token: tokenOf(SAVED), serial: 1 });
    expect(controller.status()).toEqual({ kind: 'playing' });
    // The player may replace it explicitly, with its token.
    expect(await controller.dispatch({ type: 'new_campaign', seed: 9 })).toEqual({ ok: false, refusal: 'replace_needed' });
    expect(await controller.dispatch({ type: 'new_campaign', seed: 9, replace: true, token: controller.notice()!.token })).toEqual({ ok: true });
    await controller.flush();
    expect(campaign.text).toBe(serializeCampaign(newCampaign(9)));
    expect(controller.saving()).toBe('ok');
  });

  it('while unknown with an empty slot, the first write reads it first and then saves', async () => {
    let failing = true;
    const campaign = switchableStore(() => failing, null);
    const controller = await createController({ stores: pair(campaign, memorySaveStore()) });
    await controller.dispatch({ type: 'new_campaign', seed: 9 });
    failing = false;
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.flush();
    expect(campaign.text).toBe(serializeCampaign(newCampaign(9)));
    expect(controller.saving()).toBe('ok');
  });

  it('a failed read of the plan record alone does not block the campaign, and never leads to a write over it', async () => {
    const campaign = memorySaveStore(SAVED);
    let planFailing = true;
    const planStore = switchableStore(() => planFailing, null);
    const controller = await createController({ stores: pair(campaign, planStore) });
    expect(controller.status()).toEqual({ kind: 'playing' });
    expect(controller.plan()).toEqual(emptyPlan());
    expect(await controller.dispatch({ type: 'new_campaign', seed: 9 })).toEqual({ ok: false, refusal: 'replace_needed' });
    await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
    await controller.flush();
    // The campaign is saved; the plan waits for a read of its record.
    expect(await campaign.load()).toBe(withDoor(newCampaign(30)));
    expect(planStore.text).toBeNull();
    expect(controller.saving()).toBe('unavailable');
    planFailing = false;
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.flush();
    expect(JSON.parse(planStore.text!)).toMatchObject({ plan: { rest: true } });
    expect(controller.saving()).toBe('ok');
  });

  it('the plan record throws once: the campaign loads, and the plan is saved on the next write', async () => {
    const campaign = memorySaveStore(SAVED);
    const planStore = failingFirst(1, null);
    const controller = await createController({ stores: pair(campaign, planStore) });
    expect(controller.status()).toEqual({ kind: 'playing' });
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.flush();
    expect(await campaign.load()).toBe(SAVED);
    expect(JSON.parse(planStore.text!)).toMatchObject({ plan: { rest: true } });
  });

  it('deleting needs a slot that answers', async () => {
    const controller = await createController({ stores: pair(switchableStore(() => true, SAVED), memorySaveStore()) });
    expect(await controller.dispatch({ type: 'delete_save' })).toEqual({ ok: false, refusal: 'save_unreachable' });
  });
});

describe('a listener that throws affects nothing else', () => {
  it('other listeners are called, the result stands, writes land and saving() is ok', async () => {
    let failing = false;
    const campaign = switchableStore(() => failing, null);
    const plan = memorySaveStore();
    const errors: unknown[] = [];
    const controller = await createController({ stores: pair(campaign, plan), onListenerError: (e) => errors.push(e) });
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
    await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
    await controller.flush();
    expect(controller.saving()).toBe('unavailable');
    failing = false;
    expect(await controller.dispatch({ type: 'set_rest', on: true })).toEqual({ ok: true });
    await controller.flush();
    expect(controller.saving()).toBe('ok');
    expect(campaign.text).toBe(withDoor(newCampaign(4)));
    expect(JSON.parse((await plan.load())!)).toMatchObject({ plan: { rest: true } });
    expect(errors.length).toBe(calls);
  });
});

describe('load_save while a campaign is held', () => {
  it('needs replace; an unreadable or newer stored text never replaces the held campaign', async () => {
    const stores = memorySaveStores();
    const controller = await newController(stores, 3);
    const view = controller.view();
    expect(await controller.dispatch({ type: 'load_save' })).toEqual({ ok: false, refusal: 'replace_needed' });
    await stores.campaign.save('{"broken');
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: false, refusal: 'save_unreadable' });
    expect(controller.view()).toBe(view);
    // The text found is not written over without the player's word.
    await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
    await controller.flush();
    expect(await stores.campaign.load()).toBe('{"broken');
    const newer = JSON.stringify({ ...JSON.parse(SAVED), formatVersion: FORMAT_VERSION + 1 });
    await stores.campaign.save(newer);
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: false, refusal: 'save_newer' });
    expect(controller.status()).toEqual({ kind: 'playing' });
    expect(await stores.campaign.load()).toBe(newer);
  });

  it('with replace, a readable stored campaign is loaded', async () => {
    const stores = memorySaveStores();
    const controller = await newController(stores, 3);
    await stores.campaign.save(SAVED);
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: true });
    expect(controller.view()).toEqual(playerView(newCampaign(30)));
  });

  it('a campaign write that failed is retried with the next write of any kind', async () => {
    let failing = false;
    const campaign = switchableStore(() => failing, null);
    const controller = await newController(pair(campaign, memorySaveStore()), 5);
    await controller.flush();
    failing = true;
    await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
    await controller.flush();
    expect(campaign.text).toBe(serializeCampaign(newCampaign(5)));
    failing = false;
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.flush();
    expect(campaign.text).toBe(withDoor(newCampaign(5)));
  });
});

describe('the stored plan record', () => {
  it('belongs to one seed and one turn', () => {
    const campaign = newCampaign(3);
    const plan: SeasonPlan = { ...emptyPlan(), rest: true, orders: { shem: { task: 'fell', hex: homeForest } } };
    const text = serializePlan(campaign, plan);
    expect(readPlan(text, campaign)).toEqual(plan);
    const record = JSON.parse(text) as { seed: number; turn: number };
    expect(readPlan(JSON.stringify({ ...record, seed: record.seed + 1 }), campaign)).toEqual(emptyPlan());
    expect(readPlan(JSON.stringify({ ...record, turn: record.turn + 1 }), campaign)).toEqual(emptyPlan());
    expect(readPlan(JSON.stringify({ plan }), campaign)).toEqual(emptyPlan());
    expect(readPlan(null, campaign)).toEqual(emptyPlan());
  });

  it('a failure is not saved: after a reload the season is played again with the saved plan', async () => {
    const state = patch(exploreAll(newGame(quietSeed(2))), { unity: 4 });
    const stores = memorySaveStores();
    const controller = await createController({ stores, campaign: campaignFromState(state) });
    await applyPlan(controller, simPlan({}, { worship: 'none', rest: false }));
    await controller.dispatch({ type: 'end_season' });
    expect(controller.status()).toEqual({ kind: 'failed', failure: 'unity_lost' });
    await controller.flush();
    const again = await createController({ stores });
    expect(again.status()).toEqual({ kind: 'playing' });
    expect(again.plan()).toEqual(controller.plan());
    expect(again.view()!.turn).toBe(state.turn);
  });

  it('lastPlan is the plan of the last resolved season; it is never applied (only its skill in focus stays, decision 123)', async () => {
    const stores = memorySaveStores();
    const controller = await newController(stores, 6);
    expect(controller.lastPlan()).toBeNull();
    await applyPlan(controller, referenceTurn(newCampaign(6).current).plan);
    const played = controller.plan();
    expect(played.focusSkill).not.toBeNull();
    await controller.dispatch({ type: 'end_season' });
    expect(controller.lastPlan()).toEqual(played);
    expect(controller.plan()).toEqual({ ...emptyPlan(), focusSkill: played.focusSkill });
    // The plan record written after the season holds it, so a reload starts with it too.
    await controller.flush();
    expect((await createController({ stores })).plan()).toEqual(controller.plan());
  });
});

/** Format 3 to 2: `warn_response` events lose the member (the reverse of MIGRATIONS[2]). */
function toFormat2(data: Record<string, unknown>): Record<string, unknown> {
  const state = (s: Record<string, unknown>) => ({
    ...s,
    lastEvents: (s.lastEvents as { id: string; params: Record<string, unknown> }[]).map((e) => {
      if (e.id !== 'warn_response') return e;
      const params = { ...e.params };
      delete params.member;
      return { ...e, params };
    }),
  });
  return eachState({ ...data, formatVersion: 2 }, state);
}

/** Format 2 to 1: the states lose the tools and the smith's flag (the reverse of MIGRATIONS[1]). */
function toFormat1(data: Record<string, unknown>): Record<string, unknown> {
  const state = (s: Record<string, unknown>) => {
    const copy = { ...s };
    delete copy.tools;
    delete copy.smithOfferTold;
    return copy;
  };
  return eachState({ ...toFormat2(data), formatVersion: 1 }, state);
}

function eachState(data: Record<string, unknown>, change: (s: Record<string, unknown>) => Record<string, unknown>): Record<string, unknown> {
  return {
    ...data,
    current: change(data.current as Record<string, unknown>),
    seasonStart: change(data.seasonStart as Record<string, unknown>),
    restorePoints: (data.restorePoints as Record<string, unknown>[]).map(change),
  };
}

/** A reference campaign whose current state tells a warning, past its first year. */
function campaignWithWarning(): Campaign {
  let campaign = newCampaign(7);
  for (let i = 0; i < 60; i++) {
    const result = referenceSeason(campaign);
    if (!result.ok) break;
    campaign = result.campaign;
    if (campaign.restorePoints.length >= 2 && campaign.current.lastEvents.some((e) => e.id === 'warn_response')) return campaign;
  }
  throw new Error('no warning told');
}

describe('older saves', () => {
  const original = campaignWithWarning();
  const data = JSON.parse(serializeCampaign(original)) as Record<string, unknown>;

  for (const [version, text] of [
    [2, JSON.stringify(toFormat2(data))],
    [1, JSON.stringify(toFormat1(data))],
  ] as const) {
    it(`a format-${version} save loads, stays untouched until the campaign is next written, then is exact serializeCampaign output`, async () => {
      expect(JSON.parse(text)).toMatchObject({ formatVersion: version });
      const current = (JSON.parse(text) as { current: { lastEvents: { id: string; params: object }[] } }).current;
      const warnings = current.lastEvents.filter((e) => e.id === 'warn_response');
      expect(warnings.length).toBeGreaterThan(0);
      for (const w of warnings) expect(w.params).not.toHaveProperty('member');
      if (version === 1) expect(text).not.toContain('smithOfferTold');
      if (version === 1) expect(text).not.toContain('"tools"');
      const loaded = deserializeCampaign(text);
      if (!loaded.ok) throw new Error(loaded.reason);
      const stores = memorySaveStores(text);
      const controller = await createController({ stores });
      expect(controller.status()).toEqual({ kind: 'playing' });
      expect(controller.view()).toEqual(playerView(loaded.campaign));
      await controller.dispatch({ type: 'set_rest', on: true });
      await controller.flush();
      expect(await stores.campaign.load()).toBe(text);
      await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
      await controller.flush();
      const written = await stores.campaign.load();
      expect(written).toBe(withDoor(loaded.campaign));
      expect(JSON.parse(written!)).toMatchObject({ formatVersion: FORMAT_VERSION });
    });
  }
});
