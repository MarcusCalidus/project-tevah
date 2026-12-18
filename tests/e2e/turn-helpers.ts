import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';
import { centre, data, map } from './map-helpers.ts';
import { LEAVING_TITLE } from './rt-helpers.ts';

/**
 * What the tests of the view's turning share (map-turn.spec.ts on the turn-based page, rt-map-turn.spec.ts on the page of the game in real
 * time, step 32b): the compass, the right-drag, the keys, the context menus and the page of the game in real time with its commission.
 */

export const compass = (page: Page) => page.locator('.hud-compass');

/** The middle of the map in whole pixels, so that a drag's distance is exact. */
export async function middle(page: Page): Promise<{ x: number; y: number }> {
  const c = await centre(page);
  return { x: Math.round(c.x), y: Math.round(c.y) };
}

/** Drags with the right mouse button from a point, `dx` pixels sideways. */
export async function rightDrag(page: Page, from: { x: number; y: number }, dx: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(from.x + dx, from.y, { steps: 8 });
  await page.mouse.up({ button: 'right' });
}

export async function expectYaw(page: Page, degrees: number): Promise<void> {
  await expect(map(page)).toHaveAttribute('data-yaw', (((degrees % 360) + 360) % 360).toFixed(1));
}

/** Presses a key `times` times. */
export async function press(page: Page, key: string, times: number): Promise<void> {
  for (let i = 0; i < times; i++) await page.keyboard.press(key);
}

/** Q or E pressed `times` times with the focus on the map (the map's keys do nothing while a button has the focus). */
export async function turnByKey(page: Page, key: 'q' | 'e', times: number): Promise<void> {
  await map(page).focus();
  await press(page, key, times);
}

/** Records whether every context menu the page asked for was refused (the map cancels it). */
export async function watchContextMenus(page: Page): Promise<() => Promise<boolean[]>> {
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
export async function panByKeys(page: Page): Promise<void> {
  const hex = await data(page, 'centre-hex');
  await map(page).focus();
  await press(page, 'ArrowRight', 3);
  await expect.poll(() => data(page, 'centre-hex')).not.toBe(hex);
}

/** The angle of the compass's needle, degrees, from its `transform="rotate(a 16 16)"`. */
export async function needle(page: Page): Promise<number> {
  const transform = (await page.locator('.hud-compass .compass-needle').getAttribute('transform')) ?? '';
  const m = /^rotate\((-?[\d.]+) 16 16\)$/.exec(transform);
  expect(m, `the needle's transform "${transform}"`).not.toBeNull();
  return Number(m?.[1]);
}

/** The map's `data-yaw` as a fresh frame draws it: asks for a frame that moves nothing and waits until `data-frames` has grown. */
export async function drawnYaw(page: Page): Promise<string> {
  const frames = Number(await data(page, 'frames'));
  await page.evaluate(() => (window as unknown as { __tevahMap: { setPath(hexes: null): void } }).__tevahMap.setPath(null));
  await expect.poll(async () => Number(await data(page, 'frames'))).toBeGreaterThan(frames);
  return data(page, 'yaw');
}

/** Equal angles, modulo 360, to within `tolerance` degrees. */
export function sameAngle(a: number, b: number, tolerance = 0.15): boolean {
  const d = (((a - b) % 360) + 540) % 360 - 180;
  return Math.abs(d) <= tolerance;
}

/** The page is quiet and every input before has been handled: two frames of the browser. */
export async function settled(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

/** Tries every way to turn the view that does not need the focus on the map: a right-drag at a point, then Q and E with the focus on nothing. */
export async function tryToTurn(page: Page, at: { x: number; y: number }): Promise<void> {
  await rightDrag(page, at, 100);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await press(page, 'q', 2);
  await press(page, 'e', 1);
  await settled(page);
}

/** A point of the window where the map itself is hit (not the interface over it), nearest the middle of the given band. */
export async function mapPoint(page: Page, band: { top: number; bottom: number } = { top: 0.3, bottom: 0.7 }): Promise<{ x: number; y: number }> {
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
export async function openRtGame(page: Page): Promise<void> {
  await page.goto('/?seed=12&still=1&lang=en&nosave=1&quality=low');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  // The page opens on the title (step 32c): "New game" starts the game at its commission.
  await page.locator('.aside-screen[data-screen="title"] [data-role="new_game"]').click();
  await expect(page.locator('.rt-play')).toHaveAttribute('data-ready', '1', { timeout: LEAVING_TITLE });
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
}

/** Reads the real-time game's commission to its end with its own button. */
export async function readRtCommission(page: Page): Promise<void> {
  const dialog = page.locator('.rt-overlay .dialog[data-kind="commission"]');
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 12 && (await dialog.count()) > 0; i++) {
    await dialog.locator('[data-focus="commission-next"]').click();
    await page.waitForTimeout(30);
  }
  await expect(dialog).toHaveCount(0);
}

export interface MapApi {
  stats(): { groundMarks: number };
  setMemberMark(p: { x: number; y: number } | null): void;
  screenOfPoint(p: { x: number; y: number }): { x: number; y: number; visible: boolean } | null;
  pickPoint(x: number, y: number): { point: { x: number; y: number }; hex: number } | null;
  onGroundTapped(fn: (pick: { point: { x: number; y: number }; hex: number }) => void): () => void;
}

export async function tap(page: Page, testInfo: TestInfo, x: number, y: number): Promise<void> {
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/**
 * A ground point near the zone's point, in millimetres, whose place on screen (the renderer's screenOfPoint) is in view, away from
 * the middle and not under the interface; with that place in page pixels.
 */
export async function placeToTap(page: Page, from: { x: number; y: number }, clear = 0): Promise<{ point: { x: number; y: number }; x: number; y: number } | null> {
  return page.evaluate(([c, clearPx]) => {
    const view = (window as unknown as { __tevahMap: MapApi }).__tevahMap;
    const host = document.querySelector('.map-view') as HTMLElement;
    const r = host.getBoundingClientRect();
    const mid = { x: r.width / 2, y: r.height / 2 };
    let best: { point: { x: number; y: number }; x: number; y: number; score: number } | null = null;
    // Points on a grid of 3.7 m round the zone's point: not on hex centres.
    for (let i = -24; i <= 24; i++) {
      for (let j = -24; j <= 24; j++) {
        const point = { x: c.x + i * 3700 + 1234, y: c.y + j * 3700 + 567 };
        const p = view.screenOfPoint(point);
        if (!p?.visible) continue;
        const d = Math.hypot(p.x - mid.x, p.y - mid.y);
        if (d < 60 || d > 240 || p.x < 40 || p.y < 40 || p.x > r.width - 40 || p.y > r.height - 40) continue;
        const at = document.elementFromPoint(r.left + p.x, r.top + p.y);
        if (!at || !host.contains(at)) continue;
        // With `clear`: nothing of the interface within that many pixels all round (a finger's tap is moved to a button near it).
        if (clearPx > 0) {
          let near = false;
          for (let k = 0; k < 16 && !near; k++) {
            const around = document.elementFromPoint(r.left + p.x + Math.cos((k * Math.PI) / 8) * clearPx, r.top + p.y + Math.sin((k * Math.PI) / 8) * clearPx);
            if (around && !host.contains(around)) near = true;
          }
          if (near) continue;
        }
        const score = Math.abs(d - 130);
        if (!best || score < best.score) best = { point, x: r.left + p.x, y: r.top + p.y, score };
      }
    }
    return best ? { point: best.point, x: best.x, y: best.y } : null;
  }, [from, clear] as const);
}

export function mm(value: string): { x: number; y: number } {
  const [x, y] = value.split(',').map(Number);
  return { x: x ?? NaN, y: y ?? NaN };
}
