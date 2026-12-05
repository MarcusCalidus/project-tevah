import { describe, expect, it } from 'vitest';
import { createController, memorySaveStore, memorySaveStores, tokenOf } from '../../../src/app/controller/index.ts';
import type { Controller, SaveStores } from '../../../src/app/controller/index.ts';
import { FORMAT_VERSION, changeDesign, newCampaign, playerView, serializeCampaign } from '../../../src/sim/index.ts';
import type { Campaign } from '../../../src/sim/index.ts';
import { newController, pair, referenceThroughActions, storedToken, switchableStore } from './helpers.ts';

const OTHER = serializeCampaign(newCampaign(30));
const UNREADABLE = '{"broken';
const NEWER = JSON.stringify({ ...JSON.parse(OTHER), formatVersion: FORMAT_VERSION + 96 });

function withDoor(campaign: Campaign): Campaign {
  const result = changeDesign(campaign, 'door', { door_position: 'side' });
  if (!result.ok) throw new Error('locked');
  return result.campaign;
}

/** The first read fails and nothing is shown; then storage answers again with `stored` on it. */
async function afterFailedRead(stored: string | null): Promise<{ controller: Controller; campaign: ReturnType<typeof switchableStore> }> {
  let failing = true;
  const campaign = switchableStore(() => failing, stored);
  const controller = await createController({ stores: pair(campaign, memorySaveStore()) });
  expect(controller.stored()).toEqual({ state: 'unknown' });
  expect(controller.status()).toEqual({ kind: 'no_campaign', notice: null });
  failing = false;
  return { controller, campaign };
}

/** A controller playing seed 5, whose slot another tab has since written `other` into (found at its next write). */
async function overwrittenBy(other: string): Promise<{ controller: Controller; stores: SaveStores }> {
  const stores = memorySaveStores();
  const controller = await newController(stores, 5);
  await controller.flush();
  await stores.campaign.save(other);
  await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
  await controller.flush();
  return { controller, stores };
}

describe('consent is a token', () => {
  for (const [name, text, notice] of [
    ['a readable save', OTHER, 'save_conflict'],
    ['an unreadable text', UNREADABLE, 'save_unreadable'],
    ['a text of format 99', NEWER, 'save_newer'],
  ] as const) {
    it(`new_campaign without a token never writes over ${name} found by its own read`, async () => {
      const { controller, campaign } = await afterFailedRead(text);
      expect(await controller.dispatch({ type: 'new_campaign', seed: 12, replace: true })).toEqual({ ok: true, notice });
      expect(controller.view()).toEqual(playerView(newCampaign(12)));
      await controller.flush();
      expect(campaign.text).toBe(text);
      expect(controller.saving()).toBe('conflict');
      expect(controller.stored()).toMatchObject({ state: 'present', token: tokenOf(text) });
      expect(controller.notice()).toMatchObject({ id: notice, token: tokenOf(text) });
      // A wrong token is no consent either.
      expect(await controller.dispatch({ type: 'keep_this_game', token: tokenOf('something else') })).toEqual({ ok: false, refusal: 'save_conflict' });
      // The token handed out is.
      expect(await controller.dispatch({ type: 'keep_this_game', token: storedToken(controller) })).toEqual({ ok: true });
      expect(campaign.text).toBe(serializeCampaign(newCampaign(12)));
      expect(controller.notice()).toBeNull();
    });
  }

  it('delete_save with no game being played and a third writer: refused until the token names what is there now', async () => {
    const stores = memorySaveStores(UNREADABLE);
    const controller = await createController({ stores });
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: 'save_unreadable' });
    const told = storedToken(controller);
    await stores.campaign.save(NEWER);
    expect(await controller.dispatch({ type: 'delete_save', token: told })).toEqual({ ok: false, refusal: 'save_conflict' });
    expect(await stores.campaign.load()).toBe(NEWER);
    // What is stored now is shown, and the notice matches it; there is no talk of two games.
    expect(controller.stored()).toEqual({ state: 'present', token: tokenOf(NEWER), kind: 'newer' });
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: 'save_newer' });
    expect(controller.notice()).toMatchObject({ id: 'save_newer', token: tokenOf(NEWER) });
    expect(await controller.dispatch({ type: 'delete_save', token: storedToken(controller) })).toEqual({ ok: true });
    expect(await stores.campaign.load()).toBeNull();
    expect(controller.stored()).toEqual({ state: 'empty' });
    expect(controller.notice()).toBeNull();
  });

  it('a readable save stored while no game is played is shown with where it stands, without a conflict', async () => {
    const { controller } = await afterFailedRead(OTHER);
    expect(await controller.dispatch({ type: 'delete_save' })).toEqual({ ok: false, refusal: 'save_conflict' });
    expect(controller.stored()).toEqual({ state: 'present', token: tokenOf(OTHER), kind: 'readable', turn: 0, year: 1 });
    expect(controller.notice()).toBeNull();
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: null });
    expect(await controller.dispatch({ type: 'load_save' })).toEqual({ ok: true });
    expect(controller.stored()).toMatchObject({ kind: 'ours' });
  });
});

describe('each action, by what is stored, while a game is played', () => {
  it('ours: ordinary writes need no token; new_campaign, delete_save and a return from completion do', async () => {
    const stores = memorySaveStores();
    const controller = await newController(stores, 5);
    expect(controller.stored()).toMatchObject({ state: 'present', kind: 'ours', turn: 0 });
    expect(await controller.dispatch({ type: 'keep_this_game', token: storedToken(controller) })).toEqual({ ok: false, refusal: 'no_conflict' });
    expect(await controller.dispatch({ type: 'delete_save' })).toEqual({ ok: false, refusal: 'save_conflict' });
    expect(await controller.dispatch({ type: 'new_campaign', seed: 6 })).toEqual({ ok: false, refusal: 'replace_needed' });
    expect(await controller.dispatch({ type: 'load_save' })).toEqual({ ok: false, refusal: 'replace_needed' });
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: true });
    expect(await controller.dispatch({ type: 'new_campaign', seed: 6, replace: true, token: storedToken(controller) })).toEqual({ ok: true });
    await controller.flush();
    expect(await stores.campaign.load()).toBe(serializeCampaign(newCampaign(6)));
    // Deleting the game being played ends it.
    expect(await controller.dispatch({ type: 'delete_save', token: storedToken(controller) })).toEqual({ ok: true });
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: null });
    expect(await stores.campaign.load()).toBeNull();
  });

  it('another game stored: keep_this_game, delete_save or new_campaign with its token; load_save takes it', async () => {
    for (const choice of ['keep', 'delete', 'new', 'load'] as const) {
      const { controller, stores } = await overwrittenBy(OTHER);
      expect(controller.saving()).toBe('conflict');
      expect(controller.available()).toContain('keep_this_game');
      const token = controller.notice()!.token;
      expect(token).toBe(tokenOf(OTHER));
      if (choice === 'keep') {
        expect(await controller.dispatch({ type: 'keep_this_game', token })).toEqual({ ok: true });
        expect(await stores.campaign.load()).toBe(serializeCampaign(withDoor(newCampaign(5))));
      } else if (choice === 'delete') {
        // Only the stored game goes; the game being played stays and is saved in its place.
        expect(await controller.dispatch({ type: 'delete_save', token })).toEqual({ ok: true });
        expect(controller.view()).toEqual(playerView(withDoor(newCampaign(5))));
        expect(await stores.campaign.load()).toBe(serializeCampaign(withDoor(newCampaign(5))));
      } else if (choice === 'new') {
        expect(await controller.dispatch({ type: 'new_campaign', seed: 8, replace: true, token })).toEqual({ ok: true });
        await controller.flush();
        expect(await stores.campaign.load()).toBe(serializeCampaign(newCampaign(8)));
      } else {
        expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: true });
        expect(controller.view()).toEqual(playerView(newCampaign(30)));
        expect(await stores.campaign.load()).toBe(OTHER);
      }
      expect(controller.saving()).toBe('ok');
      expect(controller.notice()).toBeNull();
    }
  });

  it('unknown: nothing is written; deleting and loading need storage; keep_this_game has no conflict to settle', async () => {
    let failing = true;
    const campaign = switchableStore(() => failing, null);
    const controller = await createController({ stores: pair(campaign, memorySaveStore()) });
    expect(await controller.dispatch({ type: 'new_campaign', seed: 5 })).toEqual({ ok: true });
    expect(controller.saving()).toBe('unavailable');
    expect(await controller.dispatch({ type: 'keep_this_game' })).toEqual({ ok: false, refusal: 'no_conflict' });
    expect(await controller.dispatch({ type: 'delete_save' })).toEqual({ ok: false, refusal: 'save_unreachable' });
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: false, refusal: 'save_unreachable' });
    expect(controller.status()).toEqual({ kind: 'playing' });
    // An empty record found later takes the game without any token.
    failing = false;
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.flush();
    expect(campaign.text).toBe(serializeCampaign(newCampaign(5)));
    expect(controller.saving()).toBe('ok');
  });
});

describe('two controllers on one store', () => {
  it('the later writer finds the other game; its token settles it; then the first finds the second', async () => {
    const stores = memorySaveStores();
    const a = await newController(stores, 1);
    await a.flush();
    const b = await createController({ stores });
    expect(b.view()).toEqual(a.view());
    await referenceThroughActions(a, stores);
    await a.flush();
    const aText = await stores.campaign.load();
    const aPlan = await stores.plan.load();
    // B writes its plan: the plan write looks at the campaign record and finds A's game.
    await b.dispatch({ type: 'set_rest', on: true });
    await b.flush();
    expect(b.saving()).toBe('conflict');
    expect(b.notice()).toEqual({ id: 'save_conflict', token: tokenOf(aText!), serial: 1 });
    expect(await stores.plan.load()).toBe(aPlan);
    // Nothing of B's is written while it is in conflict.
    await b.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
    await b.flush();
    expect(await stores.campaign.load()).toBe(aText);
    expect(await stores.plan.load()).toBe(aPlan);
    expect(await b.dispatch({ type: 'keep_this_game', token: b.notice()!.token })).toEqual({ ok: true });
    const bText = serializeCampaign(withDoor(newCampaign(1)));
    expect(await stores.campaign.load()).toBe(bText);
    expect(a.saving()).toBe('ok');
    await a.dispatch({ type: 'set_rest', on: true });
    await a.flush();
    expect(a.saving()).toBe('conflict');
    expect(a.notice()).toMatchObject({ id: 'save_conflict', token: tokenOf(bText) });
    expect(await stores.campaign.load()).toBe(bText);
  });

  it('a token taken before a third writer is no consent to what that writer stored', async () => {
    const { controller, stores } = await overwrittenBy(OTHER);
    const token = controller.notice()!.token;
    const third = serializeCampaign(newCampaign(31));
    await stores.campaign.save(third);
    expect(await controller.dispatch({ type: 'keep_this_game', token })).toEqual({ ok: false, refusal: 'save_conflict' });
    expect(await stores.campaign.load()).toBe(third);
    expect(controller.notice()).toMatchObject({ id: 'save_conflict', token: tokenOf(third), serial: 2 });
    expect(await controller.dispatch({ type: 'keep_this_game', token: controller.notice()!.token })).toEqual({ ok: true });
  });

  it('two tabs that write the same text get no false conflict', async () => {
    const stores = memorySaveStores();
    const a = await newController(stores, 2);
    await a.flush();
    const b = await createController({ stores });
    for (const tab of [a, b]) {
      await tab.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
      await tab.flush();
    }
    expect(a.saving()).toBe('ok');
    expect(b.saving()).toBe('ok');
  });

  it('no plan is written beside another game, also when only the plan waits', async () => {
    const stores = memorySaveStores();
    const a = await newController(stores, 1);
    await a.flush();
    const b = await createController({ stores });
    await referenceThroughActions(a, stores);
    await a.flush();
    const aPlan = await stores.plan.load();
    // B's plan write finds A's game; B's next plan changes are not written beside it.
    await b.dispatch({ type: 'set_rest', on: true });
    await b.flush();
    expect(b.saving()).toBe('conflict');
    await b.dispatch({ type: 'set_rest', on: false });
    await b.dispatch({ type: 'set_worship', format: 'prayer', topic: null });
    await b.flush();
    expect(await stores.plan.load()).toBe(aPlan);
  });
});

describe('leftovers of the fifth review', () => {
  it('a read that fails and then finds the controller`s own text again is no conflict', async () => {
    let failing = false;
    const campaign = switchableStore(() => failing, OTHER);
    const controller = await createController({ stores: pair(campaign, memorySaveStore()) });
    expect(controller.stored()).toMatchObject({ state: 'present', kind: 'ours' });
    failing = true;
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: false, refusal: 'save_unreachable' });
    expect(controller.stored()).toEqual({ state: 'unknown' });
    failing = false;
    await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
    await controller.flush();
    expect(controller.saving()).toBe('ok');
    expect(controller.notice()).toBeNull();
    expect(controller.stored()).toMatchObject({ state: 'present', kind: 'ours' });
    expect(campaign.text).toBe(serializeCampaign(withDoor(newCampaign(30))));
  });

  it('new_campaign with a token that has gone stale returns the notice with its result', async () => {
    const stores = memorySaveStores();
    const controller = await newController(stores, 5);
    await controller.flush();
    const token = storedToken(controller);
    await stores.campaign.save(OTHER);
    expect(await controller.dispatch({ type: 'new_campaign', seed: 6, replace: true, token })).toEqual({ ok: true, notice: 'save_conflict' });
    expect(await stores.campaign.load()).toBe(OTHER);
    expect(controller.notice()).toMatchObject({ id: 'save_conflict', token: tokenOf(OTHER) });
  });
});
