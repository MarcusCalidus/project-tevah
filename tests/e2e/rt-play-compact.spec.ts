import { expect, test } from './fixtures.ts';
import type { Lang } from './fixtures.ts';
import { expectLayout, expectStockNames } from './hud-helpers.ts';
import { compassClashesEverywhere } from './compass-helpers.ts';
import { checkOutlookLines, checkBothStayLines, checkFieldsOutOfReach, checkRestLine, checkStayComfort, checkStayEvening, checkTightLines, closeEvents, expectScreenFits, expectTargets, openFromStrip, openRt, play, readCommission, side, stepUntil, tile } from './rt-helpers.ts';

/**
 * The play screen of the game in real time (step 29a), and its other screens (step 29c), in the compact wide layout: a window 1100 px wide or more and 600 to 739 px high, as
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

    test(`the longest reason fits where the game shows it at ${where}: a farmer waiting while field work is out of reach (decision 235)`, async ({ page }) => {
      await page.setViewportSize(size);
      await checkFieldsOutOfReach(page, lang);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    });
  }
}

for (const size of SIZES) {
  for (const lang of LANGS) {
    const where = `${size.width} x ${size.height}, ${lang}`;
    test(`the food forecast and what a season of a role brings fit at ${where}`, async ({ page }) => {
      await page.setViewportSize(size);
      await checkOutlookLines(page, lang);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    });

    // Decision 204's four places are two tests (step 22l), as in rt-play.spec.ts: each opens its own game, and the two together ran to 22 s here.
    test(`what a stay at home would keep the family from fits at ${where}, in the first place, the evening's switches (decision 204)`, async ({ page }) => {
      await page.setViewportSize(size);
      await checkStayEvening(page, lang);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    });

    test(`what a stay at home would keep the family from fits at ${where}, in the other three places, comfort (decision 204)`, async ({ page }) => {
      await page.setViewportSize(size);
      await checkStayComfort(page, lang);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    });

    test(`what switching the rest days on would keep the family from fits above the switch at ${where} (decision 234)`, async ({ page }) => {
      // Fails on 3276759a: no line stands above the rest switch.
      await page.setViewportSize(size);
      await checkRestLine(page, lang);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    });

    test(`both lines of decision 204 at once fit in the overview at ${where} (decision 234)`, async ({ page }) => {
      await page.setViewportSize(size);
      const lines = await checkBothStayLines(page, lang);
      test.info().annotations.push({ type: 'lines', description: JSON.stringify(lines) });
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    });
  }
}

// The other screens of the game in real time (step 29c) in the compact wide window: the menu, the options, the design, the skills and the
// earlier years fit, nothing is cut and every control is 44 px, in English and German.
for (const size of SIZES) {
  for (const lang of LANGS) {
    const where = `${size.width} x ${size.height}, ${lang}`;
    test(`the menu, the options, the design, the skills and the earlier years fit at ${where}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openRt(page, lang);
      await readCommission(page, lang);
      await stepUntil(page, 1, 1);
      await closeEvents(page);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
      const screens: readonly [Parameters<typeof openFromStrip>[1], string][] = [['menu', '.aside-title'], ['design', '.design-screen'], ['skills', '.aside-skills'], ['years', '.aside-restore']];
      for (const [name, selector] of screens) {
        await openFromStrip(page, name);
        await expect(page.locator(selector)).toBeVisible();
        await expectScreenFits(page, `compact, ${name}, ${where}`);
        if (name === 'menu') {
          await page.locator('.aside-title [data-role="options"]').click();
          await expect(page.locator('.aside-options')).toBeVisible();
          await expectScreenFits(page, `compact, the options, ${where}`);
          await page.keyboard.press('Escape');
          await expect(page.locator('.aside-title')).toBeVisible();
        }
        await page.keyboard.press('Escape');
        await expect(play(page)).toBeVisible();
      }
    });
  }
}


for (const lang of LANGS) {
  test(`the compass covers nothing and nothing covers it at 1280 x 650, with each card and the drawer open in turn, a member's panel and a list, in ${lang}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 650 });
    await openRt(page, lang);
    await expect(page.locator('.rt-play .rt-stage .map-view')).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
    await readCommission(page, lang);
    await stepUntil(page, 1, 1);
    await closeEvents(page);
    await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    expect(await compassClashesEverywhere(page, 'rt')).toEqual([]);
  });
}
