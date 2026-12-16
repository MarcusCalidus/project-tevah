import { expect, languages, openGame, test, text } from './fixtures.ts';
import { compassClash, compassUnderPanel } from './compass-helpers.ts';
import { data, map, openRtMapShown, pageNotZoomedOrScrolled, signedYaw } from './map-helpers.ts';
import { closeEvents, stepUntil, tile } from './rt-helpers.ts';
import type { Window } from './rt-helpers.ts';
import type { Page } from '@playwright/test';
import { compass, drawnYaw, expectYaw, mapPoint, middle, needle, openRtGame, placeToTap, press, readRtCommission, rightDrag, sameAngle, tap, tryToTurn, watchContextMenus } from './turn-helpers.ts';
import type { MapApi } from './turn-helpers.ts';

// A software renderer paints the 3D map slowly, on CI and on a loaded machine: a time limit is not a check.
test.describe.configure({ timeout: 120_000 });

/**
 * Three arrow keys pan the map at once (reduced motion), so once the centre has moved, every input before them has been handled and
 * drawn (the twin's `panByKeys`, with the focus let go first, as for `turnByKey`).
 */
async function panByKeys(page: Page): Promise<void> {
  const hex = await data(page, 'centre-hex');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await press(page, 'ArrowRight', 3);
  await expect.poll(() => data(page, 'centre-hex')).not.toBe(hex);
}

/**
 * Q or E pressed `times` times with nothing else holding the focus: the map of the game in real time is no focus stop (it has no tabindex,
 * so `focus()` on it does nothing), and the map's keys do nothing while a button has the focus, so the focus is let go first.
 */
async function turnByKey(page: Page, key: 'q' | 'e', times: number): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await press(page, key, times);
}

/**
 * The view's turning on the page of the game in real time (`?rt=1`): the twin of `map-turn.spec.ts` (step 32b, phase 3), and of the one
 * test of `map-marks.spec.ts` that reads a tap at two yaws. The right mouse button dragged, Q and E, the compass button that turns the
 * view back to north, and nowhere to turn while the map is a picture behind a panel. The tests read the map's `data-yaw` beside
 * `data-zoom`, `data-selected` and `data-centre-hex`, and the compass's `data-north` and its needle; pixels are never read.
 *
 * Runs where map-turn.spec.ts runs: desktop, tablet and phone-landscape (playwright.config.ts). Where the twin selects a place with a
 * tap, a tap in real time chooses nothing (decision 176: a place is chosen only while a list is picking one), so those parts read the
 * ground point that the map hands on (`onGroundTapped`) and that nothing was chosen; where the twin ends a season and reads its report,
 * the game here is run on through the hook (there is no end of the season and no report in real time). The title has no map and no
 * compass: it is not on this page until step 32c, where title.spec.ts holds it.
 */

test('the view turns where the player moves and zooms the map, with the compass: the play screen and the ark looked at; a right-drag opens no context menu over the map and one still opens elsewhere', async ({ page }, testInfo) => {
  await openRtMapShown(page, testInfo, '&zoom=0.3&still=1');
  await expect(compass(page)).toHaveCount(1);
  await expect(compass(page)).toBeVisible();
  const menus = await watchContextMenus(page);
  await rightDrag(page, await middle(page), 100);
  await expectYaw(page, 40);
  const onMap = await menus();
  expect(onMap.length > 0 && onMap.every(Boolean), 'every context menu over the map was refused').toBe(true);
  // Elsewhere (the strip at the top) the browser's own menu still opens.
  const strip = await page.locator('.rt-strip').boundingBox();
  if (!strip) throw new Error('no strip');
  await page.mouse.click(strip.x + 8, strip.y + strip.height / 2, { button: 'right' });
  const all = await menus();
  expect(all.length).toBeGreaterThan(onMap.length);
  expect(all.at(-1), 'the context menu over the strip is left to the browser').toBe(false);
  await page.keyboard.press('Escape');
  await turnByKey(page, 'e', 1);
  await expectYaw(page, 55);

  // The finished ark, looked at (no closing panels with panel=none).
  await openGame(page, 'rt=1&lang=en&fixture=complete&quality=low&panel=none&still=1');
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
  await expect(page.locator('.rt-play')).toHaveAttribute('data-complete', 'true');
  await expect(page.locator('.rt-play')).toHaveAttribute('data-closing', 'false');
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

test('the view does not turn where the map is a picture behind something: under the commission, under the closing\'s panels and under the real-time game\'s panels', async ({ page }) => {
  // The game's commission over its map: the compass is under it, and nothing turns the map behind.
  await openRtGame(page);
  await expect(page.locator('.rt-overlay .dialog[data-kind="commission"]')).toBeVisible();
  expect(await compassUnderPanel(page, '.rt-play')).toEqual([]);
  await tryToTurn(page, await middle(page));
  await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
  // Once it is read the same keys turn it.
  await readRtCommission(page);
  await turnByKey(page, 'e', 1);
  await expectYaw(page, 15);

  // The closing's panels over the finished ark: the interface (and with it the compass) is gone, and the map behind does not turn,
  // though it still moves and zooms in the part the panel leaves free. The context menu over the panel is the browser's.
  await openGame(page, 'rt=1&lang=en&fixture=complete&quality=low&still=1');
  await expect(page.locator('.aside-complete')).toBeVisible();
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
  await expect(page.locator('.rt-play')).toHaveAttribute('data-ark-framed', '1', { timeout: 60_000 });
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
  await expect(page.locator('.rt-play')).toHaveAttribute('data-closing', 'false');
  await expect(compass(page)).toBeVisible();
  await rightDrag(page, await mapPoint(page), 100);
  await expectYaw(page, 40);
});

test('?yaw=<degrees> starts the view facing that way by itself, wrapped into 0 to 360, with the compass\'s needle turned to match', async ({ page }, testInfo) => {
  await openRtMapShown(page, testInfo, '&zoom=0.3&still=1&yaw=135');
  await expect(map(page)).toHaveAttribute('data-yaw', '135.0');
  expect(await drawnYaw(page)).toBe('135.0');
  await expect(compass(page)).toHaveAttribute('data-north', 'false');
  expect(sameAngle(await needle(page), -135)).toBe(true);
  await openRtMapShown(page, testInfo, '&zoom=0.3&still=1&yaw=-45.5');
  await expect(map(page)).toHaveAttribute('data-yaw', '314.5');
  // Without the hook the view faces north, and the compass says so.
  await openRtMapShown(page, testInfo, '&zoom=0.3&still=1');
  await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
  await expect(compass(page)).toHaveAttribute('data-north', 'true');
});

test('a right-drag of 100 px turns the view by 40 degrees and keeps the zoom; Q and E step 15 degrees each way on a still map', async ({ page }, testInfo) => {
  await openRtMapShown(page, testInfo, '&still=1&zoom=0.3');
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
  await openRtMapShown(page, testInfo, '&zoom=0.3');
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

test('with the view turned by a quarter and by a half, a tap on the ground gives the point under it, chooses nothing and moves nothing', async ({ page }, testInfo) => {
  // The twin of map-turn.spec.ts's "a tap on a place selects that place" and of map-marks.spec.ts's tap at two yaws: in real time a tap
  // chooses no place, so what a turned view must still get right is the ground point the map hands on, within 0.4 m (a few pixels at
  // this zoom, on the phone too).
  // Far from home (hex 50), where no member of the family stands under a tap: a tap on a figure chooses that member.
  await openRtMapShown(page, testInfo, '&still=1&zoom=0.3&hex=50');
  const TOLERANCE_MM = 400;
  const from = await page.evaluate(() => {
    const r = (document.querySelector('.map-view') as HTMLElement).getBoundingClientRect();
    return (window as unknown as { __tevahMap: MapApi }).__tevahMap.pickPoint(r.left + r.width / 2, r.top + r.height / 2)?.point ?? null;
  });
  expect(from, 'ground under the middle of the map').not.toBeNull();
  if (!from) return;
  await page.evaluate(() => {
    const w = window as unknown as { __tevahMap: MapApi; __ground: { point: { x: number; y: number }; hex: number }[] };
    w.__ground = [];
    w.__tevahMap.onGroundTapped((pick) => w.__ground.push(pick));
  });
  for (const [presses, yaw] of [
    [0, 0],
    [6, 90],
    [6, 180],
  ] as const) {
    await turnByKey(page, 'e', presses);
    await expectYaw(page, yaw);
    // 48 px clear of the interface: a finger's tap near a button is moved to it by the browser.
    const place = await placeToTap(page, from, 48);
    expect(place, `a place in view at ${yaw} degrees`).not.toBeNull();
    if (!place) continue;
    const centreHex = await data(page, 'centre-hex');
    const zoom = await data(page, 'zoom');
    const heard = await page.evaluate(() => (window as unknown as { __ground: unknown[] }).__ground.length);
    await tap(page, testInfo, place.x, place.y);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __ground: unknown[] }).__ground.length), `the place tapped at ${yaw} degrees is heard`).toBe(heard + 1);
    const got = await page.evaluate(() => (window as unknown as { __ground: { point: { x: number; y: number } }[] }).__ground.at(-1)?.point);
    expect(got).toBeDefined();
    expect(Math.hypot((got?.x ?? NaN) - place.point.x, (got?.y ?? NaN) - place.point.y), `the point tapped at ${yaw} degrees: ${got?.x},${got?.y} for ${place.point.x},${place.point.y}`).toBeLessThan(TOLERANCE_MM);
    // Nothing is chosen, nothing moves, the view keeps its heading.
    expect(await data(page, 'selected')).toBe('');
    await expect(page.locator('.rt-side')).toBeHidden();
    expect(await data(page, 'centre-hex')).toBe(centreHex);
    expect(await data(page, 'zoom')).toBe(zoom);
    await expectYaw(page, yaw);
  }
});

for (const lang of languages) {
  test(`the compass is one button named by its key, 44 px or more, in the window, clear of the interface, reached by Tab; Enter, Space and a click turn the view to north, in ${lang}`, async ({ page }, testInfo) => {
    await openRtMapShown(page, testInfo, '&still=1&zoom=0.4', lang);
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
    expect(await compassClash(page, '.rt-play')).toEqual([]);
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

    // A click at north changes nothing.
    const before = { zoom: await data(page, 'zoom') };
    await compass(page).click();
    expect(await data(page, 'selected')).toBe('');
    await panByKeys(page);
    await expect(map(page)).toHaveAttribute('data-yaw', '0.0');
    expect(await data(page, 'zoom')).toBe(before.zoom);
  });
}

for (const lang of languages) {
  test(`a click on the compass with a member's panel open turns the view to north, and the panel stays, in ${lang}`, async ({ page }, testInfo) => {
    // A finding of step 32b, phase 3, left open on purpose and not loosened: on the landscape phone (844 x 390) a member's panel lies over
    // the compass, so that a tap on the compass reaches the panel's heading (the twin's panel on the turn page leaves the compass free).
    // allowed skip, docs/progress.md: "Tests left as `test.fixme`" (the lead enters this one)
    test.fixme(testInfo.project.name === 'phone-landscape', "a member's panel covers the compass on the landscape phone");
    await openRtMapShown(page, testInfo, '&still=1&zoom=0.4', lang);
    await tile(page, 'noah').click();
    await expect(page.locator('.rt-side')).toBeVisible();
    expect(await compassClash(page, '.rt-play', true), "with a member's panel open").toEqual([]);
    await turnByKey(page, 'e', 12);
    await expectYaw(page, 180);
    await expect.poll(async () => sameAngle(await needle(page), 180)).toBe(true);
    await compass(page).click();
    await expectYaw(page, 0);
    await expect(compass(page)).toHaveAttribute('data-north', 'true');
    await expect(page.locator('.rt-side')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.rt-side')).toBeHidden();
  });
}

test('without a still map the compass eases the view back to north the shorter way, never through the far side', async ({ page }, testInfo) => {
  await openRtMapShown(page, testInfo, '&zoom=0.4');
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
  await openRtMapShown(page, testInfo, '&still=1&zoom=0.4');
  await turnByKey(page, 'e', 3);
  await expectYaw(page, 45);
  const b = await compass(page).boundingBox();
  if (!b) throw new Error('no compass');
  const y = Math.round(b.y + b.height / 2);
  // The first point at the compass's height, a good way off it, where the map itself is under the pointer: to its right, and where the
  // notices stand there (they stand at the right edge in real time), to its left.
  const side = await page.evaluate(
    ({ left, right, y }) => {
      const host = document.querySelector('.map-view') as HTMLElement;
      const onMap = (x: number): boolean => {
        const at = document.elementFromPoint(x, y);
        return !!at && host.contains(at);
      };
      for (let x = right + 120; x < window.innerWidth - 20; x += 10) if (onMap(x)) return { x, dir: 1 };
      for (let x = left - 120; x > 20; x -= 10) if (onMap(x)) return { x, dir: -1 };
      return { x: -1, dir: 1 };
    },
    { left: Math.round(b.x), right: Math.round(b.x + b.width), y },
  );
  const startX = side.x;
  expect(startX, 'the map beside the compass').toBeGreaterThan(0);
  const hex = await data(page, 'centre-hex');
  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(Math.round(b.x + b.width / 2), y, { steps: 10 });
  await page.mouse.move(Math.round(side.dir > 0 ? b.x - 20 : b.x + b.width + 20), y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => data(page, 'centre-hex')).not.toBe(hex);
  await expectYaw(page, 45);
  await expect(compass(page)).toHaveAttribute('data-north', 'false');
  expect(await data(page, 'selected')).toBe('');
});

test('nothing turns the view by itself: panning, zooming, a panel and the game run on leave the yaw where it was; the compass is clear of the notices that follow', async ({ page }, testInfo) => {
  await openRtMapShown(page, testInfo, '&still=1&zoom=0.4');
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
  // A tap on the ground chooses nothing and leaves the view as it was.
  await tap(page, testInfo, m.x, m.y);
  await expect(map(page)).toHaveAttribute('data-selected', '');
  await keep('after a tap');
  // A member's panel, opened and closed.
  await tile(page, 'shem').click();
  await expect(page.locator('.rt-side')).toBeVisible();
  await keep("with a member's panel");
  await page.keyboard.press('Escape');
  await expect(page.locator('.rt-side')).toBeHidden();
  await keep("after a member's panel");
  // The game run on (the hook's step, as the twin ends a season): what it tells stands at the edge as notices, and the view keeps its
  // heading. Anything that paused the game is read first.
  const now = (await page.evaluate(() => (window as Window).__tevahRt?.tick())) ?? 0;
  expect(await stepUntil(page, now + 1400, 1400), 'the game ran on').toBeGreaterThan(now);
  await closeEvents(page);
  await keep('after the game ran on');
  // The notices stand at the edge: the compass is clear of them and of everything else.
  await expect(page.locator('.rt-notice:not([hidden])').first()).toBeVisible();
  expect(await compassClash(page, '.rt-play', true), 'with the notices at the edge').toEqual([]);
});

test('turned, nothing is drawn while nothing moves, as facing north; after a turn the frames stop again; reduced motion plays no turn back to north', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openRtMapShown(page, testInfo, '&zoom=0.3&yaw=135');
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
  await openRtMapShown(page, testInfo, '&still=1&zoom=0.3');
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
