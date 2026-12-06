import type { Page } from '@playwright/test';
import { expect, languages, test } from './fixtures.ts';
import { data, map, openFixture, openMap } from './map-helpers.ts';

// A software renderer paints the 3D map slowly, on CI and on a loaded machine: a time limit is not a check.
test.describe.configure({ timeout: 120_000 });

/**
 * The map (src/render) on the fixture page. The renderer exposes what a test needs as data attributes on
 * its container (`.map-view`): data-map-ready, data-selected, data-zoom, data-centre-hex, data-frames.
 * Pixels are never read.
 */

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

for (const lang of languages) {
  test(`the page with a fixture shows the map full-screen, and the page itself does not scroll, in ${lang}`, async ({ page }, testInfo) => {
  const shown = await openMap(page, testInfo, '', lang);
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
}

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
  // A middle zoom (the closest zooms are the people's scale, where a drag of 160 px stays inside one hex).
  if (!(await openMap(page, testInfo, '&zoom=0.4'))) return;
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

test('until the camera is moved, a change of the map’s size keeps the opening zoom; a wheel step then zooms in', async ({ page }, testInfo) => {
  if (testInfo.project.name !== 'phone-landscape') return;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (!(await openMap(page, testInfo))) return;
  const start = Number(await data(page, 'zoom'));
  expect(start).toBeCloseTo(0.53, 2);
  for (const size of [
    { width: 800, height: 380 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(size);
    await expect.poll(async () => Number(await data(page, 'zoom'))).toBeCloseTo(start, 3);
    await page.waitForTimeout(200);
    expect(Number(await data(page, 'zoom'))).toBeCloseTo(start, 3);
  }
  const c = await centre(page);
  await page.mouse.move(c.x, c.y);
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => Number(await data(page, 'zoom'))).toBeLessThan(start - 0.02);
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
  // Let the first pictures settle (the sharp ground is painted in after the first frame; the model
  // set and the family load meanwhile, slowly on the throttled phone).
  await expect(map(page)).toHaveAttribute('data-painted', '1', { timeout: 60_000 });
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 60_000 });
  await page.waitForTimeout(300);
  const frames = Number(await data(page, 'frames'));
  await page.waitForTimeout(1200);
  expect(Number(await data(page, 'frames'))).toBe(frames);
});

test('the family stands on the map, and a still picture holds still', async ({ page }, testInfo) => {
  if (!['desktop', 'tablet', 'phone-landscape'].includes(testInfo.project.name)) return;
  if (!(await openFixture(page, testInfo, 'fixture=start&quality=low&still=1&zoom=0'))) return;
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 60_000 });
  await expect(map(page)).toHaveAttribute('data-figures', '8');
  await expect(map(page)).toHaveAttribute('data-painted', '1', { timeout: 30_000 });
  await page.waitForTimeout(300);
  const frames = Number(await data(page, 'frames'));
  await page.waitForTimeout(1500);
  expect(Number(await data(page, 'frames'))).toBe(frames);
});

test('two fingers pinching away from the middle keep the land between them in place', async ({ page }, testInfo) => {
  if (!testInfo.project.use.hasTouch) return;
  if (!(await openMap(page, testInfo))) return;
  const c = await centre(page);
  const box = await map(page).boundingBox();
  const w = box?.width ?? 800;
  const h = box?.height ?? 600;
  const p = { x: c.x + w * 0.2, y: c.y + h * 0.1 };
  const s = Math.min(70, w * 0.12);
  await page.touchscreen.tap(p.x, p.y);
  await expect(map(page)).not.toHaveAttribute('data-selected', '');
  const hex = await data(page, 'selected');
  // The tap opened the place's panel, which lies over this part of the map: close it before the fingers come down.
  await page.keyboard.press('Escape');
  await expect(map(page)).toHaveAttribute('data-selected', '');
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
  await page.touchscreen.tap(p.x, p.y);
  await expect(map(page)).toHaveAttribute('data-selected', hex);
});
