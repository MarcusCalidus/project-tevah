import { readFileSync } from 'node:fs';
import { rtSaves } from '../../../../src/sim/index.ts';
import type { FixtureName, RtCampaign } from '../../../../src/sim/index.ts';
import { memoryPair, memorySaveStore } from '../../../../src/app/controller/store.ts';
import type { MemorySaveStore, ReplaceResult, SaveStores } from '../../../../src/app/controller/store.ts';
import type { Options } from '../../../../src/app/options.ts';
import { createRtController, memoryKeptStore } from '../../../../src/app/rt/index.ts';
import type { KeptStore, Pause, RtController, RtControllerDeps } from '../../../../src/app/rt/index.ts';

/** A saved game of the turn-based version (format 3), as the repository records it. */
export const SAVE_3 = readFileSync(new URL('../../sim/saves/format3-seed5-turn22.json', import.meta.url), 'utf8');

/**
 * Everything the controller is given, faked: the time (moved by the test), the frames (called by
 * `advance`), the page's visibility, the options, and a slot in memory whose writes are recorded.
 */
export interface Harness {
  readonly deps: RtControllerDeps;
  readonly campaign: MemorySaveStore;
  readonly plan: MemorySaveStore;
  readonly kept: KeptStore & { texts: (string | null)[] };
  /** Every campaign text written (null: deleted), in order. */
  readonly writes: (string | null)[];
  /** The options as stored. */
  options: Options;
  now: number;
  /** Moves the time on by `ms` and calls every frame callback once. */
  advance(ms: number): void;
  /** How many frame loops are running. */
  frameLoops(): number;
  /** The page becomes hidden (true) or visible (false). */
  visibility(hidden: boolean): void;
}

export function harness(over: Partial<RtControllerDeps> & { campaignText?: string | null } = {}): Harness {
  const campaign = memorySaveStore(over.campaignText ?? null);
  const plan = memorySaveStore();
  const writes: (string | null)[] = [];
  const pair = memoryPair(campaign, plan);
  const stores: SaveStores = {
    ...pair,
    campaign: {
      ...campaign,
      replace: async (expected: string | null, next: string | null): Promise<ReplaceResult> => {
        const result = await campaign.replace(expected, next);
        if (result.outcome === 'written') writes.push(next);
        return result;
      },
    },
  };
  const frames = new Set<() => void>();
  const watchers = new Set<(hidden: boolean) => void>();
  const kept = memoryKeptStore();
  const h: Harness = {
    deps: undefined as unknown as RtControllerDeps,
    campaign,
    plan,
    kept,
    writes,
    options: {},
    now: 1000,
    advance(ms: number) {
      h.now += ms;
      for (const f of [...frames]) f();
    },
    frameLoops: () => frames.size,
    visibility(hidden: boolean) {
      for (const w of [...watchers]) w(hidden);
    },
  };
  const { campaignText: _text, ...rest } = over;
  void _text;
  (h as { deps: RtControllerDeps }).deps = {
    stores,
    kept,
    options: {
      read: () => h.options,
      write: (change) => {
        h.options = { ...h.options, ...change };
      },
    },
    now: () => h.now,
    frames: (frame) => {
      frames.add(frame);
      return () => frames.delete(frame);
    },
    visibility: (listener) => {
      watchers.add(listener);
      return () => watchers.delete(listener);
    },
    newSeed: () => 1,
    onListenerError: (error) => {
      throw error;
    },
    ...rest,
  };
  return h;
}

/** A controller on a harness, with a new campaign of `seed` started when the slot gave none. */
export async function started(h: Harness, seed = 1): Promise<RtController> {
  const controller = await createRtController(h.deps);
  if (!controller.view()) await controller.dispatch({ type: 'new_campaign', seed });
  await controller.flush();
  return controller;
}

/** Steps until `until` holds for a pause that stopped it, or `max` ticks ran; every pause on the way is returned. */
export async function stepUntil(controller: RtController, until: (pause: Pause) => boolean, max: number): Promise<Pause[]> {
  const seen: Pause[] = [];
  let left = max;
  while (left > 0) {
    const result = await controller.step(left);
    left -= result.ran;
    seen.push(...result.stoppedBy);
    if (result.stoppedBy.some(until) || result.ran === 0) break;
  }
  return seen;
}

/** Steps exactly `n` ticks through every pause (the hook stops at each). */
export async function stepThrough(controller: RtController, n: number): Promise<Pause[]> {
  const seen: Pause[] = [];
  let left = n;
  while (left > 0) {
    const result = await controller.step(left);
    if (result.ran === 0) break;
    left -= result.ran;
    seen.push(...result.stoppedBy);
  }
  return seen;
}

/**
 * The recorded campaign of a fixture (src/sim/fixture-records/, step 32a) as the text of a stored game: the bytes `fixtureText(name)`
 * gives (tests/unit/sim/fixture-records.test.ts), read here at once so that a test need not wait for it.
 */
export function fixtureRecord(name: FixtureName): string {
  return readFileSync(new URL(`../../../../src/sim/fixture-records/${name}.json`, import.meta.url), 'utf8');
}

/** A fixture of the season engine, as recorded, carried over into real time. */
export function carried(name: FixtureName): RtCampaign {
  const loaded = rtSaves.loadRtCampaign(fixtureRecord(name));
  if (!loaded.ok) throw new Error(`fixture ${name} refused: ${loaded.reason}`);
  return loaded.campaign;
}

/** The campaign text held now: the page is hidden (a save moment that always writes) and the writes are waited for. */
export async function heldText(h: Harness, controller: RtController): Promise<string> {
  h.visibility(true);
  h.visibility(false);
  await controller.flush();
  const text = h.campaign.peek();
  if (text === null) throw new Error('nothing stored');
  return text;
}

/** The causes of a list of pauses. */
export const causes = (pauses: readonly Pause[]): string[] => pauses.map((p) => (p.event ? `${p.cause}:${p.event.id}` : p.cause));
