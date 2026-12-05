import { expect, openGame, test, text } from './fixtures.ts';

/** The deployed build (the default baseURL) must not offer the pseudo-language. */
test('the deployed build ignores ?lang=xx', async ({ page }) => {
  await openGame(page, 'lang=xx');
  const body = (await page.locator('body').innerText()).toLowerCase();
  expect(body).not.toContain('⟦');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1, includeHidden: true })).toHaveText(text('en', 'ui.game_title'));
});

test('the deployed build does not take xx from the saved option either', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('tevah.options', JSON.stringify({ lang: 'xx' })));
  await page.goto('/');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  expect(await page.evaluate(() => document.body.textContent)).not.toContain('⟦');
});
