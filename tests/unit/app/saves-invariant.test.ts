import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
 * reached. At a few seeded moments operations hang: they never answer, or a write lands after the
 * controllers' time limit. The test runs on fake timers, so nothing really waits; every action and
 * flush must settle, so a blocked queue fails it.
 */

const SEEDS = 400;
/** The controllers' time limit for one storage operation, and when a late write lands (fake time). */
const LIMIT_MS = 50;
const LATE_MS = 120;

/** Lets fake time pass until the promise settles; fails if it never does. */
async function settle<T>(promise: Promise<T>): Promise<T> {
  let done = false;
  promise.then(
    () => (done = true),
    () => (done = true),
  );
  for (let i = 0; i < 200 && !done; i++) await vi.advanceTimersByTimeAsync(10);
  if (!done) throw new Error('an operation did not settle: the queue is blocked');
  return promise;
}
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
  own: Record<string, string | null>;
  /**
   * The text of the tab's last write, landed or not. After a write that ran out of time the rules let
   * the controller recognise it as its own when a read finds it (whoever stored that same text).
   */
  tried: Record<string, string | null>;
  carried: Record<string, Set<string>>;
  lastRead: Record<string, string | null>;
  /** The order of each instance's last successful campaign write, and the last change of the record. */
  lastWrite: Record<string, number>;
  lastChange: { by: string; order: number } | null;
  /** Counts the writes that landed, to order them (several can land in one step). */
  order: number;
  violations: string[];
  /** How many of the next operations hang (never answer, or land late), and the seeded draw that says how. */
  hangs: number;
  draw: () => number;
  /** What happened, for the message of a failure. */
  log: string[];
  /** How many operations hung, and how many late writes landed. */
  hung: number;
  landedLate: number;
}

/** An operation that hangs: it never answers, or (a write) lands after the controller's time limit. */
type Hang = 'never' | 'late';

/** The stores as one controller instance sees them (`tab`: the instance, for example `A2` after a reload). */
function tabStores(world: World, tab: string): SaveStores {
  const refuse = () => Promise.reject(new Error('storage'));
  const never = <T,>(): Promise<T> => new Promise<T>(() => undefined);
  /** Whether the next operation hangs, and how (seeded). */
  const hang = (): Hang | null => {
    if (world.hangs <= 0) return null;
    world.hangs -= 1;
    const how: Hang = world.draw() < 0.5 ? 'never' : 'late';
    world.log.push(`  ${tab}: an operation hangs (${how})`);
    world.hung += 1;
    return how;
  };
  /** Runs a write now, after the time limit, or never. */
  const answer = (how: Hang | null, apply: () => ReplaceResult): Promise<ReplaceResult> => {
    if (how === 'never') return never();
    if (how === 'late') {
      return new Promise((resolve) => {
        setTimeout(() => {
          const result = apply();
          world.log.push(`  ${tab}: a late write lands (${result.outcome})`);
          if (result.outcome === 'written') world.landedLate += 1;
          resolve(result);
        }, LATE_MS);
      });
    }
    return Promise.resolve(apply());
  };
  const change = (next: string | null, allowed: boolean): void => {
    if (!allowed) world.violations.push(`${tab} replaced a text that was not its own and whose token it had not carried`);
    world.log.push(`  ${tab}: writes ${next === null ? 'a delete' : tokenOf(next)}`);
    world.campaign = next;
    world.own[tab] = next;
    world.order += 1;
    world.lastWrite[tab] = world.order;
    world.lastChange = { by: tab, order: world.order };
  };
  const campaign: SaveStore = {
    load: () => {
      if (world.failReads > 0) return refuse();
      if (hang()) return never();
      world.lastRead[tab] = world.campaign;
      return Promise.resolve(world.campaign);
    },
    save: () => Promise.reject(new Error('the campaign record is written only by compare and swap')),
    clear: () => Promise.reject(new Error('the campaign record is deleted only by compare and swap')),
    replace: (expected: string | null, next: string | null): Promise<ReplaceResult> => {
      if (world.failWrites > 0) return refuse();
      // Consent is judged when the write is asked for: it may land later, and then only over `expected`.
      const allowed =
        expected === null || expected === world.own[tab] || expected === world.tried[tab] || world.carried[tab]?.has(tokenOf(expected)) === true;
      world.tried[tab] = next;
      return answer(hang(), () => {
        const current = world.campaign;
        if (current !== expected && current !== next) return { outcome: 'changed', current };
        if (current !== next) change(next, allowed);
        else if (next !== null) {
          // The same text was already there: this tab has written it too.
          world.own[tab] = next;
          world.order += 1;
          world.lastWrite[tab] = world.order;
        }
        return { outcome: 'written' };
      });
    },
  };
  const plan: SaveStore = {
    load: () => {
      if (world.failReads > 0) return refuse();
      return hang() ? never() : Promise.resolve(world.plan);
    },
    save: () => Promise.reject(new Error('the plan record is written only beside a campaign check')),
    clear: () => Promise.reject(new Error('the plan record is written only beside a campaign check')),
    replace: () => Promise.reject(new Error('unused')),
  };
  return {
    campaign,
    plan,
    replacePlan: (expected: string | null, next: string | null): Promise<ReplaceResult> => {
      if (world.failWrites > 0) return refuse();
      // A plan is written only beside the writer's own campaign text, or an empty record.
      const allowed = expected === null || expected === world.own[tab] || expected === world.tried[tab];
      return answer(hang(), () => {
        if (world.campaign !== expected) return { outcome: 'changed', current: world.campaign };
        if (!allowed) world.violations.push(`${tab} wrote a plan beside a campaign that was not its own`);
        world.plan = next;
        return { outcome: 'written' };
      });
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

async function runSeed(seed: number): Promise<{ written: number; conflicts: number; returnsFromComplete: number; hung: number; landedLate: number }> {
  const draw = generator(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(draw() * list.length)]!;
  const world: World = {
    plan: null,
    failReads: 0,
    failWrites: 0,
    step: 0,
    // Every twentieth seed starts from a completed campaign stored on the device.
    campaign: seed % 20 === 0 ? COMPLETE : null,
    own: {},
    tried: {},
    carried: {},
    lastRead: {},
    lastWrite: {},
    lastChange: null,
    order: 0,
    violations: [],
    hangs: 0,
    draw,
    log: [],
    hung: 0,
    landedLate: 0,
  };
  const storedView = viewCache();
  const views = new WeakMap<object, string>();
  const tabs: Record<Tab, Controller> = { A: null as unknown as Controller, B: null as unknown as Controller };
  const instance: Record<Tab, string> = { A: '', B: '' };
  let opened = 0;
  const seen: Record<Tab, string[]> = { A: [], B: [] };
  let conflicts = 0;
  let returnsFromComplete = 0;

  const open = async (tab: Tab): Promise<void> => {
    // A reload is a new controller: what the old one still has under way is another writer's.
    opened += 1;
    const me = `${tab}${opened}`;
    instance[tab] = me;
    world.own[me] = null;
    world.tried[me] = null;
    world.carried[me] = new Set();
    world.lastRead[me] = null;
    world.lastWrite[me] = -1;
    tabs[tab] = await settle(createController({ stores: tabStores(world, me), storageTimeoutMs: LIMIT_MS }));
    if (tabs[tab].view()) world.own[me] = world.lastRead[me] ?? null;
  };
  const quiet = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      await settle(tabs.A.flush());
      await settle(tabs.B.flush());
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
  const history = world.log;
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
    // At a few seeded moments the next operations hang.
    if (draw() < 0.05) world.hangs = 1 + Math.floor(draw() * 2);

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
      const me = instance[tab];
      if ('token' in action && action.token !== undefined) world.carried[me]?.add(action.token);
      // Starting another game gives up the old one: its text is no longer this tab's own.
      const before = { own: world.own[me], tried: world.tried[me] };
      if (action.type === 'new_campaign') {
        world.own[me] = null;
        world.tried[me] = null;
      }
      const wasComplete = c.status().kind === 'complete';
      const result = await settle(c.dispatch(action));
      if (result.ok && wasComplete && action.type === 'return_to_year') returnsFromComplete += 1;
      if (!result.ok && action.type === 'new_campaign' && world.own[me] === null && world.tried[me] === null) {
        world.own[me] = before.own ?? null;
        world.tried[me] = before.tried ?? null;
      }
      if (result.ok && action.type === 'load_save') world.own[me] = world.lastRead[me] ?? null;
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
      const me = instance[t];
      const otherWroteSince = world.lastChange !== null && world.lastChange.by !== me && world.lastChange.order > (world.lastWrite[me] ?? -1);
      if (otherWroteSince) continue;
      let json = views.get(view);
      if (json === undefined) {
        json = JSON.stringify(view);
        views.set(view, json);
      }
      if (world.campaign === null || storedView(world.campaign) !== json) fail(`${t} says it is saved, but the stored text is not its game`);
    }
  }
  return { written: world.lastChange ? 1 : 0, conflicts, returnsFromComplete, hung: world.hung, landedLate: world.landedLate };
}

describe('the invariant of the saves', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // The seeds run in chunks, each its own test: on a machine busy with other work the whole run took more than
  // a minute and timed out, although nothing was wrong. The totals are checked after the last chunk.
  const CHUNK = 25;
  const totals = { conflicts: 0, runsWithWrites: 0, returnsFromComplete: 0, hung: 0, landedLate: 0, seeds: 0 };
  for (let first = 1; first <= SEEDS; first += CHUNK) {
    const last = Math.min(SEEDS, first + CHUNK - 1);
    it(`holds for seeds ${first} to ${last}, ${STEPS} steps each, with two tabs and a failing store`, async () => {
      for (let seed = first; seed <= last; seed++) {
        const run = await runSeed(seed);
        totals.hung += run.hung;
        totals.landedLate += run.landedLate;
        totals.conflicts += run.conflicts;
        totals.runsWithWrites += run.written;
        totals.returnsFromComplete += run.returnsFromComplete;
        totals.seeds++;
      }
    }, 60_000);
  }

  it(`reaches the interesting states over all ${SEEDS} seeds, not only the quiet ones`, () => {
    expect(totals.seeds).toBe(SEEDS);
    expect(totals.returnsFromComplete).toBeGreaterThan(0);
    // Operations hung, and late writes landed, in many runs.
    expect(totals.hung).toBeGreaterThan(SEEDS / 4);
    expect(totals.landedLate).toBeGreaterThan(10);
    expect(totals.runsWithWrites).toBeGreaterThan(SEEDS / 2);
    expect(totals.conflicts).toBeGreaterThan(SEEDS / 4);
  });
});
