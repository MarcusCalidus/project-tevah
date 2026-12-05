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
