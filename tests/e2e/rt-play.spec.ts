import { getMap, rt } from '../../src/sim/index.ts';
import { expect, languages, test } from './fixtures.ts';
import { expectLayout } from './hud-helpers.ts';
import { checkTightLines, closeEvents, closePanel, dispatch, expectTargets, openRt, panel, readCommission, screen, side, stepUntil, text, tile, why } from './rt-helpers.ts';
import type { Window } from './rt-helpers.ts';

/**
 * The play screen of the game in real time (step 29a) behind `?rt=1`, without the map: the strip, the family, a member's panel, the
 * notices, the time bar and the panels that stand while the game is paused for them, in English and German, in every layout the gate
 * measures (desktop, tablet, the phone held sideways, an upright tablet and two narrow windows; the compact wide window has
 * rt-play-compact.spec.ts). The game is driven by `window.__tevahRt.step`; no test waits for real time to pass: each waits on an
 * attribute or a text. Seed 12 is the game every test plays.
 */

for (const lang of languages) {
  test.describe(`in ${lang}`, () => {
    test('at tick 0 the commission is read while the game stays paused, and the family, the strip and the time bar stand', async ({ page }) => {
      await openRt(page, lang);
      await expect(panel(page, 'commission')).toBeVisible();
      await expect(panel(page, 'commission').locator('.sheet-title')).toHaveText(text(lang, 'ui.reportview.before'));
      await expect(page.locator('.rt-member')).toHaveCount(8);
      await expect(tile(page, 'noah').locator('.rt-name')).toHaveText(text(lang, 'member.noah'));
      await expect(why(page)).toHaveText(text(lang, 'ui.rt.paused.start'));
      await expect(page.locator('.rt-pause')).toContainText(text(lang, 'ui.rt.time.resume'));
      // Unity is a word, never a number.
      await expect(page.locator('.hud-unity b')).not.toHaveText(/\d/);
      await expectLayout(page, `${lang}: the commission`);
      await expectTargets(page, `${lang}: the commission`);
      await readCommission(page, lang);
      await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
      await expect(screen(page)).toHaveAttribute('data-rt-tick', '0');
      await expectLayout(page, `${lang}: paused at the start`);
    });

    test('pause, resume and the speeds work by pointer and by keyboard, and a speed never starts time', async ({ page }) => {
      await openRt(page, lang);
      await readCommission(page, lang);
      // The first tick tells that the hull's design is needed, which pauses with its panel.
      await stepUntil(page, 1, 1);
      await closePanel(page, 'event');
      await expect(why(page)).toHaveText(text(lang, 'ui.rt.paused.event').replace('{title}', text(lang, 'ui.rt.event.design_needed')));
      // A speed is chosen while paused: the game stays paused.
      await page.locator('.rt-speed[data-speed="2"]').click();
      await expect(screen(page)).toHaveAttribute('data-rt-speed', '2');
      await expect(page.locator('.rt-speed[data-speed="2"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
      await page.locator('.rt-pause').click();
      await expect(screen(page)).toHaveAttribute('data-rt-running', '1');
      await expect(why(page)).toBeHidden();
      await expect(page.locator('.rt-pause')).toContainText(text(lang, 'ui.rt.time.pause'));
      await page.locator('.rt-pause').click();
      await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
      await expect(screen(page)).toHaveAttribute('data-rt-paused-by', 'player');
      await expect(why(page)).toHaveText(text(lang, 'ui.rt.paused.player'));
      // The keyboard: with the focus on no control, Space starts and stops, and 1, 2 and 3 choose a speed.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('3');
      await expect(screen(page)).toHaveAttribute('data-rt-speed', '4');
      await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
      await page.keyboard.press('Space');
      await expect(screen(page)).toHaveAttribute('data-rt-running', '1');
      await page.keyboard.press('Space');
      await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
      await page.keyboard.press('1');
      await expect(screen(page)).toHaveAttribute('data-rt-speed', '1');
      // A member's panel opens from the keyboard, and Escape closes it and gives the focus back to the tile.
      await tile(page, 'shem').focus();
      await page.keyboard.press('Enter');
      await expect(side(page)).toBeVisible();
      await expect(side(page).locator('.rt-side-head .hud-h')).toHaveText(text(lang, 'member.shem'));
      // The panel's heading takes the focus to be read, but it is not a control: it shows no outline. The next Tab reaches the panel's
      // first control, which shows its own.
      const heading = side(page).locator('[data-focus="side-title"]');
      await expect(heading).toBeFocused();
      expect(await heading.evaluate((node) => getComputedStyle(node).outlineStyle)).toBe('none');
      await page.keyboard.press('Tab');
      const close = side(page).locator('[data-focus="side-close"]');
      await expect(close).toBeFocused();
      expect(await close.evaluate((node) => getComputedStyle(node).outlineStyle)).not.toBe('none');
      await page.keyboard.press('Escape');
      await expect(side(page)).toBeHidden();
      await expect(tile(page, 'shem')).toBeFocused();
      // Space on a button is the button's: it opens the panel again and does not start time.
      await page.keyboard.press('Space');
      await expect(side(page)).toBeVisible();
      await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
    });

    test('a member gets a role and a zone from the list, an order is given, and one is refused with its reason in words', async ({ page }) => {
      await openRt(page, lang);
      await readCommission(page, lang);
      await stepUntil(page, 1, 1);
      await closePanel(page, 'event');
      await tile(page, 'japheth').click();
      await expect(side(page).locator('.rt-side-head .hud-h')).toHaveText(text(lang, 'member.japheth'));
      // A role the family has not learned yet says why, in words, and cannot be chosen.
      const joiner = side(page).locator('[data-focus="role:joiner"]');
      await expect(joiner).toHaveAttribute('aria-disabled', 'true');
      await expect(joiner.locator('.rt-choice-note')).toHaveText(text(lang, 'ui.refusal.skill_missing'));
      await expectLayout(page, `${lang}: a member's panel`);
      await expectTargets(page, `${lang}: a member's panel`);
      // A feller needs a place: the list of woods opens, and the first is chosen.
      await side(page).locator('[data-focus="role:feller"]').click();
      await expect(side(page).locator('[data-focus="list-title"]')).toHaveText(text(lang, 'ui.rt.member.places_for').replace('{role}', text(lang, 'ui.rt.role.feller')));
      await expectLayout(page, `${lang}: the list of places`);
      await side(page).locator('.rt-places .rt-choice').first().click();
      await expect(tile(page, 'japheth')).toHaveAttribute('data-role', 'feller');
      await expect(tile(page, 'japheth').locator('.rt-role')).toHaveText(text(lang, 'ui.rt.role.feller'));
      await expect(side(page).locator('.rt-works-at')).toBeVisible();
      // An order: Ham explores the first place of the list.
      await tile(page, 'ham').click();
      await side(page).locator('[data-focus="order:explore"]').click();
      await side(page).locator('.rt-places .rt-choice:not([aria-disabled="true"])').first().click();
      await expect(side(page).locator('.rt-now-order')).toContainText(text(lang, 'ui.order.explore'));
      // After the upper river has become unsafe, exploring there is refused, with the reason under the place.
      const tick = await stepUntil(page, 905, 1000);
      expect(tick).toBe(905);
      await closeEvents(page);
      await tile(page, 'shem').click();
      await side(page).locator('[data-focus="order:explore"]').click();
      const upper = side(page).locator('.rt-places .rt-choice', { hasText: text(lang, 'region.upper_river.in') }).first();
      await expect(upper).toHaveAttribute('aria-disabled', 'true');
      await expect(upper.locator('.rt-choice-note')).toHaveText(text(lang, 'ui.refusal.region_unsafe'));
      // (Forced: a control marked as not available is one Playwright waits for; the click itself must change nothing.)
      await upper.click({ force: true });
      await expect(side(page).locator('[data-focus="list-title"]')).toBeVisible();
    });

    test('an alert names a member in danger, and the notice calls them home', async ({ page }) => {
      await openRt(page, lang);
      await readCommission(page, lang);
      for (const member of ['noah', 'noah_wife', 'shem_wife', 'ham_wife'] as const) await dispatch(page, { type: 'set_role', member, role: 'farmer' });
      const lower = rt.centreOf(254);
      await dispatch(page, { type: 'order', member: 'ham', order: { kind: 'explore', x: lower.x, y: lower.y } });
      await stepUntil(page, 200, 200);
      // A wood along the lower river, once explored (getMap: hex 350 lies there).
      expect(getMap().hexes[350]?.region).toBe('lower_river');
      expect(await dispatch(page, { type: 'set_role', member: 'shem', role: 'feller', zone: rt.centreOf(350) })).toEqual({ ok: true });
      const tick = await stepUntil(page, 'alert', 3000);
      await closeEvents(page);
      const region = await page.evaluate(() => (window as Window).__tevahRt?.view()?.alerts.find((a) => a.members.length > 0)?.region);
      expect(region, `an alert by tick ${tick}`).toBe('lower_river');
      const notice = page.locator('.rt-notice[data-notice="alert:lower_river"]');
      await expect(notice).toBeVisible();
      await expect(notice.locator('.rt-named-member')).toHaveText([text(lang, 'member.shem')]);
      await expect(tile(page, 'shem')).toHaveAttribute('data-marks', /alert/);
      await expect(why(page)).toHaveText(text(lang, 'ui.rt.paused.alert').replace('{region_in}', text(lang, 'region.lower_river.in')));
      await expectLayout(page, `${lang}: an alert`);
      await expectTargets(page, `${lang}: an alert`);
      // The member's name opens their panel, which offers the call home too; Escape closes it again.
      await notice.locator('.rt-named-member').click();
      await expect(side(page).locator('.rt-side-head .hud-h')).toHaveText(text(lang, 'member.shem'));
      await expect(side(page).locator('.rt-recall')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(side(page)).toBeHidden();
      // The notice's button calls everyone it names home.
      await notice.locator('.btn-primary').click();
      await expect(tile(page, 'shem')).toHaveAttribute('data-marks', /recalled/);
      expect(await page.evaluate(() => (window as Window).__tevahRt?.view()?.members.find((m) => m.id === 'shem')?.recalled)).toBe(true);
      await tile(page, 'shem').click();
      await expect(side(page).locator('.rt-recall')).toBeHidden();
      await expect(side(page).locator('.rt-now-marks')).toContainText(text(lang, 'ui.rt.mark.recalled'));
    });

    test('the tight lines fit: a tile on an errand or waiting for logs, the longest reasons, a panel with the longest name, and its call home', async ({ page }) => {
      await checkTightLines(page, lang);
      await expect(side(page).locator('.rt-recall')).toBeVisible();
    });

    test('with the switch set, the season ends in a few lines, and closing them does not start time', async ({ page }) => {
      await openRt(page, lang);
      await readCommission(page, lang);
      await dispatch(page, { type: 'set_option', option: 'pause_at_season_end', on: true });
      const tick = await stepUntil(page, 'season_end', 400);
      expect(tick).toBe(300);
      await closeEvents(page);
      const dialog = panel(page, 'season');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.sheet-title')).toHaveText(text(lang, 'ui.rt.season.title').replace('{year}', '1').replace('{season}', text(lang, 'season.sowing')));
      // Each kind once, and nothing counted: no line holds a digit.
      const lines = await dialog.locator('.rt-season-lines li').allTextContents();
      expect(lines.length).toBeGreaterThan(0);
      expect(new Set(lines).size).toBe(lines.length);
      for (const line of lines) expect(line).not.toMatch(/\d/);
      await expect(dialog.locator('.rt-paused-note')).toHaveText(text(lang, 'ui.rt.panel.paused_note'));
      await expectLayout(page, `${lang}: the season's panel`);
      await closePanel(page, 'season');
      await expect(why(page)).toHaveText(text(lang, 'ui.rt.paused.season_end'));
    });

    test('a failure holds the game with its message and the ways back, and after the return the player has paused it', async ({ page }) => {
      await openRt(page, lang);
      await readCommission(page, lang);
      // Nobody works the fields: the food runs out.
      await stepUntil(page, 'failure', 2400);
      const dialog = panel(page, 'failure');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.sheet-title')).toHaveText(text(lang, 'failure.headline'));
      const ways = dialog.locator('.sheet-foot .btn');
      const offers = await page.evaluate(() => (window as Window).__tevahRt?.controller.failure()?.offers.length);
      await expect(ways).toHaveCount(offers ?? -1);
      // The ways back, as the controller offers them: the season's start, or the start of a year.
      const first = await page.evaluate(() => (window as Window).__tevahRt?.controller.failure()?.offers[0]);
      const label = first?.kind === 'year' ? text(lang, 'ui.rt.failure.back_year').replace('{year}', String(first.year)) : text(lang, 'ui.rt.failure.back_season');
      await expect(ways.first()).toHaveText(label);
      await expectLayout(page, `${lang}: a failure`);
      await expectTargets(page, `${lang}: a failure`);
      await ways.first().click();
      await expect(dialog).toHaveCount(0);
      await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
      await expect(screen(page)).toHaveAttribute('data-rt-paused-by', 'player');
      await expect(why(page)).toHaveText(text(lang, 'ui.rt.paused.player'));
      expect(await page.evaluate(() => (window as Window).__tevahRt?.controller.failure())).toBeNull();
    });

    test('a reload brings the game back where it was saved, with the screen on it', async ({ page }) => {
      await openRt(page, lang, '');
      await readCommission(page, lang);
      const tick = await stepUntil(page, 300, 400);
      expect(tick).toBe(300);
      await closeEvents(page);
      await page.evaluate(() => (window as Window).__tevahRt?.flush());
      await expect(screen(page)).toHaveAttribute('data-rt-saving', 'ok');
      await page.reload();
      await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
      await expect(screen(page)).toHaveAttribute('data-rt-tick', '300');
      await expect(why(page)).toHaveText(text(lang, 'ui.rt.paused.loaded'));
      await expect(page.locator('.rt-ring')).toHaveAttribute('data-season', 'growing');
      await expect(page.locator('.rt-calendar-words b')).toHaveText(text(lang, 'ui.hud.year').replace('{year}', '1'));
      await expect(page.locator('.rt-member')).toHaveCount(8);
    });
  });
}
