import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import type { RtHooks } from '../../src/app/rt/page.ts';
import { expect, test, text } from './fixtures.ts';
import { expectSaved } from './rt-helpers.ts';

// The page of the game in real time mounts the 3D map on every visit, and a software renderer paints slowly: the longer limit of the specs
// that open the map (playwright.config.ts). A limit is not a check. On a slow runner of CI a test of 35 to 53 seconds ran past one minute
// (step 32b, CI's third run on pull request 133).
test.describe.configure({ timeout: 120_000 });

/**
 * The controller of the game in real time behind `?rt=1` (step 28): the screen's root carries the controller's state as data
 * attributes on `.rt-screen` (`data-rt-tick`, `-running`, `-speed`, `-paused-by`, `-saving`, `-status`, `-ready`), and
 * `window.__tevahRt` drives it. No test waits for a fixed time: each waits on an attribute. Without `?rt=1` the page is the
 * turn-based game as before. Runs on `desktop` only (playwright.config.ts): it tests the controller, not a layout.
 */

const screen = (page: Page) => page.locator('.rt-screen');

/** The hooks, as the page installs them (`src/app/rt/page.ts`). */
type Window = { __tevahRt?: RtHooks };

/**
 * A fixed seed for every test here that starts a new game. Without one the page draws a seed at random, and what a test meets in its
 * first season then differs from run to run: on about one seed in forty a disagreement is told at the first season's start, where
 * two of these tests save (64, 127, 138 and 149 among the first 150, by a scan run once on 2026-12-09 and not kept).
 */
const SEEDED = '&seed=12';

async function openRt(page: Page, query = ''): Promise<void> {
  await page.goto(`/?rt=1${query}`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
}

test('without ?rt=1 the page is the turn-based game: its title, and no hooks of the game in real time', async ({ page }) => {
  await page.goto('/?lang=en&nosave=1');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('en', 'ui.game_title'));
  expect(await page.evaluate(() => (window as Window).__tevahRt === undefined)).toBe(true);
  await expect(screen(page)).toHaveCount(0);
});

test('with ?rt=1 the page is ready and paused at tick 0 with the play screen of step 29a, and step moves the tick and stops at the first pause', async ({ page }) => {
  await openRt(page, SEEDED);
  await expect(screen(page)).toHaveAttribute('data-rt-tick', '0');
  await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
  await expect(screen(page)).toHaveAttribute('data-rt-paused-by', 'start');
  await expect(screen(page)).toHaveAttribute('data-rt-status', 'playing');
  // Step 29a mounted the play screen into the root (its own tests are rt-play.spec.ts): the root keeps its attributes.
  await expect(page.locator('.rt-screen .rt-play')).toBeVisible();
  // The first tick tells that the hull's design must be set, which pauses: step(100) runs one tick.
  const first = await page.evaluate(() => (window as Window).__tevahRt?.step(100));
  expect(first).toMatchObject({ ran: 1, tick: 1, stoppedBy: [{ cause: 'event', event: { id: 'design_needed' } }] });
  await expect(screen(page)).toHaveAttribute('data-rt-tick', '1');
  await expect(screen(page)).toHaveAttribute('data-rt-paused-by', 'start event');
  const places = await page.evaluate(() => (window as Window).__tevahRt?.places());
  expect(places).toHaveLength(8);
});

/** Plays a new game of this seed to its first season's start, reloads, and expects the game back there; gives the pauses it was saved at. */
async function reloadAtSeasonStart(page: Page, seed: number): Promise<string[]> {
  await openRt(page, `&seed=${seed}`);
  const saved = await page.evaluate(async () => {
    const rt = (window as Window).__tevahRt;
    if (!rt) return { tick: -1, standing: [] as string[] };
    // Through every pause up to the first season's start, which is a save moment. What the last step stopped at is what the game is
    // saved at.
    let standing: string[] = [];
    while ((rt.tick() ?? 0) < rt.seasonTicks) {
      const result = await rt.step(rt.seasonTicks - (rt.tick() ?? 0));
      if (result.ran === 0) break;
      standing = result.stoppedBy.map((pause) => pause.cause);
    }
    await rt.flush();
    return { tick: rt.tick() ?? -1, standing };
  });
  expect(saved.tick).toBeGreaterThan(0);
  await expectSaved(screen(page));
  await page.reload();
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(screen(page)).toHaveAttribute('data-rt-tick', String(saved.tick));
  // A loaded game stands at the pauses it was saved at, before `loaded` (step 29a, rules sections 15 and 18).
  await expect(screen(page)).toHaveAttribute('data-rt-paused-by', [...saved.standing, 'loaded'].join(' '));
  await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
  return saved.standing;
}

test('a reload brings the saved game back where it was saved: a season’s start, from IndexedDB', async ({ page }) => {
  expect(await reloadAtSeasonStart(page, 12)).toEqual([]);
});

test('a reload at a season’s start where an event was told stands at that event again, beside loaded', async ({ page }) => {
  // Seed 64 is one on which a disagreement is told at the first season's start. Should the balance move it, take another seed.
  expect(await reloadAtSeasonStart(page, 64)).toEqual(['event']);
});

test('resume at 4× moves the tick on in real time, and pause stops it', async ({ page }) => {
  await openRt(page, `${SEEDED}&nosave=1`);
  await page.evaluate(async () => {
    const rt = (window as Window).__tevahRt;
    await rt?.step(1);
    await rt?.dispatch({ type: 'set_speed', speed: 4 });
    await rt?.dispatch({ type: 'resume' });
  });
  await expect(screen(page)).toHaveAttribute('data-rt-running', '1');
  await expect(screen(page)).toHaveAttribute('data-rt-speed', '4');
  await expect(screen(page)).toHaveAttribute('data-rt-paused-by', '');
  // The tick moves on by itself: waited for on the attribute, never for a fixed time.
  await page.waitForFunction(() => Number(document.querySelector<HTMLElement>('.rt-screen')?.dataset['rtTick']) >= 40);
  await page.evaluate(() => (window as Window).__tevahRt?.dispatch({ type: 'pause' }));
  await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
  await expect(screen(page)).toHaveAttribute('data-rt-paused-by', 'player');
  const stopped = await screen(page).getAttribute('data-rt-tick');
  expect(await page.evaluate(() => (window as Window).__tevahRt?.tick())).toBe(Number(stopped));
});

test('?rt=1&fixture= carries a prepared campaign of the season engine over, in memory', async ({ page }) => {
  await openRt(page, '&fixture=late');
  await expect(screen(page)).toHaveAttribute('data-rt-paused-by', 'carried_over');
  expect(await page.evaluate(() => (window as Window).__tevahRt?.controller.rtNotice())).toBe('carried_over');
  expect(Number(await screen(page).getAttribute('data-rt-tick'))).toBeGreaterThan(0);
});

/** A saved game of the turn-based version (format 3), as the repository records it. */
const TURN_BASED_SAVE = readFileSync(resolve('tests', 'unit', 'sim', 'saves', 'format3-seed5-turn22.json'), 'utf8');

/** The save slot's database and object store (`src/app/controller/idb.ts`), and the hook's own key (`src/app/rt/hook-record.ts`). */
const DB = { name: 'tevah-game', version: 1, store: 'tevah-saves', hook: 'rt_hook_campaign' } as const;

/** Reads (or, with `put`, first writes) records of the save slot's database straight from IndexedDB. */
async function records(page: Page, keys: readonly string[], put: Readonly<Record<string, string>> = {}): Promise<Record<string, unknown>> {
  return page.evaluate(
    async ({ db: where, keys: wanted, put: writes }) => {
      const db = await new Promise<IDBDatabase>((done, fail) => {
        const request = indexedDB.open(where.name, where.version);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(where.store)) request.result.createObjectStore(where.store);
        };
        request.onsuccess = () => done(request.result);
        request.onerror = () => fail(request.error);
      });
      try {
        const tx = db.transaction(where.store, 'readwrite');
        const store = tx.objectStore(where.store);
        for (const [key, value] of Object.entries(writes)) store.put(value, key);
        const out: Record<string, unknown> = {};
        for (const key of wanted) {
          const request = store.get(key);
          request.onsuccess = () => (out[key] = request.result ?? null);
        }
        await new Promise<void>((done, fail) => {
          tx.oncomplete = () => done();
          tx.onerror = () => fail(tx.error);
        });
        return out;
      } finally {
        db.close();
      }
    },
    { db: DB, keys, put },
  );
}

/** Hides the page and shows it again, as the browser tells it (a save moment of the game in real time). */
async function hideAndShow(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (const state of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
      document.dispatchEvent(new Event('visibilitychange'));
    }
    await (window as Window).__tevahRt?.flush();
  });
}

test('?rt=1 keeps its game in a record of its own: a stored turn-based game is neither read nor changed, and loads as before without the hook', async ({ page }) => {
  // A game of the turn-based version is stored, and the turn-based title offers it.
  await page.goto('/?lang=en&nosave=1');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await records(page, [], { campaign: TURN_BASED_SAVE });
  await page.goto('/?lang=en');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.locator('[data-role="continue"]')).toBeVisible();
  const told = await page.locator('.title-stored').innerText();
  const before = await records(page, ['campaign', 'plan', DB.hook]);
  expect(before).toEqual({ campaign: TURN_BASED_SAVE, plan: null, [DB.hook]: null });

  // The game in real time does not see it: it starts a new game of its own, and saves it under its own key.
  await openRt(page, SEEDED);
  await expect(screen(page)).toHaveAttribute('data-rt-tick', '0');
  await expect(screen(page)).toHaveAttribute('data-rt-paused-by', 'start');
  const hidden = await page.evaluate(async () => {
    const rt = (window as Window).__tevahRt;
    if (!rt) return { tick: -1, standing: [] as string[] };
    while ((rt.tick() ?? 0) < rt.seasonTicks) {
      const result = await rt.step(rt.seasonTicks - (rt.tick() ?? 0));
      if (result.ran === 0) break;
    }
    const last = await rt.step(7);
    return { tick: rt.tick() ?? -1, standing: last.stoppedBy.map((pause) => pause.cause) };
  });
  const season = hidden.tick;
  // On this seed nothing pauses in those seven ticks, so the game hidden there stands at no pause of its own.
  expect(hidden.standing).toEqual([]);
  await hideAndShow(page);
  await expectSaved(screen(page));
  const after = await records(page, ['campaign', 'plan', DB.hook]);
  expect(after['campaign']).toBe(TURN_BASED_SAVE);
  expect(after['plan']).toBeNull();
  expect(String(after[DB.hook]).startsWith('{"formatVersion":6,')).toBe(true);
  // A reload with the hook loads the hook's game where it was hidden.
  await page.reload();
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(screen(page)).toHaveAttribute('data-rt-tick', String(season));
  await expect(screen(page)).toHaveAttribute('data-rt-paused-by', [...hidden.standing, 'loaded'].join(' '));

  // Without the hook the turn-based game finds its own game as before, and nothing of the hook's.
  await page.goto('/?lang=en');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.locator('.title-stored')).toHaveText(told);
  await expect(page.locator('[data-role="conflict"]')).toHaveCount(0);
  await page.locator('[data-role="continue"]').click();
  await expect(page.locator('.play-screen')).toBeVisible();
  expect((await records(page, ['campaign']))['campaign']).toBe(TURN_BASED_SAVE);
});
