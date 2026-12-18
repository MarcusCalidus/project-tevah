import type { Page } from '@playwright/test';
import type { RtHooks } from '../../src/app/rt/page.ts';
import { expect, test, text } from './fixtures.ts';
import { expectSaved, newGameFromTitle } from './rt-helpers.ts';

// The page of the game in real time mounts the 3D map on every visit, and a software renderer paints slowly: the longer limit of the specs
// that open the map (playwright.config.ts). A limit is not a check. On a slow runner of CI a test of 35 to 53 seconds ran past one minute
// (step 32b, CI's third run on pull request 133).
test.describe.configure({ timeout: 120_000 });

/**
 * The controller of the game in real time (step 28; the game itself since step 32c): the screen's root carries the controller's state as
 * data attributes on `.rt-screen` (`data-rt-tick`, `-running`, `-speed`, `-paused-by`, `-saving`, `-status`, `-ready`), and
 * `window.__tevahRt` drives it. No test waits for a fixed time: each waits on an attribute. The saved games of the published versions on
 * the real save slot are rt-saves.spec.ts's. Runs on `desktop` only (playwright.config.ts): it tests the controller, not a layout.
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

/** Opens the page; without a fixture it opens on the title, where "New game" starts the game (step 32c). */
async function openRt(page: Page, query = ''): Promise<void> {
  await page.goto(`/?lang=en${query}`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
  if (!query.includes('fixture=')) await newGameFromTitle(page);
}

test('a visit opens on the title of the game in real time, with its hooks and no game yet; an old ?rt=1 in the address changes nothing', async ({ page }) => {
  for (const address of ['/?lang=en&nosave=1', '/?lang=en&nosave=1&rt=1']) {
    await page.goto(address);
    await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('en', 'ui.game_title'));
    await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
    await expect(screen(page)).toHaveAttribute('data-rt-status', 'no_campaign');
    await expect(screen(page)).toHaveAttribute('data-rt-tick', '');
    expect(await page.evaluate(() => typeof (window as Window).__tevahRt?.step)).toBe('function');
    await expect(page.locator('[data-role="new_game"]')).toBeFocused();
    await expect(page.locator('[data-role="continue"]')).toHaveCount(0);
  }
});

test('a new game from the title is ready and paused at tick 0 with the play screen, and step moves the tick and stops at the first pause', async ({ page }) => {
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
  // A loaded game stands at the pauses it was saved at, before `loaded` (step 29a, rules sections 15 and 18), under the title's Continue.
  await expect(screen(page)).toHaveAttribute('data-rt-paused-by', [...saved.standing, 'loaded'].join(' '));
  await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
  await expect(page.locator('[data-role="continue"]')).toBeVisible();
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

test('?fixture= carries a prepared campaign of the season engine over, in memory, and opens on the play screen', async ({ page }) => {
  await openRt(page, '&fixture=late');
  await expect(screen(page)).toHaveAttribute('data-rt-paused-by', 'carried_over');
  await expect(page.locator('.rt-screen .rt-play')).toBeVisible();
  expect(await page.evaluate(() => (window as Window).__tevahRt?.controller.rtNotice())).toBe('carried_over');
  expect(Number(await screen(page).getAttribute('data-rt-tick'))).toBeGreaterThan(0);
});
