import { expect, expectFontsFromOwnOrigin, languages, openGame, test, text } from './fixtures.ts';

for (const lang of languages) {
  test(`title and prototype notice are shown in ${lang}`, async ({ page }) => {
    await openGame(page, `lang=${lang}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text(lang, 'ui.game_title'));
    await expect(page.getByText(text(lang, 'ui.prototype_notice'), { exact: true })).toBeVisible();
    await expect(page).toHaveTitle(text(lang, 'ui.game_title'));
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
  });
}

test('the language switch changes the language and is remembered', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: text('de', 'ui.language_name_de') }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('de', 'ui.game_title'));
  // A fresh visit without ?lang= uses the saved option.
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('de', 'ui.game_title'));
  await page.getByRole('button', { name: text('en', 'ui.language_name_en') }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('en', 'ui.game_title'));
});

test('?lang= wins over the saved option and nosave=1 does not save', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.getByRole('button', { name: text('de', 'ui.language_name_de') }).click();
  await page.goto('/?lang=en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('en', 'ui.game_title'));
  await page.goto('/?lang=en&nosave=1');
  await page.getByRole('button', { name: text('en', 'ui.language_name_en') }).click();
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('de', 'ui.game_title'));
});

test.describe('browser language', () => {
  test.use({ locale: 'de-DE' });
  test('German browser starts in German', async ({ page }) => {
    await page.goto('/?nosave=1');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('de', 'ui.game_title'));
  });
});

test("the title loads its two typefaces from the game's own address and no request leaves it", async ({ page }) => {
  await expectFontsFromOwnOrigin(page, 'lang=en', ['Literata', 'Source Sans 3'], async () => {
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
});

test('the title has a picture of its own, which is only a picture, and a sound switch that is on at the start', async ({ page }) => {
  await openGame(page, 'lang=en');
  const picture = page.locator('.title-picture');
  await expect(picture).toBeVisible();
  await expect(picture.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  // Drawn in code: no image file, no text in it, and nothing round behind anything: no figure is in it.
  await expect(picture.locator('img, text, image')).toHaveCount(0);
  const sound = page.locator('[data-role="sound"]');
  await expect(sound).toBeVisible();
  await expect(sound).toHaveAttribute('aria-pressed', 'true');
  await expect(sound).toHaveText(text('en', 'ui.title.sound_on'));
  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
});
