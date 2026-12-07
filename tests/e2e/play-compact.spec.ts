import { expect, openGame, test, withWideFont } from './fixtures.ts';
import { dialog, expectLayout, expectMiddleFree, expectStockNames, openFixture, readAndClose, selection, text, tile } from './hud-helpers.ts';
import type { Lang } from './hud-helpers.ts';

// The play screen paints the 3D map behind it: a software renderer, on CI or on a loaded machine, is slow. A time limit is not a check.
test.describe.configure({ timeout: 120_000 });

/**
 * The compact wide layout (`data-layout='compact'`, decision 153): a window 1100 px wide or more and 600 to 739 px high, as a laptop's browser
 * leaves it. It has the wide layout's parts in the wide layout's places (the stocks with their names, two cards, the family's portrait tiles
 * with their names, the round buttons with their labels, the end button), made to fit the height: "this season" and the plan's lines are behind
 * a round button. The spec sets the window's size itself, so one project (`desktop`) runs it (playwright.config.ts).
 */
const SIZES = [
  { width: 1366, height: 650 },
  { width: 1280, height: 620 },
  { width: 1100, height: 600 },
] as const;
const LANGS: readonly Lang[] = ['en', 'de'];

for (const size of SIZES) {
  for (const lang of LANGS) {
    const where = `${size.width} x ${size.height}, ${lang}`;

    test(`the strip, the cards, the family and the end button fit, with the stocks' names, the round buttons' labels and the portraits' names, also with a wide font, at ${where}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openFixture(page, 'midgame', lang);
      if (await page.locator('.overlay').isVisible()) await readAndClose(page);
      await expect(page.locator('.play-screen')).toHaveAttribute('data-layout', 'compact');
      // The checks that hold in every layout: nothing scrolls or sticks out, every target is 44 px, no word is broken, the strip is inside itself.
      await expectLayout(page, `compact, ${where}`);
      await expectMiddleFree(page, `compact, ${where}`);
      // The stocks show their names, in one row, also with a wide font and large numbers.
      await expectStockNames(page, lang);
      // The round buttons carry their labels (as on the desktop), and the portraits their name tags.
      for (const label of await page.locator('.hud-buttons .hud-btn .btn-name').all()) await expect(label).toBeVisible();
      const tags = page.locator('.hud-family .tile .tag');
      await expect(tags).toHaveCount(8);
      for (const tag of await tags.all()) await expect(tag).toBeVisible();
      // "This season" and the plan's lines are folded behind their round button; the end button is in view.
      await expect(page.locator('.hud-season')).toHaveCount(0);
      await expect(page.locator('.hud-plan')).toHaveCount(0);
      await expect(page.locator('.hud-season-btn')).toBeVisible();
      await expect(page.locator('.hud-end')).toBeVisible();
      const found = await page.evaluate(() => {
        const out: string[] = [];
        const box = (selector: string): DOMRect | null => document.querySelector(selector)?.getBoundingClientRect() ?? null;
        const inside = (name: string, r: DOMRect | null): void => {
          if (!r) { out.push(`${name}: missing`); return; }
          if (r.left < -0.5 || r.top < -0.5 || r.right > window.innerWidth + 0.5 || r.bottom > window.innerHeight + 0.5) out.push(`${name} is outside the window: ${JSON.stringify(r)}`);
        };
        inside('end button', box('.hud-end'));
        inside('the family row', box('.hud-family'));
        inside('the tracker', box('.hud-tracker'));
        // The tracker and the family's tiles do not lie over one another (the tiles, not the room of their name tags).
        const tracker = box('.hud-tracker');
        const tiles = [...document.querySelectorAll('.hud-family .tile')].map((n) => n.getBoundingClientRect());
        const top = Math.min(...tiles.map((r) => r.top));
        if (tracker && tracker.bottom > top + 0.5) out.push(`the tracker (${Math.round(tracker.bottom)}) reaches the family's tiles (${Math.round(top)})`);
        return out;
      });
      expect(found, where).toEqual([]);
    });

    test(`"this season" opens behind its button and stays inside the window, the selection panel scrolls inside itself, and the question about ending stays in view, at ${where}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openFixture(page, 'midgame', lang);
      if (await page.locator('.overlay').isVisible()) await readAndClose(page);
      await expect(page.locator('.play-screen')).toHaveAttribute('data-layout', 'compact');
      const toggle = page.locator('.hud-season-btn');
      await toggle.click();
      const season = page.locator('.popover-season');
      await expect(season).toBeVisible();
      const check = (name: string, selector: string): Promise<string[]> =>
        page.evaluate(({ name, selector }) => {
          const node = document.querySelector(selector);
          if (!node) return [`${name}: missing`];
          const r = node.getBoundingClientRect();
          const out: string[] = [];
          if (r.bottom > window.innerHeight + 0.5 || r.top < -0.5 || r.right > window.innerWidth + 0.5) out.push(`${name} is outside the window: ${JSON.stringify(r)}`);
          const end = document.querySelector('.hud-end')?.getBoundingClientRect();
          if (end && selector !== '.hud-end' && r.bottom > end.top + 0.5 && r.right > end.left + 0.5 && r.left < end.right - 0.5) out.push(`${name} lies over the end button`);
          return out;
        }, { name, selector });
      expect(await check('the card of this season', '.popover-season'), where).toEqual([]);
      expect(await withWideFont(page, () => check('the card of this season', '.popover-season')), `${where}, wide font`).toEqual([]);
      await expectLayout(page, `the season card, ${where}`);
      await page.keyboard.press('Escape');
      await expect(season).toBeHidden();
      // A member's panel: inside the window, scrolling inside itself. While the season card is open it steps aside, and the end button stays in view.
      await tile(page, 'noah').click();
      await expect(selection(page)).toBeVisible();
      await toggle.click();
      await expect(season).toBeVisible();
      await expect(selection(page)).toBeHidden();
      expect(await check('the card of this season, with a member chosen', '.popover-season'), where).toEqual([]);
      expect(await check('the end button', '.hud-end'), where).toEqual([]);
      await toggle.click();
      await expect(season).toBeHidden();
      await expect(selection(page)).toBeVisible();
      expect(await check('the selection panel', '.hud-select'), where).toEqual([]);
      await expectLayout(page, `the selection panel, ${where}`);
      expect(await withWideFont(page, async () => (await check('the selection panel', '.hud-select')).concat(await page.evaluate(() => {
        const body = document.querySelector('.hud-select > .frame-body') as HTMLElement | null;
        return body && body.scrollHeight > body.clientHeight + 1 && getComputedStyle(body).overflowY !== 'auto' ? ['the panel is cut and does not scroll'] : [];
      }))), `${where}, wide font`).toEqual([]);
    });

    test(`the question about ending the season is in view, and the button of this season waits, at ${where}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openFixture(page, 'midgame', lang);
      if (await page.locator('.overlay').isVisible()) await readAndClose(page);
      await page.locator('.hud-end').click();
      const confirm = page.locator('.hud-confirm');
      await expect(confirm).toBeVisible();
      await expect(page.locator('.hud-season-btn')).toBeHidden();
      const inside = await confirm.evaluate((node) => { const r = node.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight && r.right <= window.innerWidth && r.left >= 0; });
      expect(inside, `the question is inside the window, ${where}`).toBe(true);
      await expectLayout(page, `the question, ${where}`);
    });

    test(`the commission fits the window or scrolls inside itself with its button in view, at ${where}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openGame(page, `lang=${lang}&quality=low`);
      await page.getByRole('button', { name: text('ui.title.new_game', lang) }).click();
      const box = dialog(page, 'commission');
      await expect(box).toBeVisible();
      const next = page.locator('.dialog .btn-primary');
      await expect(next).toBeVisible();
      const found = await page.evaluate(() => {
        const out: string[] = [];
        const d = document.querySelector('.dialog')?.getBoundingClientRect();
        const b = document.querySelector('.dialog .btn-primary')?.getBoundingClientRect();
        if (!d || !b) return ['no dialog or no button'];
        if (d.top < -0.5 || d.bottom > window.innerHeight + 0.5) out.push(`the dialog is outside the window: ${d.top} to ${d.bottom}`);
        if (b.top < d.top || b.bottom > Math.min(d.bottom, window.innerHeight) + 0.5) out.push(`the button is out of view: ${b.top} to ${b.bottom}`);
        return out;
      });
      expect(found, where).toEqual([]);
      await expectLayout(page, `the commission, ${where}`);
    });
  }
}

test('the window sizes at the edges of the compact layout: 740 px high is the full layout, 599 px high the phone\'s', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 739 });
  await openFixture(page, 'midgame', 'en');
  await expect(page.locator('.play-screen')).toHaveAttribute('data-layout', 'compact');
  await page.setViewportSize({ width: 1280, height: 740 });
  await expect(page.locator('.play-screen')).toHaveAttribute('data-layout', 'full');
  await page.setViewportSize({ width: 1280, height: 599 });
  await expect(page.locator('.play-screen')).toHaveAttribute('data-layout', 'phone');
  await page.setViewportSize({ width: 1280, height: 600 });
  await expect(page.locator('.play-screen')).toHaveAttribute('data-layout', 'compact');
});
