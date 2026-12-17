import type { Page } from '@playwright/test';
import type { RtHooks } from '../../src/app/rt/page.ts';
import { expect, test } from './fixtures.ts';
import { map } from './map-helpers.ts';

// A software renderer paints the 3D map slowly, on CI and on a loaded machine: a time limit is not a check.
test.describe.configure({ timeout: 120_000 });

/**
 * The map fed by the game in real time (step 25b) behind the test hook `?rtmap=1` (src/app/rt-map-page.ts): the controller
 * of the game in real time on memory stores, every change and tick handed to `MapView.setRtView`. The tests drive the game through
 * `window.__tevahRt` (paused: `step` runs ticks one view at a time) and read where each figure is drawn and what it plays
 * through the map's `rtFigures()`; pixels are never read, and nothing waits for a fixed time (only for frames).
 *
 * Runs where rt-map.spec.ts runs: desktop, tablet and phone-landscape (playwright.config.ts).
 */

interface RtFigure {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly move: string;
  readonly calm: boolean;
  readonly alpha: number;
}

type Window = { __tevahRt?: RtHooks; __tevahMap?: { rtFigures(): readonly RtFigure[]; rtStats(): { views: number } } };

const EIGHT = ['noah', 'noah_wife', 'shem', 'shem_wife', 'ham', 'ham_wife', 'japheth', 'japheth_wife'];
/** A wood the careful player sends Japheth to on seed 1 (tools/campaign's reference policy, tick 0). */
const WOOD = { x: 240000, y: 202078 };

async function openRtMap(page: Page): Promise<void> {
  await page.goto('/?rtmap=1&nosave=1&seed=1&quality=low&lang=en');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
  await expect(map(page)).toHaveAttribute('data-figures', '8');
  // Timber moved by hand is made with the first view of the game in real time (step 25c).
  expect(Number(await map(page).getAttribute('data-loads-built'))).toBeGreaterThan(0);
  // And the trunks it keeps off, read with the trees (round 3).
  await expect(map(page)).toHaveAttribute('data-trunk-stands', /^\d+$/);
}

async function figures(page: Page): Promise<readonly RtFigure[]> {
  return page.evaluate(() => (window as Window).__tevahMap?.rtFigures() ?? []);
}

/** Waits for `n` frames of the page. */
async function frames(page: Page, n: number): Promise<void> {
  await page.evaluate(
    (count) =>
      new Promise<void>((done) => {
        let left = count;
        const next = (): void => {
          left -= 1;
          if (left <= 0) done();
          else requestAnimationFrame(next);
        };
        requestAnimationFrame(next);
      }),
    n,
  );
}

/** Runs ticks (through the pauses the game makes) until `until` holds of Japheth's doing, or `most` ticks. */
async function stepUntil(page: Page, doing: string, most: number): Promise<number> {
  return page.evaluate(
    async ({ doing, most }) => {
      const rt = (window as Window).__tevahRt;
      if (!rt) return -1;
      const start = rt.tick() ?? 0;
      while ((rt.tick() ?? 0) - start < most) {
        if (rt.places()?.find((m) => m.id === 'japheth')?.doing === doing) return rt.tick() ?? -1;
        await rt.step(1);
      }
      return -1;
    },
    { doing, most },
  );
}

test('at tick 0 the eight stand at home, each where the view puts them', async ({ page }) => {
  await openRtMap(page);
  const drawn = await figures(page);
  const places = await page.evaluate(() => (window as Window).__tevahRt?.places() ?? []);
  expect(drawn.filter((f) => !f.key.startsWith('neph:')).map((f) => f.key).sort()).toEqual([...EIGHT].sort());
  for (const m of places) {
    const f = drawn.find((d) => d.key === m.id);
    expect(f, m.id).toBeDefined();
    if (!f) continue;
    // At home, in the yard round the home hex's centre (a hex is 20 m across).
    expect(Math.hypot(f.x - m.point.x, f.y - m.point.y), m.id).toBeLessThan(12_000);
    expect(f.alpha, m.id).toBe(1);
  }
});

/** Japheth's game point after `n` more ticks (run one at a time, through the game's pauses). */
async function japhethAfter(page: Page, n: number): Promise<{ x: number; y: number; place: number | null; doing: string }> {
  return page.evaluate(async (count) => {
    const rt = (window as Window).__tevahRt;
    for (let i = 0; i < count; i++) await rt?.step(1);
    const m = rt?.places()?.find((p) => p.id === 'japheth');
    return { x: m?.point.x ?? 0, y: m?.point.y ?? 0, place: m?.place ?? null, doing: m?.doing ?? '' };
  }, n);
}

const facing = (f: RtFigure | undefined, d: { x: number; y: number }): number => (f ? Math.sin(f.rotation) * d.x + Math.cos(f.rotation) * d.y : 0);

test('a feller given a wood walks there on the way, then works with the axe; paused, nothing moves; called home, he turns round', async ({ page }) => {
  await openRtMap(page);
  const given = await page.evaluate(async (zone) => (window as Window).__tevahRt?.dispatch({ type: 'set_role', member: 'japheth', role: 'feller', zone }), WOOD);
  expect(given).toMatchObject({ ok: true });
  // On his way: walking, facing the way he goes.
  const a = await japhethAfter(page, 30);
  const b = await japhethAfter(page, 4);
  expect(b.place).toBeNull();
  expect(b.doing).toBe('walk_to_work');
  const out = { x: b.x - a.x, y: b.y - a.y };
  const onWay = (await figures(page)).find((f) => f.key === 'japheth');
  expect(onWay?.move).toBe('walk');
  expect(facing(onWay, out), 'he faces the way he goes').toBeGreaterThan(0);
  // Paused: the calm frame of the walk, and nothing moves from frame to frame.
  expect(onWay?.calm).toBe(true);
  const before = await figures(page);
  await frames(page, 20);
  expect(await figures(page)).toEqual(before);

  // Called home on the way: at the end of the stretch he is on the game turns him back (rules section 6), and so does he.
  await page.evaluate(async () => (window as Window).__tevahRt?.dispatch({ type: 'recall', members: ['japheth'] }));
  let c = await japhethAfter(page, 1);
  let back = { x: 0, y: 0 };
  for (let i = 0; i < 60; i++) {
    const d = await japhethAfter(page, 2);
    back = { x: d.x - c.x, y: d.y - c.y };
    c = d;
    if (back.x * out.x + back.y * out.y < 0) break;
  }
  expect(back.x * out.x + back.y * out.y, 'the game sends him back').toBeLessThan(0);
  const turned = (await figures(page)).find((f) => f.key === 'japheth');
  expect(facing(turned, back), 'called home he faces home').toBeGreaterThan(0);

  // Sent again: at the wood he fells, with the axe, near his place.
  await page.evaluate(async (zone) => (window as Window).__tevahRt?.dispatch({ type: 'set_role', member: 'japheth', role: 'feller', zone }), WOOD);
  expect(await stepUntil(page, 'fell', 1500)).toBeGreaterThanOrEqual(0);
  await page.evaluate(() => (window as Window).__tevahRt?.step(1));
  const at = (await figures(page)).find((f) => f.key === 'japheth');
  const place = await page.evaluate(() => (window as Window).__tevahRt?.places()?.find((m) => m.id === 'japheth'));
  expect(at?.move).toBe('fell');
  expect(place?.place).not.toBeNull();
  expect(at && place ? Math.hypot(at.x - place.point.x, at.y - place.point.y) : Infinity).toBeLessThan(15_000);
});

test('a view that arrives after the map is disposed touches nothing and leaves no timer waiting', async ({ page }) => {
  // Step 25b, round 4: the play screen will leave the map while the game's clock still hands it views (step 29b).
  await openRtMap(page);
  const got = await page.evaluate(async () => {
    type Late = { rtStats(): { views: number; timers: number }; rtFigures(): readonly unknown[]; dispose(): void; setRtView(view: unknown, time: { running: boolean; speed: 1 }): void; screenOfPoint(p: { x: number; y: number }): unknown; pickPoint(x: number, y: number): unknown };
    const w = window as unknown as { __tevahRt?: RtHooks; __tevahMap?: Late };
    const rt = w.__tevahRt;
    const m = w.__tevahMap;
    if (!rt || !m) return null;
    // A few ticks first, so that work ahead is waiting.
    await rt.step(3);
    const before = m.rtStats().views;
    m.dispose();
    // The clock goes on handing views (step runs ticks through the controller, which sets them on the map), and a late view by hand.
    await rt.step(5);
    m.setRtView(rt.view(), { running: true, speed: 1 });
    await new Promise((done) => setTimeout(done, 400));
    const after = m.rtStats();
    return { before, views: after.views, timers: after.timers, figures: m.rtFigures().length, screen: m.screenOfPoint({ x: 200000, y: 150000 }), pick: m.pickPoint(10, 10) };
  });
  expect(got).not.toBeNull();
  expect(got?.views).toBe(got?.before);
  expect(got?.timers).toBe(0);
  expect(got?.figures).toBe(0);
  expect(got?.screen).toBeNull();
  expect(got?.pick).toBeNull();
});
