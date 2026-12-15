import type { Page } from '@playwright/test';
import { expect, languages, openGame, test, text } from './fixtures.ts';
import { compassClashesEverywhere, compassUnderPanel } from './compass-helpers.ts';
import { endSeason, readAndClose, selection, tile } from './hud-helpers.ts';
import { centre, data, map, openMapShown, pageNotZoomedOrScrolled, signedYaw } from './map-helpers.ts';

// A software renderer paints the 3D map slowly, on CI and on a loaded machine: a time limit is not a check.
test.describe.configure({ timeout: 120_000 });

/**
 * The map's view turns round its ground point (step 23; for everyone since step 26k, decision 162): the right mouse button dragged,
 * Q and E, two fingers twisted (map-touch.spec.ts), and the compass button that turns it back to north. It turns wherever the player
 * moves and zooms the map (both play screens, the ark looked at) and nowhere the map is a picture behind something. The tests read the map's
 * `data-yaw` (degrees, one decimal, 0.0 at north) beside `data-zoom`, `data-selected` and `data-centre-hex`, and the compass's
 * `data-north` and its needle's `transform`. Pixels are never read, and no assertion depends on how fast frames come.
 *
 * Runs where map.spec.ts runs: desktop, tablet and phone-landscape (playwright.config.ts).
 */

const compass = (page: Page) => page.locator('.hud-compass');

/** The middle of the map in whole pixels, so that a drag's distance is exact. */
async function middle(page: Page): Promise<{ x: number; y: number }> {
  const c = await centre(page);
  return { x: Math.round(c.x), y: Math.round(c.y) };
}

/** Drags with the right mouse button from a point, `dx` pixels sideways. */
async function rightDrag(page: Page, from: { x: number; y: number }, dx: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(from.x + dx, from.y, { steps: 8 });
  await page.mouse.up({ button: 'right' });
}

async function expectYaw(page: Page, degrees: number): Promise<void> {
  await expect(map(page)).toHaveAttribute('data-yaw', (((degrees % 360) + 360) % 360).toFixed(1));
}

/** Presses a key `times` times. */
async function press(page: Page, key: string, times: number): Promise<void> {
  for (let i = 0; i < times; i++) await page.keyboard.press(key);
}

/** Q or E pressed `times` times with the focus on the map (the map's keys do nothing while a button has the focus). */
async function turnByKey(page: Page, key: 'q' | 'e', times: number): Promise<void> {
  await map(page).focus();
  await press(page, key, times);
}

/** Records whether every context menu the page asked for was refused (the map cancels it). */
async function watchContextMenus(page: Page): Promise<() => Promise<boolean[]>> {
  await page.evaluate(() => {
    const w = window as unknown as { __menus: boolean[] };
    w.__menus = [];
    window.addEventListener('contextmenu', (e) => w.__menus.push(e.defaultPrevented));
  });
  return () => page.evaluate(() => (window as unknown as { __menus: boolean[] }).__menus);
}

/**
 * Something that is seen to happen after the inputs before it: three arrow keys pan the map at once (reduced motion), so once the
 * centre has moved, every input before them has been handled and drawn. (With the focus on the map the arrows also move the selection.)
 */
async function panByKeys(page: Page): Promise<void> {
  const hex = await data(page, 'centre-hex');
  await map(page).focus();
  await press(page, 'ArrowRight', 3);
  await expect.poll(() => data(page, 'centre-hex')).not.toBe(hex);
}

/** The angle of the compass's needle, degrees, from its `transform="rotate(a 16 16)"`. */
async function needle(page: Page): Promise<number> {
  const transform = (await page.locator('.hud-compass .compass-needle').getAttribute('transform')) ?? '';
  const m = /^rotate\((-?[\d.]+) 16 16\)$/.exec(transform);
  expect(m, `the needle's transform "${transform}"`).not.toBeNull();
  return Number(m?.[1]);
}

/** The map's `data-yaw` as a fresh frame draws it: asks for a frame that moves nothing and waits until `data-frames` has grown. */
async function drawnYaw(page: Page): Promise<string> {
  const frames = Number(await data(page, 'frames'));
  await page.evaluate(() => (window as unknown as { __tevahMap: { setPath(hexes: null): void } }).__tevahMap.setPath(null));
  await expect.poll(async () => Number(await data(page, 'frames'))).toBeGreaterThan(frames);
  return data(page, 'yaw');
}

/** Equal angles, modulo 360, to within `tolerance` degrees. */
function sameAngle(a: number, b: number, tolerance = 0.15): boolean {
  const d = (((a - b) % 360) + 540) % 360 - 180;
  return Math.abs(d) <= tolerance;
}

/** The parts of the interface that the compass's box overlaps (more than a pixel each way): the strip, the tracker's cards, the tiles, notices, the member's panel, the end button. */
async function compassOverlaps(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const button = document.querySelector('.hud-compass');
    if (!button) return ['no compass'];
    const c = button.getBoundingClientRect();
    for (const other of document.querySelectorAll<HTMLElement>('.hud-top, .hud-card, .hud-family .tile, .hud-notice, .hud-select, .hud-end')) {
      const r = other.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(other).visibility === 'hidden') continue;
      const x = Math.min(c.right, r.right) - Math.max(c.left, r.left);
      const y = Math.min(c.bottom, r.bottom) - Math.max(c.top, r.top);
      if (x > 1 && y > 1) out.push(`${other.className} (${Math.round(x)} x ${Math.round(y)} px)`);
    }
    return out;
  });
}

/** The page is quiet and every input before has been handled: two frames of the browser. */
async function settled(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

/** Tries every way to turn the view that does not need the focus on the map: a right-drag at a point, then Q and E with the focus on nothing. */
async function tryToTurn(page: Page, at: { x: number; y: number }): Promise<void> {
  await rightDrag(page, at, 100);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await press(page, 'q', 2);
  await press(page, 'e', 1);
  await settled(page);
}

/** A point of the window where the map itself is hit (not the interface over it), nearest the middle of the given band. */
async function mapPoint(page: Page, band: { top: number; bottom: number } = { top: 0.3, bottom: 0.7 }): Promise<{ x: number; y: number }> {
  const point = await page.evaluate((b) => {
    const host = document.querySelector('.map-view') as HTMLElement;
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (let dy = 0; dy <= (b.bottom - b.top) * h; dy += 10) {
      for (const sy of [1, -1]) {
        const y = Math.round(((b.top + b.bottom) / 2) * h + sy * dy);
        for (let dx = 0; dx < w / 2 - 20; dx += 20) {
          for (const sx of [1, -1]) {
            const x = Math.round(w / 2 + sx * dx);
            const at = document.elementFromPoint(x, y);
            if (at && host.contains(at)) return { x, y };
          }
        }
      }
    }
    return null;
  }, band);
  expect(point, 'a point where the map itself is under the pointer').not.toBeNull();
  return point as { x: number; y: number };
}

/** Opens the game in real time (seed 12, still), past nothing: its commission stands over the map. */
async function openRtGame(page: Page): Promise<void> {
  await page.goto('/?rt=1&seed=12&still=1&lang=en&nosave=1&quality=low');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.locator('.rt-play')).toHaveAttribute('data-ready', '1');
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
}

/** Reads the real-time game's commission to its end with its own button. */
async function readRtCommission(page: Page): Promise<void> {
  const dialog = page.locator('.rt-overlay .dialog[data-kind="commission"]');
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 12 && (await dialog.count()) > 0; i++) {
    await dialog.locator('[data-focus="commission-next"]').click();
    await page.waitForTimeout(30);
  }
  await expect(dialog).toHaveCount(0);
}

test('the view turns where the player moves and zooms the map, with the compass: the turn-based play screen and the ark looked at; a right-drag opens no context menu over the map and one still opens elsewhere', async ({ page }, testInfo) => {
  await openMapShown(page, testInfo, '&zoom=0.3&still=1');
  await expect(compass(page)).toHaveCount(1);
  await expect(compass(page)).toBeVisible();
  const menus = await watchContextMenus(page);
  await rightDrag(page, await middle(page), 100);
  await expectYaw(page, 40);
  const onMap = await menus();
  expect(onMap.length > 0 && onMap.every(Boolean), 'every context menu over the map was refused').toBe(true);
  // Elsewhere (the strip at the top) the browser's own menu still opens.
  const strip = await page.locator('.hud-top').boundingBox();
  if (!strip) throw new Error('no strip');
  await page.mouse.click(strip.x + 8, strip.y + strip.height / 2, { button: 'right' });
  const all = await menus();
  expect(all.length).toBeGreaterThan(onMap.length);
  expect(all.at(-1), 'the context menu over the strip is left to the browser').toBe(false);
  await page.keyboard.press('Escape');
  await turnByKey(page, 'e', 1);
  await expectYaw(page, 55);

  // The finished ark, looked at (no closing panels with panel=none).
  await openGame(page, 'lang=en&fixture=complete&quality=low&panel=none&still=1');
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
  await expect(page.locator('.play-screen')).toHaveAttribute('data-viewing', 'true');
  await expect(compass(page)).toBeVisible();
  await rightDrag(page, await mapPoint(page), 100);
  await expectYaw(page, 40);
  await pageNotZoomedOrScrolled(page);
});

test('the view turns on the play screen of the game in real time, with its compass, and on the map page fed by it (`?rtmap=1`, a test page with no interface and so no compass)', async ({ page }) => {
  await openRtGame(page);
  await readRtCommission(page);
  await expect(compass(page)).toHaveCount(1);
  await expect(compass(page)).toBeVisible();
  await rightDrag(page, await mapPoint(page), 100);
  await expectYaw(page, 40);
  await page.goto('/?rtmap=1&seed=12&still=1&lang=en&nosave=1&quality=low');
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
  await expect(page.locator('.hud-compass:visible')).toHaveCount(0);
  await rightDrag(page, await middle(page), -100);
  await expectYaw(page, -40);
});

test('the view does not turn where the map is a picture behind something: under the commission and the instruction panels, under the closing, under the real-time game\'s panels; the title has no map and no compass', async ({ page }, testInfo) => {
  // The turn-based game's first season: the commission and the instruction panels stand over the map; the compass is under them.
  await openGame(page, 'lang=en&fixture=start&quality=low&still=1');
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
  await expect(page.locator('.overlay')).toBeVisible();
  expect(await compassUnderPanel(page, '.play-screen')).toEqual([]);
  await tryToTurn(page, await middle(page));
  await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
  await readAndClose(page);
  // Once they are read the same keys turn it.
  await turnByKey(page, 'e', 1);
  await expectYaw(page, 15);

  // The closing's panels over the finished ark: the interface (and with it the compass) is gone, and the map behind does not turn,
  // though it still moves and zooms in the part the panel leaves free. The context menu over the panel is the browser's.
  await openGame(page, 'lang=en&fixture=complete&quality=low&still=1');
  await expect(page.locator('.aside-complete')).toBeVisible();
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
  await expect(page.locator('.play-screen')).toHaveAttribute('data-ark-framed', '1', { timeout: 60_000 });
  await expect(page.locator('.hud-compass:visible')).toHaveCount(0);
  const free = await mapPoint(page, { top: 0.08, bottom: 0.4 });
  const menus = await watchContextMenus(page);
  await tryToTurn(page, free);
  await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
  const panelBox = await page.locator('.aside-complete .aside-panel').boundingBox();
  if (!panelBox) throw new Error('no closing panel');
  await page.mouse.click(panelBox.x + panelBox.width / 2, panelBox.y + 12, { button: 'right' });
  const asked = await menus();
  expect(asked[0], 'the context menu over the map is refused').toBe(true);
  expect(asked.at(-1), 'the context menu over the panel is left to the browser').toBe(false);
  // "Look at the ark": the interface comes back with the compass, and the view turns.
  await page.locator('[data-role="next"]').click();
  await page.locator('[data-role="look"]').click();
  await expect(page.locator('.aside-complete')).toHaveCount(0);
  await expect(page.locator('.play-screen')).toHaveAttribute('data-closing', 'false');
  await expect(compass(page)).toBeVisible();
  await rightDrag(page, await mapPoint(page), 100);
  await expectYaw(page, 40);

  // The real-time game's commission over its map: the compass is under it, and nothing turns the map behind.
  await openRtGame(page);
  await expect(page.locator('.rt-overlay .dialog[data-kind="commission"]')).toBeVisible();
  expect(await compassUnderPanel(page, '.rt-play')).toEqual([]);
  await tryToTurn(page, await middle(page));
  await expect(map(page)).toHaveAttribute('data-yaw', '0.0');

  // The title: a picture, no map and no compass.
  await openGame(page, 'lang=en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('en', 'ui.game_title'));
  await expect(page.locator('.map-view')).toHaveCount(0);
  await expect(page.locator('.hud-compass')).toHaveCount(0);
  void testInfo;
});

test('?yaw=<degrees> starts the view facing that way by itself, wrapped into 0 to 360, with the compass\'s needle turned to match', async ({ page }, testInfo) => {
  await openMapShown(page, testInfo, '&zoom=0.3&still=1&yaw=135');
  await expect(map(page)).toHaveAttribute('data-yaw', '135.0');
  expect(await drawnYaw(page)).toBe('135.0');
  await expect(compass(page)).toHaveAttribute('data-north', 'false');
  expect(sameAngle(await needle(page), -135)).toBe(true);
  await openMapShown(page, testInfo, '&zoom=0.3&still=1&yaw=-45.5');
  await expect(map(page)).toHaveAttribute('data-yaw', '314.5');
  // Without the hook the view faces north, and the compass says so.
  await openMapShown(page, testInfo, '&zoom=0.3&still=1');
  await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
  await expect(compass(page)).toHaveAttribute('data-north', 'true');
});

test('a right-drag of 100 px turns the view by 40 degrees and keeps the zoom; Q and E step 15 degrees each way on a still map', async ({ page }, testInfo) => {
  await openMapShown(page, testInfo, '&still=1&zoom=0.3');
  await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
  const zoom = await data(page, 'zoom');
  const menus = await watchContextMenus(page);
  await rightDrag(page, await middle(page), 100);
  await expectYaw(page, 40);
  expect(await data(page, 'zoom')).toBe(zoom);
  expect(await data(page, 'selected')).toBe('');
  const asked = await menus();
  expect(asked.length > 0 && asked.every(Boolean), 'no context menu').toBe(true);
  await page.keyboard.press('e');
  await expectYaw(page, 55);
  await page.keyboard.press('e');
  await expectYaw(page, 70);
  await press(page, 'q', 3);
  await expectYaw(page, 25);
  // Through north: 25 - 30 is 355.
  await press(page, 'q', 2);
  await expectYaw(page, -5);
  // Back to the left by a drag: 355 - 40 is 315.
  await rightDrag(page, await middle(page), -100);
  await expectYaw(page, -45);
  expect(await data(page, 'zoom')).toBe(zoom);
  await pageNotZoomedOrScrolled(page);
});

test('holding E turns the view to the right while it is held, and it stands still once E is let go', async ({ page }, testInfo) => {
  await openMapShown(page, testInfo, '&zoom=0.3');
  await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
  await page.keyboard.down('e');
  // It grows (the heading turns from north towards east): first off north to the right, then further on.
  await expect.poll(async () => signedYaw(await data(page, 'yaw'))).toBeGreaterThan(2);
  const first = signedYaw(await data(page, 'yaw'));
  await expect.poll(async () => signedYaw(await data(page, 'yaw')) - first).toBeGreaterThan(2);
  await page.keyboard.up('e');
  // Then it stands still: two readings over an observed while are equal, and a frame was drawn between them (data-yaw changes only
  // when a frame is drawn, so on a slow machine "equal" alone could mean "not drawn yet"). With nothing else moving no frame comes by
  // itself: one is asked for that moves nothing (an empty path preview), and the reading waits until the frame count has grown.
  await expect
    .poll(async () => {
      const before = await data(page, 'yaw');
      await page.waitForTimeout(400);
      return (await drawnYaw(page)) === before;
    })
    .toBe(true);
  const stopped = await data(page, 'yaw');
  await page.waitForTimeout(1000);
  expect(await drawnYaw(page)).toBe(stopped);
  expect(signedYaw(stopped)).toBeGreaterThan(first);
});

test('with the view turned by a quarter and by a half, a tap on a place selects that place and moves nothing', async ({ page }, testInfo) => {
  await openMapShown(page, testInfo, '&still=1&zoom=0.3');
  const box = await map(page).boundingBox();
  if (!box) throw new Error('no map');
  for (const [presses, yaw] of [
    [6, 90],
    [6, 180],
  ] as const) {
    await turnByKey(page, 'e', presses);
    await expectYaw(page, yaw);
    // A place away from the middle whose middle is on screen and not under the interface (the renderer's own screenOf says where).
    const place = await page.evaluate(() => {
      const view = (window as unknown as { __tevahMap: { screenOf(hex: number): { x: number; y: number; visible: boolean } | null } }).__tevahMap;
      const host = document.querySelector('.map-view') as HTMLElement;
      const r = host.getBoundingClientRect();
      const mid = { x: r.width / 2, y: r.height / 2 };
      let best: { hex: number; x: number; y: number; score: number } | null = null;
      for (let hex = 0; hex < 5000; hex++) {
        const p = view.screenOf(hex);
        if (!p?.visible) continue;
        const d = Math.hypot(p.x - mid.x, p.y - mid.y);
        if (d < 70 || d > 260 || p.x < 40 || p.y < 40 || p.x > r.width - 40 || p.y > r.height - 40) continue;
        const at = document.elementFromPoint(r.left + p.x, r.top + p.y);
        if (!at || !host.contains(at)) continue;
        const score = Math.abs(d - 140);
        if (!best || score < best.score) best = { hex, x: r.left + p.x, y: r.top + p.y, score };
      }
      return best;
    });
    expect(place, `a place in view at ${yaw} degrees`).not.toBeNull();
    if (!place) continue;
    const centreHex = await data(page, 'centre-hex');
    const zoom = await data(page, 'zoom');
    if (testInfo.project.use.hasTouch) await page.touchscreen.tap(place.x, place.y);
    else await page.mouse.click(place.x, place.y);
    await expect(map(page), `the place tapped at ${yaw} degrees`).toHaveAttribute('data-selected', String(place.hex));
    expect(await data(page, 'centre-hex')).toBe(centreHex);
    expect(await data(page, 'zoom')).toBe(zoom);
    await expectYaw(page, yaw);
    await page.keyboard.press('Escape');
    await expect(map(page)).toHaveAttribute('data-selected', '');
  }
});

for (const lang of languages) {
  test(`the compass is one button named by its key, 44 px or more, in the window, clear of the interface, reached by Tab; Enter, Space and a click turn the view to north, in ${lang}`, async ({ page }, testInfo) => {
    await openMapShown(page, testInfo, '&still=1&zoom=0.4', lang);
    const name = text(lang, 'ui.map.turn_north');
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toHaveCount(1);
    await expect(compass(page)).toHaveCount(1);
    await expect(compass(page)).toHaveAttribute('title', name);
    await expect(compass(page)).toHaveAttribute('data-focus', 'compass');
    await expect(compass(page)).toBeVisible();
    const viewport = page.viewportSize();
    const b = await compass(page).boundingBox();
    if (!b || !viewport) throw new Error('no box');
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeGreaterThanOrEqual(44);
    expect(b.x >= 0 && b.y >= 0 && b.x + b.width <= viewport.width && b.y + b.height <= viewport.height, 'wholly inside the window').toBe(true);
    expect(await compassOverlaps(page)).toEqual([]);
    await expect(compass(page)).toHaveAttribute('data-north', 'true');
    expect(sameAngle(await needle(page), 0)).toBe(true);

    // Reached by Tab.
    await map(page).focus();
    let reached = false;
    for (let step = 0; step < 80 && !reached; step++) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['focus'] === 'compass');
    }
    expect(reached, 'Tab reaches the compass').toBe(true);

    // Turned: not north, and the needle turned back by the yaw. Enter brings it to north.
    await turnByKey(page, 'e', 3);
    await expectYaw(page, 45);
    await expect(compass(page)).toHaveAttribute('data-north', 'false');
    await expect.poll(async () => sameAngle(await needle(page), -45)).toBe(true);
    await compass(page).focus();
    await page.keyboard.press('Enter');
    await expectYaw(page, 0);
    await expect(compass(page)).toHaveAttribute('data-north', 'true');
    await expect.poll(async () => sameAngle(await needle(page), 0)).toBe(true);

    // Space, from the other side of north.
    await turnByKey(page, 'q', 5);
    await expectYaw(page, -75);
    await expect.poll(async () => sameAngle(await needle(page), 75)).toBe(true);
    await compass(page).focus();
    await page.keyboard.press('Space');
    await expectYaw(page, 0);
    await expect(compass(page)).toHaveAttribute('data-north', 'true');

    // A click, with a place selected: the view turns to north and the selection stays.
    const m = await middle(page);
    if (testInfo.project.use.hasTouch) await page.touchscreen.tap(m.x, m.y);
    else await page.mouse.click(m.x, m.y);
    await expect(map(page)).not.toHaveAttribute('data-selected', '');
    const selected = await data(page, 'selected');
    await expect(selection(page)).toBeVisible();
    expect(await compassOverlaps(page), 'with a place\'s panel open').toEqual([]);
    await turnByKey(page, 'e', 12);
    await expectYaw(page, 180);
    await expect.poll(async () => sameAngle(await needle(page), 180)).toBe(true);
    await compass(page).click();
    await expectYaw(page, 0);
    await expect(compass(page)).toHaveAttribute('data-north', 'true');
    expect(await data(page, 'selected')).toBe(selected);
    await page.keyboard.press('Escape');
    await expect(map(page)).toHaveAttribute('data-selected', '');

    // A click at north changes nothing.
    const before = { zoom: await data(page, 'zoom') };
    await compass(page).click();
    expect(await data(page, 'selected')).toBe('');
    await panByKeys(page);
    await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
    expect(await data(page, 'zoom')).toBe(before.zoom);

    // With a member's panel open the compass is still clear of everything.
    await tile(page, 'noah').click();
    await expect(selection(page)).toBeVisible();
    expect(await compassOverlaps(page), "with a member's panel open").toEqual([]);
    await page.keyboard.press('Escape');
    await expect(selection(page)).toBeHidden();
  });
}

test('without a still map the compass eases the view back to north the shorter way, never through the far side', async ({ page }, testInfo) => {
  await openMapShown(page, testInfo, '&zoom=0.4');
  for (const [dx, from] of [
    [300, 120],
    [-150, -60],
  ] as const) {
    await rightDrag(page, await middle(page), dx);
    await expectYaw(page, from);
    await page.evaluate(() => {
      const host = document.querySelector('.map-view') as HTMLElement;
      const w = window as unknown as { __yaws: string[]; __watch?: MutationObserver };
      w.__yaws = [];
      w.__watch?.disconnect();
      w.__watch = new MutationObserver(() => w.__yaws.push(host.dataset['yaw'] ?? ''));
      w.__watch.observe(host, { attributes: true, attributeFilter: ['data-yaw'] });
    });
    await compass(page).click();
    await expect(map(page)).toHaveAttribute('data-yaw', '0.0', { timeout: 30_000 });
    await expect(compass(page)).toHaveAttribute('data-north', 'true');
    const seen = (await page.evaluate(() => (window as unknown as { __yaws: string[] }).__yaws)).map(signedYaw);
    expect(seen.length).toBeGreaterThan(0);
    // Every reading lies between where it started and north, and each is nearer north than the one before (or as near).
    for (const v of seen) expect(from > 0 ? v >= 0 && v <= from : v <= 0 && v >= from, `${v} lies between ${from} and north (${seen.join(', ')})`).toBe(true);
    for (let i = 1; i < seen.length; i++) expect(Math.abs(seen[i] as number) <= Math.abs(seen[i - 1] as number), `moves only towards north (${seen.join(', ')})`).toBe(true);
  }
});

test('a mouse drag that starts on the map and passes over the compass still moves the map, and does not turn it', async ({ page }, testInfo) => {
  await openMapShown(page, testInfo, '&still=1&zoom=0.4');
  await turnByKey(page, 'e', 3);
  await expectYaw(page, 45);
  const b = await compass(page).boundingBox();
  if (!b) throw new Error('no compass');
  const y = Math.round(b.y + b.height / 2);
  // The first point to the right of the compass, at its height, where the map itself is under the pointer.
  const startX = await page.evaluate(
    ({ left, y }) => {
      const host = document.querySelector('.map-view') as HTMLElement;
      for (let x = left + 120; x < window.innerWidth - 20; x += 10) {
        const at = document.elementFromPoint(x, y);
        if (at && host.contains(at)) return x;
      }
      return -1;
    },
    { left: Math.round(b.x + b.width), y },
  );
  expect(startX, 'the map to the right of the compass').toBeGreaterThan(0);
  const hex = await data(page, 'centre-hex');
  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(Math.round(b.x + b.width / 2), y, { steps: 10 });
  await page.mouse.move(Math.round(b.x) - 20, y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => data(page, 'centre-hex')).not.toBe(hex);
  await expectYaw(page, 45);
  await expect(compass(page)).toHaveAttribute('data-north', 'false');
  expect(await data(page, 'selected')).toBe('');
});

test('nothing turns the view by itself: panning, zooming, selecting, a panel and the end of a season leave the yaw where it was; the compass is clear of the notice that follows', async ({ page }, testInfo) => {
  await openMapShown(page, testInfo, '&still=1&zoom=0.4');
  await rightDrag(page, await middle(page), 77);
  const turned = await data(page, 'yaw');
  expect(Number(turned)).toBeCloseTo(30.8, 0);
  const keep = async (what: string) => expect(await data(page, 'yaw'), what).toBe(turned);

  // Panning by keys and by a drag.
  await panByKeys(page);
  await keep('after the arrow keys');
  const m = await middle(page);
  const hex = await data(page, 'centre-hex');
  await page.mouse.move(m.x, m.y);
  await page.mouse.down();
  await page.mouse.move(m.x - 160, m.y - 60, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => data(page, 'centre-hex')).not.toBe(hex);
  await keep('after a drag');
  // Zooming by the wheel and by the keys.
  const zoom = Number(await data(page, 'zoom'));
  await page.mouse.move(m.x, m.y);
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => Number(await data(page, 'zoom'))).toBeLessThan(zoom);
  await keep('after the wheel');
  const closer = Number(await data(page, 'zoom'));
  await page.keyboard.press('-');
  await expect.poll(async () => Number(await data(page, 'zoom'))).toBeGreaterThan(closer);
  await keep('after the key -');
  // Selecting a place, and closing its panel.
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(m.x, m.y);
  else await page.mouse.click(m.x, m.y);
  await expect(map(page)).not.toHaveAttribute('data-selected', '');
  await keep('after a selection');
  await page.keyboard.press('Escape');
  await expect(map(page)).toHaveAttribute('data-selected', '');
  await keep('after closing the panel');
  // A member's panel, opened and closed.
  await tile(page, 'shem').click();
  await expect(selection(page)).toBeVisible();
  await keep("with a member's panel");
  await page.keyboard.press('Escape');
  await expect(selection(page)).toBeHidden();
  await keep("after a member's panel");
  // The end of a season: its report, read and closed.
  await endSeason(page);
  // The report over the map: the compass is under the panel's layer, never over its text.
  await expect(page.locator('.overlay')).toBeVisible();
  expect(await compassUnderPanel(page, '.play-screen')).toEqual([]);
  await readAndClose(page);
  await keep('after the end of a season');
  // The report's notice now stands at the edge: the compass is clear of it and of everything else.
  await expect(page.locator('.hud-notice').first()).toBeVisible();
  expect(await compassOverlaps(page), 'with a notice at the edge').toEqual([]);
});

for (const lang of languages) {
  test(`the compass covers nothing and nothing covers it: as the screen opens, with each card of the strip open in turn, a place's panel and a member's panel, in ${lang}`, async ({ page }, testInfo) => {
    await openMapShown(page, testInfo, '&still=1&zoom=0.4', lang);
    expect(await compassClashesEverywhere(page, 'turn')).toEqual([]);
  });
}

test('turned, nothing is drawn while nothing moves, as facing north; after a turn the frames stop again; reduced motion plays no turn back to north', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openMapShown(page, testInfo, '&zoom=0.3&yaw=135');
  await expect(map(page)).toHaveAttribute('data-painted', '1', { timeout: 60_000 });
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 60_000 });
  await expectYaw(page, 135);
  const quiet = async (what: string): Promise<void> => {
    await page.waitForTimeout(300);
    const frames = Number(await data(page, 'frames'));
    await page.waitForTimeout(1200);
    expect(Number(await data(page, 'frames')), what).toBe(frames);
  };
  await quiet('turned by 135 degrees, untouched');
  await rightDrag(page, await middle(page), 50);
  await expectYaw(page, 155);
  await quiet('after a right-drag');
  // The compass under reduced motion: north at once, no step between (the map's yaw is watched as it is written).
  await page.evaluate(() => {
    const host = document.querySelector('.map-view') as HTMLElement;
    const w = window as unknown as { __yaws: string[] };
    w.__yaws = [];
    new MutationObserver(() => w.__yaws.push(host.dataset['yaw'] ?? '')).observe(host, { attributes: true, attributeFilter: ['data-yaw'] });
  });
  await compass(page).click();
  await expectYaw(page, 0);
  expect(await page.evaluate(() => (window as unknown as { __yaws: string[] }).__yaws)).toEqual(['0.0']);
  await quiet('back at north');
});

test('once the map is quiet everything in it has been drawn once, so that the first turn has nothing new to load: a whole turn adds no geometry and no texture', async ({ page }, testInfo) => {
  // Step 26k, round 2: the first turn brought the land round the view into it at once and stalled the slow phone for one to two seconds.
  await openMapShown(page, testInfo, '&still=1&zoom=0.3');
  await expect(map(page)).toHaveAttribute('data-painted', '1', { timeout: 90_000 });
  await expect(map(page)).toHaveAttribute('data-assets', '1', { timeout: 90_000 });
  await expect(map(page)).toHaveAttribute('data-drawn-all', '1', { timeout: 60_000 });
  const loaded = (): Promise<{ geometries: number; textures: number }> =>
    page.evaluate(() => {
      const s = (window as unknown as { __tevahMap: { stats(): { geometries: number; textures: number } } }).__tevahMap.stats();
      return { geometries: s.geometries, textures: s.textures };
    });
  const before = await loaded();
  await map(page).focus();
  // Under ?still=1 each press of E turns the view by 15 degrees: 24 presses are a whole turn.
  for (let i = 0; i < 24; i++) await page.keyboard.press('e');
  await expectYaw(page, 0);
  expect(await loaded()).toEqual(before);
});
