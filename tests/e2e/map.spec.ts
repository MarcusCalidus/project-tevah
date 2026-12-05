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
  await openGame(page, `fixture=start&quality=low${query}`);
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
  // It waits for the whole map, its model set and the family to load: more than one page's time.
  test.slow();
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

/** Opens a fixture page with its own query (quality, still, hex, zoom), as openMap does. */
async function openFixture(page: Page, testInfo: TestInfo, query: string): Promise<boolean> {
  test.slow();
  await openGame(page, query);
  if (testInfo.project.metadata['rotateScreen'] === true) return false;
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 30_000 });
  return true;
}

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

test('the water’s shimmer draws frames only while explored water is in view', async ({ page }, testInfo) => {
  // Medium quality has the shimmer; one size is enough for the rule.
  if (testInfo.project.name !== 'desktop') return;
  const settle = async (): Promise<number> => {
    await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 150_000 });
    await expect(map(page)).toHaveAttribute('data-painted', '1', { timeout: 150_000 });
    await page.waitForTimeout(800);
    return Number(await data(page, 'frames'));
  };
  // Medium quality paints a finer ground: in a software renderer that takes a while.
  test.setTimeout(400_000);
  // No water and nobody of the family in view: no frames.
  if (!(await openFixture(page, testInfo, 'fixture=midgame&quality=medium&hex=50&zoom=0.4'))) return;
  let frames = await settle();
  await page.waitForTimeout(1500);
  expect(Number(await data(page, 'frames'))).toBe(frames);
  // Explored water in view: frames, never more than the shimmer's capped rate (about 11 a second;
  // a software renderer draws fewer).
  // (Here the test does not wait for the ground to be painted: in a software renderer each shimmer
  // frame is slow, and the painting, which also asks for a frame now and then, takes minutes.)
  await openGame(page, 'fixture=midgame&quality=medium&hex=354&zoom=0.4');
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 150_000 });
  frames = Number(await data(page, 'frames'));
  await page.waitForTimeout(3000);
  const drawn = Number(await data(page, 'frames')) - frames;
  expect(drawn).toBeGreaterThan(0);
  // The shimmer's 11 frames a second and the painting's few: never an unbounded loop.
  expect(drawn).toBeLessThanOrEqual(45);
});

test('a region’s rim is left out where a path or the river crosses it', async ({ page }, testInfo) => {
  if (testInfo.project.name !== 'desktop') return;
  if (!(await openFixture(page, testInfo, 'fixture=midgame&quality=low&still=1'))) return;
  await expect(map(page)).toHaveAttribute('data-painted', '1', { timeout: 30_000 });
  const result = await page.evaluate(() => {
    const view = (window as unknown as { __tevahMap: { probeOverlay(x: number, z: number): number; rimCrossings(): { x: number; y: number; ax: number; ay: number; bx: number; by: number; cx: number; cy: number; unsafe: boolean; river: boolean }[] } }).__tevahMap;
    // The rim is a band just inside the hex's edge: probe a little way in from the edge.
    const inward = (x: number, y: number, cx: number, cy: number): { x: number; y: number } => {
      const d = Math.hypot(cx - x, cy - y) || 1;
      return { x: x + ((cx - x) / d) * 0.025, y: y + ((cy - y) / d) * 0.025 };
    };
    return view.rimCrossings().map((c) => {
      // On the same rim a little way along it, away from the crossing.
      const far = Math.hypot(c.ax - c.x, c.ay - c.y) > Math.hypot(c.bx - c.x, c.by - c.y) ? { x: c.ax, y: c.ay } : { x: c.bx, y: c.by };
      const at = inward(c.x, c.y, c.cx, c.cy);
      const rim = inward(c.x + (far.x - c.x) * 0.55, c.y + (far.y - c.y) * 0.55, c.cx, c.cy);
      return { unsafe: c.unsafe, river: c.river, at: view.probeOverlay(at.x, at.y), rim: view.probeOverlay(rim.x, rim.y) };
    });
  });
  expect(result.length).toBeGreaterThan(0);
  for (const r of result) {
    if (!r.unsafe) continue;
    // The unsafe wash is 0.55 opaque, its rim about 0.95: at the crossing only the wash is left. Along
    // a path's crossing the rim goes on a little way off (the river's gap is wider than that).
    expect(r.at).toBeLessThan(0.75);
    if (!r.river) expect(r.rim).toBeGreaterThan(0.85);
  }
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
