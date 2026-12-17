import { expect, openGame, test } from './fixtures.ts';
import { data, map, openFixtureShown } from './map-helpers.ts';

/**
 * The full paints at medium quality and the long observations. They run in the project `map-heavy` only,
 * one after the other (serial), so that two of them never paint in a software renderer at once. Each opens a fixture, and since step
 * 32c the page with a fixture is the game in real time: this spec drives the map alone and was moved there by the switch, unchanged.
 * rt-map-heavy.spec.ts, its twin of step 32b, now asks the same of the same page (one of the two goes in 32e).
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

test('a region is a soft wash with no line along its outline, threatened lighter than unsafe', async ({ page }, testInfo) => {
  // The midgame has a threatened and an unsafe region side by side in view here (step 24's picture e).
  await openFixtureShown(page, testInfo, 'fixture=midgame&quality=low&still=1&hex=135&zoom=0.58');
  await expect(map(page)).toHaveAttribute('data-painted', '1', { timeout: 30_000 });
  const result = await page.evaluate(() => {
    type Probe = { mist: number; threatened: number; unsafe: number };
    const view = (window as unknown as { __tevahMap: { probeField(x: number, z: number): Probe; screenOfScene(x: number, z: number): { x: number; y: number; visible: boolean } } }).__tevahMap;
    const canvas = document.querySelector('.map-view canvas') as HTMLCanvasElement;
    const gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
    const scale = canvas.width / canvas.clientWidth;
    const px = new Uint8Array(4);
    // The lightness of the picture at a ground point (the still picture keeps its drawing buffer).
    const luma = (x: number, z: number): number | null => {
      const s = view.screenOfScene(x, z);
      if (!s.visible) return null;
      gl.readPixels(Math.round(s.x * scale), Math.round(canvas.height - s.y * scale), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return 0.2126 * (px[0] as number) + 0.7152 * (px[1] as number) + 0.0722 * (px[2] as number);
    };
    const groups = { safe: [] as number[], threatened: [] as number[], unsafe: [] as number[], unsafeEdge: [] as number[], threatenedEdge: [] as number[] };
    for (let z = -1; z < 15; z += 0.061) {
      for (let x = -1; x < 25; x += 0.059) {
        const f = view.probeField(x, z);
        // Clear of the mist (its byte well above its edge).
        if (f.mist < 0.7) continue;
        const l = luma(x, z);
        if (l === null) continue;
        // Well inside a region: the unsafe byte at its strength within (WASH_INNER, 0.9) or on its rim
        // above it; the threatened byte above 0.55, which lies under every look's floor between its patches.
        // (Once these asked for 0.98 and 0.9, which since the washes' rims and patches only their rims
        // reach: the test then measured a thin band along the edge, not the land within.)
        if (f.unsafe > 0.88) groups.unsafe.push(l);
        else if (f.threatened > 0.55) groups.threatened.push(l);
        else if (f.unsafe > 0.4 && f.unsafe < 0.6) groups.unsafeEdge.push(l);
        else if (f.threatened === 0 && f.unsafe === 0) groups.safe.push(l);
      }
    }
    const mean = (a: number[]): number => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
    return { counts: Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.length])), safe: mean(groups.safe), threatened: mean(groups.threatened), unsafe: mean(groups.unsafe), unsafeEdge: mean(groups.unsafeEdge) };
  });
  for (const k of ['safe', 'threatened', 'unsafe', 'unsafeEdge'] as const) expect(result.counts[k], k).toBeGreaterThan(30);
  // Threatened land is lighter than unsafe land by a clear margin (not only another hue).
  expect(result.threatened - result.unsafe).toBeGreaterThan(40);
  // Unsafe land is darker than safe land.
  expect(result.safe - result.unsafe).toBeGreaterThan(20);
  // Along the outline the picture lies between the two sides: no dark rim line (which was darker
  // than the wash inside) and no light one.
  expect(result.unsafeEdge).toBeGreaterThan(result.unsafe + 5);
  expect(result.unsafeEdge).toBeLessThan(result.safe - 5);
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
   * Samples the map's light (data-light: what fills the shade, data-light-sky: the sky's share,
   * data-exposure: the tone mapping's exposure) every frame, for at least `ms` and then until the sky's share is `until` (a software renderer draws few
   * frames a second, and each frame moves a fade on by at most a tenth of a second).
   */
  type Sample = { light: number; sky: number; exposure: number };
  const sample = (ms: number, until: number | null = null): Promise<Sample[]> =>
    page.evaluate(
      ([wait, goal]) =>
        new Promise<Sample[]>((done) => {
          const el = document.querySelector('.map-view') as HTMLElement;
          const out: Sample[] = [];
          const start = performance.now();
          const tick = (): void => {
            const now = { light: Number(el.dataset['light']), sky: Number(el.dataset['lightSky']), exposure: Number(el.dataset['exposure']) };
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
  /** The largest change of the exposure from one frame to the next. */
  const exposureStep = (s: Sample[]): number => Math.max(0, ...s.slice(1).map((x, i) => Math.abs(x.exposure - (s[i]?.exposure ?? x.exposure))));
  /*
   * The exposure moves with the lights (lighting.ts EXPOSURE 0.88, EXPOSURE_LOW 1.45, LIGHT_FADE 0.6 s): a
   * frame moves a fade on by at most a tenth of a second, so the exposure by at most its whole change times
   * 0.1 / 0.6 times the ease's steepest slope, 1.5: 0.1425, and a little for the attribute's rounding.
   */
  const EXPOSURE_STEP = (1.45 - 0.88) * 1.5 * (0.1 / 0.6) + 0.001;
  // From the first frame shown until the sky has come and faded in.
  const first = await sample(500);
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 150_000 });
  const arrived = await sample(1500, 1);
  const all = [...first, ...arrived];
  expect(all.every((x) => Number.isFinite(x.light) && x.light > 0)).toBe(true);
  expect(rises(all)).toBeLessThan(0.02);
  // The medium level's exposure from the first frame on, untouched by the sky's arrival.
  expect(all.every((x) => x.exposure === 0.88)).toBe(true);
  expect(arrived[arrived.length - 1]?.sky).toBe(1);
  // A change of level: to the low level's light (no sky), by a fade; and back.
  await page.evaluate(() => (window as unknown as { __tevahMap: { setQuality(q: string): void } }).__tevahMap.setQuality('low'));
  const low = await sample(1500, 0);
  expect(rises(low)).toBeLessThan(0.02);
  expect(low[low.length - 1]?.sky).toBe(0);
  // Some frames on the way, not one jump: for the lights and for the exposure.
  expect(new Set(low.map((x) => x.sky.toFixed(2))).size).toBeGreaterThan(2);
  expect(new Set(low.map((x) => x.exposure.toFixed(2))).size).toBeGreaterThan(2);
  expect(exposureStep(low)).toBeLessThanOrEqual(EXPOSURE_STEP);
  expect(low[low.length - 1]?.exposure).toBe(1.45);
  await page.evaluate(() => (window as unknown as { __tevahMap: { setQuality(q: string): void } }).__tevahMap.setQuality('high'));
  const high = await sample(1500, 1);
  expect(rises(high)).toBeLessThan(0.02);
  expect(high[high.length - 1]?.sky).toBe(1);
  expect(exposureStep(high)).toBeLessThanOrEqual(EXPOSURE_STEP);
  expect(high[high.length - 1]?.exposure).toBe(0.88);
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
