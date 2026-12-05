import { expect, test } from './fixtures.ts';
import { map, openMap } from './map-helpers.ts';

/**
 * The throttled phone (project `phone-landscape-slow`) is a smoke test of the map: it loads, it reaches
 * ready, one tap selects. The whole camera and input suite runs in `map.spec.ts` at the gate's sizes.
 */
test.describe.configure({ timeout: 300_000 });

test('on a slow phone the map loads, is ready, and a tap selects a hex', async ({ page }, testInfo) => {
  expect(await openMap(page, testInfo)).toBe(true);
  await expect(page.locator('.map-view canvas')).toBeVisible();
  await expect(map(page)).toHaveAttribute('data-selected', '');
  const box = await map(page).boundingBox();
  if (!box) throw new Error('no map');
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect(map(page)).not.toHaveAttribute('data-selected', '');
});
