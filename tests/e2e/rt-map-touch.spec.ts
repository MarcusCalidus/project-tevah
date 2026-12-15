import type { Page } from '@playwright/test';
import { expect, openGame, test } from './fixtures.ts';
import { centre, data, map, openRtMapShown, pageNotZoomedOrScrolled, touch } from './map-helpers.ts';

test.describe.configure({ timeout: 120_000 });

/**
 * Two fingers on the map of the game in real time, and a finger resting on a round button: the twin of `map-touch.spec.ts` (step 32b),
 * in the projects with a touch screen where its twin runs. Turning the view with two fingers is left to the step that brings turning to
 * this page.
 */

/** The hex of the ground under a point of the page, as the map picks it (a tap chooses no hex in real time, so the test asks the map). */
const hexUnder = (page: Page, p: { x: number; y: number }): Promise<number | null> =>
  page.evaluate(([x, y]) => (window as unknown as { __tevahMap: { pickPoint(x: number, y: number): { hex: number } | null } }).__tevahMap.pickPoint(x, y)?.hex ?? null, [p.x, p.y] as const);

test('two fingers pinching zoom the map and never the page', async ({ page }, testInfo) => {
  await openRtMapShown(page, testInfo);
  const c = await centre(page);
  const before = Number(await data(page, 'zoom'));
  await touch(page, [
    [
      { x: c.x - 30, y: c.y },
      { x: c.x - 120, y: c.y },
    ],
    [
      { x: c.x + 30, y: c.y },
      { x: c.x + 120, y: c.y },
    ],
  ]);
  await expect.poll(async () => Number(await data(page, 'zoom'))).toBeLessThan(before);
  expect(await data(page, 'selected')).toBe('');
  await expect(page.locator('.rt-side')).toBeHidden();
  await pageNotZoomedOrScrolled(page);
});

test('two fingers pinching away from the middle keep the land between them in place', async ({ page }, testInfo) => {
  await openRtMapShown(page, testInfo);
  const c = await centre(page);
  const box = await map(page).boundingBox();
  const w = box?.width ?? 800;
  const h = box?.height ?? 600;
  // A place away from the middle, on the side where no card of the interface stands.
  const p = { x: c.x - w * 0.15, y: c.y + h * 0.1 };
  const s = Math.min(70, w * 0.12);
  const hex = await hexUnder(page, p);
  expect(hex, 'land under the place').not.toBeNull();
  const before = Number(await data(page, 'zoom'));
  await touch(page, [
    [
      { x: p.x - s * 0.25, y: p.y },
      { x: p.x - s, y: p.y },
    ],
    [
      { x: p.x + s * 0.25, y: p.y },
      { x: p.x + s, y: p.y },
    ],
  ]);
  await expect.poll(async () => Number(await data(page, 'zoom'))).toBeLessThan(before);
  expect(await hexUnder(page, p)).toBe(hex);
});

test('a finger that rests on a round button shows its name and does not open its screen; a short tap opens it', async ({ page }) => {
  await openGame(page, 'rt=1&lang=en&fixture=midgame&quality=low');
  await expect(page.locator('.rt-play')).toHaveAttribute('data-ready', '1');
  const box = page.locator('.rt-strip .hud-btn[data-k="design"]');
  const button = box.locator('button');
  const at = await button.boundingBox();
  expect(at).not.toBeNull();
  const point = { x: (at?.x ?? 0) + (at?.width ?? 0) / 2, y: (at?.y ?? 0) + (at?.height ?? 0) / 2 };
  const session = await page.context().newCDPSession(page);
  // Resting: the finger goes down, stays for 800 ms, and goes up.
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 0 }] });
  await expect(box).toHaveClass(/is-named/);
  await expect(box.locator('.btn-name')).toBeVisible();
  await page.waitForTimeout(300);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(300);
  await expect(page.locator('.design-screen')).toHaveCount(0);
  await expect(page.locator('.rt-play')).toBeVisible();
  // A short tap opens the screen.
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 0 }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.design-screen')).toBeVisible();
  await session.detach();
});
