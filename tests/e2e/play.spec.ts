import type { Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deployedUrl, expect, expectFontsFromOwnOrigin, expectOnlyTranslatedText, openGame, pseudoUrl, test, withWideFont } from './fixtures.ts';
import { brokenWordsUnder, dialog, expectLayout, expectMiddleFree, map, openFixture, openPlanLines, openSeason, orderByMember, readAndClose, scrollToEnd, selection, tapMapCentre, text, tile, tileOrder } from './hud-helpers.ts';

// The play screen paints the 3D map behind it: a software renderer, on CI or on a loaded machine, is slow. A time limit is not a check.
test.describe.configure({ timeout: 120_000 });

/**
 * The play screen: from the stand-in title to a finished season, orders both ways round (a hex first, a member first),
 * the worship evening, the forecast, the report, the design screen and back, a failure, the finished ark, and the layout at the
 * three sizes of the gate. Runs in the three sizes of the gate only (playwright.config.ts); the upright phone is in
 * rotate-screens.spec.ts and the upright tablet and the narrow windows are in play-narrow.spec.ts.
 */

/** Ends the season by the round button, answering the question about members without an order. */
async function endSeason(page: Page): Promise<void> {
  await page.locator('.hud-end').click();
  const confirm = page.locator('.hud-confirm .btn-primary');
  if (await confirm.isVisible()) await confirm.click();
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

  // Hex first: tap a hex, choose the member by the tile, pick an order.
  await tapMapCentre(page);
  await tile(page, 'shem').click();
  await expect(selection(page).locator('.sel-name h3')).toHaveText(text('member.shem'));
  const possible = selection(page).locator('.order-row[data-possible="true"]').first();
  await expect(possible).toBeVisible();
  await possible.click();
  await expect(selection(page).locator('.order-row[aria-pressed="true"]')).toHaveCount(1);
  await expect.poll(() => tileOrder(page, 'shem')).not.toContain(text('ui.plan.no_order'));
  await selection(page).locator('.hud-close').click();
  await expect(selection(page)).toBeHidden();

  // Member first: the tile, a suggested place, an order there.
  await orderByMember(page, 'ham');
  await expect.poll(() => tileOrder(page, 'ham')).not.toContain(text('ui.plan.no_order'));
  await expect(page.locator('.hud-select')).toHaveCount(0);

  // The worship evening and rest.
  await openSeason(page);
  await page.locator('#worship-format').selectOption({ index: 4 });
  await expect(page.locator('#worship-topic')).toBeVisible();
  await page.locator('#worship-format').selectOption({ index: 0 });
  await expect(page.locator('#worship-topic')).toHaveCount(0);
  // Rest days are kept from the start of a plan (decision 89); the switch turns them off and on again.
  const rest = page.locator('[data-focus="rest"]');
  await expect(rest).toHaveAttribute('aria-checked', 'true');
  await rest.click();
  await expect(rest).toHaveAttribute('aria-checked', 'false');
  await rest.click();
  await expect(rest).toHaveAttribute('aria-checked', 'true');
  await expect((await openPlanLines(page)).locator('li.fact').first()).toBeVisible();
  await expectLayout(page, 'plan with orders');

  // End the season: members without an order are named first.
  const before = await page.locator('.hud-season-chip').getAttribute('aria-label');
  await page.locator('.hud-end').click();
  await expect(page.locator('.hud-confirm .foot-text').first()).toBeVisible();
  await page.locator('.hud-confirm .btn-primary').click();
  await expect(dialog(page, 'report')).toBeVisible();
  await expect(dialog(page, 'report').locator('.report-lines li').first()).toBeVisible();
  await expectLayout(page, 'report');
  await readAndClose(page);
  expect(await page.locator('.hud-season-chip').getAttribute('aria-label')).not.toBe(before);
  // The report can be opened again from its notice.
  await page.locator('[data-focus="notice-report"]').click();
  await expect(dialog(page, 'report')).toBeVisible();
  await readAndClose(page);
});

test('eight seasons on with "same as last season"', async ({ page }) => {
  test.slow();
  await openFixture(page, 'early');
  await tapMapCentre(page);
  await selection(page).locator('.order-row[data-possible="true"]').first().click();
  await selection(page).locator('.hud-close').click();
  for (let season = 0; season < 8; season++) {
    if ((await page.locator('.play-screen').getAttribute('data-status')) !== 'playing') break;
    await openSeason(page);
    await page.locator('[data-focus="same-as-last"]').click({ force: true });
    await endSeason(page);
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
  await selection(page).locator('.order-row[data-possible="true"]').first().click();
  await selection(page).locator('.hud-close').click();
  await page.locator('[data-focus="design"]').click();
  await expect(page.locator('.design-screen')).toBeVisible();
  await expect(page.locator('.play-screen')).toBeHidden();
  await expect(page).toHaveURL(/#design$/);
  await page.locator('.step-back').click();
  await expect(page.locator('.play-screen')).toBeVisible();
  await expect(page.locator('.design-screen')).toHaveCount(0);
  await expect.poll(() => tileOrder(page, 'noah')).not.toContain(text('ui.plan.no_order'));
  await expect(map(page)).toHaveAttribute('data-map-ready', '1');
  const size = await map(page).boundingBox();
  expect(size?.width).toBe(page.viewportSize()?.width);
});

test('the design is offered when it is needed: by the tracker card, which names the parts still to set', async ({ page }) => {
  await openFixture(page, 'start');
  await readAndClose(page);
  const card = page.locator('.hud-building');
  await expect(card).toContainText(text('design.section.hull'));
  await expect(card).toContainText(text('ui.plan.open_design'));
  await card.click();
  await expect(page.locator('.design-screen')).toBeVisible();
});

test('a failure offers only to start the season again or to go back', async ({ page }) => {
  test.slow();
  await openFixture(page, 'start');
  await readAndClose(page);
  for (let season = 0; season < 16; season++) {
    if ((await page.locator('.play-screen').getAttribute('data-status')) === 'failed') break;
    await endSeason(page);
    if ((await page.locator('.play-screen').getAttribute('data-status')) === 'failed') break;
    await readAndClose(page);
  }
  await expect(page.locator('.play-screen')).toHaveAttribute('data-status', 'failed');
  const failure = page.locator('.aside-failure');
  await expect(failure).toBeVisible();
  await expect(failure).toContainText(text('failure.headline'));
  // Nothing of the plan stands over the map any more.
  await expect(page.locator('.hud-select')).toHaveCount(0);
  await expect(page.locator('.hud-end')).toHaveCount(0);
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
  await page.locator('[data-focus="menu"]').click();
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
  for (const lang of ['en', 'de'] as const) {
    test(`nothing overflows, every target is 44 px and the middle of the map is free, from the ${fixture} fixture in ${lang}`, async ({ page }) => {
      await openFixture(page, fixture, lang);
      if (await page.locator('.overlay').isVisible()) {
        await expectLayout(page, 'first panel');
        await readAndClose(page);
      }
      await expectLayout(page, 'map and strip');
      await expectMiddleFree(page, 'map and strip');
      await tapMapCentre(page);
      await expectLayout(page, 'selection panel with a hex');
      await selection(page).locator('.hud-close').click();
      await tile(page, 'noah').click();
      await expectLayout(page, 'a member chosen');
      await selection(page).locator('.hud-close').click();
      await openSeason(page);
      await page.locator('#worship-format').selectOption({ index: 4 });
      await expectLayout(page, 'this season with a topic');
      await page.locator('[data-focus="unity"]').click();
      await expectLayout(page, 'unity');
      await page.locator('[data-focus="unity"]').click();
      await page.locator('.hud-end').click();
      await expectLayout(page, 'the question before the end');
    });
  }
}

test('the keyboard: Escape closes the top panel, and the buttons show their focus', async ({ page }) => {
  await openFixture(page, 'early');
  await tapMapCentre(page);
  await page.keyboard.press('Escape');
  await expect(selection(page)).toBeHidden();
  await page.locator('[data-focus="unity"]').focus();
  await expect(page.locator(':focus-visible')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('.popover')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.popover')).toBeHidden();
  await expect(page.locator('[data-focus="unity"]')).toBeFocused();
});

test('every control of the screen is reached by the keyboard, in the order of the screen: strip, tracker, family, then the right column', async ({ page }) => {
  await openFixture(page, 'midgame');
  const seen: string[] = [];
  await map(page).focus();
  for (let step = 0; step < 60; step++) {
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['focus'] ?? '');
    if (focus && !seen.includes(focus)) seen.push(focus);
  }
  // On a wide window "this season" stands open; where it is folded into a card, the round button that opens it is a tab stop instead.
  const full = (await page.locator('.play-screen').getAttribute('data-layout')) === 'full';
  const season = full ? ['same-as-last', 'worship-format', 'rest'] : ['season'];
  const order = ['stock:logs', 'unity', 'design', 'skills', 'notes', 'menu', 'building', 'learning', 'tile:noah', 'tile:japheth_wife', ...season, 'end-season'];
  for (const needed of order) expect(seen, `Tab reaches ${needed}`).toContain(needed);
  // And in that order: each stop comes after the one before it.
  expect(seen.filter((stop) => order.includes(stop)), 'the order of the stops').toEqual(order);
});

test('a reload in the middle of a plan keeps the plan', async ({ page }) => {
  test.slow();
  await page.goto('/?lang=en&quality=low');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: text('ui.title.new_game') }).click();
  await readAndClose(page);
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 20_000 });
  await openSeason(page);
  await page.locator('#worship-format').selectOption({ index: 3 });
  await page.locator('[data-focus="rest"]').click();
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
  await openSeason(page);
  await expect(page.locator('#worship-format')).toHaveValue('3');
  // Rest was turned off before the reload, and stays off.
  await expect(page.locator('[data-focus="rest"]')).toHaveAttribute('aria-checked', 'false');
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
  await expect(selection(page)).toBeVisible();
  // Focus inside the panel, then Escape: it goes back to the map, and the arrows work again at once.
  await selection(page).locator('.order-row').first().focus();
  await page.keyboard.press('Escape');
  await expect(selection(page)).toBeHidden();
  await expect(map(page)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  expect(await map(page).getAttribute('data-selected')).not.toBe('');
});

test('a tile opens the selection panel, and the focus goes back to the tile when the panel closes', async ({ page }) => {
  await openFixture(page, 'early');
  await tile(page, 'ham').focus();
  await page.keyboard.press('Enter');
  await expect(selection(page)).toBeVisible();
  await expect(selection(page).locator('.sel-name h3')).toHaveText(text('member.ham'));
  await expect(tile(page, 'ham')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(selection(page)).toBeHidden();
  await expect(tile(page, 'ham')).toBeFocused();
  await expect(tile(page, 'ham')).toHaveAttribute('aria-pressed', 'false');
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
    expect(await page.locator('.hud-unity').innerText(), where).not.toMatch(/\d/);
    const seen = await page.locator('.play-screen').innerText();
    expect(seen, where).not.toMatch(counted);
  };
  await expectNoCounting('start');
  for (let season = 0; season < 10; season++) {
    if ((await page.locator('.play-screen').getAttribute('data-status')) !== 'playing') break;
    await openSeason(page);
    await page.locator('#worship-format').selectOption({ index: 1 + (season % 4) });
    await expectNoCounting(`plan ${season}`);
    await endSeason(page);
    await expect.poll(async () => (await page.locator('.overlay').isVisible()) || (await page.locator('.aside-failure').isVisible())).toBe(true);
    if (await page.locator('.aside-failure').isVisible()) break;
    await expectNoCounting(`report ${season}`);
    await readAndClose(page);
  }
});

test('a new plan keeps rest days and says that no evening is planned; the line about rest comes when rest is turned off', async ({ page }) => {
  await openFixture(page, 'early');
  const lines = await openPlanLines(page);
  const risks = lines.locator('.fact-risk');
  const rest = page.locator('[data-focus="rest"]');
  // A new plan starts with rest on (decision 89) and no evening: one line.
  await expect(rest).toHaveAttribute('aria-checked', 'true');
  await expect(risks).toHaveCount(1);
  await expect(risks.first()).toHaveText(text('ui.forecast.no_worship'));
  // Words only: no number, no count.
  for (const line of await risks.allInnerTexts()) expect(line).not.toMatch(/\d/);
  await expectLayout(page, 'the plan with one line');
  // They stand first among the plan's lines.
  expect(await lines.locator('li').first().getAttribute('class')).toContain('fact-risk');
  // An evening planned: the line goes.
  await page.locator('#worship-format').selectOption({ index: 3 });
  await expect(risks).toHaveCount(0);
  // Rest turned off: the second line comes, and goes again when it is turned on.
  await rest.click();
  await expect(risks).toHaveCount(1);
  await expect(risks.first()).toHaveText(text('ui.forecast.no_rest'));
  await expectLayout(page, 'the plan with the line about rest');
  await page.locator('#worship-format').selectOption({ index: 0 });
  await expect(risks).toHaveCount(2);
  await expectLayout(page, 'the plan with both lines');
  await rest.click();
  await expect(risks).toHaveCount(1);
  await expect(risks.first()).toHaveText(text('ui.forecast.no_worship'));
});

test('the round end button says what is still to do, counts only members without an order, and is ready when nothing is left', async ({ page }) => {
  test.slow();
  await openFixture(page, 'start');
  await readAndClose(page);
  const end = page.locator('.hud-end');
  const idle = (n: number): string => text('ui.hud.end_idle').replace('{count}', String(n));
  // Eight members without an order: the label says so, with that one number and nothing else.
  await expect(end).toHaveAttribute('data-state', 'idle');
  await expect(end.locator('.label')).toHaveText(idle(8));
  // A press asks first, naming what is open; "Keep planning" leaves everything as it was, and nothing was ended.
  const turn = await page.locator('.play-screen').getAttribute('data-turn');
  await end.click();
  await expect(page.locator('.hud-confirm')).toBeVisible();
  await expect(page.locator('.hud-confirm')).toContainText(text('ui.plan.confirm_idle').replace('{count}', '8'));
  await expect(page.locator('.hud-confirm [data-focus="confirm-design"]')).toBeVisible();
  await page.locator('[data-focus="keep-planning"]').click();
  await expect(page.locator('.hud-confirm')).toHaveCount(0);
  await expect(page.locator('.play-screen')).toHaveAttribute('data-turn', turn ?? '');
  await orderByMember(page, 'noah');
  await expect(end.locator('.label')).toHaveText(idle(7));
  for (const member of ['noah_wife', 'shem', 'shem_wife', 'ham', 'ham_wife', 'japheth', 'japheth_wife']) await orderByMember(page, member);
  // Everyone has an order: the first frame waits for its design, so that is what is left.
  await expect(end).toHaveAttribute('data-state', 'design');
  await expect(end.locator('.label')).toHaveText(text('ui.hud.end_design'));
  expect(await end.locator('.label').innerText()).not.toMatch(/\d/);
  await expectLayout(page, 'the end button asking for the design');
  // The label is a state, not a command: a press asks, names the parts of the design, and offers the way to it beside ending anyway.
  await end.click();
  const confirm = page.locator('.hud-confirm');
  await expect(confirm).toBeVisible();
  await expect(confirm.locator('.foot-text').first()).toContainText(text('design.section.hull'));
  await expectLayout(page, 'the question about the design');
  await page.locator('[data-focus="confirm-design"]').click();
  await expect(page.locator('.design-screen')).toBeVisible();
  await page.locator('.design-screen').getByRole('button', { name: text('ui.play.back_to_map') }).first().click();
  await expect(page.locator('.play-screen')).toBeVisible();
  // The question is still there on the way back; "End the season" ends it.
  await expect(page.locator('.hud-confirm')).toBeVisible();
  await page.locator('[data-focus="end-season"]').click();
  await expect(dialog(page, 'report')).toBeVisible();
});

test('the end button asks for the evening, then reads "End season" once an evening is planned', async ({ page }) => {
  test.slow();
  await openFixture(page, 'midgame');
  const end = page.locator('.hud-end');
  for (const member of ['noah', 'noah_wife', 'shem', 'shem_wife', 'ham', 'ham_wife', 'japheth', 'japheth_wife']) await orderByMember(page, member);
  await expect(end).toHaveAttribute('data-state', 'worship');
  await expect(end.locator('.label')).toHaveText(text('ui.hud.end_worship'));
  // A press asks first: no evening is planned; the way to the evening's choice stands beside ending anyway.
  await end.click();
  await expect(page.locator('.hud-confirm')).toContainText(text('ui.forecast.no_worship'));
  await expect(page.locator('[data-focus="end-season"]')).toBeVisible();
  await page.locator('[data-focus="confirm-evening"]').click();
  await expect(page.locator('.hud-confirm')).toHaveCount(0);
  await expect(page.locator('#worship-format')).toBeFocused();
  await expect(end).toHaveAttribute('data-state', 'worship');
  await openSeason(page);
  await page.locator('#worship-format').selectOption({ index: 3 });
  await expect(end).toHaveAttribute('data-state', 'ready');
  await expect(end.locator('.label')).toHaveText(text('ui.plan.end_season'));
  // Nothing is asked when the season ends with every member given an order and in no danger: the report comes at once.
  await end.click();
  await expect(page.locator('.hud-confirm')).toHaveCount(0);
});

test('without an evening, ending the season anyway ends it', async ({ page }) => {
  test.slow();
  await openFixture(page, 'midgame');
  for (const member of ['noah', 'noah_wife', 'shem', 'shem_wife', 'ham', 'ham_wife', 'japheth', 'japheth_wife']) await orderByMember(page, member);
  const turn = Number(await page.locator('.play-screen').getAttribute('data-turn'));
  await page.locator('.hud-end').click();
  await expect(page.locator('.hud-confirm')).toBeVisible();
  await page.locator('[data-focus="end-season"]').click();
  await expect(dialog(page, 'report')).toBeVisible();
  expect(Number(await page.locator('.play-screen').getAttribute('data-turn'))).toBeGreaterThan(turn);
});

test('a tile is a soft-cornered square with a small order picture at its corner: not round, with no ring or halo round the head', async ({ page }) => {
  await openFixture(page, 'midgame');
  const found = await page.evaluate(() => {
    const out: string[] = [];
    const tiles = [...document.querySelectorAll<HTMLElement>('.hud-family .tile')];
    if (tiles.length !== 8) out.push(`${tiles.length} tiles`);
    for (const node of tiles) {
      const r = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      const radius = parseFloat(style.borderTopLeftRadius);
      if (style.borderTopLeftRadius.includes('%')) out.push('a tile has a percentage radius');
      if (radius >= r.width / 2 - 1) out.push(`a tile is round (${radius} of ${r.width})`);
      if (radius <= 0) out.push('a tile has square corners');
      if (Math.abs(r.width - r.height) > 1) out.push('a tile is not square');
      if (style.outlineStyle !== 'none' && style.outlineWidth !== '0px' && document.activeElement !== node) out.push('a tile has an outline');
      // Nothing round inside the portrait, and nothing behind the head but the flat tile.
      for (const inner of node.querySelectorAll<SVGElement | HTMLElement>('.tile-face *')) {
        const tag = inner.tagName.toLowerCase();
        if (tag === 'circle') out.push('a circle in a portrait');
        if (tag === 'ellipse' && inner.getAttribute('class')?.includes('halo')) out.push('a halo');
      }
      const face = node.querySelector('.tile-face');
      if (!face || getComputedStyle(face).borderRadius.includes('50%')) out.push('the portrait face is round');
      // The order's picture sits at the corner, away from the head (the middle half of the tile).
      const badge = node.querySelector<HTMLElement>('.badge');
      if (!badge) out.push('no badge');
      else {
        const b = badge.getBoundingClientRect();
        const cx = (b.left + b.width / 2 - r.left) / r.width;
        const cy = (b.top + b.height / 2 - r.top) / r.height;
        if (cx < 0.7 || cy < 0.7) out.push(`the badge is near the head (${cx.toFixed(2)}, ${cy.toFixed(2)})`);
      }
      for (const pseudo of ['::before', '::after'] as const) {
        const content = getComputedStyle(node, pseudo).content;
        const shape = getComputedStyle(node, pseudo).borderRadius;
        if (content !== 'none' && content !== 'normal' && shape.includes('50%')) out.push('a round mark on a tile');
      }
    }
    return out;
  });
  expect(found).toEqual([]);
});

test('every tile carries a sign on its badge: the dashed square for no order, the order\'s own picture for an order', async ({ page }) => {
  await openFixture(page, 'early');
  const signs = (): Promise<string[]> => page.locator('.hud-family .tile .badge').evaluateAll((nodes) => nodes.map((n) => (n.querySelector('svg.glyph') ? n.querySelector('svg.glyph')?.innerHTML ?? '' : '')));
  const before = await signs();
  expect(before).toHaveLength(8);
  for (const sign of before) expect(sign.length, 'a badge without a sign').toBeGreaterThan(10);
  // Without an order every badge shows the same sign, and it is the dashed one.
  expect(new Set(before).size).toBe(1);
  expect(before[0]).toContain('glyph-dashed');
  await orderByMember(page, 'ham');
  const after = await signs();
  for (const sign of after) expect(sign.length, 'a badge without a sign').toBeGreaterThan(10);
  expect(after[4]).not.toBe(before[4]);
  expect(after[4]).not.toContain('glyph-dashed');
  expect(after.filter((sign) => sign.includes('glyph-dashed'))).toHaveLength(7);
});

test('every tile shows its rendered portrait from the game\'s own files, the drawn bust stays only as the fallback, and nothing round lies behind a head', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await openFixture(page, 'midgame');
  const own = new URL(page.url()).origin;
  const pictures = page.locator('.hud-family .tile .portrait-picture');
  await expect(pictures).toHaveCount(8);
  for (const img of await pictures.all()) {
    await expect.poll(() => img.evaluate((node) => (node as HTMLImageElement).complete && (node as HTMLImageElement).naturalWidth)).toBe(256);
  }
  expect(requests.filter((url) => /portraits\//.test(url)).every((url) => new URL(url).origin === own)).toBe(true);
  expect(requests.filter((url) => /portraits\//.test(url)).length).toBeGreaterThan(0);
  // The picture has taken the bust's place; the face of a tile is a soft square, and the picture fills it.
  const found = await page.evaluate(() => {
    const out: string[] = [];
    for (const tile of document.querySelectorAll<HTMLElement>('.hud-family .tile')) {
      const face = tile.querySelector<HTMLElement>('.tile-face');
      const img = tile.querySelector<HTMLImageElement>('.portrait-picture');
      const bust = tile.querySelector<SVGElement>('svg.portrait-bust');
      if (!face || !img) { out.push('no picture'); continue; }
      if (bust && getComputedStyle(bust).display !== 'none') out.push('the bust shows beside the picture');
      const f = face.getBoundingClientRect();
      const i = img.getBoundingClientRect();
      if (Math.abs(f.width - i.width) > 1 || Math.abs(f.height - i.height) > 1) out.push('the picture does not fill the face');
      if (getComputedStyle(face).borderRadius.includes('50%')) out.push('a round face');
      // The order badge lies at the corner, away from the head (the head stands in the upper middle of the picture).
      const b = tile.querySelector<HTMLElement>('.badge')?.getBoundingClientRect();
      if (b) {
        const cx = (b.left + b.width / 2 - f.left) / f.width;
        const cy = (b.top + b.height / 2 - f.top) / f.height;
        if (cx < 0.7 || cy < 0.7) out.push('the badge is near the head');
      }
    }
    return out;
  });
  expect(found).toEqual([]);
});

test('the tracker has two cards: what is being built with its progress and years in words, and what is being learned', async ({ page }) => {
  await openFixture(page, 'midgame');
  const building = page.locator('.hud-building');
  const learning = page.locator('.hud-learning');
  await expect(building).toBeVisible();
  await expect(learning).toBeVisible();
  await expect(building).toContainText(text('ui.hud.building'));
  await expect(learning).toContainText(text('ui.hud.learning'));
  // The figures the card shows are the progress bar's: "{built} of {amount} in place".
  const figures = (await building.locator('.figs').innerText()).match(/(\d[\d.,]*)\D+(\d[\d.,]*)/);
  expect(figures).not.toBeNull();
  const built = Number((figures?.[1] ?? '0').replace(/[.,]/g, ''));
  const amount = Number((figures?.[2] ?? '1').replace(/[.,]/g, ''));
  const now = Number(await building.locator('[role="progressbar"]').getAttribute('aria-valuenow'));
  expect(Math.abs(now - Math.round((built / amount) * 100))).toBeLessThanOrEqual(1);
  // The forecast's years, in words (a sentence, not a bar).
  await expect(building.locator('.years')).toHaveText(/\S/);
  // A tap opens the design screen or the skills.
  await learning.click();
  await expect(page.locator('.aside-skills')).toBeVisible();
  await page.locator('.aside-skills [data-role="back"]').click();
  await building.click();
  await expect(page.locator('.design-screen')).toBeVisible();
});

test('the report of the last season can be opened again from its notice at the edge, which is not there before a season has ended', async ({ page }) => {
  await openFixture(page, 'start');
  await readAndClose(page);
  await expect(page.locator('.hud-notice')).toHaveCount(0);
  await endSeason(page);
  await readAndClose(page);
  const notice = page.locator('[data-focus="notice-report"]');
  await expect(notice).toBeVisible();
  // It slides in over half a second; the layout is judged once it has arrived.
  await expect.poll(() => notice.evaluate((node) => getComputedStyle(node).opacity)).toBe('1');
  await page.waitForTimeout(150);
  await expectLayout(page, 'a notice');
  await notice.click();
  await expect(dialog(page, 'report')).toBeVisible();
  await readAndClose(page);
  await expect(notice).toBeVisible();
});

for (const lang of ['en', 'de'] as const) {
  test(`the numbers of the strip and the unity word never break across lines, also with a wide font, in ${lang}`, async ({ page }) => {
    await openFixture(page, 'late', lang);
    if (await page.locator('.overlay').isVisible()) await readAndClose(page);
    const lines = (): Promise<string[]> =>
      page.evaluate(() => {
        const out: string[] = [];
        for (const node of document.querySelectorAll<HTMLElement>('.hud-top .hud-num, .hud-unity b, .chip-text b, .chip-text i, .hud-building .figs')) {
          if (node.getBoundingClientRect().width === 0) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const rows = new Set([...range.getClientRects()].map((r) => Math.round(r.top / 4))).size;
          if (rows > 1) out.push(`"${node.textContent}" is on ${rows} lines`);
        }
        return out;
      });
    expect(await lines()).toEqual([]);
    expect(await withWideFont(page, lines)).toEqual([]);
    // There are numbers and a word to look at: six stocks and the unity word.
    expect(await page.locator('.hud-top .hud-stock .hud-num').count()).toBe(6);
    await expect(page.locator('.hud-unity b')).not.toHaveText('');
  });
}

for (const lang of ['en', 'de'] as const) {
  test(`the year in the strip is never cut or covered, with a year of one, two or three digits, with a notice open beside the strip, also with a wide font, in ${lang}`, async ({ page }) => {
    // The `late` fixture has the report notice at the edge; the year's text is changed in the page to try one, two and three digits.
    await openFixture(page, 'late', lang);
    if (await page.locator('.overlay').isVisible()) await readAndClose(page);
    await expect(page.locator('.hud-notice').first()).toBeVisible();
    const probe = (year: string): Promise<string[]> =>
      page.evaluate((text) => {
        const out: string[] = [];
        const chip = document.querySelector<HTMLElement>('.hud-season-chip');
        const word = chip?.querySelector<HTMLElement>('.chip-text b');
        if (!chip || !word) return ['no year chip'];
        word.textContent = text;
        const c = chip.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(word);
        const rows = new Set([...range.getClientRects()].map((r) => Math.round(r.top / 4))).size;
        const w = range.getBoundingClientRect();
        if (rows > 1) out.push(`"${text}" is on ${rows} lines`);
        if (w.right > c.right + 0.5 || w.left < c.left - 0.5) out.push(`"${text}" reaches outside its chip`);
        if (chip.scrollWidth > chip.clientWidth + 1) out.push(`the chip is cut: ${chip.scrollWidth} > ${chip.clientWidth}`);
        // Nothing lies over the year: the piece at its middle belongs to the chip.
        const at = document.elementFromPoint(w.left + w.width / 2, w.top + w.height / 2);
        if (!at || !chip.contains(at)) out.push(`"${text}" is covered by ${at?.className ?? 'nothing'}`);
        // The notices hang under the strip, never over it.
        const strip = document.querySelector('.hud-top')?.getBoundingClientRect();
        for (const notice of document.querySelectorAll('.hud-notice')) {
          const n = notice.getBoundingClientRect();
          if (strip && n.width > 0 && n.top < strip.bottom - 0.5 && n.bottom > strip.top + 0.5 && n.left < strip.right && n.right > strip.left) out.push(`a notice lies over the strip (${Math.round(n.top)} < ${Math.round(strip.bottom)})`);
        }
        return out;
      }, year);
    for (const year of ['Y 1', 'Y 36', 'Y 123']) {
      const text = year.replace('Y', lang === 'de' ? 'Jahr' : 'Year');
      expect(await probe(text), text).toEqual([]);
      expect(await withWideFont(page, () => probe(text)), `${text}, wide font`).toEqual([]);
    }
  });
}

/** The key of a unity word as the screen shows it, found from its text (the interface lines are in ui.json). */
function unityKeysOf(word: string): { word: string; hint: string } {
  const file = JSON.parse(readFileSync(resolve('src', 'lang', 'en', 'ui.json'), 'utf8')) as Record<string, string>;
  const key = Object.keys(file).find((k) => /^ui\.unity\.(close|steady|strained|tense|divided|breaking)$/.test(k) && file[k] === word);
  if (!key) throw new Error(`no unity key for ${word}`);
  return { word: key, hint: key.replace('ui.unity.', 'ui.unity_hint.') };
}

for (const fixture of ['start', 'early', 'midgame', 'late'] as const) {
  test(`the advice that goes with the unity word is at hand, by mouse or touch and by keyboard, and in the plan's list when unity is not at its best, from the ${fixture} fixture`, async ({ page }) => {
    await openFixture(page, fixture);
    if (await page.locator('.overlay').isVisible()) await readAndClose(page);
    const unity = page.locator('[data-focus="unity"]');
    const word = (await unity.locator('b').innerText()).trim();
    const keys = unityKeysOf(word);
    const hint = text(keys.hint);
    // By mouse or finger.
    if (test.info().project.use.hasTouch) await unity.tap();
    else await unity.click();
    await expect(page.locator('.popover .popover-word')).toHaveText(word);
    await expect(page.locator('.popover')).toContainText(hint);
    await unity.press('Escape');
    await expect(page.locator('.popover')).toBeHidden();
    // By keyboard.
    await unity.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.popover')).toContainText(hint);
    await page.keyboard.press('Escape');
    await expect(unity).toBeFocused();
    // In the plan's list: the hint, as a line, only when unity is not "close"; a word and its advice, no number.
    const lines = await openPlanLines(page);
    if (keys.word === 'ui.unity.close') await expect(lines.locator('.fact-unity')).toHaveCount(0);
    else await expect(lines.locator('.fact-unity')).toHaveText(hint);
    expect(await lines.innerText()).not.toMatch(/(?:unity|family)\D{0,20}\d/i);
  });
}

test('every stock, the season and the unity word open a card with their name on a tap, a click and Enter, and close on Escape with the focus back on them', async ({ page }) => {
  await openFixture(page, 'midgame');
  const names: Record<string, string> = { logs: 'resource.logs', beams: 'resource.beams', raw_tar: 'resource.raw_tar', pitch: 'resource.pitch', larder: 'resource.larder', stores: 'resource.stores' };
  const touch = test.info().project.use.hasTouch === true;
  for (const [id, key] of Object.entries(names)) {
    const stock = page.locator(`[data-focus="stock:${id}"]`);
    // The name is the button's accessible name too.
    await expect(stock).toHaveAccessibleName(new RegExp(text(key)));
    if (touch) await stock.tap();
    else await stock.click();
    await expect(page.locator('.popover-stock .popover-title')).toHaveText(text(key));
    await page.keyboard.press('Escape');
    await expect(page.locator('.popover')).toBeHidden();
    await stock.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.popover-stock .popover-title')).toHaveText(text(key));
    await page.keyboard.press('Escape');
    await expect(stock).toBeFocused();
  }
  const chip = page.locator('[data-focus="turn"]');
  const full = (await chip.getAttribute('aria-label')) ?? '';
  expect(full).not.toBe('');
  if (touch) await chip.tap();
  else await chip.click();
  await expect(page.locator('.popover .popover-word')).toHaveText(full);
  await page.keyboard.press('Escape');
  await expect(chip).toBeFocused();
  await expectMiddleFree(page, 'with the cards closed');
});

for (const lang of ['en', 'de'] as const) {
test(`the round buttons have their names: visible under each wherever there is room with clear room round them, on focus on the landscape phone, and always as their accessible names; names never wrap, in ${lang}`, async ({ page }) => {
  await openFixture(page, 'midgame', lang);
  const layout = await page.locator('.play-screen').getAttribute('data-layout');
  const buttons = page.locator('.hud-buttons .hud-btn');
  expect(await buttons.count()).toBeGreaterThanOrEqual(4);
  for (const box of await buttons.all()) {
    const button = box.locator('button');
    const name = ((await button.getAttribute('aria-label')) ?? '').trim();
    expect(name).not.toBe('');
    await expect(button).toHaveAccessibleName(name);
    await expect(box.locator('.btn-name')).toHaveText(name);
    if (layout !== 'phone') {
      const label = box.locator('.btn-name');
      await expect(label).toBeVisible();
      const rows = await label.evaluate((node) => { const r = document.createRange(); r.selectNodeContents(node); return new Set([...r.getClientRects()].map((x) => Math.round(x.top / 4))).size; });
      expect(rows, `"${name}" wraps`).toBe(1);
    } else {
      await expect(box.locator('.btn-name')).toBeHidden();
      await button.focus();
      await expect(box.locator('.btn-name')).toBeVisible();
      const inside = await box.locator('.btn-name').evaluate((node) => { const r = node.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight; });
      expect(inside, `"${name}" tag is inside the window`).toBe(true);
    }
  }
  // Names show only where each has clear room on both sides: 10 px to the next name and to the window's edge (else that layout shows none).
  if (layout !== 'phone') {
    const edges = await page.locator('.hud-buttons .hud-btn .btn-name').evaluateAll((nodes) => nodes.map((n) => { const r = n.getBoundingClientRect(); return { left: r.left, right: r.right }; }));
    expect(edges.length).toBeGreaterThan(3);
    for (let i = 1; i < edges.length; i++) expect(edges[i]!.left - edges[i - 1]!.right, `the gap between name ${i - 1} and ${i}`).toBeGreaterThanOrEqual(10);
    expect((page.viewportSize()?.width ?? 0) - edges[edges.length - 1]!.right, 'the last name and the window\'s edge').toBeGreaterThanOrEqual(10);
  }
  await expectLayout(page, 'the strip with names');
  await expectMiddleFree(page, 'the strip with names');
});
}

test('"Earlier years" has a picture of its own, and the turning arrow is the end of the season only', async ({ page }) => {
  await openFixture(page, 'midgame');
  const width = page.viewportSize()?.width ?? 0;
  const end = await page.locator('.hud-end .disc svg').evaluate((node) => node.innerHTML);
  expect(end.length).toBeGreaterThan(40);
  const everyOther = await page.locator('.hud-buttons .hud-round svg, .hud-notice svg').evaluateAll((nodes) => nodes.map((node) => node.innerHTML));
  for (const picture of everyOther) expect(picture, 'another button has the end button\'s picture').not.toBe(end);
  if (width >= 1100) {
    const years = await page.locator('.hud-buttons [data-focus="years"] svg').evaluate((node) => node.innerHTML);
    expect(years).not.toBe(end);
    expect(years.length).toBeGreaterThan(40);
    // Two pages and an arrow back: no clock hands, nothing drawn as a cross.
    expect(years).not.toMatch(/<circle/);
  }
});

test('the skill view has one name: the button, the view\'s heading and the refusal that points to it say the same word', async ({ page }) => {
  await openFixture(page, 'midgame');
  const name = text('ui.bar.skills');
  const button = page.locator('.hud-buttons [data-focus="skills"], [data-focus="more-skills"]');
  if (await page.locator('[data-focus="more"]').count()) await page.locator('[data-focus="more"]').click();
  await expect(button.first()).toHaveAccessibleName(name);
  await button.first().click();
  await expect(page.locator('.aside-skills h1')).toHaveText(name);
  expect(text('ui.refusal.skill_missing')).toContain(name);
});

test('when a skill could be learned and none is in focus the plan says so; a skill in focus stays in focus into the next season (decision 123); rest switched off is warned', async ({ page }) => {
  test.slow();
  await openFixture(page, 'midgame');
  const lines = await openPlanLines(page);
  // No focus: the line is there, and goes when a skill is chosen.
  await expect(lines.locator('.fact-focus')).toHaveText(text('ui.forecast.no_focus'));
  await page.locator('#focus-skill').selectOption({ index: 1 });
  await expect(lines.locator('.fact-focus')).toHaveCount(0);
  const chosen = await page.locator('#focus-skill').inputValue();
  expect(chosen).not.toBe('0');
  // Rest switched off: the forecast warns, and the line stays a risk line.
  await page.locator('[data-focus="rest"]').click();
  await expect(lines.locator('.fact-risk', { hasText: text('ui.forecast.no_rest') })).toHaveCount(1);
  await page.locator('[data-focus="rest"]').click();
  // A season later the focus is still the same skill (the plan keeps it until it is learned or changed), and the line stays away.
  await orderByMember(page, 'noah');
  await endSeason(page);
  await readAndClose(page);
  await openSeason(page);
  await expect(page.locator('#focus-skill')).toHaveValue(chosen);
  await expect(page.locator('.hud-plan .fact-focus')).toHaveCount(0);
  // Changed to none, the line says so again.
  await page.locator('#focus-skill').selectOption({ index: 0 });
  await expect(page.locator('.hud-plan .fact-focus')).toHaveText(text('ui.forecast.no_focus'));
});

test.describe('the folds of each layout', () => {
  test('the layout is named on the screen, and what it folds away can still be reached', async ({ page }) => {
    await openFixture(page, 'midgame');
    const layout = await page.locator('.play-screen').getAttribute('data-layout');
    const { width } = page.viewportSize() ?? { width: 0 };
    expect(layout).toBe(width >= 1100 && (page.viewportSize()?.height ?? 0) > 500 ? 'full' : 'phone');
    if (layout === 'full') {
      // Everything stands open: the plan's lines and "this season" have a place of their own.
      await expect(page.locator('.hud-plan')).toBeVisible();
      await expect(page.locator('.hud-season')).toBeVisible();
      await expect(page.locator('[data-focus="season"]')).toHaveCount(0);
      // The turn's name under the year where the strip has room for it (1280 px or more).
      if ((page.viewportSize()?.width ?? 0) >= 1280) await expect(page.locator('.chip-text i')).toBeVisible();
      else await expect(page.locator('.chip-text i')).toBeHidden();
      await expect(page.locator('.chip-text b')).toBeVisible();
      for (const focus of ['design', 'skills', 'notes', 'menu']) await expect(page.locator(`.hud-buttons [data-focus="${focus}"]`)).toBeVisible();
    } else {
      // The landscape phone: the plan's lines and "this season" are one card behind a round button; the year's turn is its glyph.
      await expect(page.locator('.hud-plan')).toHaveCount(0);
      await expect(page.locator('.hud-season')).toHaveCount(0);
      await expect(page.locator('.chip-text i')).toBeHidden();
      await expect(page.locator('.chip-text b')).toBeVisible();
      await expect(page.locator('[data-focus="years"]')).toHaveCount(0);
      await page.locator('[data-focus="season"]').click();
      await expect(page.locator('.popover-season .hud-plan')).toBeVisible();
      await expect(page.locator('.popover-season #worship-format')).toBeVisible();
      await expectLayout(page, 'the folded card');
      await page.keyboard.press('Escape');
      await expect(page.locator('.popover-season')).toBeHidden();
      await expect(page.locator('[data-focus="season"]')).toBeFocused();
    }
  });
});

const STOCK_IDS = ['logs', 'beams', 'raw_tar', 'pitch', 'larder', 'stores'] as const;

for (const lang of ['en', 'de'] as const) {
  test(`the six stocks show their names on the wide layout and not on the phone, whole, in their pebbles and clear of each other, also with a wide font, in ${lang}`, async ({ page }) => {
    await openFixture(page, 'midgame', lang);
    if (await page.locator('.overlay').isVisible()) await readAndClose(page);
    const layout = await page.locator('.play-screen').getAttribute('data-layout');
    const names = STOCK_IDS.map((id) => text(`resource.${id}`, lang));
    const probe = (): Promise<string[]> =>
      page.evaluate(({ ids, names }) => {
        const out: string[] = [];
        let previous = -Infinity;
        ids.forEach((id, i) => {
          const pebble = document.querySelector<HTMLElement>(`.hud-top .hud-stock[data-stock="${id}"]`);
          const name = pebble?.querySelector<HTMLElement>('.name');
          if (!pebble || !name) { out.push(`${id}: missing`); return; }
          const shown = name.getBoundingClientRect().width > 6 && getComputedStyle(name).visibility === 'visible';
          if (!shown) { out.push(`${id}: the name is not shown`); return; }
          if (name.textContent !== names[i]) out.push(`${id}: says "${name.textContent}", not "${names[i]}"`);
          const p = pebble.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(name);
          const rects = [...range.getClientRects()].filter((r) => r.width > 0);
          if (new Set(rects.map((r) => Math.round(r.top / 3))).size > 1) out.push(`${id}: the name is on more than one line`);
          const r = range.getBoundingClientRect();
          if (r.left < p.left - 0.5 || r.right > p.right + 0.5 || r.top < p.top - 0.5 || r.bottom > p.bottom + 0.5) out.push(`${id}: the name is outside its pebble`);
          if (name.scrollWidth > name.clientWidth + 1 || getComputedStyle(name).textOverflow === 'ellipsis') out.push(`${id}: the name is cut`);
          if (p.left < previous - 6) out.push(`${id}: the pebble overlaps its neighbour by more than the overlap of the design`);
          if (i > 0) {
            const before = document.querySelector<HTMLElement>(`.hud-top .hud-stock[data-stock="${ids[i - 1]}"] .name`)!.getBoundingClientRect();
            if (r.left < before.right + 4) out.push(`${id}: the name stands against the name before`);
          }
          previous = p.right;
        });
        const top = document.querySelector('.hud-top')!;
        const rows = new Set([...top.querySelectorAll('.hud-stocks, .hud-time')].map((n) => Math.round((n.getBoundingClientRect().top + n.getBoundingClientRect().height / 2) / 24))).size;
        if (rows !== 1) out.push(`the strip is on ${rows} rows`);
        if (top.scrollWidth > top.clientWidth) out.push('the strip is wider than its box');
        return out;
      }, { ids: [...STOCK_IDS], names });
    if (layout === 'full') {
      expect(await probe()).toEqual([]);
      expect(await withWideFont(page, probe), 'wide font').toEqual([]);
      // The number of a pebble still fits with four digits and a decimal.
      await page.evaluate(() => { for (const n of document.querySelectorAll('.hud-top .hud-stock .hud-num')) n.textContent = '8888.8'; });
      expect(await probe(), 'large numbers').toEqual([]);
      expect(await withWideFont(page, probe), 'large numbers, wide font').toEqual([]);
    } else {
      for (const id of STOCK_IDS) {
        const box = await page.locator(`.hud-top .hud-stock[data-stock="${id}"] .name`).boundingBox();
        expect(box === null || box.width <= 2, `${id}: the name is hidden on the ${layout} layout`).toBe(true);
      }
    }
    // A tap on a stock still opens its hint, with its name; the pebble's accessible name is its name and its number, once.
    const first = page.locator('.hud-top .hud-stock[data-stock="logs"]');
    const label = await first.evaluate((n) => n.textContent ?? '');
    expect(label.split(names[0]!).length - 1, 'the name is said once').toBe(1);
    await first.click();
    await expect(page.locator('.popover-stock')).toContainText(names[0]!);
  });
}

for (const lang of ['en', 'de'] as const) {
  test(`the strip is one row at 1180, 1280, 1366 and 1440 px, with its glyphs and the whole line of the year, in ${lang}`, async ({ browser }) => {
    for (const width of [1180, 1280, 1366, 1440]) {
      const context = await browser.newContext({ baseURL: deployedUrl, viewport: { width, height: 900 }, locale: 'en-US', timezoneId: 'UTC', colorScheme: 'light' });
      const page = await context.newPage();
      await openGame(page, `lang=${lang}&fixture=midgame&quality=low&panel=none`);
      await expect(page.locator('.hud-top')).toBeVisible();
      await page.waitForFunction(() => document.fonts.status === 'loaded');
      const measure = (): Promise<{ rows: number; over: number; height: number; layout: string | undefined }> =>
        page.evaluate(() => {
          const top = document.querySelector('.hud-top') as HTMLElement;
          const parts = [...top.querySelectorAll<HTMLElement>('.hud-stocks, .hud-time')].map((n) => n.getBoundingClientRect());
          const rows = new Set(parts.map((r) => Math.round((r.top + r.height / 2) / 24))).size;
          return { rows, over: top.scrollWidth - top.clientWidth, height: top.getBoundingClientRect().height, layout: document.querySelector<HTMLElement>('.play-screen')?.dataset['layout'] };
        });
      for (const run of [measure, () => withWideFont(page, measure)]) {
        const found = await run();
        const where = `${width} px, ${lang}`;
        expect(found.layout, `${where}: layout`).toBe('full');
        expect(found.over, `${where}: strip wider than its box`).toBeLessThanOrEqual(0);
        expect(found.rows, `${where}: rows of the strip`).toBe(1);
        // One row is about 85 px with the medallion; a second row would make it 140 or more.
        expect(found.height, `${where}: height of the strip`).toBeLessThanOrEqual(96);
      }
      await context.close();
    }
  });
}

test("the play screen loads its two typefaces from the game's own address and no request leaves it", async ({ page }) => {
  await expectFontsFromOwnOrigin(page, 'lang=en&fixture=midgame&quality=low', ['Source Sans 3'], async () => {
    await expect(page.locator('.play-screen')).toBeVisible();
    await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 20_000 });
  });
});

test('a join order that waits for the design says which parts to set, in the tracker, the plan and the order, and offers the design', async ({ page }) => {
  await openFixture(page, 'start');
  await readAndClose(page);
  const both = text('ui.design.missing_two').replace('{first}', text('design.section.hull')).replace('{second}', text('design.section.door'));
  // The tracker and the plan's lines name both parts.
  await expect(page.locator('.hud-building')).toContainText(text('design.section.hull'));
  await expect(page.locator('.hud-building')).toContainText(text('design.section.door'));
  const lines = await openPlanLines(page);
  await expect(lines.locator('.fact-design')).toContainText(text('design.section.hull'));
  await expect(lines.locator('.fact-design')).toContainText(text('design.section.door'));
  if ((await page.locator('.popover-season').count()) > 0) await page.keyboard.press('Escape');
  // The order that is refused names them and offers the design screen.
  await tile(page, 'noah').click();
  await selection(page).locator('.place-row').first().click();
  const join = selection(page).locator('.order-row[data-task="join"]');
  await expect(join).toHaveAttribute('data-possible', 'false');
  await expect(join).toContainText(text('ui.refusal.design_not_set'));
  await expect(join).toContainText(both);
  await selection(page).locator('[data-focus="design:join"]').click();
  await expect(page.locator('.design-screen')).toBeVisible();
  await expect(page.locator('.step[data-state="needed"]')).toHaveCount(2);
});

test('the ark that fills with planks shows only a dashed footprint while the hull is not set, and the same footprint whatever the player chose', async ({ page }) => {
  await openFixture(page, 'start');
  await readAndClose(page);
  const footprint = page.locator('.hud-building .ark-pic');
  await expect(footprint).toHaveClass(/is-footprint/);
  // Nothing of a design: no planks, no courses, no clip, one dashed outline.
  expect(await footprint.locator('rect').count()).toBe(1);
  expect(await footprint.locator('clipPath, path, g').count()).toBe(0);
  await expect(page.locator('.hud-building [role="progressbar"]')).toHaveCount(0);
  const first = await footprint.evaluate((node) => node.outerHTML);
  // The fixture whose stage waits for its design draws the very same footprint.
  await openFixture(page, 'design');
  const second = await page.locator('.hud-building .ark-pic').evaluate((node) => node.outerHTML);
  expect(second).toBe(first);
});

test('the ark fills in proportion to what is built over what is needed, and has no keel, no pointed bow, no sail', async ({ page }) => {
  await openFixture(page, 'midgame');
  const ark = page.locator('.hud-building .ark-pic');
  await expect(ark).toHaveAttribute('role', 'progressbar');
  const figures = (await page.locator('.hud-building .figs').innerText()).match(/(\d[\d.,]*)\D+(\d[\d.,]*)/);
  expect(figures).not.toBeNull();
  const built = Number((figures?.[1] ?? '0').replace(/[.,]/g, ''));
  const amount = Number((figures?.[2] ?? '1').replace(/[.,]/g, ''));
  const expected = built / amount;
  expect(Math.abs(Number(await ark.getAttribute('data-fill')) - expected)).toBeLessThan(0.01);
  expect(Math.abs(Number(await ark.getAttribute('aria-valuenow')) - Math.round(expected * 100))).toBeLessThanOrEqual(1);
  // The planks reach as high as the fraction says (the drawing is 22 units high), once it has filled.
  await expect.poll(async () => Number.parseFloat(await ark.locator('.ark-clip').evaluate((node) => getComputedStyle(node).height))).toBeGreaterThan(expected * 22 - 0.6);
  expect(Number.parseFloat(await ark.locator('.ark-clip').evaluate((node) => getComputedStyle(node).height))).toBeLessThan(expected * 22 + 0.6);
  // The outline is a box with a flat bottom and a roof of slight slope: its path has no curve and no point below.
  const outline = await ark.locator('path').first().getAttribute('d');
  expect(outline).not.toMatch(/[CcQqAaSs]/);
  expect(outline).toMatch(/H6 Z$/);
});

test('under reduced motion no element of the screen has an animation or a transition with a duration, and without it the pieces move', async ({ browser }) => {
  const durations = (): string => `
    const out = [];
    for (const node of document.querySelectorAll('.hud, .hud *, .overlay *')) {
      const style = getComputedStyle(node);
      const longest = (list) => Math.max(0, ...list.split(',').map((part) => { const value = parseFloat(part); return part.includes('ms') ? value / 1000 : value; }));
      const transition = longest(style.transitionDuration);
      const animation = style.animationName === 'none' ? 0 : longest(style.animationDuration);
      if (transition > 0 || animation > 0) out.push(node.className + ' ' + transition + ' ' + animation);
    }
    return out;`;
  const check = async (reduced: boolean): Promise<string[]> => {
    const context = await browser.newContext({ baseURL: deployedUrl, viewport: { width: 1440, height: 900 }, reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const page = await context.newPage();
    await openGame(page, 'lang=en&fixture=midgame&quality=low');
    await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 30_000 });
    await tile(page, 'noah').click();
    const found = (await page.evaluate(`(() => { ${durations()} })()`)) as string[];
    await context.close();
    return found;
  };
  expect(await check(true)).toEqual([]);
  expect((await check(false)).length).toBeGreaterThan(0);
});

test('every tilt is at most 2.5 degrees, at rest and with a member chosen', async ({ page }) => {
  await openFixture(page, 'midgame');
  const tilts = (): Promise<string[]> =>
    page.evaluate(() => {
      const out: string[] = [];
      for (const node of document.querySelectorAll('.hud, .hud *')) {
        // The drawings inside a picture are the picture's own business; a piece laid on the screen is what is tilted.
        if ((node as SVGElement).ownerSVGElement) continue;
        const transform = getComputedStyle(node).transform;
        if (transform === 'none') continue;
        const m = new DOMMatrix(transform);
        const angle = Math.abs((Math.atan2(m.b, m.a) * 180) / Math.PI);
        if (angle > 2.5) out.push(`${node.className} ${angle.toFixed(1)} degrees`);
      }
      return out;
    });
  expect(await tilts()).toEqual([]);
  await tile(page, 'ham').click();
  await expect(tile(page, 'ham')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(600);
  expect(await tilts()).toEqual([]);
});

for (const lang of ['en', 'de'] as const) {
  test(`the name tags are inside the window, under no other piece and under no neighbour's tag, and the end button's label stays clear of its disc, in ${lang}`, async ({ page }) => {
    await openFixture(page, 'midgame', lang);
    const layout = await page.locator('.play-screen').getAttribute('data-layout');
    const found = await page.evaluate(() => {
      const out: string[] = [];
      const rect = (node: Element): DOMRect => node.getBoundingClientRect();
      const tags = [...document.querySelectorAll<HTMLElement>('.hud-family .tag')].filter((node) => rect(node).width > 0);
      const tiles = [...document.querySelectorAll<HTMLElement>('.hud-family .tile')];
      const others = [...document.querySelectorAll<HTMLElement>('.hud-right > *, .hud-right .frame, .hud-notices > *')].filter((node) => rect(node).width > 0);
      const apart = (a: DOMRect, b: DOMRect): boolean => a.right <= b.left + 0.5 || a.left >= b.right - 0.5 || a.bottom <= b.top + 0.5 || a.top >= b.bottom - 0.5;
      tags.forEach((tag, i) => {
        const r = rect(tag);
        if (r.left < 0 || r.top < 0 || r.right > window.innerWidth || r.bottom > window.innerHeight) out.push(`tag ${i} is outside the window`);
        tags.forEach((other, j) => { if (j > i && !apart(r, rect(other))) out.push(`tags ${i} and ${j} overlap`); });
        tiles.forEach((box, j) => { if (j !== i && !apart(r, rect(box))) out.push(`tag ${i} lies on tile ${j}`); });
        others.forEach((box) => { if (!apart(r, rect(box))) out.push(`tag ${i} lies under ${box.className}`); });
      });
      const end = document.querySelector('.hud-end');
      const label = end?.querySelector('.label');
      const disc = end?.querySelector('.disc');
      if (label && disc) {
        const range = document.createRange();
        range.selectNodeContents(label);
        const text = range.getBoundingClientRect();
        if (text.right > rect(disc).left + 0.5) out.push(`the label's text reaches under the disc: ${text.right} > ${rect(disc).left}`);
      }
      return out.concat(tags.length === 0 ? ['no tag is shown'] : []);
    });
    // Tags are shown where there is room (the wide layout) and are not in the others.
    if (layout === 'full') expect(found).toEqual([]);
    else expect(found).toEqual(['no tag is shown']);
    await expect(page.locator('.hud-family .tag')).toHaveCount(8);
  });
}

test('the coloured round buttons and the order badges keep their picture at least three times as light or dark as their disc, and no text stands on ochre', async ({ page }) => {
  await openFixture(page, 'midgame');
  await tile(page, 'noah').click();
  await selection(page).locator('.place-row').first().click();
  const found = await page.evaluate(() => {
    const out: string[] = [];
    const channel = (value: number): number => { const c = value / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const luminance = (colour: string): number => { const [r = 0, g = 0, b = 0] = colour.match(/[\d.]+/g)?.map(Number) ?? []; return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b); };
    const ratio = (a: string, b: string): number => { const x = luminance(a); const y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    let seen = 0;
    for (const node of document.querySelectorAll<HTMLElement>('.hud-round, .tile .badge:not(.is-empty), .order-row .ico')) {
      if (node.getBoundingClientRect().width === 0) continue;
      seen++;
      const style = getComputedStyle(node);
      const r = ratio(style.color, style.backgroundColor);
      if (r < 3) out.push(`${node.className} ${node.getAttribute('data-k') ?? ''}: ${r.toFixed(2)}`);
    }
    // Text stands on flat plaster or on the fired clay of a button, never on ochre (the two ochres of the palette are what the buttons and the pebbles use).
    const resolved = (variable: string): string => {
      const probe = document.createElement('span');
      probe.style.color = `var(${variable})`;
      document.body.append(probe);
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    };
    const ochres = [resolved('--p-ochre'), resolved('--p-ochre-hi')];
    const backgroundOf = (node: Element): string => {
      for (let n: Element | null = node; n; n = n.parentElement) {
        const colour = getComputedStyle(n).backgroundColor;
        if (colour !== 'rgba(0, 0, 0, 0)' && colour !== 'transparent') return colour;
      }
      return 'none';
    };
    let texts = 0;
    for (const node of document.querySelectorAll<HTMLElement>('.hud *')) {
      if (node.getBoundingClientRect().width === 0 || ![...node.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && (child.textContent ?? '').trim() !== '')) continue;
      texts++;
      if (ochres.includes(backgroundOf(node))) out.push(`text on ochre: ${node.className} "${node.textContent?.slice(0, 20)}"`);
    }
    if (texts < 10) out.push(`only ${texts} texts were looked at`);
    return out.concat(seen < 5 ? [`only ${seen} pieces were measured`] : []);
  });
  expect(found).toEqual([]);
});

test('with a member chosen, enough orders are in view: three rows on a wide window, two on the landscape phone', async ({ page }) => {
  await openFixture(page, 'early');
  await tapMapCentre(page);
  const inView = await selection(page).locator('.order-row').evaluateAll((rows) => {
    const panel = rows[0]?.closest('[data-scroll]')?.getBoundingClientRect();
    return rows.filter((row) => { const r = row.getBoundingClientRect(); return panel !== undefined && r.top >= panel.top - 0.5 && r.bottom <= panel.bottom + 0.5; }).length;
  });
  const layout = await page.locator('.play-screen').getAttribute('data-layout');
  expect(inView).toBeGreaterThanOrEqual(layout === 'phone' ? 2 : 3);
});

test('a possible order says what it gives and takes this season, from the simulation, in words and numbers; a refused order says why and gives nothing', async ({ page }) => {
  await openFixture(page, 'early');
  await tile(page, 'noah').click();
  await selection(page).locator('.place-row').first().click();
  const possible = selection(page).locator('.order-row[data-possible="true"]');
  await expect(possible.first()).toBeVisible();
  // Some order gives something: its amounts carry a number and a word, and "Gives" is a title, not a count.
  const gives = selection(page).locator('.order-row[data-possible="true"] .outlook.gives .outlook-amount');
  await expect.poll(() => gives.count()).toBeGreaterThan(0);
  for (const text of await gives.allInnerTexts()) expect(text).toMatch(/\d.*\S/);
  await expect(selection(page).locator('.order-row[data-possible="true"] .outlook-title').first()).toHaveText(text('ui.outlook.gives_title'));
  // What the worship, prayers or warnings come to is never in an outlook.
  expect(await selection(page).innerText()).not.toMatch(/(?:worship|prayer|warn)\w*\s*[:(]?\s*\d/i);
  // A refused order has a reason and no outlook.
  const refused = selection(page).locator('.order-row[data-possible="false"]');
  expect(await refused.count()).toBeGreaterThan(0);
  await expect(refused.first().locator('.order-refusal')).toBeVisible();
  await expect(refused.first().locator('.outlook')).toHaveCount(0);
  await expectLayout(page, 'orders with their outlook');
});

test.describe('in the pseudo-language', () => {
  test.use({ baseURL: pseudoUrl });

  test('every visible text of the play screen is a translated string', async ({ page }) => {
    test.slow();
    await openFixture(page, 'start', 'xx');
    await expectOnlyTranslatedText(page, 'commission');
    await readAndClose(page);
    await expectOnlyTranslatedText(page, 'map and strip');
    await tapMapCentre(page);
    await expectOnlyTranslatedText(page, 'selection panel');
    await selection(page).locator('.order-row[data-possible="false"]').first().click({ force: true });
    await selection(page).locator('.hud-close').click();
    await tile(page, 'noah').click();
    await expectOnlyTranslatedText(page, 'a member chosen');
    await selection(page).locator('.hud-close').click();
    await openSeason(page);
    await page.locator('#worship-format').selectOption({ index: 4 });
    await expectOnlyTranslatedText(page, 'this season with a topic');
    await page.locator('[data-focus="unity"]').click();
    await expectOnlyTranslatedText(page, 'unity');
    await page.locator('[data-focus="unity"]').click();
    await page.locator('.hud-end').click();
    await expectOnlyTranslatedText(page, 'confirm');
    await page.locator('.hud-confirm .btn-primary').click();
    await expectOnlyTranslatedText(page, 'report');
    await expectLayout(page, 'report in the pseudo-language');
    await readAndClose(page);
    await expectOnlyTranslatedText(page, 'the notices');
  });

  test('the finished ark and a failure show only translated text', async ({ page }) => {
    await openGame(page, 'lang=xx&fixture=complete&quality=low');
    await expectOnlyTranslatedText(page, 'complete');
  });
});

test('a refusal shows its notice and reaches the live region of its own, and the region empties when the notice goes', async ({ page }) => {
  // The test hook refuse=save_conflict makes the controller refuse every action (the screen offers only what is allowed).
  await openGame(page, 'lang=en&fixture=midgame&refuse=save_conflict&quality=low');
  await expect(page.locator('.play-screen')).toBeVisible();
  if (await page.locator('.overlay').isVisible()) await readAndClose(page);
  const live = page.locator('[data-live="notices"]');
  // A status role is announced politely; the hex announcement keeps its own region, so closing.spec's one `aria-live` stays one.
  await expect(live).toHaveAttribute('role', 'status');
  await expect(live).toHaveText('');
  await expect(page.locator('[aria-live="polite"]')).toHaveCount(1);
  // A notice that is not a refusal (the report) does not speak.
  await expect(page.locator('[data-focus="notice-report"]')).toBeVisible();
  await expect(live).toHaveText('');
  // A change of the plan is refused: the notice shows, and its words are what the region holds.
  await openSeason(page);
  await page.locator('[data-focus="rest"]').click();
  const notice = page.locator('[data-focus="notice-refusal"]');
  await expect(notice).toBeVisible();
  const line = (await notice.locator('.t').innerText()).trim();
  expect(line.length).toBeGreaterThan(0);
  await expect(live).toHaveText(`${text('ui.hud.notice_refused')}. ${line}`);
  // Tapping the notice takes it away, and the region empties with it.
  await notice.click();
  await expect(notice).toHaveCount(0);
  await expect(live).toHaveText('');
});

for (const lang of ['en', 'de'] as const) {
  for (const fixture of ['midgame', 'late'] as const) {
    test(`the building card shows the current stage's name whole, not cut and not out of its box, from the ${fixture} fixture, also with a wide font, in ${lang}`, async ({ page }) => {
      await openFixture(page, fixture, lang);
      if (await page.locator('.overlay').isVisible()) await readAndClose(page);
      const stage = page.locator('.hud-building .what');
      await expect(stage).toBeVisible();
      const name = (await stage.innerText()).trim();
      expect(name.length, 'the card names a stage').toBeGreaterThan(0);
      const measure = (): Promise<string[]> =>
        page.evaluate(() => {
          const out: string[] = [];
          const node = document.querySelector<HTMLElement>('.hud-building .what');
          const card = document.querySelector<HTMLElement>('.hud-building');
          if (!node || !card) return ['no stage line'];
          const r = node.getBoundingClientRect();
          const c = card.getBoundingClientRect();
          if (node.scrollWidth > node.clientWidth + 1) out.push(`the stage line is cut sideways: ${node.scrollWidth} > ${node.clientWidth}`);
          // Nothing of the text lies outside the card (the card does not clip it, so the text's own boxes are what is measured).
          const text = document.createRange();
          text.selectNodeContents(node);
          for (const box of text.getClientRects()) {
            if (box.bottom > c.bottom + 0.5 || box.right > c.right + 0.5 || box.left < c.left - 0.5 || box.top < c.top - 0.5) out.push('a line of the stage name lies outside the building card');
          }
          if (r.right > c.right + 0.5 || r.left < c.left - 0.5 || r.bottom > c.bottom + 0.5 || r.top < c.top - 0.5) out.push('the stage line is out of its card');
          if (getComputedStyle(node).textOverflow === 'ellipsis' && node.scrollWidth > node.clientWidth) out.push('the stage line ends in an ellipsis');
          // It is not wrapped in the middle of a word: every line break falls at a space.
          const range = document.createRange();
          range.selectNodeContents(node);
          const rows = new Set([...range.getClientRects()].map((q) => Math.round(q.top / 4))).size;
          const words = (node.textContent ?? '').trim().split(/\s+/).length;
          if (rows > words) out.push(`the stage line is on ${rows} lines for ${words} words`);
          return out;
        });
      expect(await measure()).toEqual([]);
      expect(await withWideFont(page, measure)).toEqual([]);
      const stages = ['frame', 'deck_1', 'deck_2', 'deck_3', 'deck_4', 'compartments', 'coating', 'window', 'door'].map((id) => text(`stage.${id}`, lang));
      expect(stages, 'the card names a stage of the ark in this language').toContain(name);
    });
  }
}

for (const lang of ['en', 'de'] as const) {
  test(`the order's badge stands at the tile's corner, clear of every face, in ${lang}`, async ({ page }) => {
    await openFixture(page, 'midgame', lang);
    if (await page.locator('.overlay').isVisible()) await readAndClose(page);
    // Some members have an order and some none: both kinds of badge are measured.
    const measure = (): Promise<string[]> =>
      page.evaluate(() => {
        const out: string[] = [];
        const tiles = [...document.querySelectorAll<HTMLElement>('.hud-family .tile')];
        if (tiles.length !== 8) out.push(`${tiles.length} tiles`);
        for (const tile of tiles) {
          const badge = tile.querySelector<HTMLElement>('.badge');
          const portrait = tile.querySelector<HTMLElement>('.portrait');
          if (!badge || !portrait) {
            out.push(`${tile.dataset['member']} has no badge or no portrait`);
            continue;
          }
          const [x0, y0, x1, y1] = (portrait.dataset['face'] ?? '').split(',').map(Number) as [number, number, number, number];
          // Real numbers, a box with an inside, and a portrait that has a size: otherwise nothing below could ever report an overlap.
          const p = portrait.getBoundingClientRect();
          if (![x0, y0, x1, y1, p.width, p.height].every(Number.isFinite) || x1 <= x0 || y1 <= y0 || p.width < 20 || p.height < 20) {
            out.push(`${tile.dataset['member']}: the face box "${portrait.dataset['face']}" or the portrait (${p.width} x ${p.height}) is not usable`);
            continue;
          }
          const face = { left: p.left + p.width * x0, right: p.left + p.width * x1, top: p.top + p.height * y0, bottom: p.top + p.height * y1 };
          const b = badge.getBoundingClientRect();
          // The tile is tilted a little: a margin of two pixels for its turn.
          const over = Math.min(b.right, face.right) - Math.max(b.left, face.left) > 2 && Math.min(b.bottom, face.bottom) - Math.max(b.top, face.top) > 2;
          if (over) out.push(`the badge of ${tile.dataset['member']} covers the face (badge ${Math.round(b.left)},${Math.round(b.top)} to ${Math.round(b.right)},${Math.round(b.bottom)}; face ${Math.round(face.left)},${Math.round(face.top)} to ${Math.round(face.right)},${Math.round(face.bottom)})`);
        }
        return out;
      });
    expect(await measure()).toEqual([]);
    // The same with a person chosen (the tile lifts and grows).
    await tile(page, 'noah').click();
    await expect(selection(page)).toBeVisible();
    await page.waitForTimeout(500);
    expect(await measure()).toEqual([]);
    // The test can fail: with every badge moved up into the face, it reports each of the eight.
    await page.evaluate(() => {
      for (const badge of document.querySelectorAll<HTMLElement>('.hud-family .badge')) {
        badge.style.bottom = 'auto';
        badge.style.top = '25%';
        badge.style.right = '10%';
      }
    });
    const moved = await measure();
    expect(moved.filter((line) => line.includes('covers the face')).length, moved.join('; ')).toBe(8);
  });
}

for (const lang of ['en', 'de'] as const) {
  test(`every round button has its name: under it where there is room, not under it on the landscape phone, in ${lang}`, async ({ page }) => {
    await openFixture(page, 'midgame', lang);
    if (await page.locator('.overlay').isVisible()) await readAndClose(page);
    const layout = await page.locator('.play-screen').getAttribute('data-layout');
    const buttons = page.locator('.hud-btn');
    expect(await buttons.count(), 'round buttons with names').toBeGreaterThan(2);
    // Every one has a name that is the button's own accessible name.
    for (const box of await buttons.all()) {
      const name = (await box.locator('.btn-name').textContent())?.trim() ?? '';
      expect(name.length).toBeGreaterThan(0);
      expect(await box.locator('button').getAttribute('aria-label')).toBe(name);
    }
    if (layout !== 'phone') {
      for (const box of await buttons.all()) await expect(box.locator('.btn-name')).toBeVisible();
      await expectLayout(page, `names under the round buttons, ${layout}`);
      await expectMiddleFree(page, 'names under the round buttons');
    } else {
      // The name is not under the button here; a finger that rests on the button shows it (the real touch is tested in map-touch.spec.ts).
      for (const box of await buttons.all()) await expect(box.locator('.btn-name')).toBeHidden();
    }
  });
}

test('the round button of the season card has a picture of its own, not the year medallion, and a name', async ({ page }) => {
  await openFixture(page, 'midgame');
  if (await page.locator('.overlay').isVisible()) await readAndClose(page);
  const layout = await page.locator('.play-screen').getAttribute('data-layout');
  if (layout === 'full') {
    // The card stands open; there is no button for it.
    await expect(page.locator('.hud-season')).toBeVisible();
    await expect(page.locator('[data-focus="season"]')).toHaveCount(0);
    return;
  }
  const picture = await page.locator('[data-focus="season"] svg').evaluate((node) => node.innerHTML);
  const medal = await page.locator('.hud-season-chip svg').evaluateAll((nodes) => nodes.map((node) => node.innerHTML));
  expect(medal.length).toBeGreaterThan(0);
  for (const other of medal) expect(other).not.toContain(picture);
  const others = await page.locator('.hud-buttons .hud-round svg').evaluateAll((nodes) => nodes.map((node) => node.innerHTML));
  for (const other of others) expect(other).not.toBe(picture);
  await expect(page.locator('.hud-btn[data-k="season"] .btn-name')).toHaveText(text('ui.hud.this_season'));
});

/**
 * The chin (or the end of the beard) of each portrait, as a fraction of the picture's height, read off the picture by eye, pinned to
 * the picture's checksum: a portrait that is rendered again no longer matches, and the test fails until its chin is measured again.
 */
const CHIN: Readonly<Record<string, { readonly y: number; readonly sha256: string }>> = {
  noah: { y: 0.7, sha256: 'c19e3fd635c2e50ffda45a302c7089307293abe821938d1f29a94dbdb6c2e3f1' },
  noah_wife: { y: 0.6, sha256: '1bcd8275e2d8442cfd0d9d22b99630d8328d71ad3ccaeb28fa4911ac51aedd8c' },
  shem: { y: 0.68, sha256: 'd56acb4f0e096c28b3445ba8f37b58bc9990595d091a4cb685d6896810f79bb7' },
  shem_wife: { y: 0.6, sha256: 'd506f059a7cbcf3e6a719e8d929b66539b61dea14f82ca621e70a3665c40d561' },
  ham: { y: 0.67, sha256: '7d22c262cbf845175247ccc964216c82e80efdeb5042c2361656d4ba66be3e6b' },
  ham_wife: { y: 0.6, sha256: '62b83a62ba3e4b8920ad15ed44785470fda4b3bf6d93e606fb1b5232dc0f8d9d' },
  japheth: { y: 0.63, sha256: 'ca339703bb3193c54033d8b644311fc2375d2f90bae2d081f649ed0dbc81cbb4' },
  japheth_wife: { y: 0.6, sha256: 'ea841a728b7b27d34c9ab3a2f4f79f5bce4d450c8af56b264536a188e94eb4a0' },
};

test('every portrait\'s head lies inside the face box that the badge is kept clear of, and the box is not much larger than the heads', async ({ page }) => {
  await openFixture(page, 'midgame');
  const face = await page.locator('.hud-family .portrait').first().getAttribute('data-face');
  const [bx0, by0, bx1, by1] = (face ?? '').split(',').map(Number) as [number, number, number, number];
  expect([bx0, by0, bx1, by1].every(Number.isFinite)).toBe(true);
  // The eight pictures are measured: the part that is not the flat green ground, from the crown down to 0.6 of the height.
  const heads = await page.evaluate(async () => {
    const found: Record<string, { x0: number; x1: number; y0: number }> = {};
    for (const member of ['noah', 'noah_wife', 'shem', 'shem_wife', 'ham', 'ham_wife', 'japheth', 'japheth_wife']) {
      const image = new Image();
      image.src = `./textures/portraits/portrait_${member}.webp`;
      await image.decode();
      const w = image.naturalWidth;
      const h = image.naturalHeight;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const data = context.getImageData(0, 0, w, h).data;
      const ground = [data[0]!, data[1]!, data[2]!];
      let x0 = w;
      let x1 = 0;
      let y0 = h;
      for (let y = 0; y < Math.floor(h * 0.6); y++) {
        let count = 0;
        let left = w;
        let right = 0;
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          if (Math.abs(data[i]! - ground[0]!) + Math.abs(data[i + 1]! - ground[1]!) + Math.abs(data[i + 2]! - ground[2]!) > 45) {
            count++;
            left = Math.min(left, x);
            right = Math.max(right, x);
          }
        }
        if (count >= 3) {
          y0 = Math.min(y0, y);
          x0 = Math.min(x0, left);
          x1 = Math.max(x1, right + 1);
        }
      }
      found[member] = { x0: x0 / w, x1: x1 / w, y0: y0 / h };
    }
    return found;
  });
  const members = Object.keys(heads);
  expect(members.length).toBe(8);
  for (const member of members) {
    const head = heads[member]!;
    expect(head.x1, `${member}: a head was found`).toBeGreaterThan(head.x0);
    expect(head.x0, `${member}: head's left edge inside the box`).toBeGreaterThanOrEqual(bx0 - 0.01);
    expect(head.x1, `${member}: head's right edge inside the box`).toBeLessThanOrEqual(bx1 + 0.01);
    expect(head.y0, `${member}: head's top inside the box`).toBeGreaterThanOrEqual(by0 - 0.01);
    // The bottom, which is the edge the order's badge sits under: the chin or the end of the beard, read off the eight pictures by eye
    // (the lowest point of the face as a fraction of the picture's height; the neck and the collar lie below it).
    expect(CHIN[member], `${member}: a chin is listed`).toBeDefined();
    expect(createHash('sha256').update(readFileSync(resolve('assets', 'textures', 'portraits', `portrait_${member}.webp`))).digest('hex'), `${member}: the picture is the one whose chin was measured`).toBe(CHIN[member]!.sha256);
    expect(CHIN[member]!.y, `${member}: chin inside the box`).toBeLessThanOrEqual(by1 + 0.01);
  }
  expect(by1 - Math.max(...Object.values(CHIN).map((c) => c.y)), 'the box does not reach far under the lowest chin').toBeLessThan(0.06);
  // The box is the heads' union, widened a little: not a box that a badge could never stand clear of.
  expect(Math.min(...members.map((m) => heads[m]!.x0)) - bx0).toBeLessThan(0.06);
  expect(bx1 - Math.max(...members.map((m) => heads[m]!.x1))).toBeLessThan(0.06);
  expect(Math.min(...members.map((m) => heads[m]!.y0)) - by0).toBeLessThan(0.06);
});

for (const lang of ['en', 'de'] as const) {
  test(`a scripture reference in the start texts and in the report is never split over two lines, with a wide font too, in ${lang}`, async ({ page }) => {
    await openGame(page, `lang=${lang}&fixture=start&quality=low`);
    await expect(page.locator('.play-screen')).toBeVisible();
    let seen = 0;
    const lines = (): Promise<{ refs: number; split: string[] }> =>
      page.evaluate(() => {
        const split: string[] = [];
        const refs = [...document.querySelectorAll<HTMLElement>('.dialog .ref')];
        for (const ref of refs) {
          const tops = new Set([...ref.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top / 3)));
          if (tops.size > 1) split.push(ref.textContent ?? '');
        }
        return { refs: refs.length, split };
      });
    // The intro and every instruction panel, one after the other.
    for (let step = 0; step < 12 && (await page.locator('.overlay').isVisible()); step++) {
      for (const run of [lines, () => withWideFont(page, lines)]) {
        const found = await run();
        seen += found.refs;
        expect(found.split, `start text ${step}: references split over two lines`).toEqual([]);
      }
      await page.locator('.dialog .btn-primary').click();
      await page.waitForTimeout(30);
    }
    expect(seen, 'the start texts show references').toBeGreaterThan(0);
  });
}

for (const lang of ['en', 'de'] as const) {
  test(`a short stock names itself in the row's weight and sets the next step apart, with a small arrow, in ${lang}`, async ({ page }) => {
    await openFixture(page, 'start', lang);
    await readAndClose(page);
    await tile(page, 'noah').click();
    await selection(page).locator('.place-row').first().click();
    // Nothing is felled yet at the start: hewing has no logs to take, which is the stock that is short.
    const row = selection(page).locator('.order-row[data-task="hew"]');
    await expect(row).toHaveAttribute('data-possible', 'true');
    const limit = row.locator('.outlook-limit');
    const next = row.locator('.outlook-next');
    await expect(limit).toHaveText(text('ui.outlook.limit.stock_named', lang).replace('{stock}', text('ui.outlook.stock.logs', lang)));
    await expect(next).toHaveText(text('ui.outlook.stock_help.logs', lang));
    await expect(next.locator('svg')).toHaveCount(1);
    const weights = await row.evaluate((node) => ({
      limit: Number(getComputedStyle(node.querySelector('.outlook-limit')!).fontWeight),
      next: Number(getComputedStyle(node.querySelector('.outlook-next')!).fontWeight),
      name: Number(getComputedStyle(node.querySelector('.order-name')!).fontWeight),
    }));
    expect(weights.limit, 'the shortfall is in the normal weight').toBeLessThanOrEqual(500);
    expect(weights.next, 'the next step is bold').toBeGreaterThanOrEqual(600);
    // Both lines are whole inside their row, at every layout.
    await expectLayout(page, 'the row with a short stock');
  });
}

test('the chosen member stays at the top of the selection panel while its orders scroll under it, and the close button stays reachable', async ({ page }) => {
  await openFixture(page, 'midgame');
  await tile(page, 'noah').click();
  await selection(page).locator('.place-row').first().click();
  await expect(selection(page).locator('.order-row').first()).toBeVisible();
  const body = selection(page).locator('[data-scroll="select"]');
  const scrolled = await scrollToEnd(body);
  const found = await page.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>('.hud-select [data-scroll="select"]')!.getBoundingClientRect();
    const who = document.querySelector<HTMLElement>('.hud-select .sel-id')!.getBoundingClientRect();
    const close = document.querySelector<HTMLElement>('.hud-select .hud-close')!.getBoundingClientRect();
    const panel = document.querySelector<HTMLElement>('.hud-select')!.getBoundingClientRect();
    return { whoTop: who.top - scroller.top, whoBottom: who.bottom - scroller.top, scrollerHeight: scroller.height, closeReachable: document.elementFromPoint(close.left + close.width / 2, close.top + close.height / 2)?.closest('.hud-close') !== null && close.left >= 0 && close.right <= window.innerWidth && close.top >= 0 && close.bottom <= window.innerHeight && panel.height > 0, closeSize: Math.min(close.width, close.height) };
  });
  // At the end of the list the header still stands at the top of the scrolling part.
  expect(found.whoTop, `the header is at the top (the list ${scrolled.scrollable ? 'scrolls' : 'does not scroll'} here)`).toBeLessThanOrEqual(8);
  expect(found.whoTop).toBeGreaterThanOrEqual(-1);
  expect(found.whoBottom).toBeGreaterThan(30);
  expect(found.closeReachable, 'the close button is in the window and nothing lies over it').toBe(true);
  expect(found.closeSize).toBeGreaterThanOrEqual(43.5);
  // A row that the keyboard focuses is brought into view below the header, never under it (first from the end, then from the top).
  const rows = selection(page).locator('.order-row');
  const count = await rows.count();
  expect(count).toBeGreaterThan(2);
  for (const index of [0, count - 1, 1]) {
    await scrollToEnd(body);
    await rows.nth(index).focus();
    const under = await page.evaluate((i) => {
      const header = document.querySelector<HTMLElement>('.hud-select .sel-id')!.getBoundingClientRect();
      const scroller = document.querySelector<HTMLElement>('.hud-select [data-scroll="select"]')!.getBoundingClientRect();
      const row = document.querySelectorAll<HTMLElement>('.hud-select .order-row')[i]!.getBoundingClientRect();
      return { belowHeader: row.top >= header.bottom - 1 || row.bottom <= header.top + 1, inside: row.bottom <= scroller.bottom + 1 };
    }, index);
    expect(under.belowHeader, `order ${index} is not under the header`).toBe(true);
    expect(under.inside, `order ${index} is inside the panel`).toBe(true);
  }
  await selection(page).locator('.hud-close').click();
  await expect(selection(page)).toBeHidden();
});

for (const lang of ['en', 'de'] as const) {
  test(`no word of the report's short lines is broken, with a wide font too, in ${lang}`, async ({ page }) => {
    await openFixture(page, 'late', lang);
    if (await page.locator('.overlay').isVisible()) await readAndClose(page);
    await page.locator('[data-focus="notice-report"]').click();
    await expect(dialog(page, 'report')).toBeVisible();
    await expect(dialog(page, 'report').locator('.report-lines li').first()).toBeVisible();
    expect(await brokenWordsUnder(page, '.dialog')).toEqual([]);
    expect(await withWideFont(page, () => brokenWordsUnder(page, '.dialog')), 'with a wide font').toEqual([]);
  });
}
