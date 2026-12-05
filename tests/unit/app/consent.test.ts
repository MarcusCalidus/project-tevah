import { describe, expect, it } from 'vitest';
import { createController, memorySaveStore, memorySaveStores } from '../../../src/app/controller/index.ts';
import type { Controller } from '../../../src/app/controller/index.ts';
import { newCampaign, playerView, referenceSeason, serializeCampaign } from '../../../src/sim/index.ts';
import type { Campaign } from '../../../src/sim/index.ts';
import { pair, referenceThroughActions, switchableStore } from './helpers.ts';

/** Seed 7 played to turn 3: the save the player has not been shown. */
function playedTo(seed: number, turns: number): Campaign {
  let campaign = newCampaign(seed);
  for (let i = 0; i < turns; i++) {
    const result = referenceSeason(campaign);
    if (!result.ok) throw new Error('reference failed');
    campaign = result.campaign;
  }
  return campaign;
}
const HIDDEN_SAVE = serializeCampaign(playedTo(7, 3));

/** The first read fails; the player starts a game in memory; then storage answers again with a save on it. */
async function recoveredWith(stored: string): Promise<{ controller: Controller; campaign: ReturnType<typeof switchableStore> }> {
  let failing = true;
  const campaign = switchableStore(() => failing, stored);
  const controller = await createController({ stores: pair(campaign, memorySaveStore()) });
  expect(await controller.dispatch({ type: 'new_campaign', seed: 11 })).toEqual({ ok: true });
  failing = false;
  return { controller, campaign };
}

describe('consent covers only what the player has been told of', () => {
  it('new_campaign with replace does not go over a save it finds: the new game runs in memory and the conflict is told', async () => {
    const { controller, campaign } = await recoveredWith(HIDDEN_SAVE);
    expect(await controller.dispatch({ type: 'new_campaign', seed: 12, replace: true })).toEqual({ ok: true, notice: 'save_conflict' });
    expect(controller.view()).toEqual(playerView(newCampaign(12)));
    await controller.flush();
    expect(campaign.text).toBe(HIDDEN_SAVE);
    expect(controller.saving()).toBe('conflict');
    expect(controller.lastNotice()).toEqual({ id: 'save_conflict', serial: 1 });
    // After the notice, a second replace is consent.
    expect(await controller.dispatch({ type: 'new_campaign', seed: 12, replace: true })).toEqual({ ok: true });
    await controller.flush();
    expect(campaign.text).toBe(serializeCampaign(newCampaign(12)));
    expect(controller.saving()).toBe('ok');
  });

  it('keep_this_game after the notice is consent too', async () => {
    const { controller, campaign } = await recoveredWith(HIDDEN_SAVE);
    await controller.dispatch({ type: 'new_campaign', seed: 12, replace: true });
    expect(await controller.dispatch({ type: 'keep_this_game' })).toEqual({ ok: true });
    expect(campaign.text).toBe(serializeCampaign(newCampaign(12)));
  });

  it('load_save with replace takes a readable save it finds (nothing is written) and leaves it as it is', async () => {
    const { controller, campaign } = await recoveredWith(HIDDEN_SAVE);
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: true });
    expect(controller.view()).toEqual(playerView(playedTo(7, 3)));
    await controller.flush();
    expect(campaign.text).toBe(HIDDEN_SAVE);
    expect(controller.saving()).toBe('ok');
  });

  it('load_save with replace meets an unreadable save: the game in memory stays, nothing is written, the conflict is told', async () => {
    const { controller, campaign } = await recoveredWith('{"broken');
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: false, refusal: 'save_unreadable' });
    expect(controller.view()).toEqual(playerView(newCampaign(11)));
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.flush();
    expect(campaign.text).toBe('{"broken');
    expect(controller.saving()).toBe('conflict');
    expect(controller.lastNotice()?.serial).toBe(1);
    expect(await controller.dispatch({ type: 'keep_this_game' })).toEqual({ ok: true });
    expect(campaign.text).toBe(serializeCampaign(newCampaign(11)));
  });

  it('delete_save does not delete a save it finds; after the notice it deletes it and keeps the game in memory', async () => {
    const { controller, campaign } = await recoveredWith(HIDDEN_SAVE);
    expect(await controller.dispatch({ type: 'delete_save' })).toEqual({ ok: false, refusal: 'save_conflict' });
    expect(campaign.text).toBe(HIDDEN_SAVE);
    expect(controller.saving()).toBe('conflict');
    expect(controller.lastNotice()?.serial).toBe(1);
    expect(await controller.dispatch({ type: 'delete_save' })).toEqual({ ok: true });
    expect(controller.view()).toEqual(playerView(newCampaign(11)));
    expect(campaign.text).toBe(serializeCampaign(newCampaign(11)));
  });

  it('delete_save with no game in memory: a save found is shown, not deleted', async () => {
    let failing = true;
    const campaign = switchableStore(() => failing, HIDDEN_SAVE);
    const controller = await createController({ stores: pair(campaign, memorySaveStore()) });
    failing = false;
    expect(await controller.dispatch({ type: 'delete_save' })).toEqual({ ok: false, refusal: 'save_conflict' });
    expect(controller.view()).toEqual(playerView(playedTo(7, 3)));
    expect(campaign.text).toBe(HIDDEN_SAVE);
  });

  it('new_campaign with replace and no game in memory: a save found is loaded and shown, not replaced', async () => {
    let failing = true;
    const campaign = switchableStore(() => failing, HIDDEN_SAVE);
    const controller = await createController({ stores: pair(campaign, memorySaveStore()) });
    failing = false;
    expect(await controller.dispatch({ type: 'new_campaign', seed: 12, replace: true })).toEqual({ ok: false, refusal: 'replace_needed' });
    expect(controller.view()).toEqual(playerView(playedTo(7, 3)));
    await controller.flush();
    expect(campaign.text).toBe(HIDDEN_SAVE);
  });

  it('a save of an unreadable kind announced by the load notice may be replaced at once', async () => {
    const stores = memorySaveStores('{"broken');
    const controller = await createController({ stores });
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: 'save_unreadable' });
    expect(await controller.dispatch({ type: 'new_campaign', seed: 3, replace: true })).toEqual({ ok: true });
    await controller.flush();
    expect(await stores.campaign.load()).toBe(serializeCampaign(newCampaign(3)));
  });
});

describe('every write of any kind notices another writer', () => {
  it('a plan write finds the other tab`s campaign: conflict, and the other tab`s plan stays', async () => {
    const stores = memorySaveStores();
    const a = await createController({ stores });
    await a.dispatch({ type: 'new_campaign', seed: 1 });
    await a.flush();
    const b = await createController({ stores });
    await referenceThroughActions(a, stores);
    await a.flush();
    const aPlan = await stores.plan.load();
    expect(await b.dispatch({ type: 'set_rest', on: true })).toEqual({ ok: true });
    await b.flush();
    expect(b.saving()).toBe('conflict');
    expect(b.lastNotice()).toEqual({ id: 'save_conflict', serial: 1 });
    expect(await stores.plan.load()).toBe(aPlan);
    // While the record is another game's, no plan is written at all.
    await b.dispatch({ type: 'set_rest', on: false });
    await b.dispatch({ type: 'set_worship', format: 'prayer', topic: null });
    await b.flush();
    expect(await stores.plan.load()).toBe(aPlan);
  });

  it('two tabs that write the same text get no false conflict', async () => {
    const stores = memorySaveStores();
    const a = await createController({ stores });
    await a.dispatch({ type: 'new_campaign', seed: 2 });
    await a.flush();
    const b = await createController({ stores });
    for (const tab of [a, b]) {
      await tab.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
      await tab.flush();
    }
    expect(a.saving()).toBe('ok');
    expect(b.saving()).toBe('ok');
  });
});
