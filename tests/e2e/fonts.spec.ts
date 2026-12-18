import type { Page } from '@playwright/test';
import { expect, expectFontsFromOwnOrigin, openGame, test } from './fixtures.ts';
import { SEASON, closeEvents, dispatch, newGameFromTitle, openRt, panel, readCommission, stepUntil, tile } from './rt-helpers.ts';

/**
 * The two typefaces (decision 88) on the page of the game in real time: the twin of `fonts.spec.ts` (step 32b), where its twin
 * runs. Text never changes face in view: if the two files came in time the whole visit is in them, if not the whole visit stays in the
 * system fonts (src/app/fonts.ts). And each kind of text takes the face the style sheet gives it.
 */
// The play screen paints the 3D map behind the interface: a software renderer, on CI or on a loaded machine, is slow. A time limit is not a check.
test.describe.configure({ timeout: 120_000 });

const TEXT_FACE = 'Literata';
const CONTROL_FACE = 'Source Sans 3';

/** The first family named in the computed font of the first element that matches. */
async function face(page: Page, selector: string): Promise<string> {
  return page.locator(selector).first().evaluate((node) => getComputedStyle(node).fontFamily.split(',')[0]?.trim().replace(/^["']|["']$/g, '') ?? '');
}

/**
 * A new game, started from the title (step 32c: every address but a fixture's opens there), opens on the play screen with the
 * commission over it: a heading in the text face, the time bar's controls in the other.
 */
const HEADING = '.rt-overlay .sheet-title';
const CONTROL = '.rt-timebar .rt-pause';

test('with the files served at once, the play screen is in its two faces from the first picture', async ({ page }) => {
  await openGame(page, 'lang=en&quality=low');
  await newGameFromTitle(page);
  await expect(page.locator('html')).toHaveClass(/fonts-loaded/);
  await expect(page.locator(HEADING)).toBeVisible();
  expect(await face(page, HEADING)).toBe(TEXT_FACE);
  expect(await face(page, CONTROL)).toBe(CONTROL_FACE);
});

test('with the files held back, the play screen is in the fallback and does not change when they arrive', async ({ page }) => {
  let arrived = false;
  await page.route('**/fonts/**', async (route) => {
    // Longer than the limit that the game waits for them, and than the page in real time takes to draw its first screen (about four
    // seconds on a desktop, and more in a loaded run: with seven, as the turn page's twin waits, the files came first in the narrow windows).
    await new Promise((resolve) => setTimeout(resolve, 20_000));
    arrived = true;
    await route.continue();
  });
  // The browser's load event waits for files that are being fetched; the game does not, so the test does not either.
  await page.goto('/?nosave=1&lang=en&quality=low', { waitUntil: 'commit' });
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  // The first picture is the title (step 32c): in the fallback, before the files have come.
  const title = '.aside-screen[data-screen="title"] h1';
  await expect(page.locator(title)).toBeVisible();
  expect(await face(page, title)).not.toBe(TEXT_FACE);
  expect(arrived).toBe(false);
  await expect(page.locator('html')).not.toHaveClass(/fonts-loaded/);
  await newGameFromTitle(page);
  await expect(page.locator(HEADING)).toBeVisible();
  const before = await face(page, HEADING);
  expect(before).not.toBe(TEXT_FACE);
  // The files arrive, and still nothing changes in this visit.
  await page.waitForFunction(() => document.fonts.check('400 1em "Literata"'), undefined, { timeout: 45_000 });
  expect(arrived).toBe(true);
  expect(await face(page, HEADING)).toBe(before);
  expect(await face(page, CONTROL)).not.toBe(CONTROL_FACE);
  await expect(page.locator('html')).not.toHaveClass(/fonts-loaded/);
});

const KINDS: readonly { readonly name: string; readonly query: string; readonly selector: string; readonly face: string; readonly newGame?: true }[] = [
  // The menu over a game is the title's screen in its menu form (src/ui/rt/shell.ts).
  { name: 'a heading', query: 'lang=en&fixture=start&quality=low#menu', selector: '.aside-title h1', face: TEXT_FACE },
  { name: 'a control', query: 'lang=en&fixture=start&quality=low#menu', selector: '.aside-title button', face: CONTROL_FACE },
  { name: 'the commission and the instruction panels (a text panel)', query: 'lang=en&quality=low', selector: '.dialog .text-panel p', face: TEXT_FACE, newGame: true },
  { name: 'the commission beside a part of the design', query: 'lang=en&fixture=start#design', selector: '.commission-body', face: TEXT_FACE },
  { name: 'a notes entry', query: 'lang=en&fixture=start#notes', selector: '.notes-entry p', face: TEXT_FACE },
  { name: 'the closing\'s panel', query: 'lang=en&fixture=complete&quality=low', selector: '.aside-complete p', face: TEXT_FACE },
  { name: 'the strip (amounts)', query: 'lang=en&fixture=midgame&quality=low', selector: '.rt-strip .hud-stock .hud-num', face: CONTROL_FACE },
  { name: 'the strip\'s unity word', query: 'lang=en&fixture=midgame&quality=low', selector: '.rt-strip .hud-unity b', face: TEXT_FACE },
  { name: 'the round buttons of the strip', query: 'lang=en&fixture=midgame&quality=low', selector: '.rt-strip .hud-round', face: CONTROL_FACE },
  // In place of the end button, which real time does not have: the time bar's controls.
  { name: 'the time bar\'s controls', query: 'lang=en&fixture=midgame&quality=low', selector: '.rt-timebar .rt-speed', face: CONTROL_FACE },
  { name: 'the heading of a card over the map', query: 'lang=en&fixture=midgame&quality=low', selector: '.rt-roster .hud-h', face: TEXT_FACE },
];

for (const kind of KINDS) {
  test(`${kind.name} is set in ${kind.face}`, async ({ page }) => {
    await openGame(page, kind.query);
    if (kind.newGame) await newGameFromTitle(page);
    await expect(page.locator(kind.selector).first()).toBeVisible();
    expect(await face(page, kind.selector)).toBe(kind.face);
  });
}

test("the failure's text is set in Literata", async ({ page }) => {
  await openRt(page, 'en', '&nosave=1&quality=low');
  await readCommission(page, 'en');
  // Nobody works the fields: the food runs out.
  await stepUntil(page, 'failure', 8 * SEASON);
  const selector = '.rt-overlay .dialog[data-kind="failure"] .rt-failure-line';
  await expect(page.locator(selector).first()).toBeVisible();
  expect(await face(page, selector)).toBe(TEXT_FACE);
});

test('the lines of the season in a few lines are set in the text face', async ({ page }) => {
  await openRt(page, 'en', '&nosave=1&quality=low');
  await readCommission(page, 'en');
  await dispatch(page, { type: 'set_option', option: 'pause_at_season_end', on: true });
  await stepUntil(page, 'season_end', SEASON + 100);
  await closeEvents(page);
  const lines = panel(page, 'season').locator('.rt-season-lines li');
  await expect(lines.first()).toBeVisible();
  expect(await face(page, '.rt-overlay .dialog[data-kind="season"] .rt-season-lines li')).toBe(TEXT_FACE);
});

test("the buttons of a member's list are set in the control face", async ({ page }) => {
  await openGame(page, 'lang=en&fixture=midgame&quality=low');
  await tile(page, 'noah').click();
  await expect(page.locator('.rt-side')).toBeVisible();
  await expect(page.locator('.rt-side .rt-choice').first()).toBeVisible();
  expect(await face(page, '.rt-side .rt-choice')).toBe(CONTROL_FACE);
});

test("the page in real time loads its two typefaces from the game's own address and no request leaves it", async ({ page }) => {
  await expectFontsFromOwnOrigin(page, 'lang=en&quality=low', ['Literata', 'Source Sans 3'], async () => {
    await newGameFromTitle(page);
    await expect(page.locator(HEADING)).toBeVisible();
    await expect(page.locator('.map-view')).toHaveAttribute('data-map-ready', '1', { timeout: 20_000 });
  });
});
