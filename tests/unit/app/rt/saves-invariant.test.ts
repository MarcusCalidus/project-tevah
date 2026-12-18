import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixtureText, rt, rtEngine, rtSaves } from '../../../../src/sim/index.ts';
import { tokenOf } from '../../../../src/app/controller/slot.ts';
import type { ReplaceResult, SaveStore, SaveStores } from '../../../../src/app/controller/store.ts';
import { KEPT_KEYS, createRtController, isKeptBeforeWrite } from '../../../../src/app/rt/index.ts';
import type { KeptStore, RtController, RtControllerAction } from '../../../../src/app/rt/index.ts';
import { SAVE_3 } from './helpers.ts';

/*
 * The twin of `tests/unit/app/saves-invariant.test.ts` (deleted in step 32d with the turn-based controller) for the controller in ticks (review of step 28, S2):
 * the same model, of the saves' invariant and not of cases. Two controllers (two tabs) share one store that
 * fails reads and writes at seeded moments and recovers, and whose operations hang at a few. Each issues a
 * seeded sequence of every action that writes, replaces or deletes (ticks run, a hidden page, a design set,
 * a new campaign, a return, a load, a delete, keeping this game, deleting a kept game, a reload), with and
 * without tokens; tokens come only from its own `stored()`, `notice()` and `kept()`, now or earlier, as a
 * screen would take them, or are wrong on purpose. After every step:
 *
 * 1. Whenever the stored campaign text changed from T, T was the controller's own (the text it last wrote
 *    or loaded as the game it plays, and has not given up by starting another game since), or the
 *    controller had carried T's token in an action.
 * 2. The plan record of the turn-based game is never written.
 * 3. Whenever a controller's `saving()` says `ok` just after a save moment of its own, the stored text is
 *    its game, unless the other tab has written since.
 * 4. The kept records (decision 175): a text of the turn-based version is never lost and never altered.
 *    Before such a text in the campaign record is written over, it is in a kept record, byte for byte; a
 *    kept record is emptied only by `delete_kept` carrying its token; and every text of the turn-based
 *    version that was ever stored is, at every step, still in the campaign record or in a kept record,
 *    unless an action carried its token to delete it (`delete_save` or `delete_kept`).
 *
 * What differs from the turn-based model: the actions are this controller's; the game moves by ticks and
 * is saved only at save moments (rules section 18), so invariant 3 is checked only right after one, where
 * the old model checks after every step; the turn-based controller wrote plans beside its own campaign,
 * this one never writes the plan record at all (2 is stricter); and the kept records are part of the world
 * and of the invariant (4), with seeds that start from a game of the turn-based version, from a completed
 * one (whose return needs a token), and with every kept record already taken (so that a copy fails).
 * The kept records hang only by never answering: one that answered late would let a write be asked for
 * later than the controller asked for it, which this model cannot judge.
 */

const SEEDS = 200;
const STEPS = 40;
const LIMIT_MS = 50;
const LATE_MS = 120;
const S = rt.SEASON_TICKS;
const RT_FORMAT = rtEngine.newRtCampaign(0).formatVersion;
/** A completed campaign of the turn-based version, and the same carried into real time and saved there. */
const COMPLETE_OLD = await fixtureText('complete');
const COMPLETE_RT = (() => {
  const loaded = rtSaves.loadRtCampaign(COMPLETE_OLD);
  if (!loaded.ok) throw new Error('the complete fixture does not carry over');
  return rtSaves.serializeRtCampaign(loaded.campaign);
})();
const otherOld = (seed: number): string => SAVE_3.replace('"seed":5', `"seed":${seed}`);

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
type Hang = 'never' | 'late';

interface World {
  campaign: string | null;
  plan: string | null;
  kept: (string | null)[];
  failReads: number;
  failWrites: number;
  step: number;
  own: Record<string, string | null>;
  tried: Record<string, string | null>;
  carried: Record<string, Set<string>>;
  /** Tokens carried by actions that delete (`delete_save`, `delete_kept`), by any tab. */
  deletes: Set<string>;
  lastRead: Record<string, string | null>;
  lastWrite: Record<string, number>;
  lastChange: { by: string; order: number } | null;
  order: number;
  /** Every text of the turn-based version that was ever in the campaign record. */
  old: Set<string>;
  violations: string[];
  hangs: number;
  draw: () => number;
  log: string[];
  hung: number;
  landedLate: number;
  copies: number;
  copiesRefused: number;
  keptRemoved: number;
}

const isOld = (text: string | null): text is string => text !== null && isKeptBeforeWrite(text, RT_FORMAT);

function tabStores(world: World, tab: string): SaveStores {
  const refuse = () => Promise.reject(new Error('storage'));
  const never = <T,>(): Promise<T> => new Promise<T>(() => undefined);
  const hang = (): Hang | null => {
    if (world.hangs <= 0) return null;
    world.hangs -= 1;
    const how: Hang = world.draw() < 0.5 ? 'never' : 'late';
    world.log.push(`  ${tab}: an operation hangs (${how})`);
    world.hung += 1;
    return how;
  };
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
    const before = world.campaign;
    if (isOld(before) && next !== null && !world.kept.includes(before)) world.violations.push(`${tab} wrote over a text of the turn-based version that was not kept`);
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
      const allowed =
        expected === null || expected === world.own[tab] || expected === world.tried[tab] || world.carried[tab]?.has(tokenOf(expected)) === true;
      world.tried[tab] = next;
      return answer(hang(), () => {
        const current = world.campaign;
        if (current !== expected && current !== next) return { outcome: 'changed', current };
        if (current !== next) change(next, allowed);
        else if (next !== null) {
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
    save: () => Promise.reject(new Error('the plan record is never written by the controller in ticks')),
    clear: () => Promise.reject(new Error('the plan record is never written by the controller in ticks')),
    replace: () => Promise.reject(new Error('unused')),
  };
  return {
    campaign,
    plan,
    replacePlan: (): Promise<ReplaceResult> => {
      world.violations.push(`${tab} wrote the plan record of the turn-based game`);
      return Promise.resolve({ outcome: 'written' });
    },
  };
}

/** The kept records as one instance sees them: they fail with the store, and hang only by never answering. */
function tabKept(world: World, tab: string): KeptStore {
  const never = <T,>(): Promise<T> => new Promise<T>(() => undefined);
  const hangs = (): boolean => {
    if (world.hangs <= 0) return false;
    world.hangs -= 1;
    world.hung += 1;
    world.log.push(`  ${tab}: a kept record hangs`);
    return true;
  };
  return {
    list: () => {
      if (world.failReads > 0) return Promise.reject(new Error('storage'));
      return hangs() ? never() : Promise.resolve(world.kept.filter((t): t is string => t !== null));
    },
    keep: (text) => {
      if (world.failWrites > 0) return Promise.reject(new Error('storage'));
      if (hangs()) return never();
      if (world.kept.includes(text)) return Promise.resolve();
      const free = world.kept.indexOf(null);
      if (free < 0) {
        world.copiesRefused += 1;
        return Promise.reject(new Error('kept_full'));
      }
      world.kept[free] = text;
      world.copies += 1;
      world.log.push(`  ${tab}: keeps ${tokenOf(text)}`);
      return Promise.resolve();
    },
    remove: (text) => {
      if (world.failWrites > 0) return Promise.reject(new Error('storage'));
      if (hangs()) return never();
      const i = world.kept.indexOf(text);
      if (i < 0) return Promise.resolve('absent' as const);
      if (!world.carried[tab]?.has(tokenOf(text))) world.violations.push(`${tab} emptied a kept record whose token it had not carried`);
      world.kept[i] = null;
      world.keptRemoved += 1;
      world.log.push(`  ${tab}: removes kept ${tokenOf(text)}`);
      return Promise.resolve('removed' as const);
    },
  };
}

/** The view of a stored text, once per text. */
function viewCache(): (text: string) => string | null {
  const cache = new Map<string, string | null>();
  return (text) => {
    if (!cache.has(text)) {
      const loaded = rtSaves.loadRtCampaign(text);
      cache.set(text, loaded.ok ? JSON.stringify(rtEngine.view(loaded.campaign.current)) : null);
    }
    return cache.get(text) ?? null;
  };
}

interface Run {
  written: number;
  conflicts: number;
  returnsFromComplete: number;
  hung: number;
  landedLate: number;
  copies: number;
  copiesRefused: number;
  keptRemoved: number;
  keepFailed: number;
  savedChecked: number;
}

async function runSeed(seed: number): Promise<Run> {
  const draw = generator(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(draw() * list.length)]!;
  const start = seed % 10 === 0 ? COMPLETE_OLD : seed % 10 === 5 ? COMPLETE_RT : seed % 3 === 0 ? SAVE_3 : null;
  const world: World = {
    campaign: start,
    plan: null,
    // Every seventh seed finds every kept record taken, by other games of the turn-based version.
    kept: KEPT_KEYS.map((_, i) => (seed % 7 === 0 ? otherOld(100 + i) : null)),
    failReads: 0,
    failWrites: 0,
    step: 0,
    own: {},
    tried: {},
    carried: {},
    deletes: new Set(),
    lastRead: {},
    lastWrite: {},
    lastChange: null,
    order: 0,
    old: new Set([...(isOld(start) ? [start] : []), ...KEPT_KEYS.map((_, i) => (seed % 7 === 0 ? otherOld(100 + i) : null)).filter(isOld)]),
    violations: [],
    hangs: 0,
    draw,
    log: [],
    hung: 0,
    landedLate: 0,
    copies: 0,
    copiesRefused: 0,
    keptRemoved: 0,
  };
  const storedView = viewCache();
  const tabs: Record<Tab, RtController> = { A: null as unknown as RtController, B: null as unknown as RtController };
  const hide: Record<Tab, (hidden: boolean) => void> = { A: () => undefined, B: () => undefined };
  const instance: Record<Tab, string> = { A: '', B: '' };
  /** Whether the tab's game may have moved on since its last save moment. */
  const dirty: Record<Tab, boolean> = { A: true, B: true };
  let opened = 0;
  const seen: Record<Tab, string[]> = { A: [], B: [] };
  const seenKept: Record<Tab, string[]> = { A: [], B: [] };
  let conflicts = 0;
  let returnsFromComplete = 0;
  let keepFailed = 0;
  let savedChecked = 0;

  const open = async (tab: Tab): Promise<void> => {
    opened += 1;
    const me = `${tab}${opened}`;
    instance[tab] = me;
    world.own[me] = null;
    world.tried[me] = null;
    world.carried[me] = new Set();
    world.lastRead[me] = null;
    world.lastWrite[me] = -1;
    let watcher: (hidden: boolean) => void = () => undefined;
    hide[tab] = (hidden) => watcher(hidden);
    tabs[tab] = await settle(
      createRtController({
        stores: tabStores(world, me),
        kept: tabKept(world, me),
        options: { read: () => ({}), write: () => undefined },
        now: () => 0,
        frames: () => () => undefined,
        visibility: (listener) => {
          watcher = listener;
          return () => (watcher = () => undefined);
        },
        newSeed: () => 1,
        storageTimeoutMs: LIMIT_MS,
        onListenerError: (error) => {
          throw error;
        },
      }),
    );
    if (tabs[tab].view()) world.own[me] = world.lastRead[me] ?? null;
    dirty[tab] = true;
  };
  const quiet = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      await settle(tabs.A.flush());
      await settle(tabs.B.flush());
    }
  };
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
  const keptToken = (tab: Tab): string => {
    const list = tabs[tab].kept() ?? [];
    const choice = draw();
    if (choice < 0.6 && list.length > 0) return pick(list).token;
    if (choice < 0.8 && seenKept[tab].length > 0) return pick(seenKept[tab]);
    return 'not-a-token';
  };
  const fail = (message: string): never => {
    throw new Error(`seed ${seed}, step ${world.step}: ${message}
${world.log.join('\n')}`);
  };

  await open('A');
  await open('B');
  for (world.step = 1; world.step <= STEPS; world.step++) {
    if (world.failReads > 0) world.failReads -= 1;
    if (world.failWrites > 0) world.failWrites -= 1;
    if (draw() < 0.08) world.failReads = 1 + Math.floor(draw() * 3);
    if (draw() < 0.08) world.failWrites = 1 + Math.floor(draw() * 3);
    if (draw() < 0.05) world.hangs = 1 + Math.floor(draw() * 2);

    const tab: Tab = draw() < 0.5 ? 'A' : 'B';
    const c = tabs[tab];
    const kind = draw();
    let action: RtControllerAction | 'reload' | 'hide' | { type: 'step'; ticks: number };
    if (kind < 0.14) action = { type: 'step', ticks: pick([1, 7, 60, S, 2 * S]) };
    else if (kind < 0.24) action = 'hide';
    else if (kind < 0.3) action = { type: 'set_design', section: 'hull', values: { hull_length: pick([200, 300] as const) } };
    else if (kind < 0.4) {
      const years = c.returnYears() ?? [];
      action = { type: 'return_to', point: draw() < 0.4 || years.length === 0 ? { kind: 'season' } : { kind: 'year', year: pick(years) }, token: token(tab) };
    } else if (kind < 0.52) action = { type: 'new_campaign', seed: Math.floor(draw() * 5), replace: draw() < 0.8, token: token(tab) };
    else if (kind < 0.6) action = { type: 'load_save', replace: draw() < 0.8 };
    else if (kind < 0.68) action = { type: 'delete_save', token: token(tab) };
    else if (kind < 0.8) action = { type: 'keep_this_game', token: token(tab) };
    else if (kind < 0.9) action = { type: 'delete_kept', token: keptToken(tab) };
    else action = 'reload';

    world.log.push(
      `${world.step} ${tab} ${JSON.stringify(action)} reads:${world.failReads} writes:${world.failWrites} stored:${world.campaign === null ? 'none' : tokenOf(world.campaign)} kept:${world.kept.map((k) => (k === null ? '-' : tokenOf(k))).join(',')}`,
    );
    const me = instance[tab];
    if (action === 'reload') {
      await open(tab);
    } else if (action === 'hide') {
      hide[tab](true);
      hide[tab](false);
      await settle(c.flush());
      dirty[tab] = false;
    } else if (action.type === 'step') {
      const result = await settle(c.step(action.ticks));
      if (result.ran > 0) dirty[tab] = true;
    } else {
      if ('token' in action && action.token !== undefined) {
        world.carried[me]?.add(action.token);
        if (action.type === 'delete_save' || action.type === 'delete_kept') world.deletes.add(action.token);
      }
      const before = { own: world.own[me], tried: world.tried[me] };
      if (action.type === 'new_campaign') {
        world.own[me] = null;
        world.tried[me] = null;
      }
      const wasComplete = c.status().kind === 'complete';
      const result = await settle(c.dispatch(action));
      if (result.ok && wasComplete && action.type === 'return_to') returnsFromComplete += 1;
      if (!result.ok && action.type === 'new_campaign' && world.own[me] === null && world.tried[me] === null) {
        world.own[me] = before.own ?? null;
        world.tried[me] = before.tried ?? null;
      }
      if (result.ok && action.type === 'load_save') world.own[me] = world.lastRead[me] ?? null;
      if (result.ok && ['set_design', 'return_to', 'new_campaign', 'load_save', 'keep_this_game'].includes(action.type)) dirty[tab] = false;
    }
    await quiet();
    if (isOld(world.campaign)) world.old.add(world.campaign);

    if (world.violations.length > 0) fail(world.violations[0]!);
    for (const text of world.old) {
      if (world.campaign !== text && !world.kept.includes(text) && !world.deletes.has(tokenOf(text))) fail(`a text of the turn-based version (${tokenOf(text)}) was lost`);
    }
    for (const t of ['A', 'B'] as const) {
      const ctl = tabs[t];
      const stored = ctl.stored();
      if (stored.state === 'present') seen[t].push(stored.token);
      for (const k of ctl.kept() ?? []) seenKept[t].push(k.token);
      const notice = ctl.notice();
      if (notice) {
        seen[t].push(notice.token);
        if (stored.state !== 'present' || stored.token !== notice.token) fail(`${t}'s notice does not match stored()`);
      }
      if (ctl.saving() === 'conflict') conflicts += 1;
      if (ctl.saving() === 'keep_failed') keepFailed += 1;
      const view = ctl.view();
      if (ctl.saving() !== 'ok' || !view || dirty[t]) continue;
      const mine = instance[t];
      const otherWroteSince = world.lastChange !== null && world.lastChange.by !== mine && world.lastChange.order > (world.lastWrite[mine] ?? -1);
      if (otherWroteSince) continue;
      savedChecked += 1;
      if (world.campaign === null || storedView(world.campaign) !== JSON.stringify(view)) fail(`${t} says it is saved, but the stored text is not its game`);
    }
  }
  return {
    written: world.lastChange ? 1 : 0,
    conflicts,
    returnsFromComplete,
    hung: world.hung,
    landedLate: world.landedLate,
    copies: world.copies,
    copiesRefused: world.copiesRefused,
    keptRemoved: world.keptRemoved,
    keepFailed,
    savedChecked,
  };
}

describe('the invariant of the saves, for the controller in ticks', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const CHUNK = 20;
  const totals: Run & { seeds: number } = {
    written: 0,
    conflicts: 0,
    returnsFromComplete: 0,
    hung: 0,
    landedLate: 0,
    copies: 0,
    copiesRefused: 0,
    keptRemoved: 0,
    keepFailed: 0,
    savedChecked: 0,
    seeds: 0,
  };
  for (let first = 1; first <= SEEDS; first += CHUNK) {
    const last = Math.min(SEEDS, first + CHUNK - 1);
    it(`holds for seeds ${first} to ${last}, ${STEPS} steps each, with two tabs, a failing store and the kept records`, async () => {
      for (let seed = first; seed <= last; seed++) {
        const run = await runSeed(seed);
        for (const key of Object.keys(run) as (keyof Run)[]) totals[key] += run[key];
        totals.seeds++;
      }
    }, 60_000);
  }

  it(`reaches the interesting states over all ${SEEDS} seeds, not only the quiet ones`, () => {
    expect(totals.seeds).toBe(SEEDS);
    expect(totals.returnsFromComplete).toBeGreaterThan(0);
    expect(totals.hung).toBeGreaterThan(SEEDS / 4);
    expect(totals.landedLate).toBeGreaterThan(5);
    expect(totals.written).toBeGreaterThan(SEEDS / 2);
    expect(totals.conflicts).toBeGreaterThan(SEEDS / 4);
    expect(totals.copies).toBeGreaterThan(10);
    expect(totals.copiesRefused).toBeGreaterThan(0);
    expect(totals.keptRemoved).toBeGreaterThan(0);
    expect(totals.keepFailed).toBeGreaterThan(0);
    expect(totals.savedChecked).toBeGreaterThan(SEEDS);
  });
});
