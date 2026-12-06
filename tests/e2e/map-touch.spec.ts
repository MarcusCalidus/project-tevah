import { expect, test } from './fixtures.ts';
import { centre, data, map, openMapShown, pageNotZoomedOrScrolled, touch } from './map-helpers.ts';

test.describe.configure({ timeout: 120_000 });

/** Two fingers on the map. Runs only in the projects with a touch screen where the map is shown (playwright.config.ts). */

test('two fingers pinching zoom the map and never the page', async ({ page }, testInfo) => {
  await openMapShown(page, testInfo);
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

test('two fingers pinching away from the middle keep the land between them in place', async ({ page }, testInfo) => {
  await openMapShown(page, testInfo);
  const c = await centre(page);
  const box = await map(page).boundingBox();
  const w = box?.width ?? 800;
  const h = box?.height ?? 600;
  // A place away from the middle, on the side where no card of the interface stands (the plan's lines and the selection lie at the right).
  const p = { x: c.x - w * 0.15, y: c.y + h * 0.1 };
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
