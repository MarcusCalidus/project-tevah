import type { Page, TestInfo } from '@playwright/test';
import { expect, openGame, test } from './fixtures.ts';

/**
 * The map (src/render) on the fixture page. The renderer exposes what a test needs as data attributes on
 * its container (`.map-view`): data-map-ready, data-selected, data-zoom, data-centre-hex, data-frames.
 * Pixels are never read.
 */

const map = (page: Page) => page.locator('.map-view');

async function openMap(page: Page, testInfo: TestInfo, query = ''): Promise<boolean> {
  // The map's mount and its model set take several times longer on the throttled phone: give the test the time.
  if (testInfo.project.name === 'phone-landscape-slow') test.slow();
  await openGame(page, `fixture=early&quality=low${query}`);
  if (testInfo.project.metadata['rotateScreen'] === true) return false;
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 20_000 });
  return true;
}

async function data(page: Page, name: string): Promise<string> {
  return (await map(page).getAttribute(`data-${name}`)) ?? '';
}

async function centre(page: Page): Promise<{ x: number; y: number }> {
  const box = await map(page).boundingBox();
  if (!box) throw new Error('no map');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function pageNotZoomedOrScrolled(page: Page): Promise<void> {
  const v = await page.evaluate(() => ({ scale: window.visualViewport?.scale ?? 1, x: window.scrollX, y: window.scrollY }));
  expect(v).toEqual({ scale: 1, x: 0, y: 0 });
}

/** Touch events through the DevTools protocol: one or two fingers, moved in steps. */
async function touch(page: Page, paths: { x: number; y: number }[][], steps = 6): Promise<void> {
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

test('the page with a fixture shows the map full-screen, and the page itself does not scroll', async ({ page }, testInfo) => {
  const shown = await openMap(page, testInfo);
  if (!shown) {
    await expect(map(page)).toBeHidden();
    return;
  }
  const box = await map(page).boundingBox();
  const viewport = page.viewportSize();
  expect(box && viewport && Math.round(box.width) === viewport.width && Math.round(box.height) === viewport.height).toBe(true);
  await expect(page.locator('.map-view canvas')).toBeVisible();
  expect(await data(page, 'selected')).toBe('');
  await pageNotZoomedOrScrolled(page);
});

test('a tap or click selects the hex under it and does not move the map', async ({ page }, testInfo) => {
  if (!(await openMap(page, testInfo))) return;
  const c = await centre(page);
  const under = await data(page, 'centre-hex');
  const zoom = await data(page, 'zoom');
  expect(Number(under)).toBeGreaterThanOrEqual(0);
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(c.x, c.y);
  else await page.mouse.click(c.x, c.y);
  await expect(map(page)).toHaveAttribute('data-selected', under);
  expect(await data(page, 'centre-hex')).toBe(under);
  expect(await data(page, 'zoom')).toBe(zoom);
});

test('a drag moves the map and selects nothing', async ({ page }, testInfo) => {
  if (!(await openMap(page, testInfo, '&zoom=0.3'))) return;
  const c = await centre(page);
  const before = await data(page, 'centre-hex');
  if (testInfo.project.use.hasTouch) {
    await touch(page, [[c, { x: c.x - 160, y: c.y - 60 }]]);
  } else {
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(c.x - 160, c.y - 60, { steps: 8 });
    await page.mouse.up();
  }
  await expect.poll(() => data(page, 'centre-hex')).not.toBe(before);
  expect(await data(page, 'selected')).toBe('');
  await pageNotZoomedOrScrolled(page);
});

test('the mouse wheel zooms the map towards the cursor; the page neither zooms nor scrolls', async ({ page }, testInfo) => {
  if (!(await openMap(page, testInfo))) return;
  const c = await centre(page);
  const before = Number(await data(page, 'zoom'));
  await page.mouse.move(c.x, c.y);
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => Number(await data(page, 'zoom'))).toBeLessThan(before);
  const closer = Number(await data(page, 'zoom'));
  // A trackpad pinch arrives as a wheel event with the control key held.
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 60);
  await page.keyboard.up('Control');
  await expect.poll(async () => Number(await data(page, 'zoom'))).toBeGreaterThan(closer);
  await pageNotZoomedOrScrolled(page);
});

test('two fingers pinching zoom the map and never the page', async ({ page }, testInfo) => {
  // A desktop with a mouse has no fingers; the trackpad pinch is covered by the wheel test.
  if (!testInfo.project.use.hasTouch) return;
  if (!(await openMap(page, testInfo))) return;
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
  await pageNotZoomedOrScrolled(page);
});

test('the keys + and - zoom and the arrow keys pan, at once for reduced motion', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (!(await openMap(page, testInfo, '&zoom=0.3'))) return;
  const zoom = Number(await data(page, 'zoom'));
  await page.keyboard.press('+');
  await expect.poll(async () => Number(await data(page, 'zoom'))).toBeLessThan(zoom);
  const closer = Number(await data(page, 'zoom'));
  await page.keyboard.press('-');
  await expect.poll(async () => Number(await data(page, 'zoom'))).toBeGreaterThan(closer);
  const hex = await data(page, 'centre-hex');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(() => data(page, 'centre-hex')).not.toBe(hex);
});

test('nothing is drawn while nothing moves', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (!(await openMap(page, testInfo))) return;
  // Let the first pictures settle (the sharp ground is painted in after the first frame).
  await expect(map(page)).toHaveAttribute('data-painted', '1', { timeout: 25_000 });
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 25_000 });
  await page.waitForTimeout(300);
  const frames = Number(await data(page, 'frames'));
  await page.waitForTimeout(1200);
  expect(Number(await data(page, 'frames'))).toBe(frames);
});
