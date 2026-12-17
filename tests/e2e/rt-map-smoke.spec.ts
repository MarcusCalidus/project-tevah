import { expect, test } from './fixtures.ts';
import { map, openRtMap } from './map-helpers.ts';

/**
 * The throttled phone (project `phone-landscape-slow`): a smoke test of the map of the game in real time, the twin of `map-smoke.spec.ts`
 * (step 32b). It loads, it reaches ready, one tap on a figure chooses that member.
 */
test.describe.configure({ timeout: 300_000 });

test('on a slow phone the map loads, is ready, and a tap on a figure chooses that member', async ({ page }, testInfo) => {
  expect(await openRtMap(page, testInfo, '&zoom=0.12')).toBe(true);
  await expect(page.locator('.map-view canvas')).toBeVisible();
  await expect(page.locator('.rt-side')).toBeHidden();
  // A member whose body is in view and not under the interface: the tap goes a little above the feet, on the body.
  const target = await page.evaluate(() => {
    type Figure = { key: string; x: number; y: number };
    const view = (window as unknown as { __tevahMap: { rtFigures(): Figure[]; screenOfPoint(p: { x: number; y: number }): { x: number; y: number; visible: boolean } | null } }).__tevahMap;
    const canvas = document.querySelector('.rt-play .rt-stage canvas');
    for (const f of view.rtFigures()) {
      if (f.key.startsWith('neph:')) continue;
      const s = view.screenOfPoint({ x: f.x, y: f.y });
      if (s?.visible && document.elementFromPoint(s.x, s.y - 8) === canvas) return { key: f.key, x: s.x, y: s.y - 8 };
    }
    return null;
  });
  expect(target, 'a member of the family stands in view').not.toBeNull();
  await page.touchscreen.tap(target?.x ?? 0, target?.y ?? 0);
  await expect(page.locator('.rt-play')).toHaveAttribute('data-side', 'member');
  await expect(page.locator(`.rt-member[data-member="${target?.key ?? ''}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect(map(page)).toHaveAttribute('data-map-ready', '1');
});
