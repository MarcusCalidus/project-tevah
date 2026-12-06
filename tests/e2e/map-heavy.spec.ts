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
    // The unsafe wash is about 0.45 to 0.65 opaque (stronger at the outline), its rim about 0.95: at the crossing only the wash is left. Along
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

test('the light never steps: the sky fades in at the medium level, and a change of level fades to its light', async ({ page }, testInfo) => {
  await openFixtureShown(page, testInfo, 'fixture=midgame&quality=medium&hex=203&zoom=0.53');
  /**
   * Samples the map's light (data-light: what fills the shade, data-light-sky: the sky's share) every
   * frame, for at least `ms` and then until the sky's share is `until` (a software renderer draws few
   * frames a second, and each frame moves a fade on by at most a tenth of a second).
   */
  const sample = (ms: number, until: number | null = null): Promise<{ light: number; sky: number }[]> =>
    page.evaluate(
      ([wait, goal]) =>
        new Promise<{ light: number; sky: number }[]>((done) => {
          const el = document.querySelector('.map-view') as HTMLElement;
          const out: { light: number; sky: number }[] = [];
          const start = performance.now();
          const tick = (): void => {
            const now = { light: Number(el.dataset['light']), sky: Number(el.dataset['lightSky']) };
            out.push(now);
            const waited = performance.now() - start;
            if (waited < wait || (goal !== null && now.sky !== goal && waited < 120_000)) requestAnimationFrame(tick);
            else done(out);
          };
          tick();
        }),
      [ms, until] as const,
    );
  const rises = (s: { light: number }[]): number => Math.max(0, ...s.slice(1).map((x, i) => (x.light - (s[i]?.light ?? x.light)) / (s[i]?.light || 1)));
  // From the first frame shown until the sky has come and faded in.
  const first = await sample(500);
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 150_000 });
  const arrived = await sample(1500, 1);
  const all = [...first, ...arrived];
  expect(all.every((x) => Number.isFinite(x.light) && x.light > 0)).toBe(true);
  expect(rises(all)).toBeLessThan(0.02);
  expect(arrived[arrived.length - 1]?.sky).toBe(1);
  // A change of level: to the low level's light (no sky), by a fade; and back.
  await page.evaluate(() => (window as unknown as { __tevahMap: { setQuality(q: string): void } }).__tevahMap.setQuality('low'));
  const low = await sample(1500, 0);
  expect(rises(low)).toBeLessThan(0.02);
  expect(low[low.length - 1]?.sky).toBe(0);
  // Some frames on the way, not one jump.
  expect(new Set(low.map((x) => x.sky.toFixed(2))).size).toBeGreaterThan(2);
  await page.evaluate(() => (window as unknown as { __tevahMap: { setQuality(q: string): void } }).__tevahMap.setQuality('high'));
  const high = await sample(1500, 1);
  expect(rises(high)).toBeLessThan(0.02);
  expect(high[high.length - 1]?.sky).toBe(1);
  // The same light as a fresh start at that level.
  expect(high[high.length - 1]?.light).toBeCloseTo(first[0]?.light ?? NaN, 3);
});

test('the herds stand in their pens on the map and hold still for reduced motion', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openFixtureShown(page, testInfo, 'fixture=midgame&quality=low&hex=309&zoom=0.1');
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 150_000 });
  // The sharp ground is painted in after the first frames, each picture asking for a frame: let it finish.
  await expect(map(page)).toHaveAttribute('data-painted', '1', { timeout: 150_000 });
  await expect.poll(async () => Number(await data(page, 'herds'))).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  expect(await data(page, 'herds-moving')).toBe('0');
  const frames = Number(await data(page, 'frames'));
  await page.waitForTimeout(1500);
  expect(Number(await data(page, 'frames'))).toBe(frames);
  expect(await data(page, 'herds-moving')).toBe('0');
});
