import type { Page } from '@playwright/test';
import { expect, expectOnlyTranslatedText, languages, openGame, pseudoUrl, test, text, withWideFont } from './fixtures.ts';

// The page of the game in real time mounts the 3D map on every visit, and a software renderer paints slowly: the longer limit of the specs
// that open the map (playwright.config.ts). A limit is not a check. On a slow runner of CI a test of 35 to 53 seconds ran past one minute
// (step 32b, CI's third run on pull request 133).
test.describe.configure({ timeout: 120_000 });

/**
 * The page of the game in real time (`?rt=1`) as it opens: the twins of `layout.spec.ts`, `rotate.spec.ts` and `prod.spec.ts` (step
 * 32b), in every project but the heavy map's, as theirs. A new game opens on the play screen with the commission over the map.
 */

async function expectNoHorizontalScroll(page: Page, lang: string) {
  await openGame(page, `rt=1&lang=${lang}&quality=low`);
  await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-ready', '1');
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
  test(`no horizontal scroll bar in ${lang}`, async ({ page }) => {
    await expectNoHorizontalScroll(page, lang);
  });
}

test.describe('pseudo-language (the longest strings it makes)', () => {
  test.use({ baseURL: pseudoUrl });
  test('no horizontal scroll bar in xx', async ({ page }) => {
    await expectNoHorizontalScroll(page, 'xx');
  });

  test('every visible text of the page as it opens is a translated string', async ({ page }) => {
    await openGame(page, 'rt=1&lang=xx&quality=low');
    await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-ready', '1');
    await expectOnlyTranslatedText(page, 'the page in real time as it opens');
  });
});

for (const lang of languages) {
  test(`rotate screen matches the orientation in ${lang}`, async ({ page }, testInfo) => {
    const rotateScreen = testInfo.project.metadata['rotateScreen'] === true;
    await openGame(page, `rt=1&lang=${lang}&quality=low`);
    const rotate = page.getByText(text(lang, 'ui.rotate_device'), { exact: true });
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
test('the deployed build ignores ?lang=xx', async ({ page }) => {
  await openGame(page, 'rt=1&lang=xx&quality=low');
  await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-ready', '1');
  const body = (await page.locator('body').innerText()).toLowerCase();
  expect(body).not.toContain('⟦');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.rt-overlay .sheet-title')).toHaveText(text('en', 'ui.reportview.before'));
});

test('the deployed build does not take xx from the saved option either', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('tevah.options', JSON.stringify({ lang: 'xx' })));
  await page.goto('/?rt=1&quality=low');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-ready', '1');
  expect(await page.evaluate(() => document.body.textContent)).not.toContain('⟦');
  // And the page is in English, not in whatever the stored option names. (With `nosave=1` the stored options are never read, so a test
  // that opens with it passes whatever the page does; the same steps with a stored `de` switch the page to German: html lang "de".)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});
