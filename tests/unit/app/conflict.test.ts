import { describe, expect, it } from 'vitest';
import { createController, memorySaveStore, memorySaveStores } from '../../../src/app/controller/index.ts';
import type { Controller, SaveStores } from '../../../src/app/controller/index.ts';
import { changeDesign, newCampaign, playerView, serializeCampaign } from '../../../src/sim/index.ts';
import type { Campaign } from '../../../src/sim/index.ts';
import { newController, referenceThroughActions, storedCampaign, switchableStore } from './helpers.ts';
import { pair } from './helpers.ts';

const OTHER = serializeCampaign(newCampaign(30));

function designed(campaign: Campaign, section: 'door' | 'window'): Campaign {
  const result = changeDesign(campaign, section, section === 'door' ? { door_position: 'side' } : { window_gap: 1 });
  if (!result.ok) throw new Error('locked');
  return result.campaign;
}

/** A controller in each state of the campaign record, with a campaign of seed 5 in memory. */
async function inState(state: 'ours' | 'foreign' | 'unknown'): Promise<{ controller: Controller; stores: SaveStores; failing: { on: boolean } }> {
  const failing = { on: false };
  const stores = pair(switchableStore(() => failing.on, null), memorySaveStore());
  if (state === 'unknown') {
    failing.on = true;
    const controller = await createController({ stores });
    expect(await controller.dispatch({ type: 'new_campaign', seed: 5 })).toEqual({ ok: true });
    return { controller, stores, failing };
  }
  const controller = await newController(stores, 5);
  await controller.flush();
  if (state === 'foreign') {
    // Another tab writes; the next write of this one finds it.
    await stores.campaign.save(OTHER);
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
    await controller.flush();
    expect(controller.saving()).toBe('conflict');
  }
  return { controller, stores, failing };
}

describe('two controllers on one store', () => {
  it('the later writer gets a conflict; keep_this_game then wins, and the other one gets the conflict in turn', async () => {
    const stores = memorySaveStores();
    const a = await newController(stores, 1);
    await a.flush();
    const b = await createController({ stores });
    expect(b.view()).toEqual(a.view());

    await referenceThroughActions(a, stores);
    await a.flush();
    const aText = await stores.campaign.load();
    expect((await storedCampaign(stores)).current.turn).toBe(1);

    // B still plays turn 0 and changes its design: the compare and swap finds A's text.
    expect(await b.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } })).toEqual({ ok: true });
    await b.flush();
    expect(b.saving()).toBe('conflict');
    expect(b.lastNotice()).toEqual({ id: 'save_conflict', serial: 1 });
    expect(b.available()).toContain('keep_this_game');
    expect(await stores.campaign.load()).toBe(aText);
    expect(a.saving()).toBe('ok');
    expect(a.available()).not.toContain('keep_this_game');

    // Plan changes of B write nothing while it is in conflict.
    await b.dispatch({ type: 'set_rest', on: true });
    await b.flush();
    expect(await stores.campaign.load()).toBe(aText);
    expect(JSON.parse((await stores.plan.load())!)).toMatchObject({ turn: 1 });
    expect(b.lastNotice()?.serial).toBe(1);

    expect(await b.dispatch({ type: 'keep_this_game' })).toEqual({ ok: true });
    expect(b.saving()).toBe('ok');
    const bText = serializeCampaign(designed(newCampaign(1), 'door'));
    expect(await stores.campaign.load()).toBe(bText);
    expect(JSON.parse((await stores.plan.load())!)).toMatchObject({ turn: 0, plan: { rest: true } });

    // A's next write finds B's game.
    await a.dispatch({ type: 'set_rest', on: true });
    await a.dispatch({ type: 'set_design', section: 'window', values: { window_gap: 1 } });
    await a.flush();
    expect(a.saving()).toBe('conflict');
    expect(a.lastNotice()).toEqual({ id: 'save_conflict', serial: 1 });
    expect(await stores.campaign.load()).toBe(bText);
  });

  it('keep_this_game is itself a compare and swap: a third writer is noticed', async () => {
    const { controller, stores } = await inState('foreign');
    const third = serializeCampaign(newCampaign(31));
    await stores.campaign.save(third);
    expect(await controller.dispatch({ type: 'keep_this_game' })).toEqual({ ok: false, refusal: 'save_conflict' });
    expect(await stores.campaign.load()).toBe(third);
    expect(controller.saving()).toBe('conflict');
    // The third game is another text the player had not been told of: the conflict is told again.
    expect(controller.lastNotice()?.serial).toBe(2);
    // After that notice, keeping this game is consent to go over the third game.
    expect(await controller.dispatch({ type: 'keep_this_game' })).toEqual({ ok: true });
    expect(await stores.campaign.load()).toBe(serializeCampaign(designed(newCampaign(5), 'door')));
  });

  it('a delete finds another tab`s write: the campaign is kept and the conflict begins', async () => {
    const { controller, stores } = await inState('ours');
    await stores.campaign.save(OTHER);
    expect(await controller.dispatch({ type: 'delete_save' })).toEqual({ ok: false, refusal: 'save_conflict' });
    expect(await stores.campaign.load()).toBe(OTHER);
    expect(controller.status()).toEqual({ kind: 'playing' });
    expect(controller.saving()).toBe('conflict');
  });
});

describe('each action in each state of the campaign record', () => {
  it('ours: keep_this_game is refused; delete ends the campaign; new and load need replace', async () => {
    const s = await inState('ours');
    expect(s.controller.available()).not.toContain('keep_this_game');
    expect(await s.controller.dispatch({ type: 'keep_this_game' })).toEqual({ ok: false, refusal: 'no_conflict' });
    expect(await s.controller.dispatch({ type: 'new_campaign', seed: 6 })).toEqual({ ok: false, refusal: 'replace_needed' });
    expect(await s.controller.dispatch({ type: 'load_save' })).toEqual({ ok: false, refusal: 'replace_needed' });
    expect(await s.controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: true });
    expect(await s.controller.dispatch({ type: 'new_campaign', seed: 6, replace: true })).toEqual({ ok: true });
    await s.controller.flush();
    expect(await s.stores.campaign.load()).toBe(serializeCampaign(newCampaign(6)));
    expect(await s.controller.dispatch({ type: 'delete_save' })).toEqual({ ok: true });
    expect(s.controller.status()).toEqual({ kind: 'no_campaign', notice: null });
    expect(await s.stores.campaign.load()).toBeNull();
  });

  it('foreign, load_save with replace: the stored game is taken and the held one dropped', async () => {
    const { controller, stores } = await inState('foreign');
    expect(await controller.dispatch({ type: 'load_save' })).toEqual({ ok: false, refusal: 'replace_needed' });
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: true });
    expect(controller.view()).toEqual(playerView(newCampaign(30)));
    expect(controller.saving()).toBe('ok');
    await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
    await controller.flush();
    expect(await stores.campaign.load()).toBe(serializeCampaign(designed(newCampaign(30), 'door')));
  });

  it('foreign, new_campaign with replace: both are replaced', async () => {
    const { controller, stores } = await inState('foreign');
    expect(await controller.dispatch({ type: 'new_campaign', seed: 8 })).toEqual({ ok: false, refusal: 'replace_needed' });
    expect(await controller.dispatch({ type: 'new_campaign', seed: 8, replace: true })).toEqual({ ok: true });
    await controller.flush();
    expect(await stores.campaign.load()).toBe(serializeCampaign(newCampaign(8)));
    expect(controller.saving()).toBe('ok');
  });

  it('foreign, delete_save: only the stored game goes; the held one is kept and saved in its place', async () => {
    const { controller, stores } = await inState('foreign');
    const view = controller.view();
    expect(await controller.dispatch({ type: 'delete_save' })).toEqual({ ok: true });
    expect(controller.view()).toBe(view);
    expect(controller.status()).toEqual({ kind: 'playing' });
    expect(controller.saving()).toBe('ok');
    expect(await stores.campaign.load()).toBe(serializeCampaign(designed(newCampaign(5), 'door')));
  });

  it('foreign, keep_this_game: the held game is saved over the stored one', async () => {
    const { controller, stores } = await inState('foreign');
    expect(await controller.dispatch({ type: 'keep_this_game' })).toEqual({ ok: true });
    expect(await stores.campaign.load()).toBe(serializeCampaign(designed(newCampaign(5), 'door')));
    expect(controller.available()).not.toContain('keep_this_game');
  });

  it('unknown: nothing is written; deleting and loading need storage; keep_this_game is refused', async () => {
    const { controller, stores, failing } = await inState('unknown');
    expect(controller.saving()).toBe('unavailable');
    expect(await controller.dispatch({ type: 'keep_this_game' })).toEqual({ ok: false, refusal: 'no_conflict' });
    expect(await controller.dispatch({ type: 'delete_save' })).toEqual({ ok: false, refusal: 'save_unreachable' });
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: false, refusal: 'save_unreachable' });
    expect(controller.status()).toEqual({ kind: 'playing' });
    // A campaign is held, so a new one needs replace.
    expect(await controller.dispatch({ type: 'new_campaign', seed: 7 })).toEqual({ ok: false, refusal: 'replace_needed' });
    await controller.flush();
    expect(failing.on).toBe(true);
    expect(await stores.campaign.load().catch(() => 'unreachable')).toBe('unreachable');
  });

  it('no campaign and an unreadable save: keep_this_game has nothing to keep; delete removes the save', async () => {
    const stores = memorySaveStores('{"broken');
    const controller = await createController({ stores });
    expect(controller.saving()).toBe('ok');
    expect(await controller.dispatch({ type: 'keep_this_game' })).toEqual({ ok: false, refusal: 'no_campaign' });
    expect(await controller.dispatch({ type: 'delete_save' })).toEqual({ ok: true });
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: null });
    expect(await stores.campaign.load()).toBeNull();
  });
});

describe('a save found while the record was unknown', () => {
  it('a second new campaign finds it and is refused; later writes never go over it', async () => {
    let failing = true;
    const campaign = switchableStore(() => failing, OTHER);
    const controller = await createController({ stores: pair(campaign, memorySaveStore()) });
    expect(await controller.dispatch({ type: 'new_campaign', seed: 9 })).toEqual({ ok: true });
    failing = false;
    // The read finds the stored game while another one is played: it is kept, and the player decides.
    expect(await controller.dispatch({ type: 'new_campaign', seed: 10 })).toEqual({ ok: false, refusal: 'replace_needed' });
    expect(controller.saving()).toBe('conflict');
    await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.flush();
    expect(campaign.text).toBe(OTHER);
    expect(controller.view()).toEqual(playerView(designed(newCampaign(9), 'door')));
  });

  it('a read that finds the record empty sends the write that was held back', async () => {
    let failing = true;
    const campaign = switchableStore(() => failing, null);
    const controller = await createController({ stores: pair(campaign, memorySaveStore()) });
    await controller.dispatch({ type: 'new_campaign', seed: 9 });
    await controller.flush();
    expect(controller.saving()).toBe('unavailable');
    failing = false;
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: false, refusal: 'no_save' });
    await controller.flush();
    expect(campaign.text).toBe(serializeCampaign(newCampaign(9)));
    expect(controller.saving()).toBe('ok');
  });
});
