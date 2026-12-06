import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, openGame, test, withWideFont } from './fixtures.ts';

// The play screen paints the 3D map behind it: a software renderer, on CI or on a loaded machine, is slow. A time limit is not a check.
test.describe.configure({ timeout: 120_000 });

/**
 * The play screen on an upright tablet (820 x 1180), in a narrow desktop window (500 x 800) and in an iPad's Slide
 * Over (320 x 1180): the projects `tablet-portrait`, `desktop-narrow` and `tablet-slide-over` (playwright.config.ts).
 * The bar, the map and the buttons, the plan, orders by member and by hex, the worship control and the forecast, the
 * end of the season, the report read to its end, the hex panel, and the menu, the notes, the skills and the design
 * opened from the bar; one whole season. In English and German, from the `early` and `midgame` fixtures.
 */
type Lang = 'en' | 'de';
const LANGS: readonly Lang[] = ['en', 'de'];
const FIXTURES = ['early', 'midgame'] as const;

/** The line of a key in a language: interface lines are in ui.json, the rest in content.json. */
function text(key: string, lang: Lang = 'en'): string {
  const file = key.startsWith('ui.') ? 'ui' : 'content';
  const entries = JSON.parse(readFileSync(resolve('src', 'lang', lang, `${file}.json`), 'utf8')) as Record<string, string | [string, string]>;
  const entry = entries[key];
  if (entry === undefined) throw new Error(`No ${lang} text for ${key}`);
  return typeof entry === 'string' ? entry : entry[0];
}

const map = (page: Page) => page.locator('.map-view');

async function open(page: Page, fixture: string, lang: Lang): Promise<void> {
  await openGame(page, `lang=${lang}&fixture=${fixture}&quality=low`);
  await expect(page.locator('.play-screen')).toBeVisible();
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 30_000 });
}

async function tapMapCentre(page: Page): Promise<void> {
  const box = await map(page).boundingBox();
  if (!box) throw new Error('no map');
  const x = box.x + box.width / 2;
  const y = box.y + box.height * 0.6;
  if (test.info().project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(page.locator('.hex-sheet')).toBeVisible();
}

async function openPlan(page: Page): Promise<void> {
  if (!(await page.locator('.plan-sheet').isVisible())) await page.locator('[data-focus="plan-toggle"]').click();
  await expect(page.locator('.plan-sheet')).toBeVisible();
}

const memberInPlan = (page: Page, member: string): Locator => page.locator(`.plan-sheet .member-row[data-member="${member}"]`);

/** What must hold at every moment: no scrolling page, nothing cut off or outside the window, a hit target of 44 px. */
async function expectLayout(page: Page, where: string): Promise<void> {
  const measure = (): Promise<string[]> => page.evaluate(() => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) out.push(`page scrolls sideways: ${root.scrollWidth} > ${root.clientWidth}`);
    if (root.scrollHeight > root.clientHeight) out.push(`page scrolls: ${root.scrollHeight} > ${root.clientHeight}`);
    const visible = (node: Element): boolean => {
      const r = node.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      for (let n: Element | null = node; n; n = n.parentElement) if (getComputedStyle(n).display === 'none') return false;
      return true;
    };
    for (const node of document.querySelectorAll<HTMLElement>('.bar, .sheet, .dialog, .popover, .banner, .sheet-head, .sheet-foot, .sheet-body, .btn, .select, .text-link, .cell')) {
      if (!visible(node)) continue;
      const r = node.getBoundingClientRect();
      const label = `${node.className} "${(node.textContent ?? '').slice(0, 24)}"`;
      if (node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).display !== 'inline') out.push(`${label} is wider than its box: ${node.scrollWidth} > ${node.clientWidth}`);
      if (r.right > window.innerWidth + 0.5 || r.left < -0.5 || r.bottom > window.innerHeight + 0.5 || r.top < -0.5) {
        if (!node.closest('.sheet-body')) out.push(`${label} is outside the window`);
      }
      if (node.matches('.btn, .select, .text-link') && (r.width < 43.5 || r.height < 43.5)) out.push(`${label} is ${Math.round(r.width)} x ${Math.round(r.height)}`);
    }
    const bar = document.querySelector('.bar');
    if (bar) {
      const b = bar.getBoundingClientRect();
      for (const child of bar.querySelectorAll<HTMLElement>('.bar-season, .bar-stocks, .bar-unity, .bar-stage, .bar-actions, .bar-saving')) {
        const r = child.getBoundingClientRect();
        if (r.right > b.right + 0.5 || r.bottom > b.bottom + 0.5) out.push(`bar child ${child.className} sticks out`);
      }
    }
    return out;
  });
  expect(await measure(), where).toEqual([]);
  // The same with a wide font (Linux, Android and Windows have wider ones than a Mac's).
  expect(await withWideFont(page, measure), `${where}, wide font`).toEqual([]);
}

/** Scrolls a panel that scrolls inside itself to its end, and says whether it moved. */
async function scrollToEnd(panel: Locator): Promise<{ scrollable: boolean; atEnd: boolean }> {
  return panel.evaluate((node) => {
    const scrollable = node.scrollHeight > node.clientHeight + 1;
    node.scrollTo({ top: node.scrollHeight });
    return { scrollable, atEnd: node.scrollTop + node.clientHeight >= node.scrollHeight - 1 };
  });
}

for (const fixture of FIXTURES) {
  for (const lang of LANGS) {
    test(`the bar, the map, the plan and the hex panel fit, from the ${fixture} fixture in ${lang}`, async ({ page }) => {
      await open(page, fixture, lang);
      await expect(page.locator('.bar')).toBeVisible();
      await expect(page.locator('.bar-stocks')).toBeVisible();
      await expect(page.locator('.bar-unity')).toBeVisible();
      await expect(page.locator('.bar-actions .btn').first()).toBeVisible();
      await expectLayout(page, 'bar and map');

      // The plan opens and scrolls inside itself; the worship control and the forecast are in it, and End season stays in view.
      await openPlan(page);
      await expectLayout(page, 'plan');
      await expect(page.locator('.plan-sheet .sheet-foot .btn-primary')).toBeVisible();
      const body = page.locator('.plan-sheet .sheet-body');
      const moved = await scrollToEnd(body);
      expect(moved.atEnd).toBe(true);
      await expect(page.locator('#worship-format')).toBeAttached();
      await page.locator('#worship-format').scrollIntoViewIfNeeded();
      await expect(page.locator('#worship-format')).toBeVisible();
      await page.locator('.plan-sheet .forecast').scrollIntoViewIfNeeded();
      await expect(page.locator('.plan-sheet .forecast li').first()).toBeVisible();
      await page.locator('#worship-format').selectOption({ index: 4 });
      await expect(page.locator('#worship-topic')).toBeVisible();
      await expectLayout(page, 'plan with the worship topic');
      await page.locator('[data-focus="plan-toggle"]').click();
      await expect(page.locator('.plan-sheet')).toBeHidden();

      // The hex panel opens for a tapped hex and closes again.
      await tapMapCentre(page);
      await expectLayout(page, 'hex panel');
      expect((await scrollToEnd(page.locator('.hex-sheet .sheet-body'))).atEnd).toBe(true);
      await expectLayout(page, 'hex panel scrolled');
      await page.locator('.hex-sheet .btn-close').click();
      await expect(page.locator('.hex-sheet')).toBeHidden();
    });
  }
}

for (const lang of LANGS) {
  test(`one season: orders by hex and by member, the end of the season, the report, an empty plan again, in ${lang}`, async ({ page }) => {
    test.slow();
    await open(page, 'early', lang);
    const none = text('ui.plan.no_order', lang);

    // By hex.
    await tapMapCentre(page);
    await page.locator('.hex-sheet .member-row[data-member="shem"]').click();
    await page.locator('.hex-sheet .order-row[data-possible="true"]').first().click();
    await expect(page.locator('.hex-sheet .order-row[aria-pressed="true"]')).toHaveCount(1);
    await page.locator('.hex-sheet .btn-close').click();
    await expect(page.locator('.hex-sheet')).toBeHidden();

    // By member, from the suggested places.
    await openPlan(page);
    await expect(memberInPlan(page, 'shem').locator('.member-order')).not.toHaveText(none);
    await memberInPlan(page, 'ham').click();
    await page.locator('.plan-sheet .place-row').first().click();
    await expect(page.locator('.hex-sheet')).toBeVisible();
    await page.locator('.hex-sheet .order-row[data-possible="true"]').first().click();
    await page.locator('.hex-sheet .btn-close').click();
    await openPlan(page);
    await expect(memberInPlan(page, 'ham').locator('.member-order')).not.toHaveText(none);
    await expectLayout(page, 'plan with orders');

    // End the season (the question about the members without an order first), then read the report to its end.
    const before = await page.locator('.bar-season').innerText();
    await page.locator('.plan-sheet .sheet-foot .btn-primary').click();
    await expect(page.locator('.plan-sheet .foot-text').first()).toBeVisible();
    await expectLayout(page, 'the question before the end');
    await page.locator('.plan-sheet .sheet-foot .btn-primary').click();
    const report = page.locator('.dialog[data-kind="report"]');
    await expect(report).toBeVisible();
    await expect(report.locator('.report-lines li').first()).toBeVisible();
    await expectLayout(page, 'report');
    expect((await scrollToEnd(report.locator('.sheet-body'))).atEnd).toBe(true);
    await expectLayout(page, 'report read to its end');
    await expect(report.locator('.btn-primary')).toBeVisible();
    await report.locator('.btn-primary').click();
    await expect(page.locator('.overlay')).toBeHidden();
    expect(await page.locator('.bar-season').innerText()).not.toBe(before);

    // The next season's plan is empty again.
    await openPlan(page);
    for (const member of ['noah', 'noah_wife', 'shem', 'shem_wife', 'ham', 'ham_wife', 'japheth', 'japheth_wife']) {
      await expect(memberInPlan(page, member).locator('.member-order')).toHaveText(none);
    }
  });

  test(`the report's texts, marks and links can be read to the end, in ${lang}`, async ({ page }) => {
    await open(page, 'early', lang);
    await openPlan(page);
    await page.locator('#worship-format').selectOption({ index: 1 });
    await page.locator('.plan-sheet .sheet-foot .btn-primary').click();
    await page.locator('.plan-sheet .sheet-foot .btn-primary').click();
    const report = page.locator('.dialog[data-kind="report"]');
    await expect(report).toBeVisible();
    await expect(report.locator('.text-panel')).not.toHaveCount(0);
    expect((await scrollToEnd(report.locator('.sheet-body'))).atEnd).toBe(true);
    await expect(report.locator('.text-panel .check-mark').last()).toBeVisible();
    await expect(report.locator('.text-panel .text-link').last()).toBeVisible();
    await expect(report.locator('.text-panel .text-link').last()).toHaveAttribute('href', /^https:\/\/wol\.jw\.org\//);
    await expectLayout(page, 'report with a text panel');
  });

  test(`the menu, the notes, the skills and the design open from the bar and close again, in ${lang}`, async ({ page }) => {
    await open(page, 'midgame', lang);
    const more = page.locator('[data-focus="more"]');
    for (const [entry, screen, back] of [
      ['more-menu', '.aside-title', '[data-role="back"]'],
      ['more-notes', '.aside-notes', '[data-role="back"]'],
      ['more-skills', '.aside-skills', '[data-role="back"]'],
    ] as const) {
      await more.click();
      await expectLayout(page, `the more panel before ${entry}`);
      await page.locator(`[data-focus="${entry}"]`).click();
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

test('a new plan keeps rest days and says that no evening is planned; the line about rest comes when rest is turned off', async ({ page }) => {
  await open(page, 'early', 'en');
  await openPlan(page);
  const risks = page.locator('.plan-sheet .fact-risk');
  await expect(risks).toHaveCount(1);
  for (const line of await risks.allInnerTexts()) expect(line).not.toMatch(/\d/);
  await page.locator('.plan-sheet .forecast').scrollIntoViewIfNeeded();
  await expectLayout(page, 'the plan with one line');
  await page.locator('#worship-format').selectOption({ index: 3 });
  await expect(risks).toHaveCount(0);
  await page.locator('.plan-sheet .switch').first().click();
  await expect(risks).toHaveCount(1);
  await expectLayout(page, 'the plan with the line about rest');
});
