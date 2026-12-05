import { expect, languages, openGame, test } from './fixtures.ts';

for (const lang of [...languages, 'xx'] as const) {
  test(`no horizontal scroll bar in ${lang}`, async ({ page }) => {
    await openGame(page, `lang=${lang}`);
    const { scrollWidth, clientWidth, bodyScrollWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    expect(bodyScrollWidth).toBeLessThanOrEqual(clientWidth);
  });
}
