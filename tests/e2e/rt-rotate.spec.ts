import { expect, languages, test } from './fixtures.ts';
import { SEED, screen, text } from './rt-helpers.ts';

/** The play screen of the game in real time (step 29a) on a phone held upright: only the request to turn it, and no control. */
for (const lang of languages) {
  test(`an upright phone shows only the request to turn it, in ${lang}`, async ({ page }) => {
    await page.goto(`/?rt=1&nosave=1&seed=${SEED}&lang=${lang}`);
    await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
    await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
    await expect(page.getByText(text(lang, 'ui.rotate_device'), { exact: true })).toBeVisible();
    await expect(page.locator('.rt-play')).toBeHidden();
    for (const button of await page.locator('button').all()) await expect(button).toBeHidden();
  });
}
