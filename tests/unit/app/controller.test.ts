import { describe, expect, it, vi } from 'vitest';
import {
  ACTION_TYPES,
  CONTROLLER_REFUSALS,
  createController,
  isFixtureName,
  memorySaveStore,
  memorySaveStores,
  randomSeed,
  tokenOf,
} from '../../../src/app/controller/index.ts';
import type { Controller, SaveStores } from '../../../src/app/controller/index.ts';
import {
  DESIGN_REFUSALS,
  FIXTURES,
  FORMAT_VERSION,
  REFUSAL_REASONS,
  SEASON_REFUSALS,
  campaignFromState,
  changeDesign,
  emptyPlan,
  fixtureCampaign,
  fixturePlan,
  getMap,
  newCampaign,
  playerView as playerViewOf,
  referenceSeason,
  referenceTurn,
  seasonPlan,
  serializeCampaign,
} from '../../../src/sim/index.ts';
import type { Campaign, FailureId, GameState, SeasonPlan } from '../../../src/sim/index.ts';
import { HIDDEN_PROPERTIES } from '../../../tools/eslint-rules/hidden.ts';
import { atStage, exploreAll, learn, patch, plan, quietSeed } from '../sim/helpers.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { applyPlan, brokenStore, newController, referenceThroughActions, slowStore, storedCampaign, switchableStore, walk } from './helpers.ts';
import { pair, storedToken } from './helpers.ts';

const map = getMap();
const homeField = map.fields.find((f) => map.hexes[f]!.region === 'home_valley')!;
// Picked by their properties, so that a change of the map's layout does not move them out from under the tests.
const homeForest = map.forests.find((f) => map.hexes[f]!.region === map.hexes[map.home]!.region && newGame(1).explored[f] === 1)!;
const dangerForest = map.forests.find((f) => !map.protectedRegions.includes(map.hexes[f]!.region))!;
const dangerRegion = map.hexes[dangerForest]!.region;

/** For each failure: a state, a plan that fails with it, and a changed plan that passes (as in tests/unit/sim/campaign.test.ts). */
function failureCases(): Record<FailureId, { state: GameState; fails: SeasonPlan; passes: SeasonPlan }> {
  const base = exploreAll(newGame(quietSeed(2)));
  const harvest = patch(base, {
    turn: 2,
    stock: { ...base.stock, larder: 3 },
    fields: base.fields.map((f) => (f.hex === homeField ? { ...f, sown: 20, tended: 20 } : f)),
  });
  const farm = { task: 'farm', hex: homeField } as const;
  const danger = patch(base, { regions: base.regions.map((r) => (r.id === dangerRegion ? { ...r, status: 'threatened' } : r)) });
  const frame = learn(atStage(base, 'frame'), 'carpentry');
  const mismatch = patch(frame, {
    design: { ...frame.design, hull_length: 250 },
    built: { ...frame.built, frame: 673 },
    passed: [],
    stock: { ...frame.stock, beams: 50 },
  });
  return {
    food_out: { state: harvest, fails: plan(), passes: plan({ shem: farm, ham: farm }) },
    member_in_danger: {
      state: danger,
      fails: plan({ shem: { task: 'fell', hex: dangerForest } }),
      passes: plan({ shem: { task: 'fell', hex: homeForest } }),
    },
    design_mismatch: { state: mismatch, fails: plan({ shem: { task: 'join', hex: map.ark } }), passes: plan() },
    unity_lost: { state: patch(base, { unity: 4 }), fails: plan({}, { worship: 'none', rest: false }), passes: plan() },
  };
}

async function started(seed = 5): Promise<{ controller: Controller; stores: SaveStores }> {
  const stores = memorySaveStores();
  const controller = await newController(stores, seed);
  return { controller, stores };
}

function counter(controller: Controller): { calls: () => number } {
  let n = 0;
  controller.subscribe(() => {
    n += 1;
  });
  return { calls: () => n };
}

describe('controller: starting', () => {
  it('without a save and without hooks there is no campaign; every query returns null', async () => {
    const controller = await createController({ stores: memorySaveStores() });
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: null });
    expect(controller.view()).toBeNull();
    expect(controller.forecast()).toBeNull();
    expect(controller.checkOrder('noah', { task: 'stay' })).toBeNull();
    expect(controller.restoreYears()).toBeNull();
    expect(controller.available()).toEqual(['new_campaign', 'load_save', 'delete_save']);
    expect(await controller.dispatch({ type: 'end_season' })).toEqual({ ok: false, refusal: 'no_campaign' });
    expect(await controller.dispatch({ type: 'load_save' })).toEqual({ ok: false, refusal: 'no_save' });
  });

  it('a new campaign from a seed is the simulation`s new campaign, saved at once', async () => {
    const stores = memorySaveStores();
    const controller = await createController({ stores });
    expect(await controller.dispatch({ type: 'new_campaign', seed: 42 })).toEqual({ ok: true });
    await controller.flush();
    expect(await stores.campaign.load()).toBe(serializeCampaign(newCampaign(42)));
    expect(controller.status()).toEqual({ kind: 'playing' });
    expect(controller.view()?.turn).toBe(0);
    expect(controller.plan()).toEqual(emptyPlan());
    // The commission is the report of turn 0.
    expect(controller.report()).toEqual({ entries: newCampaign(42).current.lastReport, events: newCampaign(42).current.lastEvents, failure: null });
  });

  it('a second new campaign needs the explicit replace; a seed that is not a number is refused', async () => {
    const { controller } = await started();
    expect(await controller.dispatch({ type: 'new_campaign', seed: 9 })).toEqual({ ok: false, refusal: 'replace_needed' });
    expect(await controller.dispatch({ type: 'new_campaign', seed: Number.NaN, replace: true })).toEqual({ ok: false, refusal: 'invalid_seed' });
    // Without the stored game's token the new game runs in memory and the stored one stays, with a notice.
    expect(await controller.dispatch({ type: 'new_campaign', seed: 9, replace: true })).toEqual({ ok: true, notice: 'save_conflict' });
    expect(controller.saving()).toBe('conflict');
    expect(await controller.dispatch({ type: 'new_campaign', seed: 10, replace: true, token: storedToken(controller) })).toEqual({ ok: true });
    await controller.flush();
    expect(controller.saving()).toBe('ok');
  });

  it('?fixture= opens a fixture that comes with a plan for its season with that plan, and every other fixture with an empty plan', async () => {
    for (const name of FIXTURES) {
      const controller = await createController({ stores: pair(switchableStore(() => false, null), switchableStore(() => false, null)), fixture: name });
      const given = fixturePlan(name);
      expect(controller.plan(), name).toEqual(given ?? emptyPlan());
      // Opening a fixture gives no order: the last season's plan stays empty too (the interface asks for a stroke only at an order given).
      expect(controller.lastPlan(), name).toBeNull();
    }
    expect(fixturePlan('stage_end')).not.toBeNull();
    expect(fixturePlan('lamech')).not.toBeNull();
    for (const name of FIXTURES.filter((one) => one !== 'stage_end' && one !== 'lamech')) expect(fixturePlan(name), name).toBeNull();
  });

  it('?fixture= starts from a fixture on a slot of its own: the player`s save is neither read nor written', async () => {
    for (const name of FIXTURES) expect(isFixtureName(name)).toBe(true);
    expect(isFixtureName('nonsense')).toBe(false);
    const saved = serializeCampaign(newCampaign(30));
    const campaign = switchableStore(() => false, saved);
    const plan = switchableStore(() => false, null);
    const controller = await createController({ stores: pair(campaign, plan), fixture: 'midgame' });
    expect(controller.view()?.turn).toBe(fixtureCampaign('midgame').current.turn);
    expect(controller.saving()).toBe('ok');
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.dispatch({ type: 'new_campaign', seed: 3, replace: true });
    await controller.dispatch({ type: 'delete_save' });
    await controller.flush();
    expect(campaign.calls + plan.calls).toBe(0);
    expect(campaign.text).toBe(saved);
  });

  it('?seed= never replaces a stored campaign; it is the seed of the next new campaign, once', async () => {
    const saved = serializeCampaign(newCampaign(30));
    const stores = memorySaveStores(saved);
    const controller = await createController({ stores, seed: 99 });
    expect(controller.status()).toEqual({ kind: 'playing' });
    expect(controller.view()).toEqual(playerViewOf(newCampaign(30)));
    await controller.flush();
    expect(await stores.campaign.load()).toBe(saved);

    const empty = memorySaveStores();
    const fresh = await createController({ stores: empty, seed: 99 });
    expect(fresh.status()).toEqual({ kind: 'no_campaign', notice: null });
    expect(await fresh.dispatch({ type: 'new_campaign' })).toEqual({ ok: true });
    await fresh.flush();
    expect(await empty.campaign.load()).toBe(serializeCampaign(newCampaign(99)));
    // Used once: the next new campaign needs a seed of its own.
    expect(await fresh.dispatch({ type: 'new_campaign', replace: true })).toEqual({ ok: false, refusal: 'invalid_seed' });
  });

  it('randomSeed draws whole numbers from the platform', () => {
    const seeds = Array.from({ length: 20 }, () => randomSeed());
    for (const seed of seeds) expect(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32).toBe(true);
    expect(new Set(seeds).size).toBeGreaterThan(1);
  });
});

describe('controller: a whole campaign through actions', () => {
  it('plays from the late fixture to the end with the reference plans, as referenceSeason does', async () => {
    const stores = memorySaveStores();
    const controller = await createController({ stores, campaign: fixtureCampaign('late') });
    let parallel: Campaign = fixtureCampaign('late');
    let seasons = 0;
    while (controller.status().kind === 'playing') {
      await referenceThroughActions(controller, stores);
      const result = referenceSeason(parallel);
      if (!result.ok) throw new Error('the reference game failed');
      parallel = result.campaign;
      await controller.flush();
      expect(await stores.campaign.load()).toBe(serializeCampaign(parallel));
      expect(controller.report().entries).toEqual(result.report);
      expect(controller.report().events).toEqual(result.events);
      // Decision 123: a new plan is emptyPlan() with the skill in focus kept until it is learned.
      expect(controller.plan()).toEqual(seasonPlan(parallel, controller.lastPlan()));
      expect({ ...controller.plan(), focusSkill: null }).toEqual(emptyPlan());
      seasons += 1;
      if (seasons > 100) throw new Error('no end');
    }
    expect(controller.status()).toEqual({ kind: 'complete' });
    expect(serializeCampaign(parallel)).toBe(serializeCampaign(fixtureCampaign('complete')));
    expect(controller.available()).toEqual(['return_to_year', 'new_campaign', 'load_save', 'delete_save']);
    expect(await controller.dispatch({ type: 'end_season' })).toEqual({ ok: false, refusal: 'campaign_complete' });
    expect(await controller.dispatch({ type: 'set_rest', on: true })).toEqual({ ok: false, refusal: 'campaign_complete' });
    expect(await controller.dispatch({ type: 'restart_season' })).toEqual({ ok: false, refusal: 'campaign_complete' });
    // Returning to an earlier year is still possible, and discards the completed state only when the player says so.
    const years = controller.restoreYears()!;
    const last = years[years.length - 1]!;
    expect(await controller.dispatch({ type: 'return_to_year', year: last })).toEqual({ ok: false, refusal: 'save_conflict' });
    expect(controller.status()).toEqual({ kind: 'complete' });
    expect(controller.stored()).toMatchObject({ state: 'present', kind: 'ours', turn: parallel.current.turn });
    expect(await controller.dispatch({ type: 'return_to_year', year: last, token: storedToken(controller) })).toEqual({ ok: true });
    expect(controller.status()).toEqual({ kind: 'playing' });
  });
});

describe('controller: determinism and saving', () => {
  async function play(seed: number, seasons: number, reloadAt: number | null): Promise<string> {
    const stores = memorySaveStores();
    let controller = await newController(stores, seed);
    for (let i = 0; i < seasons; i++) {
      if (i === reloadAt) {
        // A plan half made, then a reload: the new controller reads the slot.
        const campaign = await storedCampaign(stores);
        const turn = referenceTurn(campaign.current);
        await controller.dispatch({ type: 'set_worship', format: turn.plan.worship, topic: turn.plan.prepareTopic });
        const first = Object.entries(turn.plan.orders)[0];
        if (first) await controller.dispatch({ type: 'set_order', member: first[0] as 'noah', order: first[1] });
        const before = controller.plan();
        await controller.flush();
        controller = await createController({ stores });
        expect(controller.plan()).toEqual(before);
      }
      await referenceThroughActions(controller, stores);
    }
    await controller.flush();
    return (await stores.campaign.load())!;
  }

  it('the same seed and the same actions give the same bytes, with and without a reload in the middle', async () => {
    const plain = await play(11, 9, null);
    expect(await play(11, 9, null)).toBe(plain);
    expect(await play(11, 9, 4)).toBe(plain);
    expect(await play(11, 9, 0)).toBe(plain);
    expect(await play(12, 9, null)).not.toBe(plain);
  });

  it('a plan in the making survives a reload; a plan for another season or a broken one is dropped silently', async () => {
    const stores = memorySaveStores();
    const controller = await newController(stores, 3);
    await controller.dispatch({ type: 'set_worship', format: 'prepare', topic: 'ridicule' });
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.dispatch({ type: 'set_order', member: 'shem', order: { task: 'fell', hex: homeForest } });
    await controller.flush();
    const made = controller.plan();
    const again = await createController({ stores });
    expect(again.plan()).toEqual(made);
    expect(again.plan().orders.shem).toEqual({ task: 'fell', hex: homeForest });

    const stored = JSON.parse((await stores.plan.load())!) as { turn: number };
    await stores.plan.save(JSON.stringify({ ...stored, turn: stored.turn + 1 }));
    expect((await createController({ stores })).plan()).toEqual(emptyPlan());
    await stores.plan.save('{"broken');
    expect((await createController({ stores })).plan()).toEqual(emptyPlan());
    await stores.plan.save(JSON.stringify({ ...stored, plan: { ...made, orders: { shem: { task: 'fly', hex: 1 } } } }));
    expect((await createController({ stores })).plan()).toEqual(emptyPlan());
  });

  it('an order that no longer fits when the plan is read back is dropped, the rest is kept', async () => {
    const stores = memorySaveStores();
    const controller = await newController(stores, 3);
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.flush();
    const stored = JSON.parse((await stores.plan.load())!) as { plan: SeasonPlan };
    const far = map.hexes.findIndex((_, i) => controller.view()!.explored[i] === 0 && controller.checkOrder('ham', { task: 'explore', hex: i })?.ok === false);
    await stores.plan.save(JSON.stringify({ ...stored, plan: { ...stored.plan, orders: { ham: { task: 'explore', hex: far } } } }));
    const again = await createController({ stores });
    expect(again.plan().rest).toBe(true);
    expect(again.plan().orders).toEqual({});
  });

  it('a broken save is kept and reported; nothing overwrites it until a new campaign replaces it', async () => {
    const stores = memorySaveStores('{"formatVersion": 3, "current": ', '{"plan":1}');
    const controller = await createController({ stores, seed: 4 });
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: 'save_unreadable' });
    expect(controller.view()).toBeNull();
    await controller.flush();
    expect(await stores.campaign.load()).toBe('{"formatVersion": 3, "current": ');
    expect(await stores.plan.load()).toBe('{"plan":1}');
    expect(controller.stored()).toEqual({ state: 'present', token: tokenOf('{"formatVersion": 3, "current": '), kind: 'unreadable' });
    // Without the token the new game runs in memory and the unreadable text stays.
    expect(await controller.dispatch({ type: 'new_campaign', seed: 4 })).toEqual({ ok: true, notice: 'save_unreadable' });
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: false, refusal: 'save_unreadable' });
    await controller.flush();
    expect(await stores.campaign.load()).toBe('{"formatVersion": 3, "current": ');
    expect(controller.saving()).toBe('conflict');
    expect(await controller.dispatch({ type: 'new_campaign', seed: 4, replace: true, token: storedToken(controller) })).toEqual({ ok: true });
    await controller.flush();
    expect(await stores.campaign.load()).toBe(serializeCampaign(newCampaign(4)));
  });

  it('a save of a newer format is kept and reported as newer', async () => {
    const newer = JSON.stringify({ ...JSON.parse(serializeCampaign(newCampaign(1))), formatVersion: FORMAT_VERSION + 1 });
    const stores = memorySaveStores(newer);
    const controller = await createController({ stores });
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: 'save_newer' });
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.flush();
    expect(await stores.campaign.load()).toBe(newer);
    expect(controller.stored()).toMatchObject({ state: 'present', kind: 'newer' });
    // Deleting is the player's other explicit way out, with the token of what is stored.
    expect(await controller.dispatch({ type: 'delete_save' })).toEqual({ ok: false, refusal: 'save_conflict' });
    expect(await controller.dispatch({ type: 'delete_save', token: storedToken(controller) })).toEqual({ ok: true });
    await controller.flush();
    expect(await stores.campaign.load()).toBeNull();
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: null });
  });

  it('a readable save is loaded and not written again until it changes', async () => {
    const stores = memorySaveStores();
    const first = await newController(stores, 8);
    await referenceThroughActions(first, stores);
    await first.flush();
    const text = (await stores.campaign.load())!;
    const second = await createController({ stores });
    expect(second.status()).toEqual({ kind: 'playing' });
    expect(second.view()).toEqual(first.view());
    await second.dispatch({ type: 'set_rest', on: true });
    await second.flush();
    expect(await stores.campaign.load()).toBe(text);
    // Older formats: tests/unit/app/slot.test.ts.
  });

  it('storage that is not available does not stop play', async () => {
    const stores = pair(brokenStore(), brokenStore());
    const controller = await createController({ stores, seed: 6 });
    expect(controller.saving()).toBe('unavailable');
    expect(controller.status()).toEqual({ kind: 'no_campaign', notice: null });
    // Nothing is written while the slot is unknown, so the new campaign needs no replace.
    expect(await controller.dispatch({ type: 'new_campaign' })).toEqual({ ok: true });
    expect(controller.status()).toEqual({ kind: 'playing' });
    const before = controller.view()!.turn;
    const turn = referenceTurn(newCampaign(6).current);
    await applyPlan(controller, turn.plan);
    expect(await controller.dispatch({ type: 'end_season' })).toEqual({ ok: true });
    await controller.flush();
    expect(controller.view()!.turn).toBe(before + 1);
    expect(controller.saving()).toBe('unavailable');
    // Reading the slot again fails, and the campaign in memory stays.
    expect(await controller.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: false, refusal: 'save_unreachable' });
    expect(controller.view()!.turn).toBe(before + 1);
  });

  it('storage that comes back is used again, and listeners hear of the change', async () => {
    let failing = true;
    const inner = memorySaveStore();
    const flaky = {
      load: () => inner.load(),
      save: (text: string) => (failing ? Promise.reject(new Error('quota')) : inner.save(text)),
      clear: () => inner.clear(),
      replace: (expected: string | null, next: string | null) =>
        failing ? Promise.reject(new Error('quota')) : inner.replace(expected, next),
    };
    const controller = await newController(pair(flaky, memorySaveStore()), 2);
    await controller.flush();
    expect(controller.saving()).toBe('unavailable');
    const listener = vi.fn();
    controller.subscribe(listener);
    failing = false;
    await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
    await controller.flush();
    expect(controller.saving()).toBe('ok');
    // Once for the design change; the change of the saving status is told with it or right after it.
    expect(listener.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(listener.mock.calls.length).toBeLessThanOrEqual(2);
    expect(await inner.load()).not.toBeNull();
  });

  it('writes are serialized: a slow write is never overtaken, and the last state wins', async () => {
    const log: string[] = [];
    const campaignStore = slowStore(log, 'campaign');
    const planStore = slowStore(log, 'plan');
    const controller = await createController({ stores: pair(campaignStore, planStore) });
    const release = async (): Promise<void> => {
      for (let i = 0; i < 10 && log.filter((l) => l.startsWith('start')).length > log.filter((l) => l.startsWith('end')).length; i++) {
        campaignStore.release();
        planStore.release();
        await Promise.resolve();
        await new Promise((resolve) => setImmediate(resolve));
      }
    };
    // A new game waits for its write (its result says whether it was saved).
    const started = controller.dispatch({ type: 'new_campaign', seed: 1 });
    await new Promise((resolve) => setImmediate(resolve));
    await release();
    expect(await started).toEqual({ ok: true });
    log.length = 0;
    // A design change writes the campaign, slowly; the plan changes after it wait.
    await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.dispatch({ type: 'set_worship', format: 'account', topic: null });
    await controller.dispatch({ type: 'set_order', member: 'shem', order: { task: 'fell', hex: homeForest } });
    // One write runs; the others wait.
    expect(log.filter((l) => l.startsWith('start'))).toHaveLength(1);
    await release();
    await controller.flush();
    // The changed campaign, then only the latest plan: the plans between were overtaken while the first write ran.
    expect(log.length).toBe(4);
    // Never two writes at once: every start is followed by its end before the next start.
    for (let i = 0; i < log.length; i += 2) {
      expect(log[i]!.startsWith('start')).toBe(true);
      expect(log[i + 1]!.replace('end', 'start')).toBe(log[i]);
    }
    const stored = JSON.parse(planStore.text!) as { plan: SeasonPlan };
    expect(stored.plan).toEqual(controller.plan());
    expect(stored.plan.orders.shem).toEqual({ task: 'fell', hex: homeForest });
    const door = changeDesign(newCampaign(1), 'door', { door_position: 'side' });
    expect(door.ok && campaignStore.text === serializeCampaign(door.campaign)).toBe(true);
  });
});

describe('controller: the plan', () => {
  it('refuses an order the simulation refuses, and keeps it out of the plan', async () => {
    const { controller } = await started();
    const listener = counter(controller);
    const unexplored = controller.view()!.explored.findIndex((e, i) => e === 0 && map.hexes[i]!.terrain === 'forest');
    expect(await controller.dispatch({ type: 'set_order', member: 'shem', order: { task: 'fell', hex: unexplored } })).toEqual({
      ok: false,
      refusal: 'unexplored',
    });
    expect(await controller.dispatch({ type: 'set_order', member: 'shem', order: { task: 'join', hex: map.ark } })).toMatchObject({ ok: false });
    expect(await controller.dispatch({ type: 'set_order', member: 'nobody' as 'shem', order: { task: 'stay' } })).toEqual({
      ok: false,
      refusal: 'unknown_member',
    });
    expect(await controller.dispatch({ type: 'set_order', member: 'shem', order: { task: 'dig', hex: 3 } as never })).toEqual({
      ok: false,
      refusal: 'invalid_order',
    });
    expect(controller.plan()).toEqual(emptyPlan());
    expect(listener.calls()).toBe(0);
  });

  it('the refusal of an order is the one checkOrder gives', async () => {
    const { controller } = await started();
    const order = { task: 'farm', hex: map.settlementFields[0]! } as const;
    const check = controller.checkOrder('ham', order)!;
    expect(check.ok).toBe(false);
    const result = await controller.dispatch({ type: 'set_order', member: 'ham', order });
    expect(result).toEqual({ ok: false, refusal: check.ok ? null : check.reason });
  });

  it('sets, replaces and clears orders and settings; talk, comfort and an unavailable focus are refused', async () => {
    const { controller } = await started();
    const listener = counter(controller);
    expect(await controller.dispatch({ type: 'set_order', member: 'shem', order: { task: 'fell', hex: homeForest } })).toEqual({ ok: true });
    expect(await controller.dispatch({ type: 'set_order', member: 'noah', order: { task: 'stay' } })).toEqual({ ok: true });
    expect(Object.keys(controller.plan().orders)).toEqual(['noah', 'shem']);
    expect(await controller.dispatch({ type: 'clear_order', member: 'shem' })).toEqual({ ok: true });
    expect(controller.plan().orders).toEqual({ noah: { task: 'stay' } });
    expect(await controller.dispatch({ type: 'set_worship', format: 'retell', topic: 'violence' })).toEqual({ ok: true });
    expect(controller.plan().prepareTopic).toBeNull();
    expect(await controller.dispatch({ type: 'set_worship', format: 'prepare', topic: 'violence' })).toEqual({ ok: true });
    expect(controller.plan().prepareTopic).toBe('violence');
    expect(await controller.dispatch({ type: 'set_worship', format: 'chant' as 'none', topic: null })).toEqual({ ok: false, refusal: 'invalid_setting' });
    expect(await controller.dispatch({ type: 'set_talk', on: true })).toEqual({ ok: false, refusal: 'talk_not_possible' });
    expect(await controller.dispatch({ type: 'set_comfort', on: true })).toEqual({ ok: false, refusal: 'comfort_not_possible' });
    const skills = controller.skillStatus()!;
    const locked = skills.find((s) => !s.canFocus)!;
    const open = skills.find((s) => s.canFocus)!;
    expect(await controller.dispatch({ type: 'set_focus', skill: locked.skill })).toEqual({ ok: false, refusal: 'skill_not_focusable' });
    expect(await controller.dispatch({ type: 'set_focus', skill: open.skill })).toEqual({ ok: true });
    expect(controller.plan().focusSkill).toBe(open.skill);
    // Six changing actions: two orders, a clear, two worship settings, the focus.
    expect(listener.calls()).toBe(6);
    // The same value again changes nothing and tells nobody.
    expect(await controller.dispatch({ type: 'set_focus', skill: open.skill })).toEqual({ ok: true });
    expect(await controller.dispatch({ type: 'clear_order', member: 'ham' })).toEqual({ ok: true });
    expect(listener.calls()).toBe(6);
    // The forecast is for the plan as it stands.
    expect(controller.forecast()!.outputs.find((o) => o.member === 'noah')?.task).toBe('stay');
  });

  it('listeners are called once per changing action, after it and never during it, and can unsubscribe', async () => {
    const { controller } = await started();
    const seen: number[] = [];
    const off = controller.subscribe(() => seen.push(controller.view()!.turn));
    const turn = referenceTurn(newCampaign(5).current);
    await applyPlan(controller, turn.plan);
    const before = seen.length;
    await controller.dispatch({ type: 'end_season' });
    expect(seen.slice(before)).toEqual([1]);
    await controller.dispatch({ type: 'end_season' });
    expect(seen.slice(before)).toEqual([1, 2]);
    off();
    await controller.dispatch({ type: 'end_season' });
    expect(seen.slice(before)).toEqual([1, 2]);
  });

  it('a design change takes effect at once and is saved; a refused one changes nothing', async () => {
    const { controller, stores } = await started();
    const listener = counter(controller);
    expect(await controller.dispatch({ type: 'set_design', section: 'hull', values: { hull_length: 300 } })).toEqual({ ok: true });
    expect(controller.view()!.design.hull_length).toBe(300);
    await controller.flush();
    expect((await storedCampaign(stores)).current.design.hull_length).toBe(300);
    expect(await controller.dispatch({ type: 'set_design', section: 'hull', values: { hull_length: 301 as 300 } })).toEqual({
      ok: false,
      refusal: 'invalid_value',
    });
    expect(listener.calls()).toBe(1);
  });

  it('restarting by hand discards the season`s design changes and keeps the plan', async () => {
    const { controller } = await started();
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.dispatch({ type: 'set_design', section: 'hull', values: { hull_length: 250 } });
    expect(await controller.dispatch({ type: 'restart_season' })).toEqual({ ok: true });
    expect(controller.view()!.design.hull_length).toBeNull();
    expect(controller.plan().rest).toBe(true);
  });

  it('returns to the start of an earlier year; a year without a restore point is refused', async () => {
    const { controller, stores } = await started(13);
    for (let i = 0; i < 5; i++) await referenceThroughActions(controller, stores);
    expect(controller.restoreYears()).toEqual([1, 2]);
    expect(await controller.dispatch({ type: 'return_to_year', year: 3 })).toEqual({ ok: false, refusal: 'no_restore_point' });
    await controller.dispatch({ type: 'set_rest', on: true });
    expect(await controller.dispatch({ type: 'return_to_year', year: 1 })).toEqual({ ok: true });
    expect(controller.view()!.turn).toBe(0);
    expect(controller.plan()).toEqual(emptyPlan());
    await controller.flush();
    expect(await stores.campaign.load()).toBe(serializeCampaign(newCampaign(13)));
  });
});

describe('controller: failures (section 15)', () => {
  for (const [id, c] of Object.entries(failureCases()) as [FailureId, ReturnType<typeof failureCases>[FailureId]][]) {
    it(`${id}: keeps the campaign, allows only restart and return, then the changed plan passes`, async () => {
      const stores = memorySaveStores();
      const campaign = campaignFromState(c.state);
      const controller = await createController({ stores, campaign });
      await applyPlan(controller, c.fails);
      await controller.flush();
      const before = await stores.campaign.load();
      const viewBefore = controller.view();
      const listener = counter(controller);

      expect(await controller.dispatch({ type: 'end_season' })).toEqual({ ok: true });
      expect(listener.calls()).toBe(1);
      expect(controller.status()).toEqual({ kind: 'failed', failure: id });
      expect(controller.report().failure?.id).toBe(id);
      expect(controller.report().entries).toEqual([]);
      expect(controller.view()).toBe(viewBefore);
      await controller.flush();
      expect(await stores.campaign.load()).toBe(before);

      expect(controller.available()).toEqual(['restart_season', 'return_to_year', 'new_campaign', 'load_save', 'delete_save']);
      for (const action of [
        { type: 'end_season' },
        { type: 'set_rest', on: false },
        { type: 'set_order', member: 'noah', order: { task: 'stay' } },
        { type: 'set_design', section: 'door', values: { door_position: 'side' } },
      ] as const) {
        expect(await controller.dispatch(action)).toEqual({ ok: false, refusal: 'season_failed' });
      }
      expect(listener.calls()).toBe(1);

      expect(await controller.dispatch({ type: 'restart_season' })).toEqual({ ok: true });
      expect(controller.status()).toEqual({ kind: 'playing' });
      expect(controller.report().failure).toBeNull();
      // The same plan fails again (section 15); the changed plan passes.
      expect(await controller.dispatch({ type: 'end_season' })).toEqual({ ok: true });
      expect(controller.status()).toEqual({ kind: 'failed', failure: id });
      expect(await controller.dispatch({ type: 'return_to_year', year: 1 })).toEqual({ ok: true });
      expect(controller.status()).toEqual({ kind: 'playing' });
      await applyPlan(controller, c.passes);
      expect(await controller.dispatch({ type: 'end_season' })).toEqual({ ok: true });
      expect(controller.status()).toEqual({ kind: 'playing' });
      expect(controller.view()!.turn).toBe(c.state.turn + 1);
    });
  }

  it('design changes made in the failed season are kept by the restart after a failure', async () => {
    const c = failureCases().unity_lost;
    const controller = await createController({ stores: memorySaveStores(), campaign: campaignFromState(c.state) });
    await applyPlan(controller, c.fails);
    await controller.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'end' } });
    await controller.dispatch({ type: 'end_season' });
    expect(controller.status().kind).toBe('failed');
    await controller.dispatch({ type: 'restart_season' });
    expect(controller.view()!.design.door_position).toBe('end');
    // Restarting by hand afterwards discards it.
    await controller.dispatch({ type: 'restart_season' });
    expect(controller.view()!.design.door_position).toBeNull();
  });
});

describe('controller: hidden values stay inside', () => {
  const forbidden = new Set(HIDDEN_PROPERTIES);

  function assertNothingHidden(value: unknown, where: string): void {
    walk(value, (key, item) => {
      expect(forbidden.has(key), `${where}: ${key}`).toBe(false);
      expect(key, where).not.toBe('seed');
      if (key === 'unity') expect(typeof item, `${where}: unity`).toBe('string');
      if (key === 'violence') expect(typeof item, `${where}: violence`).toBe('boolean');
    });
  }

  async function everything(controller: Controller, where: string): Promise<void> {
    const view = controller.view()!;
    const hex = view.members[0]!.position;
    const outputs = {
      view,
      report: controller.report(),
      plan: controller.plan(),
      status: controller.status(),
      checkOrder: controller.checkOrder('shem', { task: 'fell', hex: homeForest }),
      ordersAt: map.hexes.map((_, i) => controller.ordersAt('shem', i)),
      outlookAt: controller.outlookAt('shem', { task: 'fell', hex: homeForest }),
      forecast: controller.forecast(),
      skillStatus: controller.skillStatus(),
      stageStatus: controller.stageStatus(),
      designNeeded: controller.designNeeded(),
      comfortPossible: controller.comfortPossible(),
      talkPossible: controller.talkPossible(),
      unityWord: controller.unityWord(),
      restoreYears: controller.restoreYears(),
      pathTo: controller.pathTo(homeForest),
      isThreatened: controller.isThreatened(hex),
    };
    assertNothingHidden(outputs, where);
    // Results of actions carry ids only.
    assertNothingHidden(await controller.dispatch({ type: 'set_talk', on: true }), where);
  }

  it('in every fixture, after a season and after a failure', async () => {
    for (const fixture of FIXTURES) {
      const stores = memorySaveStores();
      const controller = await createController({ stores, campaign: fixtureCampaign(fixture) });
      await everything(controller, fixture);
      if (controller.status().kind === 'playing') {
        await referenceThroughActions(controller, stores);
        await everything(controller, `${fixture} + 1`);
      }
    }
    const c = failureCases().member_in_danger;
    const controller = await createController({ stores: memorySaveStores(), campaign: campaignFromState(c.state) });
    await applyPlan(controller, c.fails);
    await controller.dispatch({ type: 'end_season' });
    await everything(controller, 'failed');
  });
});

describe('controller: ids', () => {
  it('its refusal ids are new ids, lowercase words joined by _, and do not clash with the simulation`s', () => {
    const simulation = new Set<string>([...REFUSAL_REASONS, ...DESIGN_REFUSALS, ...SEASON_REFUSALS]);
    for (const id of CONTROLLER_REFUSALS) {
      expect(id).toMatch(/^[a-z]+(_[a-z]+)*$/);
      expect(simulation.has(id)).toBe(false);
    }
    expect(new Set(CONTROLLER_REFUSALS).size).toBe(CONTROLLER_REFUSALS.length);
    expect(new Set(ACTION_TYPES).size).toBe(ACTION_TYPES.length);
  });

  it('the state the controller saves survives a JSON round trip', async () => {
    const { controller, stores } = await started(21);
    await referenceThroughActions(controller, stores);
    await controller.flush();
    const text = (await stores.campaign.load())!;
    expect(JSON.stringify(JSON.parse(text))).toBe(text);
    const planText = (await stores.plan.load())!;
    expect(JSON.stringify(JSON.parse(planText))).toBe(planText);
  });
});
