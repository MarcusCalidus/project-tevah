import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createController, memorySaveStore, memorySaveStores } from '../../../src/app/controller/index.ts';
import { serializePlan } from '../../../src/app/controller/plan.ts';
import { MEMBERS, campaignFromState, deserializeCampaign, emptyPlan, getMap, newCampaign, referenceTurn, skillStatus } from '../../../src/sim/index.ts';
import type { Controller } from '../../../src/app/controller/index.ts';
import { exploreAll, learn, patch, quietSeed } from '../sim/helpers.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { applyPlan, newController, pair } from './helpers.ts';

/*
 * Decision 123 in the controller: every way a season's plan begins agrees. After a resolved season
 * the skill in focus stays until it is learned; a changed focus sticks; a season begun again keeps
 * the plan it had; "Same as last season" copies orders and leaves the focus alone; a return to a
 * year keeps the focus where it can be the focus then; a new campaign starts with none.
 */

const map = getMap();
const hew = { task: 'hew', hex: map.ark } as const;

async function endSeason(controller: Controller): Promise<void> {
  expect(await controller.dispatch({ type: 'end_season' })).toEqual({ ok: true });
}

describe('decision 123: the skill in focus stays from season to season', () => {
  it('carries over, a changed focus sticks, a cleared focus stays cleared; a new campaign starts with none', async () => {
    const controller = await newController(memorySaveStores(), 4);
    expect(controller.plan().focusSkill).toBeNull();
    await controller.dispatch({ type: 'set_focus', skill: 'felling_craft' });
    await endSeason(controller);
    expect(controller.plan()).toEqual({ ...emptyPlan(), focusSkill: 'felling_craft' });
    await endSeason(controller);
    expect(controller.plan().focusSkill).toBe('felling_craft');
    await controller.dispatch({ type: 'set_focus', skill: 'field_care' });
    await endSeason(controller);
    expect(controller.plan().focusSkill).toBe('field_care');
    await controller.dispatch({ type: 'set_focus', skill: null });
    await endSeason(controller);
    expect(controller.plan().focusSkill).toBeNull();
    expect(await controller.dispatch({ type: 'new_campaign', seed: 5, replace: true })).toMatchObject({ ok: true });
    expect(controller.plan()).toEqual(emptyPlan());
  });

  it('is dropped when the season learns it; the next skill is not chosen for the player', async () => {
    const base = learn(exploreAll(newGame(quietSeed(0))), 'carpentry');
    const state = patch(base, { skillPoints: { ...base.skillPoints, joinery: 13 }, stock: { ...base.stock, logs: 40 } });
    const controller = await createController({ stores: memorySaveStores(), campaign: campaignFromState(state) });
    await controller.dispatch({ type: 'set_focus', skill: 'joinery' });
    await controller.dispatch({ type: 'set_order', member: 'shem', order: hew });
    await endSeason(controller);
    expect(controller.view()!.skills.find((s) => s.skill === 'joinery')!.learned).toBe(true);
    expect(controller.view()!.skills.find((s) => s.skill === 'scaffolding')!.canFocus).toBe(true);
    expect(controller.plan().focusSkill).toBeNull();
  });

  it('a season begun again after "Not yet as commanded" keeps the failed plan, its focus included; so does a restart by hand', async () => {
    const state = patch(exploreAll(newGame(quietSeed(2))), { unity: 4 });
    const controller = await createController({ stores: memorySaveStores(), campaign: campaignFromState(state) });
    await controller.dispatch({ type: 'set_rest', on: false });
    await controller.dispatch({ type: 'set_focus', skill: 'tar_boiling' });
    await controller.dispatch({ type: 'end_season' });
    expect(controller.status()).toEqual({ kind: 'failed', failure: 'unity_lost' });
    const failed = controller.plan();
    await controller.dispatch({ type: 'restart_season' });
    expect(controller.plan()).toEqual(failed);
    expect(controller.plan().focusSkill).toBe('tar_boiling');
    // By hand, after a design change: the plan is kept as well.
    await controller.dispatch({ type: 'set_rest', on: true });
    await controller.dispatch({ type: 'set_design', section: 'hull', values: { hull_length: 250 } });
    await controller.dispatch({ type: 'restart_season' });
    expect(controller.plan().focusSkill).toBe('tar_boiling');
  });

  it('"Same as last season" copies the orders and leaves the focus as the new plan has it', async () => {
    const controller = await newController(memorySaveStores(), 8);
    const played = referenceTurn(newCampaign(8).current).plan;
    await applyPlan(controller, played);
    await endSeason(controller);
    const kept = controller.plan().focusSkill;
    expect(kept).toBe(played.focusSkill);
    // What the interface's button does: each order of the last plan that is still possible.
    const last = controller.lastPlan()!;
    for (const member of MEMBERS) {
      const order = last.orders[member];
      if (order && controller.checkOrder(member, order)?.ok) await controller.dispatch({ type: 'set_order', member, order });
    }
    expect(controller.plan().focusSkill).toBe(kept);
  });

  it('a return to an earlier year keeps the focus where it can be the focus in that year', async () => {
    const controller = await newController(memorySaveStores(), 9);
    await controller.dispatch({ type: 'set_focus', skill: 'felling_craft' });
    for (let k = 0; k < 4; k++) await endSeason(controller);
    expect(controller.view()!.year).toBe(2);
    expect(await controller.dispatch({ type: 'return_to_year', year: 1 })).toEqual({ ok: true });
    expect(controller.view()!.turn).toBe(0);
    expect(controller.plan()).toEqual({ ...emptyPlan(), focusSkill: 'felling_craft' });
  });

  it('an old save (format 4) loads with its stored plan and then plays by the new rule', async () => {
    const data = JSON.parse(readFileSync(new URL('../sim/saves/format4-seed7-complete.json', import.meta.url), 'utf8')) as Record<string, unknown> & {
      restorePoints: unknown[];
    };
    const state = data.restorePoints[2];
    const text = JSON.stringify({ formatVersion: 4, current: state, seasonStart: state, restorePoints: data.restorePoints.slice(0, 3) });
    const loaded = deserializeCampaign(text);
    if (!loaded.ok) throw new Error('unreadable');
    // The plan record as the published game wrote it: the plan in the making of that season.
    const open = skillStatus(loaded.campaign).find((k) => k.canFocus)!.skill;
    const stored = { ...referenceTurn(loaded.campaign.current).plan, focusSkill: open };
    const stores = pair(memorySaveStore(text), memorySaveStore(serializePlan(loaded.campaign, stored)));
    // The controller reads the stored game and its plan record at the start.
    const controller = await createController({ stores });
    expect(controller.status()).toEqual({ kind: 'playing' });
    expect(controller.view()!.turn).toBe(8);
    expect(controller.plan().focusSkill).toBe(open);
    for (const change of referenceTurn(loaded.campaign.current).design) await controller.dispatch({ type: 'set_design', section: change.section, values: change.values });
    await endSeason(controller);
    const learned = controller.view()!.skills.find((k) => k.skill === open)!.learned;
    expect(controller.plan()).toEqual({ ...emptyPlan(), focusSkill: learned ? null : open });
  });
});

