import type { Page } from '@playwright/test';
import { expect, expectOnlyTranslatedText, languages, openGame, pseudoUrl, test, text, withWideFont } from './fixtures.ts';
import { LEAVING_TITLE, leftTitle, newGameFromTitle } from './rt-helpers.ts';

// The page of the game in real time mounts the 3D map on every visit, and a software renderer paints slowly: the longer limit of the specs
// that open the map (playwright.config.ts). A limit is not a check. On a slow runner of CI a test of 35 to 53 seconds ran past one minute
// (step 32b, CI's third run on pull request 133).
test.describe.configure({ timeout: 120_000 });

/**
 * The page of the game in real time as it opens: the twins of `layout.spec.ts`, `rotate.spec.ts` and `prod.spec.ts` (step
 * 32b), in every project but the heavy map's, as theirs. The page opens on the title (step 32c); "New game" there opens the play screen
 * with the commission over the map. Each test asks its question of both.
 */

/** "New game" on the title, also where the request to turn the phone hides it (a tap cannot reach it there). */
async function startNewGame(page: Page, rotateScreen: boolean): Promise<void> {
  if (!rotateScreen) return newGameFromTitle(page);
  await page.locator('[data-role="new_game"]').evaluate((node: HTMLElement) => node.click());
  await leftTitle(page);
  await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-tick', '0', { timeout: LEAVING_TITLE });
}

async function expectNoHorizontalScroll(page: Page, lang: string, rotateScreen: boolean) {
  await openGame(page, `lang=${lang}&quality=low`);
  await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-ready', '1');
  await expectNoScroll(page);
  await startNewGame(page, rotateScreen);
  await expect(page.locator('.rt-overlay .sheet-title')).toHaveCount(1);
  await expectNoScroll(page);
}

async function expectNoScroll(page: Page) {
  const { scrollWidth, clientWidth, bodyScrollWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  expect(bodyScrollWidth).toBeLessThanOrEqual(clientWidth);
  // Also with a wide font (Linux, Android and Windows have wider ones than a Mac's).
  const wide = await withWideFont(page, () =>
    page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
    })),
  );
  expect(wide.scrollWidth).toBeLessThanOrEqual(wide.clientWidth);
  expect(wide.bodyScrollWidth).toBeLessThanOrEqual(wide.clientWidth);
}

for (const lang of languages) {
  test(`no horizontal scroll bar in ${lang}`, async ({ page }, testInfo) => {
    await expectNoHorizontalScroll(page, lang, testInfo.project.metadata['rotateScreen'] === true);
  });
}

test.describe('pseudo-language (the longest strings it makes)', () => {
  test.use({ baseURL: pseudoUrl });
  test('no horizontal scroll bar in xx', async ({ page }, testInfo) => {
    await expectNoHorizontalScroll(page, 'xx', testInfo.project.metadata['rotateScreen'] === true);
  });

  // pseudo.spec.ts's one test, where it ran (step 32c): the page opens on the title.
  test('every visible text on the title screen is a translated string', async ({ page }) => {
    await openGame(page, 'lang=xx');
    await expect(page.locator('.aside-screen[data-screen="title"]')).toHaveCount(1);
    await expectOnlyTranslatedText(page, 'title screen');
  });

  test('every visible text of the page as it opens is a translated string', async ({ page }, testInfo) => {
    await openGame(page, 'lang=xx&quality=low');
    await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-ready', '1');
    await expectOnlyTranslatedText(page, 'the page in real time as it opens: the title');
    await startNewGame(page, testInfo.project.metadata['rotateScreen'] === true);
    await expect(page.locator('.rt-overlay .sheet-title')).toHaveCount(1);
    await expectOnlyTranslatedText(page, 'the page in real time as it opens: a new game, the commission');
  });
});

for (const lang of languages) {
  test(`rotate screen matches the orientation in ${lang}`, async ({ page }, testInfo) => {
    const rotateScreen = testInfo.project.metadata['rotateScreen'] === true;
    await openGame(page, `lang=${lang}&quality=low`);
    const rotate = page.getByText(text(lang, 'ui.rotate_device'), { exact: true });
    const heading = page.getByRole('heading', { level: 1, name: text(lang, 'ui.game_title') });
    await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-ready', '1');
    if (rotateScreen) {
      await expect(rotate).toBeVisible();
      await expect(heading).toBeHidden();
      await expect(page.locator('button').first()).toBeHidden();
    } else {
      await expect(rotate).toBeHidden();
      await expect(heading).toBeVisible();
    }
    await startNewGame(page, rotateScreen);
    const commission = page.locator('.rt-overlay .sheet-title');
    if (rotateScreen) {
      await expect(rotate).toBeVisible();
      await expect(commission).toBeHidden();
      await expect(page.locator('.rt-play')).toBeHidden();
      await expect(page.locator('button').first()).toBeHidden();
    } else {
      await expect(rotate).toBeHidden();
      await expect(commission).toBeVisible();
    }
  });
}

/** The deployed build (the default baseURL) must not offer the pseudo-language. */
test('the deployed build ignores ?lang=xx', async ({ page }, testInfo) => {
  await openGame(page, 'lang=xx&quality=low');
  await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-ready', '1');
  expect((await page.locator('body').innerText()).toLowerCase()).not.toContain('⟦');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('h1')).toHaveText(text('en', 'ui.game_title'));
  await startNewGame(page, testInfo.project.metadata['rotateScreen'] === true);
  await expect(page.locator('.rt-overlay .sheet-title')).toHaveText(text('en', 'ui.reportview.before'));
  expect((await page.locator('body').innerText()).toLowerCase()).not.toContain('⟦');
});

test('the deployed build does not take xx from the saved option either', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('tevah.options', JSON.stringify({ lang: 'xx' })));
  await page.goto('/?quality=low');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-ready', '1');
  expect(await page.evaluate(() => document.body.textContent)).not.toContain('⟦');
  // And the page is in English, not in whatever the stored option names. (With `nosave=1` the stored options are never read, so a test
  // that opens with it passes whatever the page does; the same steps with a stored `de` switch the page to German: html lang "de".)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});
