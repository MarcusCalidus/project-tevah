import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, openGame, test } from './fixtures.ts';
import { data, map, mapAtRest, openRtFixtureShown } from './map-helpers.ts';

/**
 * The full paints at medium quality and the long observations, on the page of the game in real time (step 32b moved
 * them there; step 32e kept this file of the two that held the same tests). They run in the project `map-heavy` only, one after the other (serial), so that two of them never paint
 * in a software renderer at once.
 */
test.describe.configure({ mode: 'serial', timeout: 400_000 });

test('the water’s shimmer draws frames only while explored water is in view', async ({ page }, testInfo) => {
  // Medium quality has the shimmer; one size is enough for the rule.
  const settle = async (): Promise<number> => {
    await mapAtRest(page, 150_000);
    await page.waitForTimeout(800);
    return Number(await data(page, 'frames'));
  };
  // No water and nobody of the family in view: no frames.
  await openRtFixtureShown(page, testInfo, 'fixture=midgame&quality=medium&hex=50&zoom=0.4');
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
  await openRtFixtureShown(page, testInfo, 'fixture=midgame&quality=low&still=1&hex=135&zoom=0.58');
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
  await openRtFixtureShown(page, testInfo, 'fixture=complete&quality=high&still=1&hex=200&zoom=0');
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
  await openRtFixtureShown(page, testInfo, 'fixture=complete&quality=high&still=1&hex=199&zoom=0.8');
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 90_000 });
  await expect(map(page)).toHaveAttribute('data-ark-detail', 'far');
  expect(Number(await data(page, 'ark'))).toBeLessThan(close / 10);
  // At the low level (every phone) the opening view draws the low-detail ark, not the far stand-ins:
  // the far ones take over from the same zoom at every level.
  await openRtFixtureShown(page, testInfo, 'fixture=midgame&quality=low&still=1&zoom=0.53');
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 90_000 });
  await expect(map(page)).toHaveAttribute('data-ark-detail', 'low');
  const low = Number(await data(page, 'ark'));
  expect(low).toBeGreaterThan(0);
  expect(low).toBeLessThanOrEqual(7_000);
  // Without a hull size there is no ark.
  await openRtFixtureShown(page, testInfo, 'fixture=start&quality=low&still=1&zoom=0.3');
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 90_000 });
  await expect(map(page)).toHaveAttribute('data-ark', '0');
});

test('the light never steps: the sky fades in at the medium level, and a change of level fades to its light', async ({ page }, testInfo) => {
  await openRtFixtureShown(page, testInfo, 'fixture=midgame&quality=medium&hex=203&zoom=0.53');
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
  await openRtFixtureShown(page, testInfo, 'fixture=midgame&quality=low&hex=309&zoom=0.1');
  // The sharp ground is painted in after the first frames, each picture asking for a frame: let it finish, and its last frame be drawn.
  await mapAtRest(page, 150_000);
  await expect.poll(async () => Number(await data(page, 'herds'))).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  expect(await data(page, 'herds-moving')).toBe('0');
  const frames = Number(await data(page, 'frames'));
  await page.waitForTimeout(1500);
  expect(Number(await data(page, 'frames'))).toBe(frames);
  expect(await data(page, 'herds-moving')).toBe('0');
});

/**
 * Step 36 (the dark square of the playtest of 2026-12-20): close up at the medium level a sharp picture of the ground is painted round the
 * view, into one canvas with one texture. Its first upload fixes the texture's size on the graphics card (three.js allocates immutable
 * storage once), and a later picture that is larger by a pixel was refused there (GL_INVALID_VALUE): the card kept the empty first
 * picture or the one of the place before. Here the view is moved to places of several rows of hexes (whose picture had 1383 or 1384
 * pixels a side), and every upload of the close picture (a canvas of about 1384 pixels square, the only one that size) is watched
 * for a GL error, as is the storage the card allocated for it.
 */
test('close up at the medium level, the sharp picture round the view is taken by the graphics card at every place the view moves to', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => {
    type Seen = { kind: string; width: number; height: number; error: number };
    const seen: Seen[] = [];
    (window as unknown as { __closeUploads: Seen[] }).__closeUploads = seen;
    const near = (n: unknown): boolean => typeof n === 'number' && n > 1300 && n < 1400;
    const P = WebGL2RenderingContext.prototype;
    const storage = P.texStorage2D;
    P.texStorage2D = function (this: WebGL2RenderingContext, ...args: Parameters<typeof storage>) {
      const [, , , width, height] = args;
      if (!near(width) || !near(height)) return storage.apply(this, args);
      while (this.getError() !== this.NO_ERROR);
      storage.apply(this, args);
      seen.push({ kind: 'storage', width, height, error: this.getError() });
    } as typeof storage;
    for (const name of ['texSubImage2D', 'texImage2D'] as const) {
      const upload = P[name] as (this: WebGL2RenderingContext, ...args: unknown[]) => void;
      (P as unknown as Record<string, unknown>)[name] = function (this: WebGL2RenderingContext, ...args: unknown[]) {
        const source = args[args.length - 1] as { width?: unknown; height?: unknown } | null;
        if (!source || !near(source.width) || !near(source.height)) return upload.apply(this, args);
        while (this.getError() !== this.NO_ERROR);
        upload.apply(this, args);
        seen.push({ kind: name, width: source.width as number, height: source.height as number, error: this.getError() });
      };
    }
  });
  const uploads = () => page.evaluate(() => (window as unknown as { __closeUploads: { kind: string; width: number; height: number; error: number }[] }).__closeUploads.filter((s) => s.kind !== 'storage'));
  // Rows 5 to 10 of the map (24 hexes to a row), each place more than a hex from the one before, so that each gets a picture of its own.
  const places = [126, 152, 201, 227, 181, 254];
  await openRtFixtureShown(page, testInfo, `fixture=midgame&quality=medium&still=1&hex=${places[0]}&zoom=0.2`);
  await expect.poll(async () => (await uploads()).length, { timeout: 120_000 }).toBeGreaterThan(0);
  for (const hex of places.slice(1)) {
    const before = (await uploads()).length;
    await page.evaluate((at) => (window as unknown as { __tevahMap: { moveTo(hex: number, options: { zoom: number; instant: boolean }): void } }).__tevahMap.moveTo(at, { zoom: 0.2, instant: true }), hex);
    await expect(map(page)).toHaveAttribute('data-centre-hex', String(hex));
    await expect.poll(async () => (await uploads()).length, { message: `a close picture for hex ${hex}`, timeout: 60_000 }).toBeGreaterThan(before);
  }
  const seen = await page.evaluate(() => (window as unknown as { __closeUploads: { kind: string; width: number; height: number; error: number }[] }).__closeUploads);
  // Every upload and the storage taken without an error, and all of one size: the size the card holds.
  expect(seen.filter((s) => s.error !== 0)).toEqual([]);
  expect(new Set(seen.map((s) => `${s.width}x${s.height}`)).size, JSON.stringify(seen)).toBe(1);
  expect((await uploads()).length).toBeGreaterThanOrEqual(places.length);
});

/**
 * Step 36: after "Continue" over a game under way, with motion on (no `still`), the map never held still (figures at work), so
 * the one draw of everything, which waited for a quiet moment, never ran, and the title (which stands until the map shows whole,
 * step 33) went only when its limit of 20 s had passed. Now that draw waits for a quiet moment for a short, bounded time only.
 *
 * The order of events is read in the page (a MutationObserver from before the press): the title's wait must end with the map whole,
 * that is with `data-drawn-all` already set. A slow runner whose map is not even painted when the shell's limit passes lets the title
 * go by that limit, which is no fault of the map: then the wait ended before `data-assets` and `data-painted` were both set, or within
 * the draw's own bound after they were (`DRAW_ALL_QUIET_MS` and the 400 ms between its tries in src/render/index.ts, with room for a
 * late timer), and `data-drawn-all` must follow. Before the cure the wait ended at the limit, 12 s after both marks in this test's browser (about 15 s
 * on a graphics chip, as the lead measured it), and `data-drawn-all` never came. One project is enough (the renderer's rule does not depend on the window's size): this one, which runs
 * the heavy map tests one at a time.
 */
test('after "Continue" over a game under way, with motion on, the map is drawn whole and the title goes because it is', async ({ page }) => {
  test.setTimeout(480_000);
  const campaign = readFileSync(resolve('src', 'sim', 'fixture-records', 'midgame.json'), 'utf8');
  await openGame(page, 'lang=en');
  await page.evaluate(async (text) => {
    const db = await new Promise<IDBDatabase>((done, fail) => {
      const request = indexedDB.open('tevah-game', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('tevah-saves');
      request.onsuccess = () => done(request.result);
      request.onerror = () => fail(request.error);
    });
    const tx = db.transaction('tevah-saves', 'readwrite');
    tx.objectStore('tevah-saves').put(text, 'campaign');
    await new Promise<void>((done, fail) => {
      tx.oncomplete = () => done();
      tx.onerror = () => fail(tx.error);
    });
    db.close();
  }, campaign);
  // The saving page, at the low level, with motion on. The family moves only where the renderer is not a software one (render/quality.ts
  // `softwareRenderer`: the figures hold still there, and so would the whole map here and on CI): the page is told of a graphics chip, as
  // a player's device has one. This changes nothing of the drawing, only that the figures move.
  await page.addInitScript(() => {
    const read = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (this: WebGL2RenderingContext, name: number) {
      // UNMASKED_RENDERER_WEBGL of WEBGL_debug_renderer_info.
      return name === 0x9246 ? 'a graphics chip (stand-in of the browser test)' : read.call(this, name);
    } as typeof read;
  });
  await page.goto('/?lang=en&quality=low');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  const title = page.locator('.aside-screen[data-screen="title"]');
  await expect(title.locator('[data-role="continue"]')).toBeVisible();
  await page.evaluate(() => {
    const events: { what: string; at: number }[] = [];
    (window as unknown as { __events: typeof events }).__events = events;
    document.addEventListener('click', () => events.push({ what: 'press', at: performance.now() }), { capture: true, once: true });
    new MutationObserver((records) => {
      for (const r of records) {
        const node = r.target as HTMLElement;
        const name = r.attributeName ?? '';
        const value = node.getAttribute(name);
        if (name === 'data-rt-wait' && node.classList.contains('rt-screen')) events.push({ what: value === '1' ? 'wait' : 'waited', at: performance.now() });
        else if (node.classList.contains('map-view') && value === '1' && r.oldValue !== '1') events.push({ what: name, at: performance.now() });
      }
    }).observe(document.body, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['data-rt-wait', 'data-assets', 'data-painted', 'data-drawn-all'] });
  });
  await title.locator('[data-role="continue"]').click();
  await expect(page.locator('.rt-screen')).not.toHaveAttribute('data-rt-wait', '1', { timeout: 120_000 });
  const events = await page.evaluate(() => (window as unknown as { __events: { what: string; at: number }[] }).__events);
  const at = (what: string): number => events.find((e) => e.what === what)?.at ?? Infinity;
  const waited = at('waited');
  const ready = Math.max(at('data-assets'), at('data-painted'));
  const order = JSON.stringify(events.map((e) => `${e.what} ${Math.round(e.at - at('press'))}`));
  expect(at('wait'), order).toBeLessThan(waited);
  if (!(at('data-drawn-all') < waited)) {
    // The title went before the map was whole: only by the shell's limit, before the map could have been whole.
    expect(waited - ready, `the title went before the map was whole (events in ms after the press): ${order}`).toBeLessThan(1000 + 400 + 1000);
  }
  // Things move on the map: this is the situation of the fault (the family at work; no `still`, no reduced motion).
  const frames = Number(await data(page, 'frames'));
  await expect.poll(async () => Number(await data(page, 'frames'))).toBeGreaterThan(frames);
  // A slow runner draws under two frames a second here and had not even painted the ground a minute after the title went by its limit
  // (CI on main, 2026-12-20: 103 frames in that minute). What is held is that the draw comes while things move, not how soon on such a
  // machine: the wait is long, and the assertions above hold the time where the map could have been whole.
  await expect(map(page)).toHaveAttribute('data-drawn-all', '1', { timeout: 240_000 });
});
