import { expect, openGame, test } from './fixtures.ts';
import { data, map, openFixtureShown } from './map-helpers.ts';

/**
 * The full paints at medium quality and the long observations. They run in the project `map-heavy` only,
 * one after the other (serial), so that two of them never paint in a software renderer at once.
 */
test.describe.configure({ mode: 'serial', timeout: 400_000 });

test('the water’s shimmer draws frames only while explored water is in view', async ({ page }, testInfo) => {
  // Medium quality has the shimmer; one size is enough for the rule.
  const settle = async (): Promise<number> => {
    await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 150_000 });
    await expect(map(page)).toHaveAttribute('data-painted', '1', { timeout: 150_000 });
    await page.waitForTimeout(800);
    return Number(await data(page, 'frames'));
  };
  // No water and nobody of the family in view: no frames.
  await openFixtureShown(page, testInfo, 'fixture=midgame&quality=medium&hex=50&zoom=0.4');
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
  await openFixtureShown(page, testInfo, 'fixture=midgame&quality=low&still=1');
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

test('the ark stands as the view has built it, in full detail close up and as its far stand-ins far out', async ({ page }, testInfo) => {
  await openFixtureShown(page, testInfo, 'fixture=complete&quality=high&still=1&hex=200&zoom=0');
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 90_000 });
  await expect(map(page)).toHaveAttribute('data-ark-detail', 'near');
  const close = Number(await data(page, 'ark'));
  // The kit's budget for the complete commanded ark at full detail.
  expect(close).toBeGreaterThan(1000);
  expect(close).toBeLessThanOrEqual(70_000);
  await page.waitForTimeout(300);
  const frames = Number(await data(page, 'frames'));
  await page.waitForTimeout(1200);
  expect(Number(await data(page, 'frames'))).toBe(frames);
  await openFixtureShown(page, testInfo, 'fixture=complete&quality=high&still=1&hex=199&zoom=0.8');
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 90_000 });
  await expect(map(page)).toHaveAttribute('data-ark-detail', 'far');
  expect(Number(await data(page, 'ark'))).toBeLessThan(close / 10);
  // At the low level (every phone) the opening view draws the low-detail ark, not the far stand-ins:
  // the far ones take over from the same zoom at every level.
  await openFixtureShown(page, testInfo, 'fixture=midgame&quality=low&still=1&zoom=0.53');
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 90_000 });
  await expect(map(page)).toHaveAttribute('data-ark-detail', 'low');
  const low = Number(await data(page, 'ark'));
  expect(low).toBeGreaterThan(0);
  expect(low).toBeLessThanOrEqual(7_000);
  // Without a hull size there is no ark.
  await openFixtureShown(page, testInfo, 'fixture=start&quality=low&still=1&zoom=0.3');
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 90_000 });
  await expect(map(page)).toHaveAttribute('data-ark', '0');
});
