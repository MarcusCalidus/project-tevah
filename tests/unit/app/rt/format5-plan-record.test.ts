import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { memorySaveStore } from '../../../../src/app/controller/store.ts';
import type { SaveStore, SaveStores } from '../../../../src/app/controller/store.ts';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { rtSaves } from '../../../../src/sim/index.ts';
import { harness, started, stepThrough } from './helpers.ts';

/*
 * Step 32a: the real format-5 save of the published turn-based game (tag v1-turn-based), with its plan
 * record, in the slot of the controller in real time. The game is carried over and played; the plan
 * record is never written or deleted and keeps its bytes, and what it holds changes nothing (the shared
 * slot loads it with each read, and the controller drops it); the old campaign text is kept as it was
 * before the first write in format 6 (rules section 18). How the save was made: tests/unit/sim/saves/README.md.
 */

const SAVE_5 = readFileSync(new URL('../../sim/saves/format5-seed11-turn17.json', import.meta.url), 'utf8');
const PLAN_5 = readFileSync(new URL('../../sim/saves/format5-seed11-turn17.plan.json', import.meta.url), 'utf8');

/** The controller started on the save with `planText` in the plan record, played a season on and paused; every call on the plan record counted. */
async function play(planText: string | null) {
  const h = harness({ campaignText: SAVE_5 });
  const plan = memorySaveStore(planText);
  const calls: string[] = [];
  const watched: SaveStore = {
    load: () => (calls.push('load'), plan.load()),
    save: (text) => (calls.push('save'), plan.save(text)),
    clear: () => (calls.push('clear'), plan.clear()),
    replace: (expected, next) => (calls.push('replace'), plan.replace(expected, next)),
  };
  const stores = h.deps.stores;
  const deps = {
    ...h.deps,
    stores: {
      ...stores,
      plan: watched,
      replacePlan: (campaign: string | null, next: string | null) => (calls.push('replacePlan'), stores.replacePlan(campaign, next)),
    } satisfies SaveStores,
  };
  const c = await started({ ...h, deps });
  const first = c.view()?.tick;
  await stepThrough(c, SEASON_TICKS);
  await c.dispatch({ type: 'pause' });
  await c.flush();
  return { h, c, first, calls, plan, writes: [...h.writes] };
}

describe('a real format-5 save with its plan record, in the slot of the controller in real time', () => {
  it('carries the game over and plays it; the old campaign text is kept as it was before the first write', async () => {
    const { h, c, first } = await play(PLAN_5);
    expect(first).toBe(17 * SEASON_TICKS);
    expect(c.view()?.tick).toBe(18 * SEASON_TICKS);
    const stored = h.campaign.peek() ?? '';
    const loaded = rtSaves.loadRtCampaign(stored);
    expect(loaded.ok && loaded.carriedOver).toBe(false);
    expect(loaded.ok && loaded.campaign.formatVersion).toBe(6);
    expect(h.kept.texts).toContain(SAVE_5);
  });

  it('never writes or deletes the plan record, which keeps its bytes; what it holds changes nothing the controller does or writes', async () => {
    const withPlan = await play(PLAN_5);
    // The shared save slot (src/app/controller/slot.ts) loads the plan record with every read of the slot and the controller in
    // real time drops what it gets: loads, and nothing else.
    expect(withPlan.calls.length).toBeGreaterThan(0);
    expect(withPlan.writes.length).toBeGreaterThan(0);
    expect(withPlan.calls.every((call) => call === 'load')).toBe(true);
    expect(withPlan.plan.peek()).toBe(PLAN_5);
    expect(PLAN_5).toBe(readFileSync(new URL('../../sim/saves/format5-seed11-turn17.plan.json', import.meta.url), 'utf8'));
    // With no plan record, or one that is not a plan at all, the controller writes the same texts and shows the same game.
    for (const other of [null, 'not a plan', PLAN_5.replace('"turn":17', '"turn":3')]) {
      const run = await play(other);
      expect(run.writes).toEqual(withPlan.writes);
      expect(run.c.view()).toEqual(withPlan.c.view());
      expect(run.calls.every((call) => call === 'load')).toBe(true);
      expect(run.plan.peek()).toBe(other);
    }
  });
});
