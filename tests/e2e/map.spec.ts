import { expect, languages, test } from './fixtures.ts';
import { centre, data, map, openFixtureShown, openMapShown, pageNotZoomedOrScrolled, touch } from './map-helpers.ts';
import { SUN_FROM } from '../../src/art/light.ts';
import { fixtureState, getMap } from '../../src/sim/index.ts';

// A software renderer paints the 3D map slowly, on CI and on a loaded machine: a time limit is not a check.
test.describe.configure({ timeout: 120_000 });

/**
 * The map (src/render) on the fixture page. The renderer exposes what a test needs as data attributes on
 * its container (`.map-view`): data-map-ready, data-selected, data-zoom, data-centre-hex, data-frames.
 * Pixels are never read.
 *
 * Runs in desktop, tablet and phone-landscape (playwright.config.ts). Touch-only tests are in map-touch.spec.ts,
 * the phone's in map-phone.spec.ts, the rotate screen's in map-rotate.spec.ts.
 */

for (const lang of languages) {
  test(`the page with a fixture shows the map full-screen, and the page itself does not scroll, in ${lang}`, async ({ page }, testInfo) => {
    await openMapShown(page, testInfo, '', lang);
    const box = await map(page).boundingBox();
    const viewport = page.viewportSize();
    expect(box && viewport && Math.round(box.width) === viewport.width && Math.round(box.height) === viewport.height).toBe(true);
    await expect(page.locator('.map-view canvas')).toBeVisible();
    expect(await data(page, 'selected')).toBe('');
    await pageNotZoomedOrScrolled(page);
  });
}

test('a tap or click selects the hex under it and does not move the map', async ({ page }, testInfo) => {
  await openMapShown(page, testInfo);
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
  await openMapShown(page, testInfo, '&zoom=0.4');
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
  await openMapShown(page, testInfo);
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

test('the keys + and - zoom and the arrow keys pan, at once for reduced motion', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openMapShown(page, testInfo, '&zoom=0.3');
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
  await openMapShown(page, testInfo);
  // Let the first pictures settle (the sharp ground is painted in after the first frame; the model
  // set and the family load meanwhile, slowly on the throttled phone).
  await expect(map(page)).toHaveAttribute('data-painted', '1', { timeout: 60_000 });
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 60_000 });
  await page.waitForTimeout(300);
  const frames = Number(await data(page, 'frames'));
  await page.waitForTimeout(1200);
  expect(Number(await data(page, 'frames'))).toBe(frames);
});

test('the mist’s edge stands still for reduced motion and in a still picture, also while the map moves', async ({ page }, testInfo) => {
  type Clock = { __tevahMap: { mistClock: { still: boolean; time: number } } };
  const clock = (): Promise<{ still: boolean; time: number }> => page.evaluate(() => (window as unknown as Clock).__tevahMap.mistClock);
  for (const [query, reduce] of [['&quality=high&still=1', false], ['&quality=high', true]] as const) {
    await page.emulateMedia({ reducedMotion: reduce ? 'reduce' : 'no-preference' });
    await openMapShown(page, testInfo, query);
    const before = Number(await data(page, 'frames'));
    // Frames are drawn (the arrow keys pan the map): the mist's clock does not run in them.
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await expect.poll(async () => Number(await data(page, 'frames'))).toBeGreaterThan(before);
    await page.waitForTimeout(500);
    expect(await clock()).toEqual({ still: true, time: 0 });
  }
});

test('the report of what is in view draws nothing and asks for no frame', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openMapShown(page, testInfo);
  await expect(map(page)).toHaveAttribute('data-painted', '1', { timeout: 60_000 });
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 60_000 });
  await page.waitForTimeout(300);
  const frames = Number(await data(page, 'frames'));
  type Report = { land: Record<string, number>; nearness: number; work: Record<string, number>; smith: number; herd: number; market: number };
  const reports = await page.evaluate(() => {
    const view = (window as unknown as { __tevahMap: { sceneInView(): Report } }).__tevahMap;
    return Array.from({ length: 10 }, () => view.sceneInView());
  });
  // The same camera gives the same report, and every number is a share.
  for (const r of reports) expect(r).toEqual(reports[0]);
  const first = reports[0] as Report;
  for (const v of [...Object.values(first.land), first.nearness, ...Object.values(first.work), first.smith, first.herd, first.market]) {
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(1);
  }
  // The opening view looks at home: open land, at a middle distance.
  expect(first.land['open']).toBeGreaterThan(0.3);
  expect(first.nearness).toBeGreaterThan(0);
  expect(first.nearness).toBeLessThan(1);
  await page.waitForTimeout(1200);
  expect(Number(await data(page, 'frames'))).toBe(frames);
});

test('the family stands on the map, and a still picture holds still', async ({ page }, testInfo) => {
  await openFixtureShown(page, testInfo, 'fixture=start&quality=low&still=1&zoom=0');
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 60_000 });
  await expect(map(page)).toHaveAttribute('data-figures', '8');
  await expect(map(page)).toHaveAttribute('data-painted', '1', { timeout: 30_000 });
  // The turn-based map builds nothing of the game in real time's timber moved by hand (step 25c).
  await expect(map(page)).not.toHaveAttribute('data-loads-built', /.*/);
  // Nor the trunks what is pulled keeps off (step 25c, round 3).
  await expect(map(page)).not.toHaveAttribute('data-trunk-stands', /.*/);
  await page.waitForTimeout(300);
  const frames = Number(await data(page, 'frames'));
  await page.waitForTimeout(1500);
  expect(Number(await data(page, 'frames'))).toBe(frames);
  // Orders given while planning move two members to their work (decision 128): still eight figures, and a still picture holds still.
  const explored = fixtureState('start').explored;
  const forest = getMap().hexes.find((h) => h.terrain === 'forest' && explored[h.index] === 1)?.index ?? -1;
  expect(forest).toBeGreaterThanOrEqual(0);
  await page.evaluate(
    ([ark, forestHex]) => (window as unknown as { __tevahMap: { setPlan(o: unknown): void } }).__tevahMap.setPlan({ noah: { task: 'hew', hex: ark }, shem: { task: 'haul', hex: forestHex, cargo: 'logs' } }),
    [getMap().ark, forest] as const,
  );
  await expect(map(page)).toHaveAttribute('data-figures', '8');
  await page.waitForTimeout(300);
  const after = Number(await data(page, 'frames'));
  await page.waitForTimeout(1500);
  expect(Number(await data(page, 'frames'))).toBe(after);
});

test('the sun shines from the south-east at every level, also where it casts no shadow', async ({ page }, testInfo) => {
  // Before step 13b the low level (no shadow map) left the sun at three.js's default, straight overhead.
  const l = Math.hypot(SUN_FROM.east, SUN_FROM.up, SUN_FROM.south);
  const expected = [SUN_FROM.east, SUN_FROM.up, SUN_FROM.south].map((v) => (v / l).toFixed(2)).join(',');
  await openFixtureShown(page, testInfo, 'fixture=midgame&quality=low&still=1');
  await expect(map(page)).toHaveAttribute('data-sun', expected);
  await page.evaluate(() => (window as unknown as { __tevahMap: { setQuality(q: string): void } }).__tevahMap.setQuality('medium'));
  await expect(map(page)).toHaveAttribute('data-quality', 'medium');
  await expect(map(page)).toHaveAttribute('data-sun', expected);
});

test('the stumps are models close up and square blocks far out, as the player zooms', async ({ page }, testInfo) => {
  await openFixtureShown(page, testInfo, 'fixture=late&quality=low&still=1&panel=none&hex=271&zoom=0');
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 60_000 });
  await expect(map(page)).toHaveAttribute('data-stumps', 'models');
  const zoomTo = (zoom: number) =>
    page.evaluate((z) => (window as unknown as { __tevahMap: { moveTo(hex: number, o: { zoom: number; instant: boolean }): void } }).__tevahMap.moveTo(271, { zoom: z, instant: true }), zoom);
  await zoomTo(0.6);
  await expect(map(page)).toHaveAttribute('data-stumps', 'blocks');
  await zoomTo(0);
  await expect(map(page)).toHaveAttribute('data-stumps', 'models');
});
