import { expect } from 'vitest';
import { MEMBERS, deserializeCampaign, referenceTurn } from '../../../src/sim/index.ts';
import type { Campaign, SeasonPlan } from '../../../src/sim/index.ts';
import { createController } from '../../../src/app/controller/index.ts';
import type { Controller, ReplaceResult, SaveStore, SaveStores } from '../../../src/app/controller/index.ts';

/** The campaign held in a save slot (the controller itself never hands it out). */
export async function storedCampaign(stores: SaveStores): Promise<Campaign> {
  const text = await stores.campaign.load();
  if (text === null) throw new Error('no campaign stored');
  const loaded = deserializeCampaign(text);
  if (!loaded.ok) throw new Error(`stored campaign unreadable: ${loaded.reason}`);
  return loaded.campaign;
}

/** Sets a whole plan through actions. Settings the controller refuses (not possible now) stay off, as the simulation would treat them. */
export async function applyPlan(controller: Controller, plan: SeasonPlan): Promise<void> {
  await controller.dispatch({ type: 'set_worship', format: plan.worship, topic: plan.prepareTopic });
  await controller.dispatch({ type: 'set_rest', on: plan.rest });
  await controller.dispatch({ type: 'set_talk', on: plan.talk });
  await controller.dispatch({ type: 'set_comfort', on: plan.comfort });
  await controller.dispatch({ type: 'set_focus', skill: plan.focusSkill });
  for (const member of MEMBERS) {
    const order = plan.orders[member];
    if (order) await controller.dispatch({ type: 'set_order', member, order });
    else await controller.dispatch({ type: 'clear_order', member });
  }
}

/** Plays one season as the reference strategy would, through actions only. */
export async function referenceThroughActions(controller: Controller, stores: SaveStores): Promise<void> {
  await controller.flush();
  const campaign = await storedCampaign(stores);
  const turn = referenceTurn(campaign.current);
  for (const change of turn.design) await controller.dispatch({ type: 'set_design', section: change.section, values: change.values });
  await applyPlan(controller, turn.plan);
  const result = await controller.dispatch({ type: 'end_season' });
  expect(result).toEqual({ ok: true });
}

/** A store whose writes wait until the test lets them finish; it records when each write starts and ends. */
export function slowStore(log: string[], name: string): SaveStore & { text: string | null; release(): void } {
  const waiting: (() => void)[] = [];
  const store = {
    text: null as string | null,
    load: () => Promise.resolve(store.text),
    save: (text: string) =>
      new Promise<void>((resolve) => {
        log.push(`start ${name} ${text.length}`);
        waiting.push(() => {
          store.text = text;
          log.push(`end ${name} ${text.length}`);
          resolve();
        });
      }),
    clear: () =>
      new Promise<void>((resolve) => {
        log.push(`start ${name} clear`);
        waiting.push(() => {
          store.text = null;
          log.push(`end ${name} clear`);
          resolve();
        });
      }),
    // The comparison is made when the write ends, together with the change: one step, as in a transaction.
    replace: (expected: string | null, next: string | null) =>
      new Promise<ReplaceResult>((resolve) => {
        log.push(`start ${name} ${next === null ? 'clear' : next.length}`);
        waiting.push(() => {
          log.push(`end ${name} ${next === null ? 'clear' : next.length}`);
          if (store.text !== expected) {
            resolve({ outcome: 'changed', current: store.text });
            return;
          }
          store.text = next;
          resolve({ outcome: 'written' });
        });
      }),
    release() {
      for (const next of waiting.splice(0)) next();
    },
  };
  return store;
}

/** A store on which every call fails, as in private mode or with a full quota. */
export function brokenStore(): SaveStore {
  const fail = () => Promise.reject(new Error('quota'));
  return { load: fail, save: fail, clear: fail, replace: fail };
}

/** Every key anywhere in a value, with the value under it. */
export function walk(value: unknown, visit: (key: string, value: unknown) => void): void {
  if (Array.isArray(value)) {
    for (const item of value) walk(item, visit);
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      visit(key, item);
      walk(item, visit);
    }
  }
}

/** A controller on these stores with a new campaign from a seed, started as the player would. */
export async function newController(stores: SaveStores, seed: number): Promise<Controller> {
  const controller = await createController({ stores });
  expect(await controller.dispatch({ type: 'new_campaign', seed, replace: true })).toEqual({ ok: true });
  return controller;
}

/** A store that fails while `failing()` says so, and otherwise keeps its text in memory. Counts its calls. */
export function switchableStore(failing: () => boolean, initial: string | null = null): SaveStore & { text: string | null; calls: number } {
  const store = {
    text: initial,
    calls: 0,
    load: () => {
      store.calls += 1;
      return failing() ? Promise.reject(new Error('unavailable')) : Promise.resolve(store.text);
    },
    save: (text: string) => {
      store.calls += 1;
      if (failing()) return Promise.reject(new Error('unavailable'));
      store.text = text;
      return Promise.resolve();
    },
    clear: () => {
      store.calls += 1;
      if (failing()) return Promise.reject(new Error('unavailable'));
      store.text = null;
      return Promise.resolve();
    },
    replace: (expected: string | null, next: string | null): Promise<ReplaceResult> => {
      store.calls += 1;
      if (failing()) return Promise.reject(new Error('unavailable'));
      if (store.text !== expected) return Promise.resolve({ outcome: 'changed', current: store.text });
      store.text = next;
      return Promise.resolve({ outcome: 'written' });
    },
  };
  return store;
}

/**
 * Two test stores as one slot. The plan write reads the campaign record and then writes the plan:
 * not one atomic step, which these single-writer tests do not need (`memorySaveStores` and the
 * IndexedDB store are atomic, and the tests with two writers use them).
 */
export function pair(campaign: SaveStore, plan: SaveStore): SaveStores {
  return {
    campaign,
    plan,
    replacePlan: async (expected: string | null, next: string | null): Promise<ReplaceResult> => {
      const current = await campaign.load();
      if (current !== expected) return { outcome: 'changed', current };
      await (next === null ? plan.clear() : plan.save(next));
      return { outcome: 'written' };
    },
  };
}

/** The token of what a controller says is stored, as a screen would take it from `stored()`. */
export function storedToken(controller: Controller): string | undefined {
  const stored = controller.stored();
  return stored.state === 'present' ? stored.token : undefined;
}
