import { describe, expect, it } from 'vitest';
import { createController, tokenOf } from '../../../src/app/controller/index.ts';
import type { Action, Controller, ReplaceResult, SaveStore, SaveStores } from '../../../src/app/controller/index.ts';
import { deserializeCampaign, fixtureCampaign, playerView, serializeCampaign } from '../../../src/sim/index.ts';

/*
 * A model-based test of the saves' invariant, not of cases: two controllers (two tabs) share one
 * store that fails reads and writes at seeded moments and recovers. Each issues a seeded sequence
 * of every action, with and without tokens; tokens come only from its own `stored()` and `notice()`
 * (now or earlier), as a screen would take them, or are wrong on purpose. After every step:
 *
 * 1. Whenever the stored campaign text changed from T, T was the controller's own (the text it last
 *    wrote or loaded, and has not given up by starting another game since), or the controller had
 *    carried T's token in an action.
 * 2. Whenever the plan record changed, the campaign record at that moment was the writer's own (or
 *    empty).
 * 3. Whenever a controller's `saving()` says `ok` while it plays a game, the stored text is that
 *    game, unless the other tab has written since this one's last write (it cannot know before its
 *    next write, which then finds the change).
 *
 * Some seeds start from a completed campaign, so that a return from it (which needs a token) is
 * reached.
 */

const SEEDS = 400;
const COMPLETE = serializeCampaign(fixtureCampaign('complete'));
const STEPS = 40;

/** Mulberry32: a small seeded generator, so that the test draws no `Math.random`. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Tab = 'A' | 'B';

interface World {
  campaign: string | null;
  plan: string | null;
  /** Steps left during which reads, or writes, fail. */
  failReads: number;
  failWrites: number;
  step: number;
  /** Per tab: its own text (last written or loaded, not given up), and the tokens its actions carried. */
  own: Record<Tab, string | null>;
  carried: Record<Tab, Set<string>>;
  lastRead: Record<Tab, string | null>;
  /** The step of each tab's last successful campaign write, and the last change of the record. */
  lastWrite: Record<Tab, number>;
  lastChange: { by: Tab; step: number } | null;
  violations: string[];
}

function tabStores(world: World, tab: Tab): SaveStores {
  const refuse = () => Promise.reject(new Error('storage'));
  const change = (next: string | null): void => {
    const from = world.campaign;
    if (from !== null && from !== next && from !== world.own[tab] && !world.carried[tab].has(tokenOf(from))) {
      world.violations.push(`${tab} replaced a text that was not its own and whose token it had not carried`);
    }
    world.campaign = next;
    world.own[tab] = next;
    world.lastWrite[tab] = world.step;
    world.lastChange = { by: tab, step: world.step };
  };
  const campaign: SaveStore = {
    load: () => {
      if (world.failReads > 0) return refuse();
      world.lastRead[tab] = world.campaign;
      return Promise.resolve(world.campaign);
    },
    save: () => Promise.reject(new Error('the campaign record is written only by compare and swap')),
    clear: () => Promise.reject(new Error('the campaign record is deleted only by compare and swap')),
    replace: (expected: string | null, next: string | null): Promise<ReplaceResult> => {
      if (world.failWrites > 0) return refuse();
      const current = world.campaign;
      if (current !== expected && current !== next) return Promise.resolve({ outcome: 'changed', current });
      if (current !== next) change(next);
      else if (next !== null) {
        // The same text was already there: this tab has written it too.
        world.own[tab] = next;
        world.lastWrite[tab] = world.step;
      }
      return Promise.resolve({ outcome: 'written' });
    },
  };
  /** A plan is written only beside the writer's own campaign text, or an empty record. */
  const putPlan = (next: string | null): void => {
    if (world.campaign !== null && world.campaign !== world.own[tab]) {
      world.violations.push(`${tab} wrote a plan beside a campaign that was not its own`);
    }
    world.plan = next;
  };
  const plan: SaveStore = {
    load: () => (world.failReads > 0 ? refuse() : Promise.resolve(world.plan)),
    save: (text: string) => {
      if (world.failWrites > 0) return refuse();
      putPlan(text);
      return Promise.resolve();
    },
    clear: () => {
      if (world.failWrites > 0) return refuse();
      putPlan(null);
      return Promise.resolve();
    },
    replace: () => Promise.reject(new Error('unused')),
  };
  return {
    campaign,
    plan,
    replacePlan: (expected: string | null, next: string | null): Promise<ReplaceResult> => {
      if (world.failWrites > 0) return refuse();
      if (world.campaign !== expected) return Promise.resolve({ outcome: 'changed', current: world.campaign });
      putPlan(next);
      return Promise.resolve({ outcome: 'written' });
    },
  };
}

/** The player's view of a stored text, once per text. */
function viewCache(): (text: string) => string | null {
  const cache = new Map<string, string | null>();
  return (text) => {
    if (!cache.has(text)) {
      const loaded = deserializeCampaign(text);
      cache.set(text, loaded.ok ? JSON.stringify(playerView(loaded.campaign)) : null);
    }
    return cache.get(text) ?? null;
  };
}

async function runSeed(seed: number): Promise<{ written: number; conflicts: number; returnsFromComplete: number }> {
  const draw = generator(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(draw() * list.length)]!;
  const world: World = {
    plan: null,
    failReads: 0,
    failWrites: 0,
    step: 0,
    // Every twentieth seed starts from a completed campaign stored on the device.
    campaign: seed % 20 === 0 ? COMPLETE : null,
    own: { A: null, B: null },
    carried: { A: new Set(), B: new Set() },
    lastRead: { A: null, B: null },
    lastWrite: { A: -1, B: -1 },
    lastChange: null,
    violations: [],
  };
  const storedView = viewCache();
  const views = new WeakMap<object, string>();
  const tabs: Record<Tab, Controller> = { A: null as unknown as Controller, B: null as unknown as Controller };
  const seen: Record<Tab, string[]> = { A: [], B: [] };
  let conflicts = 0;
  let returnsFromComplete = 0;

  const open = async (tab: Tab): Promise<void> => {
    world.own[tab] = null;
    world.carried[tab] = new Set();
    tabs[tab] = await createController({ stores: tabStores(world, tab) });
    if (tabs[tab].view()) world.own[tab] = world.lastRead[tab];
  };
  const quiet = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      await tabs.A.flush();
      await tabs.B.flush();
    }
  };
  /** A token as a screen would have it: from what is stored or noticed now, from earlier, missing, or wrong. */
  const token = (tab: Tab): string | undefined => {
    const c = tabs[tab];
    const stored = c.stored();
    const now = stored.state === 'present' ? stored.token : undefined;
    const choice = draw();
    if (choice < 0.35) return now;
    if (choice < 0.5) return c.notice()?.token;
    if (choice < 0.65 && seen[tab].length > 0) return pick(seen[tab]);
    if (choice < 0.75) return 'not-a-token';
    return undefined;
  };
  const history: string[] = [];
  const fail = (message: string): never => {
    throw new Error(`seed ${seed}, step ${world.step}: ${message}
${history.join('\n')}`);
  };

  await open('A');
  await open('B');
  for (world.step = 1; world.step <= STEPS; world.step++) {
    // Storage fails at seeded moments, for a few steps, and recovers.
    if (world.failReads > 0) world.failReads -= 1;
    if (world.failWrites > 0) world.failWrites -= 1;
    if (draw() < 0.08) world.failReads = 1 + Math.floor(draw() * 3);
    if (draw() < 0.08) world.failWrites = 1 + Math.floor(draw() * 3);

    const tab: Tab = draw() < 0.5 ? 'A' : 'B';
    const c = tabs[tab];
    const kind = draw();
    let action: Action | 'reload';
    if (kind < 0.12) action = { type: 'set_rest', on: draw() < 0.5 };
    else if (kind < 0.24) action = { type: 'set_design', section: 'door', values: { door_position: pick(['side', 'end', 'top'] as const) } };
    else if (kind < 0.36) action = { type: 'end_season' };
    else if (kind < 0.42) action = { type: 'restart_season' };
    else if (kind < 0.48) action = { type: 'return_to_year', year: pick(c.restoreYears() ?? [1]), token: token(tab) };
    else if (kind < 0.6) action = { type: 'new_campaign', seed: Math.floor(draw() * 5), replace: draw() < 0.8, token: token(tab) };
    else if (kind < 0.7) action = { type: 'load_save', replace: draw() < 0.8 };
    else if (kind < 0.8) action = { type: 'delete_save', token: token(tab) };
    else if (kind < 0.92) action = { type: 'keep_this_game', token: token(tab) };
    else action = 'reload';

    history.push(`${world.step} ${tab} ${JSON.stringify(action)} reads:${world.failReads} writes:${world.failWrites} stored:${world.campaign === null ? 'none' : tokenOf(world.campaign)}`);
    if (action === 'reload') {
      await open(tab);
    } else {
      if ('token' in action && action.token !== undefined) world.carried[tab].add(action.token);
      // Starting another game gives up the old one: its text is no longer this tab's own.
      const before = world.own[tab];
      if (action.type === 'new_campaign') world.own[tab] = null;
      const wasComplete = c.status().kind === 'complete';
      const result = await c.dispatch(action);
      if (result.ok && wasComplete && action.type === 'return_to_year') returnsFromComplete += 1;
      if (!result.ok && action.type === 'new_campaign' && world.own[tab] === null) world.own[tab] = before;
      if (result.ok && action.type === 'load_save' && world.lastRead[tab] !== null) world.own[tab] = world.lastRead[tab];
    }
    await quiet();

    if (world.violations.length > 0) fail(world.violations[0]!);
    for (const t of ['A', 'B'] as const) {
      const ctl = tabs[t];
      const stored = ctl.stored();
      if (stored.state === 'present') seen[t].push(stored.token);
      const notice = ctl.notice();
      if (notice) {
        seen[t].push(notice.token);
        // A notice always matches what `stored()` says.
        if (stored.state !== 'present' || stored.token !== notice.token) fail(`${t}'s notice does not match stored()`);
      }
      if (ctl.saving() === 'conflict') conflicts += 1;
      const view = ctl.view();
      if (ctl.saving() !== 'ok' || !view) continue;
      const otherWroteSince = world.lastChange !== null && world.lastChange.by !== t && world.lastChange.step > world.lastWrite[t];
      if (otherWroteSince) continue;
      let json = views.get(view);
      if (json === undefined) {
        json = JSON.stringify(view);
        views.set(view, json);
      }
      if (world.campaign === null || storedView(world.campaign) !== json) fail(`${t} says it is saved, but the stored text is not its game`);
    }
  }
  return { written: world.lastChange ? 1 : 0, conflicts, returnsFromComplete };
}

describe('the invariant of the saves', () => {
  it(`holds for ${SEEDS} seeded runs of ${STEPS} steps with two tabs and a failing store`, async () => {
    let conflicts = 0;
    let runsWithWrites = 0;
    let returnsFromComplete = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const run = await runSeed(seed);
      conflicts += run.conflicts;
      runsWithWrites += run.written;
      returnsFromComplete += run.returnsFromComplete;
    }
    expect(returnsFromComplete).toBeGreaterThan(0);
    // The runs reach the interesting states, not only the quiet ones.
    expect(runsWithWrites).toBeGreaterThan(SEEDS / 2);
    expect(conflicts).toBeGreaterThan(SEEDS / 4);
  }, 60_000);
});
