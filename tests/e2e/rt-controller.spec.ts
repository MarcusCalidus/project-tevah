import type { Page } from '@playwright/test';
import type { RtHooks } from '../../src/app/rt/page.ts';
import { expect, test, text } from './fixtures.ts';

/**
 * The controller of the game in real time behind `?rt=1` (step 28): the bare screen carries the controller's state as data
 * attributes on `.rt-screen` (`data-rt-tick`, `-running`, `-speed`, `-paused-by`, `-saving`, `-status`, `-ready`), and
 * `window.__tevahRt` drives it. No test waits for a fixed time: each waits on an attribute. Without `?rt=1` the page is the
 * turn-based game as before. Runs on `desktop` only (playwright.config.ts): it tests the controller, not a layout.
 */

const screen = (page: Page) => page.locator('.rt-screen');

/** The hooks, as the page installs them (`src/app/rt/page.ts`). */
type Window = { __tevahRt?: RtHooks };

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

test('with ?rt=1 the page is ready and paused at tick 0, shows no text, and step moves the tick and stops at the first pause', async ({ page }) => {
  await openRt(page);
  await expect(screen(page)).toHaveAttribute('data-rt-tick', '0');
  await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
  await expect(screen(page)).toHaveAttribute('data-rt-paused-by', 'start');
  await expect(screen(page)).toHaveAttribute('data-rt-status', 'playing');
  expect(await page.locator('body').innerText()).toBe('');
  // The first tick tells that the hull's design must be set, which pauses: step(100) runs one tick.
  const first = await page.evaluate(() => (window as Window).__tevahRt?.step(100));
  expect(first).toMatchObject({ ran: 1, tick: 1, stoppedBy: [{ cause: 'event', event: { id: 'design_needed' } }] });
  await expect(screen(page)).toHaveAttribute('data-rt-tick', '1');
  await expect(screen(page)).toHaveAttribute('data-rt-paused-by', 'start event');
  const places = await page.evaluate(() => (window as Window).__tevahRt?.places());
  expect(places).toHaveLength(8);
});

test('a reload brings the saved game back where it was saved: a season’s start, from IndexedDB', async ({ page }) => {
  await openRt(page);
  const season = await page.evaluate(async () => {
    const rt = (window as Window).__tevahRt;
    if (!rt) return -1;
    // Through every pause up to the first season's start, which is a save moment.
    while ((rt.tick() ?? 0) < rt.seasonTicks) {
      const result = await rt.step(rt.seasonTicks - (rt.tick() ?? 0));
      if (result.ran === 0) break;
    }
    await rt.flush();
    return rt.tick();
  });
  expect(season).toBeGreaterThan(0);
  await expect(screen(page)).toHaveAttribute('data-rt-saving', 'ok');
  await page.reload();
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(screen(page)).toHaveAttribute('data-rt-tick', String(season));
  await expect(screen(page)).toHaveAttribute('data-rt-paused-by', 'loaded');
  await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
});

test('resume at 4× moves the tick on in real time, and pause stops it', async ({ page }) => {
  await openRt(page, '&nosave=1');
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
