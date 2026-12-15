import { expect, test } from './fixtures.ts';
import { centre, data, map, openMapShown, pageNotZoomedOrScrolled, signedYaw, touch, twist } from './map-helpers.ts';
import { openFixture, readAndClose } from './hud-helpers.ts';

test.describe.configure({ timeout: 120_000 });

/**
 * Two fingers on the map, and a finger resting on a round button. Runs only in the projects with a touch screen where the map is shown (playwright.config.ts).
 * Twisting two fingers turns the view (step 23; on every map since step 26k: map-turn.spec.ts has the rest of turning), and a plain
 * pinch or a plain two-finger pan turns nothing.
 */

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

test('a finger that rests on a round button shows its name and does not open its screen; a short tap opens it', async ({ page }) => {
  await openFixture(page, 'midgame');
  if (await page.locator('.overlay').isVisible()) await readAndClose(page);
  const box = page.locator('.hud-btn[data-k="design"]');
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
  await expect(page.locator('.play-screen')).toBeVisible();
  // A short tap opens the screen.
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 0 }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.design-screen')).toBeVisible();
  await session.detach();
});

test('a plain pinch and a plain two-finger pan turn nothing: the yaw stays exactly north while the map zooms and moves', async ({ page }, testInfo) => {
  await openMapShown(page, testInfo, '&still=1&zoom=0.4');
  await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
  const c = await centre(page);
  const zoom = Number(await data(page, 'zoom'));
  // A pinch along a level line: the fingers' line never turns.
  await touch(page, [
    [
      { x: c.x - 30, y: c.y },
      { x: c.x - 130, y: c.y },
    ],
    [
      { x: c.x + 30, y: c.y },
      { x: c.x + 130, y: c.y },
    ],
  ]);
  await expect.poll(async () => Number(await data(page, 'zoom'))).toBeLessThan(zoom);
  await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
  // Two fingers moved together, apart by a fixed span, farther than a hex is wide at this zoom: the map moves with them.
  const hex = await data(page, 'centre-hex');
  const zoomed = await data(page, 'zoom');
  await touch(page, [
    [
      { x: c.x - 60, y: c.y + 60 },
      { x: c.x - 60 - 300, y: c.y - 60 },
    ],
    [
      { x: c.x + 60, y: c.y + 60 },
      { x: c.x + 60 - 300, y: c.y - 60 },
    ],
  ], 12);
  await expect.poll(() => data(page, 'centre-hex')).not.toBe(hex);
  await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
  expect(await data(page, 'zoom')).toBe(zoomed);
  expect(await data(page, 'selected')).toBe('');
  await pageNotZoomedOrScrolled(page);
});

test('a plain two-finger pan at the closest zoom keeps the zoom whichever finger the browser moves first: the two touch ids swapped here', async ({ page }, testInfo) => {
  // The test above with the pan's two touch ids swapped (step 27b): the browser hands two touch points' moves over one pointer at a
  // time, in an order of its own by id (in Chrome as measured in step 27b, the later id first), so that with the ids swapped the other
  // finger leads. Before, the zoom drifted (0.000 to 0.099) when the leading finger's step lengthened the span and was clamped at the
  // limit while the other finger's step back was not: with these ids that happened on every run, with the ids of the test above only
  // now and then. The gestures now measure each touch move from where it began.
  await openMapShown(page, testInfo, '&still=1&zoom=0.4');
  await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
  const c = await centre(page);
  const zoom = Number(await data(page, 'zoom'));
  await touch(page, [
    [
      { x: c.x - 30, y: c.y },
      { x: c.x - 130, y: c.y },
    ],
    [
      { x: c.x + 30, y: c.y },
      { x: c.x + 130, y: c.y },
    ],
  ]);
  await expect.poll(async () => Number(await data(page, 'zoom'))).toBeLessThan(zoom);
  await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
  const hex = await data(page, 'centre-hex');
  const zoomed = await data(page, 'zoom');
  // The pinch has brought the map to its closest zoom, where the clamp dropped one finger's step.
  expect(zoomed).toBe('0.000');
  await touch(page, [
    [
      { x: c.x + 60, y: c.y + 60 },
      { x: c.x + 60 - 300, y: c.y - 60 },
    ],
    [
      { x: c.x - 60, y: c.y + 60 },
      { x: c.x - 60 - 300, y: c.y - 60 },
    ],
  ], 12);
  await expect.poll(() => data(page, 'centre-hex')).not.toBe(hex);
  await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
  expect(await data(page, 'zoom')).toBe(zoomed);
  expect(await data(page, 'selected')).toBe('');
  await pageNotZoomedOrScrolled(page);
});

test('two fingers twisted turn the view and keep the zoom, and two fingers pinching zoom and do not turn it', async ({ page }, testInfo) => {
  await openMapShown(page, testInfo, '&still=1&zoom=0.4');
  await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
  const c = await centre(page);
  const zoom = await data(page, 'zoom');
  // Clockwise on the screen: the land turns with the fingers, so the view's heading turns the other way (west of north).
  await twist(page, c, 70, 60);
  await expect.poll(async () => signedYaw(await data(page, 'yaw'))).toBeLessThan(-5);
  expect(await data(page, 'zoom')).toBe(zoom);
  expect(await data(page, 'selected')).toBe('');
  await pageNotZoomedOrScrolled(page);
  const turned = await data(page, 'yaw');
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
  await expect.poll(async () => Number(await data(page, 'zoom'))).toBeLessThan(Number(zoom));
  expect(await data(page, 'yaw')).toBe(turned);
  expect(await data(page, 'selected')).toBe('');
  await pageNotZoomedOrScrolled(page);
});
