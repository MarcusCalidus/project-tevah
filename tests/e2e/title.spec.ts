import { expect, expectFontsFromOwnOrigin, languages, markCount, noticeKey, openGame, test, text } from './fixtures.ts';

for (const lang of languages) {
  test(`title and prototype notice are shown in ${lang}`, async ({ page }) => {
    await openGame(page, `lang=${lang}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text(lang, 'ui.game_title'));
    await expect(page.getByText(text(lang, noticeKey()), { exact: true })).toBeVisible();
    await expect(page).toHaveTitle(text(lang, 'ui.game_title'));
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
  });
}

for (const lang of languages) {
  test(`with the content unchecked the title shows the long notice in ${lang}, and with the status as recorded the one it asks for`, async ({ page }) => {
    await openGame(page, `lang=${lang}&content=unchecked`);
    await expect(page.locator('.prototype-notice')).toHaveText(text(lang, 'ui.prototype_notice'));
    await openGame(page, `lang=${lang}`);
    await expect(page.locator('.prototype-notice')).toHaveText(text(lang, noticeKey()));
    expect(markCount()).toBe(noticeKey() === 'ui.prototype_notice' ? 1 : 0);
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

test('the title has a picture of its own, which is only a picture, whole and not cut, and a sound switch', async ({ page }) => {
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

test('the sound switch says what is so: on for a new player, and it turns off and on', async ({ page }) => {
  await openGame(page, 'lang=en');
  const sound = page.locator('[data-role="sound"]');
  await expect(sound).toBeVisible();
  await expect(sound).toHaveAttribute('aria-pressed', 'true');
  await expect(sound).toHaveText(text('en', 'ui.title.sound_on'));
  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  await expect(sound).toHaveText(text('en', 'ui.title.sound_off'));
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

test('the title\'s picture: the tree and the logs stand on the bank, clear of the river, and the ark has its light gap under the roof', async ({ page }) => {
  await openGame(page, 'lang=en');
  const art = page.locator('.title-picture-art');
  // On a landscape phone the picture is left out altogether (the title's cards keep the room); everywhere else it is shown whole.
  if (!(await art.isVisible())) {
    expect(page.viewportSize()?.height ?? 0, 'the picture is hidden only on the low landscape phone').toBeLessThanOrEqual(500);
    return;
  }
  const boxes = await art.evaluate((node) => {
    const box = (selector: string): { top: number; bottom: number; left: number; right: number }[] =>
      [...node.querySelectorAll<SVGGraphicsElement>(selector)].map((n) => {
        const b = n.getBBox();
        return { top: b.y, bottom: b.y + b.height, left: b.x, right: b.x + b.width };
      });
    return { river: box('[data-part="river"]'), trunk: box('[data-part="trunk"]'), log: box('[data-part="log"]'), gap: box('[data-part="window-gap"]'), roof: box('[data-part="roof"]') };
  });
  expect(boxes.river.length).toBe(1);
  expect(boxes.trunk.length, 'a tree stands in the picture').toBeGreaterThan(0);
  expect(boxes.log.length, 'logs lie in the picture').toBeGreaterThan(0);
  // The river's top edge at its highest point; nothing that stands or lies on the bank reaches down into the river's band.
  const river = boxes.river[0]!;
  for (const trunk of boxes.trunk) expect(trunk.bottom, 'a trunk does not run down across the river').toBeLessThan(river.top);
  for (const log of boxes.log) expect(log.bottom, 'a log does not lie in the water').toBeLessThanOrEqual(river.top);
  // The light gap: one band along the whole top of the walls, directly under the roof's edge.
  expect(boxes.gap.length).toBe(1);
  expect(boxes.roof.length).toBe(1);
  expect(boxes.gap[0]!.top).toBeCloseTo(boxes.roof[0]!.bottom, 0);
  expect(boxes.gap[0]!.right - boxes.gap[0]!.left).toBeGreaterThan((boxes.roof[0]!.right - boxes.roof[0]!.left) * 0.95);
});
