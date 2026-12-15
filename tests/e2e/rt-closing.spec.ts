import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getMap } from '../../src/sim/index.ts';
import { expect, openGame, test, withWideFont } from './fixtures.ts';

// The play screen paints the 3D map behind it: a software renderer, on CI or on a loaded machine, is slow. A time limit is not a check.
test.describe.configure({ timeout: 120_000 });

/**
 * The finished ark in the game in real time (`?rt=1&fixture=complete`): the twin of `closing.spec.ts` (step 32b), at the sizes its
 * twin runs at. The closing's panels stand over the map; then "Look at the ark" leaves the map free to move and zoom, with no
 * family, no member's panel and no order. A phone held upright is in rt-rotate.spec.ts.
 */
type Lang = 'en' | 'de';
const LANGS: readonly Lang[] = ['en', 'de'];

function text(key: string, lang: Lang = 'en'): string {
  const file = key.startsWith('ui.') ? 'ui' : 'content';
  const entries = JSON.parse(readFileSync(resolve('src', 'lang', lang, `${file}.json`), 'utf8')) as Record<string, string | [string, string]>;
  const entry = entries[key];
  if (entry === undefined) throw new Error(`No ${lang} text for ${key}`);
  return typeof entry === 'string' ? entry : entry[0];
}

const map = (page: Page) => page.locator('.map-view');
const play = (page: Page) => page.locator('.rt-play');
const ROW = getMap().arkRow;

async function openClosing(page: Page, lang: Lang): Promise<void> {
  await openGame(page, `rt=1&lang=${lang}&fixture=complete&quality=low`);
  await expect(page.locator('.aside-complete')).toBeVisible();
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 30_000 });
  // The closing puts the camera on the ark once the map is ready, and the map then has to draw a frame with it. On a slow software
  // renderer that frame can be seconds away: wait for the screen's own mark that it has been drawn (as closing.spec.ts does), so that
  // the tests' short waits measure the camera and not the machine.
  await expect(play(page)).toHaveAttribute('data-ark-framed', '1', { timeout: 60_000 });
}

/** Where the ark's eight hexes are on screen and where the panel is: every hex must be in view and clear of the panel. */
async function arkProblems(page: Page, covered: string | null): Promise<string[]> {
  return page.evaluate(
    ([row, panelSelector]) => {
      const view = (window as unknown as { __tevahMap: { screenOf(hex: number): { x: number; y: number; visible: boolean } | null } }).__tevahMap;
      const frame = (document.querySelector('.map-view') as HTMLElement).getBoundingClientRect();
      const panel = panelSelector ? (document.querySelector(panelSelector) as HTMLElement | null)?.getBoundingClientRect() : undefined;
      const bar = document.querySelector('.rt-play[data-closing="false"] .rt-strip')?.getBoundingClientRect();
      const out: string[] = [];
      for (const hex of row as number[]) {
        const p = view.screenOf(hex);
        if (!p || !p.visible) {
          out.push(`hex ${hex} is not in view`);
          continue;
        }
        const x = frame.left + p.x;
        const y = frame.top + p.y;
        if (panel && x >= panel.left && x <= panel.right && y >= panel.top && y <= panel.bottom) out.push(`hex ${hex} lies under the panel`);
        if (bar && y <= bar.bottom) out.push(`hex ${hex} lies under the bar`);
      }
      return out;
    },
    [[...ROW], covered] as const,
  );
}

/** The closing's panel: inside the window, its text inside its box, every button 44 px, and the page does not scroll. */
async function panelProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth || root.scrollHeight > root.clientHeight) out.push('the page scrolls');
    const panel = document.querySelector<HTMLElement>('.aside-complete .aside-panel');
    if (!panel) return ['no panel'];
    const r = panel.getBoundingClientRect();
    if (r.left < -0.5 || r.top < -0.5 || r.right > window.innerWidth + 0.5 || r.bottom > window.innerHeight + 0.5) out.push('the panel is outside the window');
    if (panel.scrollWidth > panel.clientWidth + 1) out.push('the panel is wider than its box');
    for (const node of panel.querySelectorAll<HTMLElement>('button, a')) {
      const b = node.getBoundingClientRect();
      if (b.height < 43.5 || b.width < 43.5) out.push(`${node.className} is ${Math.round(b.width)} x ${Math.round(b.height)}`);
      if (node.scrollWidth > node.clientWidth + 1) out.push(`${node.className} is cut off`);
    }
    return out;
  });
}

for (const lang of LANGS) {
  test(`the closing's panels fit, with the system's font and with a wide one, in ${lang}`, async ({ page }) => {
    await openClosing(page, lang);
    expect(await panelProblems(page)).toEqual([]);
    expect(await withWideFont(page, () => panelProblems(page))).toEqual([]);
    await page.locator('[data-role="next"]').click();
    expect(await panelProblems(page)).toEqual([]);
    expect(await withWideFont(page, () => panelProblems(page))).toEqual([]);
  });

  test(`the closing shows the map with the whole ark behind its first panel, in ${lang}`, async ({ page }) => {
    await openClosing(page, lang);
    await expect(page.locator('#complete-title')).toHaveText(text('event.complete.title', lang));
    await expect(map(page)).toHaveAttribute('data-ark-detail', /^(near|low|far)$/);
    await expect(play(page)).toHaveAttribute('data-closing', 'true');
    // Every hex of the ark is in view and clear of the panel. Measured once, with no time limit of its own: a short poll cannot tell
    // a slow measurement on a loaded machine from a camera that is off the ark.
    expect(await arkProblems(page, '.aside-complete .panel-wrap')).toEqual([]);
    // The panel's own text stays inside its box.
    const box = await page.locator('.aside-complete .aside-panel').evaluate((n) => ({ w: n.scrollWidth - n.clientWidth }));
    expect(box.w).toBeLessThanOrEqual(1);
  });
}

test('under reduced motion the camera is on the ark at once and stays there', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openClosing(page, 'en');
  expect(await arkProblems(page, '.aside-complete .panel-wrap')).toEqual([]);
  const first = await map(page).getAttribute('data-centre-hex');
  await page.waitForTimeout(400);
  expect(await map(page).getAttribute('data-centre-hex')).toBe(first);
  expect(await arkProblems(page, '.aside-complete .panel-wrap')).toEqual([]);
});

test('"Look at the ark": the map moves and zooms, and nothing can be ordered', async ({ page }) => {
  await openClosing(page, 'en');
  await page.locator('[data-role="next"]').click();
  await expect(page.locator('#complete-title')).toHaveText(text('instruction.did_so.title'));
  // Two ways on, "Look at the ark" first.
  const roles = await page.locator('.aside-complete .aside-actions button').evaluateAll((nodes) => nodes.map((n) => (n as HTMLElement).dataset['role']));
  expect(roles).toEqual(['look', 'title']);
  await page.locator('[data-role="look"]').click();
  await expect(page.locator('.aside-complete')).toHaveCount(0);
  await expect(play(page)).toHaveAttribute('data-complete', 'true');
  await expect(play(page)).toHaveAttribute('data-closing', 'false');
  await expect(play(page)).toBeVisible();

  // Nothing about a member or a place is left announced (the fixture carried over says once why it is paused, and keeps that).
  expect(['', text('ui.rt.paused.carried_over')]).toContain(await page.locator('[data-live="rt"]').textContent());

  // (That the ark is then framed in the whole window, below the bar, is the test after this one.)

  // No family, no member's panel, no order, no time; the bar has only the way back, the notes and the menu.
  await expect(page.locator('.rt-timebar')).toBeHidden();
  await expect(page.locator('.rt-roster')).toBeHidden();
  const buttons = await page.locator('.rt-strip .hud-round').evaluateAll((nodes) => nodes.map((n) => (n as HTMLElement).dataset['focus']));
  expect(buttons).toEqual(['closing', 'notes', 'menu']);
  const box = await map(page).boundingBox();
  if (!box) throw new Error('no map');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.7);
  await expect(page.locator('.rt-side')).toBeHidden();
  await expect(page.locator('.rt-side .rt-choice')).toHaveCount(0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Enter');
  await expect(page.locator('.rt-side')).toBeHidden();

  // The map still moves and zooms, by the keyboard too (its keys are the page's while nothing else has the focus); nothing is chosen.
  await expect(map(page)).toHaveAttribute('data-selected', '');
  const zoom = Number(await map(page).getAttribute('data-zoom'));
  await page.keyboard.press('+');
  await expect.poll(async () => Number(await map(page).getAttribute('data-zoom'))).toBeLessThan(zoom);
  const centre = await map(page).getAttribute('data-centre-hex');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(() => map(page).getAttribute('data-centre-hex')).not.toBe(centre);
  const closer = Number(await map(page).getAttribute('data-zoom'));
  await page.keyboard.press('-');
  await expect.poll(async () => Number(await map(page).getAttribute('data-zoom'))).toBeGreaterThan(closer);
  await expect(map(page)).toHaveAttribute('data-selected', '');

  // Back to the closing: the panel on Genesis 6:22, with the same two ways on; then the title.
  await page.locator('.rt-strip [data-focus="closing"]').click();
  await expect(page.locator('#complete-title')).toHaveText(text('instruction.did_so.title'));
  await expect(play(page)).toHaveAttribute('data-closing', 'true');
  await page.locator('[data-role="title"]').click();
  await expect(page.locator('.aside-title')).toBeVisible();
  await expect(page.locator('[data-role="back"]')).toBeVisible();
});

test('"Look at the ark": the whole ark is in the window, below the bar', async ({ page }) => {
  await openClosing(page, 'en');
  await page.locator('[data-role="next"]').click();
  await page.locator('[data-role="look"]').click();
  await expect(play(page)).toHaveAttribute('data-closing', 'false');
  // Leaving the panels takes the mark back and sets it again once the map has drawn a frame with the new framing (as closing.spec.ts).
  await expect(play(page)).toHaveAttribute('data-ark-framed', '1', { timeout: 60_000 });
  expect(await arkProblems(page, null)).toEqual([]);
});

test('the finished ark with panel=none is looked at directly, with no plan', async ({ page }) => {
  await openGame(page, 'rt=1&lang=en&fixture=complete&panel=none&quality=low');
  await expect(play(page)).toHaveAttribute('data-complete', 'true');
  await expect(play(page)).toHaveAttribute('data-closing', 'false');
  await expect(page.locator('.aside-complete')).toHaveCount(0);
  await expect(page.locator('.rt-timebar')).toBeHidden();
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 30_000 });
});

test('with the ark complete, the routes of the address open the screens only to read', async ({ page }) => {
  await openGame(page, 'rt=1&lang=en&fixture=complete&panel=none&quality=low');
  await expect(play(page)).toHaveAttribute('data-complete', 'true');
  await expect(play(page)).toBeVisible();
  const route = (hash: string) => page.evaluate((h) => (window.location.hash = h), hash);

  // The design: the finished design, with nothing to press.
  await route('#design');
  await expect(page.locator('.design-screen')).toBeVisible();
  const options = page.locator('.option');
  expect(await options.count()).toBeGreaterThan(0);
  for (const option of await options.all()) await expect(option).toBeDisabled();

  // The skills: shown as they are, with no way to choose a focus.
  await route('#skills');
  await expect(page.locator('.skill-card')).toHaveCount(10);
  await expect(page.locator('.skill-focus')).toHaveCount(0);

  // The screens that belong to a game being played or failed do not open by name; the play screen is the look state.
  for (const hash of ['#restore', '#failure', '#complete', '#play']) {
    await route('#play');
    await route(hash);
    await expect(play(page)).toBeVisible();
    await expect(play(page)).toHaveAttribute('data-complete', 'true');
    await expect(play(page)).toHaveAttribute('data-closing', 'false');
    await expect(page.locator('.aside-restore, .aside-failure, .aside-complete')).toHaveCount(0);
    await expect(page.locator('.rt-timebar')).toBeHidden();
  }
});
