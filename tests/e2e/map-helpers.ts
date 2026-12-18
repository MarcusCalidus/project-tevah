import type { Page, TestInfo } from '@playwright/test';
import { expect, openGame } from './fixtures.ts';

/** Shared by the map specs: the map's container and what a test reads from its data attributes. */
export const map = (page: Page) => page.locator('.map-view');

/**
 * Waits until the map has drawn every frame that opening it asks for, so that a test can go on to say that nothing more is drawn.
 * The marks alone do not say that. The last paint of the ground asks for its frame up to 0.3 s later (`PAINT_FRAME_MS` in
 * `src/render/index.ts`), and the one draw of everything in the scene (step 26k: not counted as a frame, marked `data-drawn-all`) can
 * run in between. A software renderer then needs seconds for those two pictures and holds every frame back meanwhile: measured on
 * the landscape phone's project, the paint's frame came 2.1 to 3.7 s after `data-painted="1"` in about half of the runs, and within
 * 0.25 s in the others. A test that read the frame count 0.3 s after the marks could read it before that frame, and counted it as
 * drawn "while nothing moves" (CI on pull request 136, 2026-12-18: 12 for 11).
 *
 * So: the three marks; then 0.4 s, by which a frame the last paint asked for has been asked for; then two animation frames of the
 * page, which come only once the renderer lets frames through again, and after any frame asked for before them. The wait draws
 * nothing in the map and counts no frame. What a test asserts after it is unchanged.
 */
export async function mapAtRest(page: Page): Promise<void> {
  await expect(map(page)).toHaveAttribute('data-painted', '1', { timeout: 60_000 });
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 60_000 });
  await expect(map(page)).toHaveAttribute('data-drawn-all', '1', { timeout: 60_000 });
  await page.waitForTimeout(400);
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}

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

/**
 * Two fingers twisted round a point through the DevTools protocol: they stay `radius` from it on opposite sides and turn by `degrees`
 * (positive: clockwise on the screen) in `steps` moves along the circle, so that their span never changes and nothing pinches.
 */
export async function twist(page: Page, at: { x: number; y: number }, radius: number, degrees: number, steps = 12): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const fingers = (k: number) => {
    const a = (degrees * Math.PI * k) / 180 / steps;
    const dx = Math.cos(a) * radius;
    const dy = Math.sin(a) * radius;
    return [
      { x: at.x - dx, y: at.y - dy, id: 0 },
      { x: at.x + dx, y: at.y + dy, id: 1 },
    ];
  };
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(0) });
  for (let i = 1; i <= steps; i++) await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(i) });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await session.detach();
}

/** The signed angle of a `data-yaw` in degrees, in (-180, 180]: 350.0 is -10. */
export function signedYaw(value: string): number {
  const d = Number(value) % 360;
  return d > 180 ? d - 360 : d <= -180 ? d + 360 : d;
}

/** As openFixture, for specs of projects where the map is never hidden: fails if it is not shown. */
export async function openFixtureShown(page: Page, testInfo: TestInfo, query: string): Promise<void> {
  expect(await openFixture(page, testInfo, query), 'the map is shown in this project').toBe(true);
}

/**
 * The page of the game in real time with a fixture carried over, as `openMap` opens the turn page (step 32b): the fixture
 * `early` by default, which opens on the play screen with nothing over the map. False on a portrait phone, where the rotate screen
 * hides the map.
 */
export async function openRtMap(page: Page, testInfo: TestInfo, query = '', lang = 'en'): Promise<boolean> {
  return openRtFixture(page, testInfo, `lang=${lang}&fixture=early&quality=low${query}`);
}

/** As `openFixture`, on the page of the game in real time: the query names its own fixture, quality, still, hex and zoom. */
export async function openRtFixture(page: Page, testInfo: TestInfo, query: string): Promise<boolean> {
  await openGame(page, query);
  await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-ready', '1');
  if (testInfo.project.metadata['rotateScreen'] === true) return false;
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
  return true;
}

/** As `openMapShown`, on the page of the game in real time. */
export async function openRtMapShown(page: Page, testInfo: TestInfo, query = '', lang = 'en'): Promise<void> {
  expect(await openRtMap(page, testInfo, query, lang), 'the map is shown in this project').toBe(true);
}

/** As `openFixtureShown`, on the page of the game in real time. */
export async function openRtFixtureShown(page: Page, testInfo: TestInfo, query: string): Promise<void> {
  expect(await openRtFixture(page, testInfo, query), 'the map is shown in this project').toBe(true);
}
