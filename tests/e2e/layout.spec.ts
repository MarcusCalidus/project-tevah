import type { Page } from '@playwright/test';
import { expect, languages, openGame, pseudoUrl, test } from './fixtures.ts';

async function expectNoHorizontalScroll(page: Page, lang: string) {
  await openGame(page, `lang=${lang}`);
  const { scrollWidth, clientWidth, bodyScrollWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  expect(bodyScrollWidth).toBeLessThanOrEqual(clientWidth);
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
