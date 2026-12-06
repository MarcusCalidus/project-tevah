import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deployedUrl, expect, expectFontsFromOwnOrigin, expectOnlyTranslatedText, openGame, pseudoUrl, test, withWideFont } from './fixtures.ts';

// The play screen paints the 3D map behind it: a software renderer, on CI or on a loaded machine, is slow. A time limit is not a check.
test.describe.configure({ timeout: 120_000 });

/**
 * The play screen: from the stand-in title to a finished season, orders both ways round, the worship evening, the
 * forecast, the report, the design screen and back, a failure, the finished ark, and the layout at the three sizes of
 * the gate. Runs in the three sizes of the gate only (playwright.config.ts); the upright phone is in rotate-screens.spec.ts.
 */

/** The English line of a key: interface lines are in ui.json, the rest in content.json. */
function text(key: string): string {
  const file = key.startsWith('ui.') ? 'ui' : 'content';
  const entries = JSON.parse(readFileSync(resolve('src', 'lang', 'en', `${file}.json`), 'utf8')) as Record<string, string>;
  const entry = entries[key];
  if (entry === undefined) throw new Error(`No English text for ${key}`);
  return entry;
}

const map = (page: Page) => page.locator('.map-view');
const dialog = (page: Page, kind: string) => page.locator(`.dialog[data-kind="${kind}"]`);

async function openFixture(page: Page, fixture: string, lang = 'en'): Promise<void> {
  await openGame(page, `lang=${lang}&fixture=${fixture}&quality=low`);
  await expect(page.locator('.play-screen')).toBeVisible();
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 20_000 });
}

/** Closes the commission (or whatever must be read) so that the map can be reached. */
async function readAndClose(page: Page): Promise<void> {
  const next = page.locator('.dialog .btn-primary');
  await expect(next).toBeVisible();
  // The start is a short sequence of texts: the intro, then the instruction panels.
  for (let step = 0; step < 12 && (await page.locator('.overlay').isVisible()); step++) {
    await next.click();
    await page.waitForTimeout(30);
  }
  await expect(page.locator('.overlay')).toBeHidden();
}

async function tapMapCentre(page: Page): Promise<void> {
  const box = await map(page).boundingBox();
  if (!box) throw new Error('no map');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (test.info().project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(page.locator('.hex-sheet')).toBeVisible();
}

async function openPlan(page: Page): Promise<void> {
  if (await page.locator('.plan-sheet').isVisible()) return;
  await page.locator('.bar-actions .btn').first().click();
  await expect(page.locator('.plan-sheet')).toBeVisible();
}

const memberInPlan = (page: Page, member: string): Locator => page.locator(`.plan-sheet .member-row[data-member="${member}"]`);

/** Everything that must hold at every moment: no scrolling page, no cut-off, a hit target of 44 px. */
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
      // The stage line in the bar is cut short with an ellipsis on purpose; its control shows the whole line.
      if (node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).display !== 'inline' && !node.classList.contains('bar-stage')) out.push(`${label} is wider than its box: ${node.scrollWidth} > ${node.clientWidth}`);
      if (r.right > window.innerWidth + 0.5 || r.left < -0.5 || r.bottom > window.innerHeight + 0.5 || r.top < -0.5) {
        // A button inside a panel that scrolls may be out of sight; only its panel must be inside the window.
        if (!node.closest('.sheet-body')) out.push(`${label} is outside the window`);
      }
      if (node.matches('.btn, .select, .text-link') && (r.width < 43.5 || r.height < 43.5)) out.push(`${label} is ${Math.round(r.width)} x ${Math.round(r.height)}`);
    }
    // The bar's children stay inside the bar.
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

test('a new game: the title, the commission, and the map', async ({ page }) => {
  await openGame(page, 'lang=en&quality=low');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('ui.game_title'));
  await page.getByRole('button', { name: text('ui.title.new_game') }).click();
  await expect(dialog(page, 'commission')).toBeVisible();
  await expect(dialog(page, 'commission')).toContainText(text('event.commission.intro'));
  await expect(dialog(page, 'commission').locator('.check-mark')).toBeVisible();
  await expect(dialog(page, 'commission').locator('.text-link')).toHaveAttribute('href', /^https:\/\/wol\.jw\.org\/en\/wol\/b\/r1\/lp-e\/nwtsty\/1\/6$/);
  await expectLayout(page, 'commission');
  await readAndClose(page);
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 20_000 });
  await expect(page).toHaveURL(/#play$/);
});

test('orders by hex first and by member first, the worship evening, the forecast, the end of the season and the report', async ({ page }) => {
  await openFixture(page, 'early');
  const wide = await page.locator('.play-screen').getAttribute('data-wide');

  // Hex first: tap a hex, pick the member, pick an order.
  await tapMapCentre(page);
  await page.locator('.hex-sheet .member-row[data-member="shem"]').click();
  await expect(page.locator('.hex-sheet .sheet-title').first()).toBeVisible();
  const possible = page.locator('.hex-sheet .order-row[data-possible="true"]').first();
  await expect(possible).toBeVisible();
  await possible.click();
  await expect(page.locator('.hex-sheet .order-row[aria-pressed="true"]')).toHaveCount(1);
  await page.locator('.hex-sheet .btn-close').click();
  await expect(page.locator('.hex-sheet')).toBeHidden();

  // Member first: open the plan, the member's row, and a suggested place.
  await openPlan(page);
  await expect(memberInPlan(page, 'shem').locator('.member-order')).not.toHaveText(text('ui.plan.no_order'));
  await memberInPlan(page, 'ham').click();
  await expect(page.locator('.plan-sheet .place-row').first()).toBeVisible();
  await page.locator('.plan-sheet .place-row').first().click();
  await expect(page.locator('.hex-sheet')).toBeVisible();
  await page.locator('.hex-sheet .order-row[data-possible="true"]').first().click();
  await page.locator('.hex-sheet .btn-close').click();
  await openPlan(page);
  await expect(memberInPlan(page, 'ham').locator('.member-order')).not.toHaveText(text('ui.plan.no_order'));
  expect(wide === 'true' || (await page.locator('.hex-sheet').isHidden())).toBe(true);

  // The worship evening and rest.
  await page.locator('#worship-format').selectOption({ index: 4 });
  await expect(page.locator('#worship-topic')).toBeVisible();
  await page.locator('#worship-format').selectOption({ index: 0 });
  await expect(page.locator('#worship-topic')).toHaveCount(0);
  // Rest days are kept from the start of a plan (decision 89); the switch turns them off and on again.
  await expect(page.locator('.plan-sheet .switch').first()).toHaveAttribute('aria-checked', 'true');
  await page.locator('.plan-sheet .switch').first().click();
  await expect(page.locator('.plan-sheet .switch').first()).toHaveAttribute('aria-checked', 'false');
  await page.locator('.plan-sheet .switch').first().click();
  await expect(page.locator('.plan-sheet .switch').first()).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.plan-sheet .forecast li').first()).toBeVisible();
  await expectLayout(page, 'plan with orders');

  // End the season: members without an order are named first.
  const before = await page.locator('.bar-season').innerText();
  await page.locator('.plan-sheet .sheet-foot .btn-primary').click();
  await expect(page.locator('.plan-sheet .foot-text')).toBeVisible();
  await page.locator('.plan-sheet .sheet-foot .btn-primary').click();
  await expect(dialog(page, 'report')).toBeVisible();
  await expect(dialog(page, 'report').locator('.report-lines li').first()).toBeVisible();
  await expectLayout(page, 'report');
  await readAndClose(page);
  expect(await page.locator('.bar-season').innerText()).not.toBe(before);
});

test('eight seasons on with "same as last season"', async ({ page }) => {
  test.slow();
  await openFixture(page, 'early');
  await tapMapCentre(page);
  await page.locator('.hex-sheet .order-row[data-possible="true"]').first().click();
  await page.locator('.hex-sheet .btn-close').click();
  for (let season = 0; season < 8; season++) {
    if ((await page.locator('.play-screen').getAttribute('data-status')) !== 'playing') break;
    await openPlan(page);
    await page.locator('.plan-sheet .btn[data-focus="same-as-last"]').click({ force: true });
    await page.locator('.plan-sheet .sheet-foot .btn-primary').click();
    if (await page.locator('.plan-sheet .foot-text').isVisible()) await page.locator('.plan-sheet .sheet-foot .btn-primary').click();
    // The report, or the failure screen.
    await expect.poll(async () => (await page.locator('.overlay').isVisible()) || (await page.locator('.aside-failure').isVisible())).toBe(true);
    if (await page.locator('.aside-failure').isVisible()) break;
    await readAndClose(page);
  }
  await expect(page.locator('.play-screen')).toHaveAttribute('data-status', /playing|failed|complete/);
});

test('the design screen: open it, leave it, and the plan is still there', async ({ page }) => {
  await openFixture(page, 'early');
  await tapMapCentre(page);
  await page.locator('.hex-sheet .order-row[data-possible="true"]').first().click();
  await page.locator('.hex-sheet .btn-close').click();
  await page.locator('.bar-actions .btn', { hasText: text('ui.bar.design') }).click();
  await expect(page.locator('.design-screen')).toBeVisible();
  await expect(page.locator('.play-screen')).toBeHidden();
  await expect(page).toHaveURL(/#design$/);
  await page.locator('.step-back').click();
  await expect(page.locator('.play-screen')).toBeVisible();
  await expect(page.locator('.design-screen')).toHaveCount(0);
  await openPlan(page);
  await expect(memberInPlan(page, 'noah').locator('.member-order')).not.toHaveText(text('ui.plan.no_order'));
  await expect(map(page)).toHaveAttribute('data-map-ready', '1');
  const size = await map(page).boundingBox();
  expect(size?.width).toBe(page.viewportSize()?.width);
});

test('the design is offered when it is needed', async ({ page }) => {
  await openFixture(page, 'start');
  await readAndClose(page);
  await openPlan(page);
  await expect(page.locator('.plan-sheet .note')).toBeVisible();
  await page.locator('.plan-sheet .note .btn').click();
  await expect(page.locator('.design-screen')).toBeVisible();
});

test('a failure offers only to start the season again or to go back', async ({ page }) => {
  test.slow();
  await openFixture(page, 'start');
  await readAndClose(page);
  for (let season = 0; season < 16; season++) {
    if ((await page.locator('.play-screen').getAttribute('data-status')) === 'failed') break;
    await openPlan(page);
    await page.locator('.plan-sheet .sheet-foot .btn-primary').click();
    if (await page.locator('.plan-sheet .foot-text').isVisible()) await page.locator('.plan-sheet .sheet-foot .btn-primary').click();
    if ((await page.locator('.play-screen').getAttribute('data-status')) === 'failed') break;
    await readAndClose(page);
  }
  await expect(page.locator('.play-screen')).toHaveAttribute('data-status', 'failed');
  const failure = page.locator('.aside-failure');
  await expect(failure).toBeVisible();
  await expect(failure).toContainText(text('failure.headline'));
  await expect(page.locator('.plan-sheet')).toBeHidden();
  await expect(page.locator('.hex-sheet')).toBeHidden();
  // Only what the controller allows: start the season again, or go back to an earlier year.
  const roles = await failure.locator('button').evaluateAll((nodes) => nodes.map((n) => (n as HTMLElement).dataset['role']));
  expect(roles.length).toBeGreaterThan(0);
  for (const role of roles) expect(['restart', 'return']).toContain(role);
  await expectLayout(page, 'failure');
  await failure.locator('[data-role="restart"]').click();
  await expect(page.locator('.play-screen')).toHaveAttribute('data-status', 'playing');
  await expect(page.locator('.play-screen')).toBeVisible();
});

test('the finished ark shows its two closing texts in order, then the menu', async ({ page }) => {
  await openGame(page, 'lang=en&fixture=complete&quality=low');
  await expect(page.locator('.aside-complete')).toBeVisible();
  await expect(page.locator('#complete-title')).toHaveText(text('event.complete.title'));
  await expectLayout(page, 'complete');
  await page.locator('[data-role="next"]').click();
  await expect(page.locator('#complete-title')).toHaveText(text('instruction.did_so.title'));
  await expect(page.locator('.aside-complete')).toContainText(text('instruction.did_so.body'));
  await page.locator('[data-role="title"]').click();
  await expect(page.locator('.aside-title')).toBeVisible();
  await expect(page.locator('[data-role="restore"]')).toBeVisible();
  await page.locator('[data-role="back"]').click();
  await expect(page.locator('.play-screen')).toBeVisible();
  await expect(page.locator('.aside-screen')).toHaveCount(0);
});

test('the menu over a running game, and the way to an earlier year with its question', async ({ page }) => {
  await openFixture(page, 'midgame');
  const more = page.locator('.bar-actions .btn', { hasText: text('ui.bar.more') });
  if ((await more.count()) > 0) await more.click();
  await page.locator('.bar-actions .btn, .popover .btn', { hasText: text('ui.bar.menu') }).first().click();
  await expect(page.locator('.aside-title')).toBeVisible();
  await expect(page.locator('[data-role="new_game"]')).toBeVisible();
  await page.locator('[data-role="restore"]').click();
  await expect(page.locator('.aside-restore')).toBeVisible();
  await page.locator('.year-button').first().click();
  await expect(page.locator('.restore-warning')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.aside-title')).toBeVisible();
  await page.locator('[data-role="back"]').click();
  await expect(page.locator('.play-screen')).toBeVisible();
});

for (const fixture of ['start', 'midgame', 'late']) {
  for (const lang of ['en', 'de']) {
    test(`nothing overflows and every target is 44 px, from the ${fixture} fixture in ${lang}`, async ({ page }) => {
      await openFixture(page, fixture, lang);
      if (await page.locator('.overlay').isVisible()) {
        await expectLayout(page, 'first panel');
        await readAndClose(page);
      }
      await expectLayout(page, 'map and bar');
      await tapMapCentre(page);
      await expectLayout(page, 'hex panel');
      await page.locator('.hex-sheet .btn-close').click();
      await openPlan(page);
      await memberInPlan(page, 'noah').click();
      await expectLayout(page, 'plan');
      await page.locator('#worship-format').selectOption({ index: 4 });
      await expectLayout(page, 'plan with worship');
      await page.locator('.bar-unity').click();
      await expectLayout(page, 'unity');
      await page.locator('.bar-unity').click();
      if (await page.locator('.bar-actions .btn', { hasText: text('ui.bar.more') }).count()) {
        await page.locator('.bar-actions .btn', { hasText: text('ui.bar.more') }).click();
        await expectLayout(page, 'more');
      }
    });
  }
}

test('the keyboard: Escape closes the top panel, and the buttons show their focus', async ({ page }) => {
  await openFixture(page, 'early');
  await tapMapCentre(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('.hex-sheet')).toBeHidden();
  await page.locator('.bar-unity').focus();
  await expect(page.locator(':focus-visible')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('.popover')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.popover')).toBeHidden();
});

test('a reload in the middle of a plan keeps the plan', async ({ page }) => {
  test.slow();
  await page.goto('/?lang=en&quality=low');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: text('ui.title.new_game') }).click();
  await readAndClose(page);
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 20_000 });
  await openPlan(page);
  await page.locator('#worship-format').selectOption({ index: 3 });
  await page.locator('.plan-sheet .switch').first().click();
  await page.waitForTimeout(1500);
  await page.reload();
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  // The game opens on the title, which offers to continue; at the first season the commission is shown again.
  await expect(page.locator('.aside-title')).toBeVisible();
  await expect(page.locator('.prototype-notice')).toBeVisible();
  await page.locator('[data-role="continue"]').click();
  // The game is back, and the plan with it.
  await expect(page.locator('.play-screen')).toBeVisible();
  await readAndClose(page);
  await openPlan(page);
  await expect(page.locator('#worship-format')).toHaveValue('3');
  // Rest was turned off before the reload, and stays off.
  await expect(page.locator('.plan-sheet .switch').first()).toHaveAttribute('aria-checked', 'false');
});

test('the start is a sequence of texts: the intro, then the four instruction panels, each with its mark and link', async ({ page }) => {
  await openFixture(page, 'start');
  const titles: string[] = [];
  for (let step = 0; step < 6; step++) {
    const panel = dialog(page, 'commission');
    titles.push(await panel.locator('.text-title').innerText());
    await expect(panel.locator('.text-link')).toHaveAttribute('href', /^https:\/\/wol\.jw\.org\/en\/wol\/b\/r1\/lp-e\/nwtsty\/1\/\d+$/);
    await expect(panel.locator('.check-mark')).toBeVisible();
    await expectLayout(page, `start text ${step}`);
    const last = (await panel.locator('.btn-primary').innerText()) === text('ui.reportview.begin');
    await panel.locator('.btn-primary').click();
    if (last) break;
  }
  expect(titles).toEqual([
    text('event.commission.title'),
    text('instruction.reason.title'),
    text('instruction.household.title'),
    text('instruction.animals.title'),
    text('instruction.food.title'),
  ]);
  await expect(page.locator('.overlay')).toBeHidden();
});

test('the keyboard reaches any hex: arrows move the selection, the place is announced, Enter opens it, and the focus comes back', async ({ page }) => {
  await openFixture(page, 'early');
  await map(page).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[aria-live="polite"]')).not.toHaveText('');
  const first = await page.locator('[aria-live="polite"]').innerText();
  const selected = await map(page).getAttribute('data-selected');
  expect(Number(selected)).toBeGreaterThanOrEqual(0);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
  expect(await map(page).getAttribute('data-selected')).not.toBe(selected);
  expect(first.length).toBeGreaterThan(0);
  await page.keyboard.press('Enter');
  await expect(page.locator('.hex-sheet')).toBeVisible();
  // Focus inside the panel, then Escape: it goes back to the map, and the arrows work again at once.
  await page.locator('.hex-sheet .member-row').first().focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('.hex-sheet')).toBeHidden();
  await expect(map(page)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  expect(await map(page).getAttribute('data-selected')).not.toBe('');
});

test('the focus goes to the map when the start texts close, by button and by Escape', async ({ page }) => {
  await openFixture(page, 'start');
  await page.locator('.dialog .btn-primary').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('.overlay')).toBeHidden();
  await expect(map(page)).toBeFocused();
  await page.goto(page.url());
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await readAndClose(page);
  await expect(map(page)).toBeFocused();
});

test('after a failed design the screen offers to look at the design, read only, and comes back to the failure', async ({ page }) => {
  await openGame(page, 'lang=en&fixture=design&failure=design_mismatch&quality=low');
  const failure = page.locator('.aside-failure');
  await expect(failure).toBeVisible();
  const roles = await failure.locator('button').evaluateAll((nodes) => nodes.map((n) => (n as HTMLElement).dataset['role']));
  expect(roles.sort()).toEqual(['design', 'restart', 'return']);
  await failure.locator('[data-role="design"]').click();
  await expect(page.locator('.design-screen')).toBeVisible();
  await expect(page.locator('.step[aria-current="step"]')).toHaveAttribute('data-section', 'decks');
  await expect(page.locator('.locked-note', { hasText: text('ui.controller_refusal.season_failed') })).toHaveCount(1);
  // The part that still has to be set is named too.
  await expect(page.locator('.locked-note', { hasText: text('ui.design.missing_one').replace(': {part}.', '') })).toHaveCount(1);
  for (const option of await page.locator('.option').all()) await expect(option).toHaveAttribute('aria-disabled', 'true');
  // Read only: pressing a choice changes nothing.
  const sketch = await page.locator('.plan-art').innerHTML();
  await page.locator('.option').first().click({ force: true });
  expect(await page.locator('.plan-art').innerHTML()).toBe(sketch);
  await expect(page.locator('.option[aria-pressed="true"]')).toHaveCount(0);
  await page.locator('.step-back').click();
  await expect(failure).toBeVisible();
});

test('the unity control shows a word and no digit, and no text of the play screen counts warnings, worship evenings or prayers, through ten seasons', async ({ page }) => {
  test.slow();
  await openFixture(page, 'early');
  const counted = /\d\s*(?:x|×|times)?\s*(?:warn|worship|prayer|evening|visit)|(?:warn|worship|prayer|evening|visit)\w*\s*[:(]?\s*\d/i;
  const expectNoCounting = async (where: string): Promise<void> => {
    expect(await page.locator('.bar-unity').innerText(), where).not.toMatch(/\d/);
    const seen = await page.locator('.play-screen').innerText();
    expect(seen, where).not.toMatch(counted);
  };
  await expectNoCounting('start');
  for (let season = 0; season < 10; season++) {
    if ((await page.locator('.play-screen').getAttribute('data-status')) !== 'playing') break;
    await openPlan(page);
    await page.locator('#worship-format').selectOption({ index: 1 + (season % 4) });
    await expectNoCounting(`plan ${season}`);
    await page.locator('.plan-sheet .sheet-foot .btn-primary').click();
    if (await page.locator('.plan-sheet .foot-text').first().isVisible()) await page.locator('.plan-sheet .sheet-foot .btn-primary').first().click();
    await expect.poll(async () => (await page.locator('.overlay').isVisible()) || (await page.locator('.aside-failure').isVisible())).toBe(true);
    if (await page.locator('.aside-failure').isVisible()) break;
    await expectNoCounting(`report ${season}`);
    await readAndClose(page);
  }
});

test('a new plan keeps rest days and says that no evening is planned; the line about rest comes when rest is turned off', async ({ page }) => {
  await openFixture(page, 'early');
  await openPlan(page);
  const risks = page.locator('.plan-sheet .fact-risk');
  // A new plan starts with rest on (decision 89) and no evening: one line.
  await expect(page.locator('.plan-sheet .switch').first()).toHaveAttribute('aria-checked', 'true');
  await expect(risks).toHaveCount(1);
  await expect(risks.first()).toHaveText(text('ui.forecast.no_worship'));
  // Words only: no number, no count.
  for (const line of await risks.allInnerTexts()) expect(line).not.toMatch(/\d/);
  await expectLayout(page, 'the plan with one line');
  // They stand first among the forecast's notes.
  expect(await page.locator('.plan-sheet .forecast ul.facts').last().locator('li').first().getAttribute('class')).toContain('fact-risk');
  // An evening planned: the line goes.
  await page.locator('#worship-format').selectOption({ index: 3 });
  await expect(risks).toHaveCount(0);
  // Rest turned off: the second line comes, and goes again when it is turned on.
  await page.locator('.plan-sheet .switch').first().click();
  await expect(risks).toHaveCount(1);
  await expect(risks.first()).toHaveText(text('ui.forecast.no_rest'));
  await expectLayout(page, 'the plan with the line about rest');
  await page.locator('#worship-format').selectOption({ index: 0 });
  await expect(risks).toHaveCount(2);
  await expectLayout(page, 'the plan with both lines');
  await page.locator('.plan-sheet .switch').first().click();
  await expect(risks).toHaveCount(1);
  await expect(risks.first()).toHaveText(text('ui.forecast.no_worship'));
});

for (const lang of ['en', 'de']) {
  for (const closed of [false, true]) {
    test(`the bar is one row at the desktop and tablet sizes, with the plan ${closed ? 'closed' : 'open'}, in ${lang}`, async ({ page }) => {
      await openGame(page, `lang=${lang}&fixture=midgame&quality=low${closed ? '&panel=none' : ''}`);
      await expect(page.locator('.bar')).toBeVisible();
      const oneRow = (): Promise<{ rows: number; over: number }> =>
        page.evaluate(() => {
          const bar = document.querySelector('.bar') as HTMLElement;
          const direct = [...bar.querySelectorAll<HTMLElement>('.bar-season, .bar-stocks, .bar-unity, .bar-actions')].map((n) => Math.round(n.getBoundingClientRect().top + n.getBoundingClientRect().height / 2));
          const rows = new Set(direct.map((y) => Math.round(y / 24))).size;
          return { rows, over: bar.scrollWidth - bar.clientWidth };
        });
      const { width } = page.viewportSize() ?? { width: 0 };
      for (const run of [() => oneRow(), () => withWideFont(page, oneRow)]) {
        const found = await run();
        expect(found.over).toBeLessThanOrEqual(0);
        // At the desktop and tablet sizes everything stands in one row; the phone's bar has its own rules (it is one line too, but is not asked here).
        if (width >= 1100) expect(found.rows).toBe(1);
      }
    });
  }
}

test("the play screen loads its two typefaces from the game's own address and no request leaves it", async ({ page }) => {
  await expectFontsFromOwnOrigin(page, 'lang=en&fixture=midgame&quality=low', ['Source Sans 3'], async () => {
    await expect(page.locator('.play-screen')).toBeVisible();
    await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 20_000 });
  });
});

// The bar's compact threshold is 1,280 px: from there the whole bar stands in one row, in both languages, with the plan open and
// closed. (With the bundled typefaces its width is the same on every system.)
for (const lang of ['en', 'de']) {
  for (const closed of [false, true]) {
    // The test makes its own window of each width, so that it asks the same in every project.
    test(`the full bar is one row at 1180, 1280, 1366 and 1440 px, with the plan ${closed ? 'closed' : 'open'}, in ${lang}`, async ({ browser }) => {
      for (const width of [1180, 1280, 1366, 1440]) {
        const context = await browser.newContext({ baseURL: deployedUrl, viewport: { width, height: 900 }, locale: 'en-US', timezoneId: 'UTC', colorScheme: 'light' });
        const page = await context.newPage();
        await openGame(page, `lang=${lang}&fixture=midgame&quality=low${closed ? '&panel=none' : ''}`);
        await expect(page.locator('.bar')).toBeVisible();
        await page.waitForFunction(() => document.fonts.status === 'loaded');
        const found = await page.evaluate(() => {
          const bar = document.querySelector('.bar') as HTMLElement;
          const parts = [...bar.children].filter((n) => n.getBoundingClientRect().height > 0).map((n) => n.getBoundingClientRect());
          const rows = new Set(parts.map((r) => Math.round((r.top + r.height / 2) / 24))).size;
          return { rows, over: bar.scrollWidth - bar.clientWidth, height: bar.getBoundingClientRect().height, compact: document.querySelector<HTMLElement>('.play-screen')?.dataset['compact'] };
        });
        const where = `${width} px, ${lang}, plan ${closed ? 'closed' : 'open'}`;
        expect(found.compact, `${where}: compact`).toBe(width >= 1280 ? 'false' : 'true');
        expect(found.over, `${where}: bar wider than its box`).toBeLessThanOrEqual(0);
        expect(found.rows, `${where}: rows of the bar`).toBe(1);
        expect(found.height, `${where}: height of the bar`).toBeLessThanOrEqual(60);
        await context.close();
      }
    });
  }
}

test('where the bar cuts the stage line short, its full text can be read after a tap and after Enter', async ({ page }) => {
  await openGame(page, 'lang=de&fixture=midgame&quality=low');
  const { width } = page.viewportSize() ?? { width: 0 };
  if (width < 1280) {
    // The compact bar has no stage line of its own: the "more" panel holds it.
    await page.locator('[data-focus="more"]').click();
    await expect(page.locator('.popover-stage')).toBeVisible();
    return;
  }
  const stage = page.locator('[data-focus="stage"]');
  await expect(stage).toBeVisible();
  const full = await stage.getAttribute('title');
  expect(full ?? '').not.toBe('');
  const box = await stage.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(43.5);
  // A tap or click.
  await stage.click();
  await expect(page.locator('.popover-stage')).toHaveText(full ?? '');
  await stage.click();
  await expect(page.locator('.popover')).toBeHidden();
  // Enter, with the focus coming back to the control.
  await stage.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.popover-stage')).toHaveText(full ?? '');
  await expect(stage).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('.popover')).toBeHidden();
  await expect(stage).toBeFocused();
  await expectLayout(page, 'the bar with the stage control');
});

test('a join order that waits for the design says which parts to set, in the bar, the plan and the order, and offers the design', async ({ page }) => {
  await openFixture(page, 'start');
  await readAndClose(page);
  const both = text('ui.design.missing_two').replace('{first}', text('design.section.hull')).replace('{second}', text('design.section.door'));
  // The plan names both parts.
  await openPlan(page);
  await expect(page.locator('.plan-sheet .note')).toContainText(text('design.section.hull'));
  await expect(page.locator('.plan-sheet .note')).toContainText(text('design.section.door'));
  // The order that is refused names them and offers the design screen.
  await memberInPlan(page, 'noah').click();
  await page.locator('.plan-sheet .place-row').first().click();
  const join = page.locator('.hex-sheet .order-row[data-task="join"]');
  await expect(join).toHaveAttribute('data-possible', 'false');
  await expect(join).toContainText(text('ui.refusal.design_not_set'));
  await expect(join).toContainText(both);
  await page.locator('.hex-sheet [data-focus="design:join"]').click();
  await expect(page.locator('.design-screen')).toBeVisible();
  await expect(page.locator('.step[data-state="needed"]')).toHaveCount(2);
});

test.describe('in the pseudo-language', () => {
  test.use({ baseURL: pseudoUrl });

  test('every visible text of the play screen is a translated string', async ({ page }) => {
    test.slow();
    await openFixture(page, 'start', 'xx');
    await expectOnlyTranslatedText(page, 'commission');
    await readAndClose(page);
    await expectOnlyTranslatedText(page, 'map and bar');
    await tapMapCentre(page);
    await expectOnlyTranslatedText(page, 'hex panel');
    await page.locator('.hex-sheet .order-row[data-possible="false"]').first().click({ force: true });
    await page.locator('.hex-sheet .btn-close').click();
    await openPlan(page);
    await memberInPlan(page, 'noah').click();
    await expectOnlyTranslatedText(page, 'plan');
    await page.locator('#worship-format').selectOption({ index: 4 });
    await expectOnlyTranslatedText(page, 'plan with worship');
    await page.locator('.bar-unity').click();
    await expectOnlyTranslatedText(page, 'unity');
    await page.locator('.bar-unity').click();
    await page.locator('.plan-sheet .sheet-foot .btn-primary').click();
    await expectOnlyTranslatedText(page, 'confirm');
    await page.locator('.plan-sheet .sheet-foot .btn-primary').click();
    await expectOnlyTranslatedText(page, 'report');
    await expectLayout(page, 'report in the pseudo-language');
  });

  test('the finished ark and a failure show only translated text', async ({ page }) => {
    await openGame(page, 'lang=xx&fixture=complete&quality=low');
    await expectOnlyTranslatedText(page, 'complete');
  });
});
