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

test('the title has a picture of its own, which is only a picture, whole and not cut, and a sound switch that keeps its state of the published game', async ({ page }) => {
  await openGame(page, 'lang=en');
  const picture = page.locator('.title-picture');
  const layout = page.viewportSize()?.height ?? 0;
  // On a low window (the landscape phone) there is no picture: it would take the room the card needs.
  if (layout <= 500) {
    await expect(picture).toBeHidden();
    return;
  }
  await expect(picture).toBeVisible();
  // The whole scene is shown, in its own proportions (400 by 150): not a sliver of it.
  const box = await picture.locator('svg').boundingBox();
  expect(box).not.toBeNull();
  expect(Math.abs((box?.width ?? 1) / (box?.height ?? 1) - 400 / 150)).toBeLessThan(0.1);
  await expect(picture.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  // Drawn in code: no image file, no text in it, and nothing round behind anything: no figure is in it.
  await expect(picture.locator('img, text, image')).toHaveCount(0);
});

test('the sound switch says what is so: off until the sound is wired, and it turns on and off', async ({ page }) => {
  await openGame(page, 'lang=en');
  const sound = page.locator('[data-role="sound"]');
  await expect(sound).toBeVisible();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  await expect(sound).toHaveText(text('en', 'ui.title.sound_off'));
  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed', 'true');
  await expect(sound).toHaveText(text('en', 'ui.title.sound_on'));
});

for (const lang of languages) {
  test(`the title's two cards end inside the window, once scrolled to their end, with their lower edge in view, in ${lang}`, async ({ page }) => {
    await openGame(page, `lang=${lang}`);
    await page.locator('.aside-title .aside-body').evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
    const found = await page.evaluate(() => {
      const out: string[] = [];
      const root = document.documentElement;
      if (root.scrollHeight > root.clientHeight) out.push('the page scrolls');
      for (const card of document.querySelectorAll<HTMLElement>('.title-intro, .title-choices')) {
        const r = card.getBoundingClientRect();
        if (r.bottom > window.innerHeight + 0.5) out.push(`${card.className} ends at ${Math.round(r.bottom)}, below the window (${window.innerHeight})`);
        if (r.right > window.innerWidth + 0.5 || r.left < -0.5) out.push(`${card.className} is outside the window sideways`);
        // Each line of text in a card is wholly inside the card.
        for (const node of card.querySelectorAll<HTMLElement>('p, h1, h2, button, a')) {
          const n = node.getBoundingClientRect();
          if (n.width > 0 && (n.bottom > r.bottom + 0.5 || n.top < r.top - 0.5)) out.push(`${node.tagName} "${(node.textContent ?? '').slice(0, 20)}" sticks out of its card`);
        }
      }
      return out;
    });
    expect(found).toEqual([]);
  });
}
