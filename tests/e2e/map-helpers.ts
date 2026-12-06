import type { Page, TestInfo } from '@playwright/test';
import { expect, openGame } from './fixtures.ts';

/** Shared by the map specs: the map's container and what a test reads from its data attributes. */
export const map = (page: Page) => page.locator('.map-view');

/**
 * Opens the fixture page; false on a portrait phone, where the rotate screen hides the map.
 * The fixture is `early`, not `start`: in the first season the commission's texts lie over the map
 * and take the pointer and the keys until the player has read them.
 */
export async function openMap(page: Page, testInfo: TestInfo, query = '', lang = 'en'): Promise<boolean> {
  await openGame(page, `lang=${lang}&fixture=early&quality=low${query}`);
  if (testInfo.project.metadata['rotateScreen'] === true) return false;
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
  return true;
}

export async function data(page: Page, name: string): Promise<string> {
  return (await map(page).getAttribute(`data-${name}`)) ?? '';
}

/** Opens a fixture page with its own query (quality, still, hex, zoom), as openMap does. */
export async function openFixture(page: Page, testInfo: TestInfo, query: string): Promise<boolean> {
  await openGame(page, query);
  if (testInfo.project.metadata['rotateScreen'] === true) return false;
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
  return true;
}

/** The map must be shown: for the specs of projects where it is never hidden by the rotate screen. */
export async function openMapShown(page: Page, testInfo: TestInfo, query = '', lang = 'en'): Promise<void> {
  expect(await openMap(page, testInfo, query, lang), 'the map is shown in this project').toBe(true);
}

export async function centre(page: Page): Promise<{ x: number; y: number }> {
  const box = await map(page).boundingBox();
  if (!box) throw new Error('no map');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export async function pageNotZoomedOrScrolled(page: Page): Promise<void> {
  const v = await page.evaluate(() => ({ scale: window.visualViewport?.scale ?? 1, x: window.scrollX, y: window.scrollY }));
  expect(v).toEqual({ scale: 1, x: 0, y: 0 });
}

/** Touch events through the DevTools protocol: one or two fingers, moved in steps. */
export async function touch(page: Page, paths: { x: number; y: number }[][], steps = 6): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const at = (k: number) =>
    paths.map(([from, to], id) => {
      const a = from as { x: number; y: number };
      const b = to ?? a;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, id };
    });
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let i = 1; i <= steps; i++) await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / steps) });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await session.detach();
}

/** As openFixture, for specs of projects where the map is never hidden: fails if it is not shown. */
export async function openFixtureShown(page: Page, testInfo: TestInfo, query: string): Promise<void> {
  expect(await openFixture(page, testInfo, query), 'the map is shown in this project').toBe(true);
}
