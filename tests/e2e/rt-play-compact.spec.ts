import { expect, test } from './fixtures.ts';
import type { Lang } from './fixtures.ts';
import { expectLayout, expectStockNames } from './hud-helpers.ts';
import { checkTightLines, closeEvents, expectTargets, openRt, play, readCommission, side, stepUntil, tile } from './rt-helpers.ts';

/**
 * The play screen of the game in real time (step 29a) in the compact wide layout: a window 1100 px wide or more and 600 to 739 px high, as
 * a laptop's browser leaves it. The family's column, a member's panel, the notices and the time bar fit, in English and German. The spec
 * sets the window's size itself, so one project (`desktop`) runs it (playwright.config.ts).
 */
const SIZES = [
  { width: 1366, height: 650 },
  { width: 1100, height: 600 },
] as const;
const LANGS: readonly Lang[] = ['en', 'de'];

for (const size of SIZES) {
  for (const lang of LANGS) {
    const where = `${size.width} x ${size.height}, ${lang}`;
    test(`the strip, the family, a member's panel, the notices and the time bar fit at ${where}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openRt(page, lang);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
      await expectLayout(page, `compact, the commission, ${where}`);
      await readCommission(page, lang);
      await stepUntil(page, 1, 1);
      await closeEvents(page);
      await expectStockNames(page, lang);
      await tile(page, 'ham_wife').click();
      await expect(side(page)).toBeVisible();
      await expectLayout(page, `compact, a member's panel, ${where}`);
      await expectTargets(page, `compact, a member's panel, ${where}`);
      // The panel scrolls inside itself down to the errands.
      await side(page).locator('[data-focus="order:visit_smith"]').scrollIntoViewIfNeeded();
      await expect(side(page).locator('[data-focus="order:visit_smith"]')).toBeInViewport();
    });

    test(`the tight lines fit at ${where}: tiles on an errand and waiting, the longest reasons, the longest name and its call home`, async ({ page }) => {
      await page.setViewportSize(size);
      await checkTightLines(page, lang);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    });
  }
}
