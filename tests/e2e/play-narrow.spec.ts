import type { Page } from '@playwright/test';
import { contentIdShowing, expect, markCount, test, withWideFont } from './fixtures.ts';
import { dialog, endSeason, expectLayout, expectMiddleFree, expectSeasonCardKeyboard, expectSeasonTag, expectStockNames, map, openFixture, openPlanLines, openSeason, orderByMember, readAndClose, scrollToEnd, selection, tapMapCentre, text, tile, tileOrder } from './hud-helpers.ts';
import type { Lang } from './hud-helpers.ts';
import { compassClashesEverywhere } from './compass-helpers.ts';

// The play screen paints the 3D map behind it: a software renderer, on CI or on a loaded machine, is slow. A time limit is not a check.
test.describe.configure({ timeout: 120_000 });

/**
 * The play screen on an upright tablet (820 x 1180), in a narrow desktop window (500 x 800) and in an iPad's Slide Over
 * (320 x 1180): the projects `tablet-portrait`, `desktop-narrow` and `tablet-slide-over` (playwright.config.ts). The strip,
 * the map and the cards, the selection panel, orders by member and by hex, the worship control and the plan's lines, the end of
 * the season, the report read to its end, and the menu, the notes, the skills and the design opened from the strip; one whole
 * season. In English and German, from the `early` and `midgame` fixtures. Here the layout is `mid` (820 px) or `narrow` (500 and
 * 320 px): two rows of strip, and the plan's lines and "this season" in one card behind a round button.
 */
const LANGS: readonly Lang[] = ['en', 'de'];
const FIXTURES = ['early', 'midgame'] as const;

const layoutOf = (page: Page): Promise<string | null> => page.locator('.play-screen').getAttribute('data-layout');

/** Opens one of the screens that the strip offers: by its own round button where it stands, otherwise through the "more" card. */
async function openFromStrip(page: Page, name: 'skills' | 'notes' | 'menu'): Promise<void> {
  const own = page.locator(`.hud-buttons [data-focus="${name}"]`);
  if (await own.isVisible()) {
    await own.click();
    return;
  }
  await page.locator('[data-focus="more"]').click();
  await expect(page.locator('.popover')).toBeVisible();
  await expectLayout(page, `the more card before ${name}`);
  await page.locator(`[data-focus="more-${name}"]`).click();
}

// The names of the six stocks: shown on `mid` (an upright tablet, the project tablet-portrait), not on `narrow` (desktop-narrow, tablet-slide-over).
for (const lang of LANGS) {
  test(`the six stocks show their names on the upright tablet and not in the narrow windows, whole, in one row, also with a wide font and large numbers, in ${lang}`, async ({ page }) => {
    await openFixture(page, 'midgame', lang);
    await expectStockNames(page, lang);
  });
}

// The card of "this season" is folded away on `mid` and `narrow` too: its button keeps its tag in every state, and the card is walked by keyboard.
for (const lang of LANGS) {
  test(`the season button keeps its tag with the card open and the button focused, and the card is walked by keyboard, in ${lang}`, async ({ page }) => {
    await openFixture(page, 'midgame', lang);
    expect(['mid', 'narrow']).toContain(await layoutOf(page));
    await expectSeasonTag(page, `${await layoutOf(page)}, ${lang}`);
    await expectSeasonCardKeyboard(page, `${await layoutOf(page)}, ${lang}`);
  });
}

for (const fixture of FIXTURES) {
  for (const lang of LANGS) {
    test(`the strip, the map, the cards and the selection panel fit, from the ${fixture} fixture in ${lang}`, async ({ page }) => {
      await openFixture(page, fixture, lang);
      const layout = await layoutOf(page);
      expect(['mid', 'narrow']).toContain(layout);
      await expect(page.locator('.hud-top')).toBeVisible();
      await expect(page.locator('.hud-stocks')).toBeVisible();
      await expect(page.locator('.hud-unity')).toBeVisible();
      await expect(page.locator('[data-focus="design"]')).toBeVisible();
      await expect(page.locator('.hud-building')).toBeVisible();
      await expect(page.locator('.hud-end')).toBeVisible();
      await expectLayout(page, 'strip and map');
      await expectMiddleFree(page, 'strip and map');

      // "This season" and the plan's lines are one card behind a round button; they scroll inside themselves and the end button stays in view.
      await openSeason(page);
      await expect(page.locator('.hud-season')).toHaveCount(0);
      await expectLayout(page, 'the season card');
      await expect(page.locator('.hud-end')).toBeVisible();
      expect((await scrollToEnd(page.locator('.popover-season'))).atEnd).toBe(true);
      await page.locator('#worship-format').scrollIntoViewIfNeeded();
      await expect(page.locator('#worship-format')).toBeVisible();
      await page.locator('.popover-season .hud-plan').scrollIntoViewIfNeeded();
      await expect(page.locator('.popover-season .hud-plan li.fact').first()).toBeVisible();
      await page.locator('#worship-format').selectOption({ index: 4 });
      await expect(page.locator('#worship-topic')).toBeVisible();
      await expectLayout(page, 'the season card with the worship topic');
      await page.keyboard.press('Escape');
      await expect(page.locator('.popover-season')).toBeHidden();

      // The selection panel opens for a tapped hex and closes again; on a narrow window the tracker steps aside while it is open.
      await tapMapCentre(page);
      await expectLayout(page, 'selection panel');
      expect((await scrollToEnd(selection(page).locator('[data-scroll="select"]'))).atEnd).toBe(true);
      await expectLayout(page, 'selection panel scrolled');
      if (layout === 'narrow') await expect(page.locator('.hud-building')).toBeHidden();
      await selection(page).locator('.hud-close').click();
      await expect(selection(page)).toBeHidden();
      await expect(page.locator('.hud-building')).toBeVisible();
    });
  }
}

for (const lang of LANGS) {
  test(`one season: orders by hex and by member, the end of the season, the report, an empty plan again, in ${lang}`, async ({ page }) => {
    test.slow();
    await openFixture(page, 'early', lang);
    const none = text('ui.plan.no_order', lang);

    // By hex.
    await tapMapCentre(page);
    await tile(page, 'shem').click();
    await selection(page).locator('.order-row[data-possible="true"]').first().click();
    await expect(selection(page).locator('.order-row[aria-pressed="true"]')).toHaveCount(1);
    await selection(page).locator('.hud-close').click();
    await expect(selection(page)).toBeHidden();

    // By member, from the suggested places.
    await orderByMember(page, 'ham');
    await expect.poll(() => tileOrder(page, 'shem')).not.toContain(none);
    await expect.poll(() => tileOrder(page, 'ham')).not.toContain(none);
    await expectLayout(page, 'family with orders');

    // End the season (the question about the members without an order first), then read the report to its end.
    const before = await page.locator('.hud-season-chip').getAttribute('aria-label');
    await page.locator('.hud-end').click();
    await expect(page.locator('.hud-confirm .foot-text').first()).toBeVisible();
    await expectLayout(page, 'the question before the end');
    await page.locator('.hud-confirm .btn-primary').click();
    const report = dialog(page, 'report');
    await expect(report).toBeVisible();
    await expect(report.locator('.report-lines li').first()).toBeVisible();
    await expectLayout(page, 'report');
    expect((await scrollToEnd(report.locator('.sheet-body'))).atEnd).toBe(true);
    await expectLayout(page, 'report read to its end');
    await expect(report.locator('.btn-primary')).toBeVisible();
    await report.locator('.btn-primary').click();
    await expect(page.locator('.overlay')).toBeHidden();
    expect(await page.locator('.hud-season-chip').getAttribute('aria-label')).not.toBe(before);

    // The next season's plan is empty again.
    for (const member of ['noah', 'noah_wife', 'shem', 'shem_wife', 'ham', 'ham_wife', 'japheth', 'japheth_wife']) {
      expect(await tileOrder(page, member)).toContain(none);
    }
  });

  test(`the report's texts, marks and links can be read to the end, in ${lang}`, async ({ page }) => {
    await openFixture(page, 'early', lang);
    await openSeason(page);
    await page.locator('#worship-format').selectOption({ index: 1 });
    await endSeason(page);
    const report = dialog(page, 'report');
    await expect(report).toBeVisible();
    await expect(report.locator('.text-panel')).not.toHaveCount(0);
    expect((await scrollToEnd(report.locator('.sheet-body'))).atEnd).toBe(true);
    // Each panel carries the mark exactly when the item it shows (found by its title) is unchecked.
    for (const panel of await report.locator('.text-panel').all()) {
      const id = contentIdShowing(lang, (await panel.locator('.text-title').textContent()) ?? '', ['event', 'worship', 'response']);
      await expect(panel.locator('.check-mark'), `the mark on the panel of ${id}`).toHaveCount(markCount([id]));
    }
    await expect(report.locator('.text-panel .text-link').last()).toBeVisible();
    await expect(report.locator('.text-panel .text-link').last()).toHaveAttribute('href', /^https:\/\/wol\.jw\.org\//);
    await expectLayout(page, 'report with a text panel');
  });

  test(`the menu, the notes, the skills and the design open from the strip and close again, in ${lang}`, async ({ page }) => {
    await openFixture(page, 'midgame', lang);
    for (const [entry, screen, back] of [
      ['menu', '.aside-title', '[data-role="back"]'],
      ['notes', '.aside-notes', '[data-role="back"]'],
      ['skills', '.aside-skills', '[data-role="back"]'],
    ] as const) {
      await openFromStrip(page, entry);
      await expect(page.locator(screen)).toBeVisible();
      await expect(page.locator('.play-screen')).toBeHidden();
      await page.locator(`${screen} ${back}`).click();
      await expect(page.locator('.play-screen')).toBeVisible();
      await expect(page.locator(screen)).toHaveCount(0);
    }
    await page.locator('[data-focus="design"]').click();
    await expect(page.locator('.design-screen')).toBeVisible();
    await page.locator('.step-back').click();
    await expect(page.locator('.play-screen')).toBeVisible();
    await expect(map(page)).toHaveAttribute('data-map-ready', '1');
  });
}

test('the earlier years are reached through the "more" card, and there is no earlier-years button in the strip', async ({ page }) => {
  await openFixture(page, 'midgame');
  await expect(page.locator('.hud-buttons [data-focus="years"]')).toHaveCount(0);
  await page.locator('[data-focus="more"]').click();
  await page.locator('[data-focus="more-years"]').click();
  await expect(page.locator('.aside-restore')).toBeVisible();
});

test('the layout is named, and what it folds away is behind the "more" card', async ({ page }) => {
  await openFixture(page, 'midgame');
  const layout = await layoutOf(page);
  const width = page.viewportSize()?.width ?? 0;
  expect(layout).toBe(width >= 700 ? 'mid' : 'narrow');
  await expect(page.locator('[data-focus="season"]')).toBeVisible();
  await expect(page.locator('.hud-plan')).toHaveCount(0);
  await expect(page.locator('.chip-text b')).toBeVisible();
  await expect(page.locator('.chip-text i')).toBeHidden();
  if (layout === 'mid') {
    await expect(page.locator('.hud-buttons [data-focus="skills"]')).toBeVisible();
    await expect(page.locator('.hud-buttons [data-focus="notes"]')).toBeVisible();
    await page.locator('[data-focus="more"]').click();
    await expect(page.locator('[data-focus="more-skills"]')).toHaveCount(0);
    await expect(page.locator('[data-focus="more-menu"]')).toBeVisible();
  } else {
    await expect(page.locator('.hud-buttons [data-focus="skills"]')).toHaveCount(0);
    await expect(page.locator('.hud-buttons [data-focus="notes"]')).toHaveCount(0);
    await page.locator('[data-focus="more"]').click();
    for (const entry of ['more-skills', 'more-notes', 'more-menu']) await expect(page.locator(`[data-focus="${entry}"]`)).toBeVisible();
  }
  await expectLayout(page, 'the more card');
  await page.keyboard.press('Escape');
  await expect(page.locator('.popover')).toBeHidden();
  await expect(page.locator('[data-focus="more"]')).toBeFocused();
});

test('the numbers of the strip and the unity word never break across lines in the narrow layouts, also with a wide font', async ({ page }) => {
  for (const lang of LANGS) {
    await openFixture(page, 'late', lang);
    if (await page.locator('.overlay').isVisible()) await page.locator('.dialog .btn-primary').click();
    const lines = (): Promise<string[]> =>
      page.evaluate(() => {
        const out: string[] = [];
        for (const node of document.querySelectorAll<HTMLElement>('.hud-top .hud-num, .hud-unity b, .chip-text b, .chip-text i')) {
          if (node.getBoundingClientRect().width === 0) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const rows = new Set([...range.getClientRects()].map((r) => Math.round(r.top / 4))).size;
          if (rows > 1) out.push(`"${node.textContent}" is on ${rows} lines`);
        }
        return out;
      });
    expect(await lines(), lang).toEqual([]);
    expect(await withWideFont(page, lines), `${lang}, wide font`).toEqual([]);
  }
});

test('a new plan keeps rest days and says that no evening is planned; the line about rest comes when rest is turned off', async ({ page }) => {
  await openFixture(page, 'early', 'en');
  const lines = await openPlanLines(page);
  const risks = lines.locator('.fact-risk');
  await expect(risks).toHaveCount(1);
  for (const line of await risks.allInnerTexts()) expect(line).not.toMatch(/\d/);
  await expectLayout(page, 'the plan with one line');
  await page.locator('#worship-format').selectOption({ index: 3 });
  await expect(risks).toHaveCount(0);
  await page.locator('[data-focus="rest"]').click();
  await expect(risks).toHaveCount(1);
  await expectLayout(page, 'the plan with the line about rest');
});

for (const lang of LANGS) {
  test(`the compass covers nothing and nothing covers it, with each card open in turn and the panels, in ${lang}`, async ({ page }) => {
    await openFixture(page, 'midgame', lang);
    if (await page.locator('.overlay').isVisible()) await readAndClose(page);
    expect(await compassClashesEverywhere(page, 'turn')).toEqual([]);
  });
}
