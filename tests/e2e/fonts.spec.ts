import type { Page } from '@playwright/test';
import { expect, openGame, test } from './fixtures.ts';
import { openFixture, selection, tile } from './hud-helpers.ts';

/**
 * The two typefaces (decision 88). Text never changes face in view: before the first screen is drawn the game waits a
 * short while for the two files; if they came in time the whole visit is in them, if not the whole visit stays in the
 * system fonts, whenever the files arrive (src/app/fonts.ts). And each kind of text takes the face the style sheet gives it.
 */
// Most of these tests open the play screen, which paints the 3D map behind the interface: a software renderer, on CI or on a loaded machine, is slow.
// A time limit is not a check.
test.describe.configure({ timeout: 120_000 });

const TEXT_FACE = 'Literata';
const CONTROL_FACE = 'Source Sans 3';

/** The first family named in the computed font of the first element that matches. */
async function face(page: Page, selector: string): Promise<string> {
  return page.locator(selector).first().evaluate((node) => getComputedStyle(node).fontFamily.split(',')[0]?.trim().replace(/^["']|["']$/g, '') ?? '');
}

test('with the files served at once, the title is in the text face from the first picture', async ({ page }) => {
  await openGame(page, 'lang=en');
  await expect(page.locator('html')).toHaveClass(/fonts-loaded/);
  expect(await face(page, 'h1')).toBe(TEXT_FACE);
  expect(await face(page, '.aside-title button')).toBe(CONTROL_FACE);
});

test('with the files held back, the title is in the fallback and does not change when they arrive', async ({ page }) => {
  let arrived = false;
  await page.route('**/fonts/**', async (route) => {
    // Longer than the limit that the game waits for them.
    await new Promise((resolve) => setTimeout(resolve, 7000));
    arrived = true;
    await route.continue();
  });
  // The browser's load event waits for files that are being fetched; the game does not, so the test does not either.
  await page.goto('/?nosave=1&lang=en', { waitUntil: 'commit' });
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const before = await face(page, 'h1');
  expect(before).not.toBe(TEXT_FACE);
  expect(arrived).toBe(false);
  await expect(page.locator('html')).not.toHaveClass(/fonts-loaded/);
  // The files arrive, and still nothing changes in this visit.
  await page.waitForFunction(() => document.fonts.check('400 1em "Literata"'), undefined, { timeout: 30_000 });
  expect(arrived).toBe(true);
  expect(await face(page, 'h1')).toBe(before);
  expect(await face(page, '.aside-title button')).not.toBe(CONTROL_FACE);
  await expect(page.locator('html')).not.toHaveClass(/fonts-loaded/);
});

const KINDS: readonly { readonly name: string; readonly query: string; readonly selector: string; readonly face: string }[] = [
  { name: 'a heading', query: 'lang=en', selector: 'h1', face: TEXT_FACE },
  { name: 'a control', query: 'lang=en', selector: '.aside-title button', face: CONTROL_FACE },
  { name: 'the commission and the instruction panels (a text panel)', query: 'lang=en&fixture=start&quality=low', selector: '.dialog .text-panel p', face: TEXT_FACE },
  { name: 'the commission beside a part of the design', query: 'lang=en&fixture=start&screen=design', selector: '.commission-body', face: TEXT_FACE },
  { name: 'the failure\'s text', query: 'lang=en&fixture=design&failure=design_mismatch&quality=low', selector: '.aside-failure .aside-panel p', face: TEXT_FACE },
  { name: 'a notes entry', query: 'lang=en&fixture=start&screen=notes', selector: '.notes-entry p', face: TEXT_FACE },
  { name: 'the closing\'s panel', query: 'lang=en&fixture=complete&quality=low', selector: '.aside-complete p', face: TEXT_FACE },
  { name: 'the strip (amounts)', query: 'lang=en&fixture=midgame&quality=low', selector: '.hud-top .hud-stock .hud-num', face: CONTROL_FACE },
  { name: 'the strip\'s unity word', query: 'lang=en&fixture=midgame&quality=low', selector: '.hud-unity b', face: TEXT_FACE },
  { name: 'the round buttons of the strip', query: 'lang=en&fixture=midgame&quality=low', selector: '.hud-round', face: CONTROL_FACE },
  { name: 'the end button', query: 'lang=en&fixture=midgame&quality=low', selector: '.hud-end .label', face: CONTROL_FACE },
  { name: 'the heading of a card over the map', query: 'lang=en&fixture=midgame&quality=low', selector: '.hud-building .hud-h', face: TEXT_FACE },
];

for (const kind of KINDS) {
  test(`${kind.name} is set in ${kind.face}`, async ({ page }) => {
    await openGame(page, kind.query);
    await expect(page.locator(kind.selector).first()).toBeVisible();
    expect(await face(page, kind.selector)).toBe(kind.face);
  });
}

test('the lines of a season\'s report are set in the text face', async ({ page }) => {
  await openGame(page, 'lang=en&fixture=early&quality=low');
  await expect(page.locator('.play-screen')).toBeVisible();
  await page.locator('.hud-end').click();
  await page.locator('.hud-confirm .btn-primary').click();
  await expect(page.locator('.report-lines li').first()).toBeVisible();
  expect(await face(page, '.report-lines li')).toBe(TEXT_FACE);
});

test('the buttons of an order row are set in the control face', async ({ page }) => {
  await openFixture(page, 'midgame');
  await tile(page, 'noah').click();
  await expect(selection(page)).toBeVisible();
  await selection(page).locator('.place-row').first().click();
  await expect(page.locator('.order-row').first()).toBeVisible();
  expect(await face(page, '.order-row')).toBe(CONTROL_FACE);
});
