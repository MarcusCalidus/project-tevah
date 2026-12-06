import type { Page } from '@playwright/test';
import { expect, languages, openGame, pseudoUrl, test, withWideFont } from './fixtures.ts';

async function expectNoHorizontalScroll(page: Page, lang: string) {
  await openGame(page, `lang=${lang}`);
  const { scrollWidth, clientWidth, bodyScrollWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  expect(bodyScrollWidth).toBeLessThanOrEqual(clientWidth);
  // Also with a wide font (Linux, Android and Windows have wider ones than a Mac's).
  const wide = await withWideFont(page, () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth));
  expect(wide).toBeLessThanOrEqual(0);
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
});
