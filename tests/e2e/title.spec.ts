import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PICTURE_PARTS, PICTURE_SIZE } from '../../src/ui/title/layout.ts';
import { expect, expectFontsFromOwnOrigin, languages, markCount, noticeKey, openGame, test } from './fixtures.ts';
import { expectLayout } from './hud-helpers.ts';
import { LEAVING_TITLE, leftTitle, text } from './rt-helpers.ts';
import { layoutProblems } from './screens-harness.ts';

// These tests open the play screen, which paints the 3D map behind the interface: on a slow runner that takes twice what it takes here.
// A time limit is not a check (playwright.config.ts: specs that open the map set a longer limit of their own).
test.describe.configure({ timeout: 120_000 });

/**
 * The title of a fresh visit (step 32c): since the game in real time is the page every visitor gets, every address but a fixture's
 * opens on the title, `nosave=1` too. These are the rows of the inventory of step 32b that needed it (`title.spec.ts`, the title from
 * the fixtures of `screens.spec.ts`, and the new game of `play.spec.ts`), asked of the page as it now is. The title over a stored game
 * of each fixture is opened as a player gets it: the fixture's recorded campaign (src/sim/fixture-records/, a game of format 5) stands
 * in the save slot's IndexedDB, and the page carries it over. Runs where `title.spec.ts` ran (playwright.config.ts).
 */

/** The title's picture: its address, its parts and its size, as `src/ui/title/layout.ts` has them. */
const PICTURE = '/textures/title/title_backdrop.webp';
const title = (page: Page) => page.locator('.aside-screen[data-screen="title"]');

/** A fixture's recorded campaign, the text of a game of the turn-based version (format 5). */
const fixtureRecord = (name: string): string => readFileSync(resolve('src', 'sim', 'fixture-records', `${name}.json`), 'utf8');

/** Puts a game into the save slot's IndexedDB (`src/app/controller/idb.ts`) and opens the page on its title, with Continue. */
async function storedTitle(page: Page, campaign: string): Promise<void> {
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
  await page.goto('/?lang=en&quality=low&still=1');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(title(page).locator('[data-role="continue"]')).toBeVisible();
}

test('a new game: the title of a fresh visit, then the commission over the map, paused at tick 0', async ({ page }) => {
  test.setTimeout(120_000);
  // A fresh visit on the real save slot: nothing is stored, so the title offers a new game and nothing to continue.
  await page.goto('/?lang=en&quality=low');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('en', 'ui.game_title'));
  await expect(title(page).locator('[data-role="continue"]')).toHaveCount(0);
  await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-status', 'no_campaign');
  // The title is a picture: no map and no compass (the clause of map-turn.spec.ts that its twin left to this step).
  await expect(page.locator('.map-view')).toHaveCount(0);
  await expect(page.locator('.hud-compass')).toHaveCount(0);
  await page.getByRole('button', { name: text('en', 'ui.title.new_game') }).click();
  await leftTitle(page);
  const commission = page.locator('.rt-overlay .dialog[data-kind="commission"]');
  await expect(commission).toBeVisible();
  await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-tick', '0');
  await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-running', '0');
  await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-paused-by', 'start');
  await expect(page.locator('.rt-play')).toHaveAttribute('data-ready', '1');
  // The play screen's bars come in with a short movement after the title (this visit is not still): measured once they stand.
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running' || animation.effect?.getTiming().iterations === Infinity));
  // The commission as play.spec.ts read it: its first text, its mark as the content status asks, and its link to the passage.
  await expect(commission).toContainText(text('en', 'event.commission.intro'));
  await expect(commission.locator('.check-mark')).toHaveCount(markCount(['event.commission']));
  await expect(commission.locator('.text-link')).toHaveAttribute('href', /^https:\/\/wol\.jw\.org\/en\/wol\/b\/r1\/lp-e\/nwtsty\/1\/6$/);
  await expectLayout(page, 'commission');
  // The map stands under it, and has drawn.
  await expect(page.locator('.rt-play .map-view')).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
  for (let i = 0; i < 12 && (await commission.count()) > 0; i++) await commission.locator('[data-focus="commission-next"]').click();
  await expect(commission).toHaveCount(0);
  await expect(page).toHaveURL(/#play$/);
  await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-running', '0');
});

/** Counts every WebGL context the page asks for (`window.__webgl`), from before its first script on. */
async function countWebgl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const counted = window as unknown as { __webgl: number };
    counted.__webgl = 0;
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      if (kind.startsWith('webgl')) counted.__webgl += 1;
      return (get as (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) => RenderingContext | null).call(this, kind, ...rest);
    } as typeof get;
  });
}
const webgl = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __webgl: number }).__webgl);

/** Nothing of the map exists: no WebGL context was asked for, no canvas stands, no map has drawn (step 32c). */
async function expectNoMap(page: Page): Promise<void> {
  expect(await webgl(page)).toBe(0);
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(page.locator('[data-map-ready]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __tevahMap?: unknown }).__tevahMap === undefined)).toBe(true);
}

/** The boxes of every control on the play screen that can be clicked, as they stand now. */
const controlBoxes = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.rt-play button, .rt-play a[href], .rt-play [tabindex="0"]:not(.map-view)')]
      .filter((node) => node.getClientRects().length > 0)
      .map((node) => {
        const r = node.getBoundingClientRect();
        return `${node.dataset['focus'] ?? node.dataset['role'] ?? node.className} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
      }),
  );

test('the title of a fresh visit makes nothing of the map, nor do the notes, the credits, "How to play" or the options opened from it; "New game" makes it, and nothing that can be clicked moves when it has drawn', async ({ page }) => {
  test.setTimeout(120_000);
  await countWebgl(page);
  await page.goto('/?lang=en&quality=low');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(title(page)).toBeVisible();
  await expectNoMap(page);
  // The notes, the credits and the options from the title, and back to it.
  await title(page).locator('[data-role="notes"]').click();
  await expect(page.locator('.aside-screen[data-screen="notes"]')).toBeVisible();
  await expectNoMap(page);
  await page.keyboard.press('Escape');
  await expect(title(page)).toBeVisible();
  await title(page).locator('[data-role="credits"]').click();
  await expect(page.locator('.aside-title[data-credits]')).toBeVisible();
  await expectNoMap(page);
  await page.locator('[data-role="credits_back"]').click();
  await title(page).locator('[data-role="how_to_play"]').click();
  await expect(page.locator('.aside-title[data-howto]')).toBeVisible();
  await expectNoMap(page);
  await page.locator('[data-role="howto_back"]').click();
  await title(page).locator('[data-role="options"]').click();
  await expect(page.locator('.aside-screen[data-screen="options"]')).toBeVisible();
  await expectNoMap(page);
  await page.keyboard.press('Escape');
  await expect(title(page)).toBeVisible();
  await expectNoMap(page);
  // "New game": the play screen and its map, which is made now and draws under the commission.
  await title(page).locator('[data-role="new_game"]').click();
  // The play screen is laid out under the title while it waits (step 33): its boxes are taken there, before the map has drawn, and again once the
  // map has drawn and the title has gone.
  await expect(page.locator('.rt-overlay .dialog[data-kind="commission"]')).toBeVisible({ timeout: LEAVING_TITLE });
  await expect(page.locator('.rt-play')).toHaveAttribute('data-ready', '1');
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running' || animation.effect?.getTiming().iterations === Infinity));
  const before = await controlBoxes(page);
  await expect(page.locator('.rt-play .map-view')).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(await webgl(page)).toBeGreaterThan(0);
  await expect(page.locator('.rt-play .map-view canvas')).toHaveCount(1);
  await leftTitle(page);
  expect(await controlBoxes(page)).toEqual(before);
  expect(before.length).toBeGreaterThan(3);
});

/**
 * Step 33: after "New game" the title stays in front, with its button saying that the map is being prepared, until the map shows whole
 * (the three marks of the map's container) or the shell's limit has passed; then it is gone and the commission has the focus as ever. How long
 * that lasts is not assumed: the page root carries `data-rt-wait` for as long as it does.
 */
const MAP_WAIT_LIMIT = 20_000;
for (const lang of languages) {
  test(`the title waits for the map and says so on the pressed button, then goes (${lang})`, async ({ page }) => {
    test.setTimeout(120_000);
    await openGame(page, `lang=${lang}&quality=low&still=1`);
    const start = title(page);
    const button = start.locator('[data-role="new_game"]');
    // What the title is at the press: read in the page in the step after the click's own handlers, since the page is busy for seconds once the
    // map is made and a test's own reads would come late.
    const snapshot = () =>
      page.evaluate(() => {
        const take = () => {
          const root = document.querySelector<HTMLElement>('.aside-screen[data-screen="title"]');
          const plaque = root?.querySelector<HTMLElement>('.title-plaque');
          const pressed = root?.querySelector<HTMLElement>('[data-role="new_game"]');
          const box = (node: HTMLElement | null | undefined) => (node ? JSON.stringify(node.getBoundingClientRect().toJSON()) : null);
          return {
            label: pressed?.textContent ?? null,
            others: [...(root?.querySelectorAll<HTMLElement>('.title-plaque button:not([data-role="new_game"])') ?? [])].map((node) => node.textContent),
            plaque: box(plaque),
            button: box(pressed),
            wait: document.querySelector('.rt-screen')?.getAttribute('data-rt-wait') ?? null,
            regionInert: root?.querySelector('.visually-hidden[role="status"]')?.closest('[inert]') ? true : false,
            stageInert: root?.querySelector<HTMLElement>('.title-stage')?.inert ?? null,
            switchesInert: root?.querySelector<HTMLElement>('.title-switches')?.inert ?? null,
            said: root?.querySelector('.visually-hidden[role="status"]')?.textContent ?? null,
            buttonRole: pressed?.getAttribute('role') ?? null,
          };
        };
        const w = window as unknown as { __before: ReturnType<typeof take>; __at: ReturnType<typeof take> | null };
        w.__before = take();
        w.__at = null;
        document.addEventListener('click', () => queueMicrotask(() => (w.__at = take())), { once: true });
      });
    await snapshot();
    const pressed = Date.now();
    await button.click();
    const { before, at } = await page.evaluate(() => {
      const w = window as unknown as { __before: unknown; __at: unknown };
      return { before: w.__before as Record<string, unknown>, at: w.__at as Record<string, unknown> };
    });
    // The line, in the button that was pressed, with the host saying that it waits; nothing else on the plaque has changed or moved.
    expect(at['label']).toBe(text(lang, 'ui.title.preparing_map'));
    expect(at['wait']).toBe('1');
    expect(before['wait']).toBeNull();
    expect(at['plaque']).toBe(before['plaque']);
    expect(at['button']).toBe(before['button']);
    expect(at['others']).toEqual(before['others']);
    // The line is said once, politely, in a region of its own (not on the button); nothing on the title can be pressed or focused again.
    expect(at['said']).toBe(text(lang, 'ui.title.preparing_map'));
    expect(at['buttonRole']).toBeNull();
    // (An inert subtree is out of the accessibility tree: the region stands outside the inert parts, or it would say nothing.)
    expect(at['regionInert']).toBe(false);
    expect(at['stageInert']).toBe(true);
    expect(at['switchesInert']).toBe(true);
    await leftTitle(page);
    const elapsed = Date.now() - pressed;
    await expect(start).toHaveCount(0);
    // Whole: the models are in, the ground's last paint is done and the one draw of everything has run; unless the limit has passed.
    const marks = await page.locator('.rt-map').evaluate((node: HTMLElement) => [node.dataset['assets'], node.dataset['painted'], node.dataset['drawnAll']]);
    if (elapsed < MAP_WAIT_LIMIT) expect(marks).toEqual(['1', '1', '1']);
    // As leaving the title has always left it: the commission over the play screen, the focus on its button, paused at tick 0.
    await expect(page.locator('.rt-overlay .dialog[data-kind="commission"]')).toBeVisible();
    await expect(page.locator('.rt-overlay [data-focus="commission-next"]')).toBeFocused();
    await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-paused-by', 'start');
    await expect(page.locator('.rt-screen')).not.toHaveAttribute('data-rt-wait', /./);
    await expect(page.locator('.rt-play')).not.toHaveJSProperty('inert', true);
  });
}

test('over a stored game the title stands without the map, on the hidden play screen; "Continue" makes it, and it draws', async ({ page }) => {
  test.setTimeout(120_000);
  await countWebgl(page);
  await storedTitle(page, fixtureRecord('midgame'));
  // The play screen of the carried-over game stands hidden under the title, its map's place empty.
  await expect(page.locator('.rt-play .map-view')).toHaveCount(1);
  await expectNoMap(page);
  await title(page).locator('[data-role="continue"]').click();
  await leftTitle(page);
  await expect(page.locator('.rt-play')).toBeVisible({ timeout: LEAVING_TITLE });
  await expect(page.locator('.rt-play .map-view')).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
  await expect(page.locator('.rt-play .map-view canvas')).toHaveCount(1);
  expect(await webgl(page)).toBeGreaterThan(0);
});

test('"Continue" over a stored complete game opens the closing, and its framing of the ark waits for the map made then', async ({ page }) => {
  test.setTimeout(120_000);
  await countWebgl(page);
  await storedTitle(page, fixtureRecord('complete'));
  await expectNoMap(page);
  await title(page).locator('[data-role="continue"]').click();
  await leftTitle(page);
  await expect(page.locator('.aside-complete')).toBeVisible({ timeout: LEAVING_TITLE });
  // The ark is framed only on a map that exists and has drawn with the closing over it.
  await expect(page.locator('.rt-play')).toHaveAttribute('data-ark-framed', '1', { timeout: 60_000 });
  await expect(page.locator('.rt-play .map-view')).toHaveAttribute('data-map-ready', '1');
  expect(await webgl(page)).toBeGreaterThan(0);
});

// The test the turn page's title.spec.ts had, which ran in every project of this spec (the slow phone too, where fonts.spec.ts does not run).
test("the title loads its two typefaces from the game's own address and no request leaves it", async ({ page }) => {
  await expectFontsFromOwnOrigin(page, 'lang=en', ['Literata', 'Source Sans 3'], async () => {
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
});

for (const fixture of ['start', 'midgame', 'late', 'complete'] as const) {
  test(`title opens over a stored game of the ${fixture} fixture, fits, and has big enough targets`, async ({ page }) => {
    await storedTitle(page, fixtureRecord(fixture));
    await expect(title(page).locator('.title-stored')).toBeVisible();
    expect(await layoutProblems(page)).toEqual([]);
  });
}

for (const lang of languages) {
  test(`title and prototype notice are shown in ${lang}`, async ({ page }) => {
    await openGame(page, `lang=${lang}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text(lang, 'ui.game_title'));
    await expect(page.getByText(text(lang, noticeKey()), { exact: true })).toBeVisible();
    await expect(page).toHaveTitle(text(lang, 'ui.game_title'));
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
  });
}

for (const lang of languages) {
  test(`with the content unchecked the title shows the long notice in ${lang}, and with the status as recorded the one it asks for`, async ({ page }) => {
    await openGame(page, `lang=${lang}&content=unchecked`);
    await expect(page.locator('.prototype-notice')).toHaveText(text(lang, 'ui.prototype_notice'));
    await openGame(page, `lang=${lang}`);
    await expect(page.locator('.prototype-notice')).toHaveText(text(lang, noticeKey()));
    expect(markCount()).toBe(noticeKey() === 'ui.prototype_notice' ? 1 : 0);
  });
}

test("the title stands on its picture from the game's own address, which is only a picture, and has the sound switch", async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  await openGame(page, 'lang=en');
  const picture = page.locator('.title-backdrop');
  await expect(picture).toHaveAttribute('aria-hidden', 'true');
  const image = picture.locator('img.title-backdrop-image');
  await expect(image).toHaveAttribute('alt', '');
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth)).toBe(PICTURE_SIZE.width);
  expect(await image.evaluate((node: HTMLImageElement) => node.naturalHeight)).toBe(PICTURE_SIZE.height);
  await expect(picture).toHaveAttribute('data-picture', /^(ready|shown)$/);
  await expect.poll(() => image.evaluate((node) => getComputedStyle(node).opacity)).toBe('1');
  // From the game's own address, asked for once; no request leaves the game's address.
  const origin = new URL(page.url()).origin;
  expect(asked.filter((url) => url.endsWith(PICTURE))).toEqual([`${origin}${PICTURE}`]);
  expect(asked.filter((url) => !url.startsWith(origin) && !url.startsWith('data:'))).toEqual([]);
  // Only a picture: no text, caption or figure of the interface's own in it.
  await expect(picture.locator('p, span, h1, h2, figcaption, text')).toHaveCount(0);
  expect((await picture.textContent())?.trim()).toBe('');
  await expect(page.locator('[data-role="sound"]')).toBeVisible();
});

test('the plaque and the switches cover nothing of the ark, its entrance, the family, the home or the sheep, and the near end stays in view', async ({ page }) => {
  for (const lang of languages) {
    for (const query of [`lang=${lang}`, `lang=${lang}&content=unchecked`]) {
      await openGame(page, query);
      const found = await page.evaluate(
        ({ parts, size }) => {
          const out: string[] = [];
          const image = document.querySelector<HTMLImageElement>('.title-backdrop-image');
          if (!image) return ['no picture'];
          const box = image.getBoundingClientRect();
          const scale = Math.max(box.width / size.width, box.height / size.height);
          const [x, y] = getComputedStyle(image).objectPosition.split(' ').map((v) => parseFloat(v));
          const at = (fx: number, fy: number): [number, number] => [box.left + (x ?? 0) + fx * size.width * scale, box.top + (y ?? 0) + fy * size.height * scale];
          const covers: DOMRect[] = [...document.querySelectorAll<HTMLElement>('.title-plaque, .title-switches > *')].map((n) => n.getBoundingClientRect());
          for (const [name, part] of Object.entries(parts)) {
            const [left, top] = at(part.left, part.top);
            const [right, bottom] = at(part.right, part.bottom);
            // Only the part of it that is in view can be covered.
            const seen = { left: Math.max(left, box.left), top: Math.max(top, box.top), right: Math.min(right, box.right), bottom: Math.min(bottom, box.bottom) };
            if (seen.right <= seen.left || seen.bottom <= seen.top) continue;
            for (const c of covers) {
              if (c.left < seen.right - 0.5 && seen.left < c.right - 0.5 && c.top < seen.bottom - 0.5 && seen.top < c.bottom - 0.5) out.push(`${name} lies under a box at ${Math.round(c.left)},${Math.round(c.top)}`);
            }
          }
          // The entrance whole, and the ark's near end (its corner at 0.72), are in view.
          const [el, et] = at(parts.entrance.left, parts.entrance.top);
          const [er, eb] = at(parts.entrance.right, parts.entrance.bottom);
          if (el < box.left || er > box.right || et < box.top || eb > box.bottom) out.push('the entrance is cut');
          if (at(0.73, 0)[0] > box.right + 0.5) out.push('the near end is cut');
          return out;
        },
        { parts: PICTURE_PARTS, size: PICTURE_SIZE },
      );
      expect(found, query).toEqual([]);
    }
  }
});

test('the title shows the picture drawn in code when the picture cannot be loaded', async ({ page }) => {
  await page.route(`**${PICTURE}`, (route) => route.abort());
  await openGame(page, 'lang=en');
  const picture = page.locator('.title-backdrop');
  await expect(picture).toHaveAttribute('data-picture', 'drawn');
  await expect(picture.locator('img')).toHaveCount(0);
  const art = picture.locator('svg.title-picture-art');
  await expect(art).toBeVisible();
  await expect(art).toHaveAttribute('aria-hidden', 'true');
  // It fills the picture's box as the picture would, and holds no text and no image.
  const [frame, drawn] = [await picture.boundingBox(), await art.boundingBox()];
  expect(Math.abs((drawn?.width ?? 0) - (frame?.width ?? 1))).toBeLessThan(1);
  expect(Math.abs((drawn?.height ?? 0) - (frame?.height ?? 1))).toBeLessThan(1);
  await expect(art.locator('text, image')).toHaveCount(0);
  // The title is whole without it.
  await expect(page.locator('[data-role="new_game"]')).toBeVisible();
  await expect(page.locator('[data-role="credits"]')).toBeVisible();
});

for (const lang of languages) {
  test(`the title's plaque ends inside the window, once scrolled to its end, with its lower edge in view, in ${lang}`, async ({ page }) => {
    await openGame(page, `lang=${lang}`);
    await page.locator('.title-plaque .aside-body').evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
    const found = await page.evaluate(() => {
      const out: string[] = [];
      const root = document.documentElement;
      if (root.scrollHeight > root.clientHeight) out.push('the page scrolls');
      for (const card of document.querySelectorAll<HTMLElement>('.title-plaque, .title-switches')) {
        const r = card.getBoundingClientRect();
        if (r.bottom > window.innerHeight + 0.5) out.push(`${card.className} ends at ${Math.round(r.bottom)}, below the window (${window.innerHeight})`);
        if (r.right > window.innerWidth + 0.5 || r.left < -0.5) out.push(`${card.className} is outside the window sideways`);
      }
      // Each line of text on the plaque is wholly inside its scrolling body, sideways too; the switches' labels inside their pills.
      const body = document.querySelector<HTMLElement>('.title-plaque .aside-body')?.getBoundingClientRect();
      for (const node of document.querySelectorAll<HTMLElement>('.title-plaque p, .title-plaque h1, .title-plaque h2, .title-plaque button, .title-plaque a')) {
        const n = node.getBoundingClientRect();
        if (body && n.width > 0 && (n.right > body.right + 0.5 || n.left < body.left - 0.5)) out.push(`${node.tagName} "${(node.textContent ?? '').slice(0, 20)}" sticks out of the plaque sideways`);
        if (node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible') out.push(`${node.tagName} "${(node.textContent ?? '').slice(0, 20)}" is cut`);
      }
      const last = [...document.querySelectorAll<HTMLElement>('.title-plaque .aside-body > *')].pop()?.getBoundingClientRect();
      if (body && last && last.bottom > body.bottom + 0.5) out.push('the plaque\'s last line is not in view once scrolled');
      return out;
    });
    expect(found).toEqual([]);
  });
}

test('the title\'s picture drawn in code: the tree and the logs stand on the bank, clear of the river, and the ark has its light gap under the roof', async ({ page }) => {
  // It stands in for the rendered picture when that cannot be loaded (backdrop.ts), at every size.
  await page.route(`**${PICTURE}`, (route) => route.abort());
  await openGame(page, 'lang=en');
  const art = page.locator('.title-picture-art');
  await expect(art).toBeVisible();
  const boxes = await art.evaluate((node) => {
    const box = (selector: string): { top: number; bottom: number; left: number; right: number }[] =>
      [...node.querySelectorAll<SVGGraphicsElement>(selector)].map((n) => {
        const b = n.getBBox();
        return { top: b.y, bottom: b.y + b.height, left: b.x, right: b.x + b.width };
      });
    return { river: box('[data-part="river"]'), trunk: box('[data-part="trunk"]'), log: box('[data-part="log"]'), gap: box('[data-part="window-gap"]'), roof: box('[data-part="roof"]') };
  });
  expect(boxes.river.length).toBe(1);
  expect(boxes.trunk.length, 'a tree stands in the picture').toBeGreaterThan(0);
  expect(boxes.log.length, 'logs lie in the picture').toBeGreaterThan(0);
  // The river's top edge at its highest point; nothing that stands or lies on the bank reaches down into the river's band.
  const river = boxes.river[0]!;
  for (const trunk of boxes.trunk) expect(trunk.bottom, 'a trunk does not run down across the river').toBeLessThan(river.top);
  for (const log of boxes.log) expect(log.bottom, 'a log does not lie in the water').toBeLessThanOrEqual(river.top);
  // The light gap: one band along the whole top of the walls, directly under the roof's edge.
  expect(boxes.gap.length).toBe(1);
  expect(boxes.roof.length).toBe(1);
  expect(boxes.gap[0]!.top).toBeCloseTo(boxes.roof[0]!.bottom, 0);
  expect(boxes.gap[0]!.right - boxes.gap[0]!.left).toBeGreaterThan((boxes.roof[0]!.right - boxes.roof[0]!.left) * 0.95);
});

test.describe('under reduced motion nothing brightens at once (CONTRIBUTING section 4)', () => {
  test.use({ reducedMotion: 'reduce' });

  /** Samples an opacity on every frame for `ms` after `start` holds, as [milliseconds since it held, opacity]. */
  const SAMPLE = `(async ({ start, read, ms }) => {
    const startFn = new Function('return ' + start);
    const readFn = new Function('return ' + read);
    while (!startFn()) await new Promise((r) => requestAnimationFrame(r));
    const t0 = performance.now();
    const out = [];
    while (performance.now() - t0 < ms) {
      out.push([performance.now() - t0, Number(readFn())]);
      await new Promise((r) => requestAnimationFrame(r));
    }
    return out;
  })`;

  test('the picture comes up over at least 0.4 s when it arrives after the title is drawn', async ({ page }) => {
    // The picture arrives a second after the page, so that the title stands on its plain ground first, as on a slow first visit.
    await page.route(`**${PICTURE}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.continue();
    });
    await openGame(page, 'lang=en');
    const image = page.locator('.title-backdrop-image');
    await expect(page.locator('.title-backdrop')).toHaveAttribute('data-picture', 'loading');
    expect(await image.evaluate((node) => parseFloat(getComputedStyle(node).opacity))).toBe(0);
    const samples = (await page.evaluate(`${SAMPLE}({ start: "document.querySelector('.title-backdrop')?.dataset.picture === 'shown'", read: "getComputedStyle(document.querySelector('.title-backdrop-image')).opacity", ms: 900 })`)) as [number, number][];
    const duration = await image.evaluate((node) => parseFloat(getComputedStyle(node).transitionDuration));
    expect(duration).toBeGreaterThanOrEqual(0.4);
    expect(samples.length).toBeGreaterThan(5);
    for (const [at, opacity] of samples) if (at < 400) expect(opacity, `full brightness at ${Math.round(at)} ms`).toBeLessThan(0.98);
    expect(samples.at(-1)?.[1]).toBe(1);
  });

  test('closing the credits lifts the veil over at least 0.4 s', async ({ page }) => {
    await openGame(page, 'lang=en');
    const picture = page.locator('.title-backdrop');
    await expect(picture).toHaveAttribute('data-picture', /^(ready|shown)$/);
    await page.locator('[data-role="credits"]').click();
    const veil = () => picture.evaluate((node) => parseFloat(getComputedStyle(node, '::after').opacity));
    await expect.poll(veil).toBe(1);
    expect(await picture.evaluate((node) => parseFloat(getComputedStyle(node, '::after').transitionDuration))).toBeGreaterThanOrEqual(0.4);
    const sampling = page.evaluate(`${SAMPLE}({ start: "!document.querySelector('.aside-title').hasAttribute('data-credits')", read: "getComputedStyle(document.querySelector('.title-backdrop'), '::after').opacity", ms: 800 })`) as Promise<[number, number][]>;
    await page.locator('[data-role="credits_back"]').click();
    const samples = await sampling;
    expect(samples.length).toBeGreaterThan(5);
    // The veil darkens the picture: while it is still there, the picture has not come back to its full brightness.
    for (const [at, opacity] of samples) if (at < 400) expect(opacity, `veil gone at ${Math.round(at)} ms`).toBeGreaterThan(0.02);
    expect(samples.at(-1)?.[1]).toBe(0);
  });
});
