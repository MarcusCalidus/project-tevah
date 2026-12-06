import { expect, test } from './fixtures.ts';
import { centre, data, openMapShown } from './map-helpers.ts';

test.describe.configure({ timeout: 120_000 });

/** The landscape phone's opening zoom. Runs only in phone-landscape (playwright.config.ts). */

test('until the camera is moved, a change of the map’s size keeps the opening zoom; a wheel step then zooms in', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openMapShown(page, testInfo);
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
