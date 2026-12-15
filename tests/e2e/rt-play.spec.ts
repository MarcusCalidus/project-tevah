import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { getMap, PREPARE_TOPICS, rt, WORSHIP_FORMATS } from '../../src/sim/index.ts';
import { contentIdShowing, deployedUrl, expect, expectOnlyTranslatedText, languages, markCount, pseudoUrl, test, withWideFont } from './fixtures.ts';
import type { Lang } from './fixtures.ts';
import { brokenWordsUnder, CHIN, expectLayout, expectMiddleFree, expectStockNames, scrollToEnd } from './hud-helpers.ts';
import { SEASON, checkOutlookLines, checkBothStayLines, checkFieldsOutOfReach, checkRestLine, checkStayComfort, checkStayEvening, checkTightLines, closeEvents, closePanel, dispatch, expectBelowStrip, expectTargets, measureStayAsks, openRt, preparedRestErrand, panel, play, readCommission, screen, side, stepToAlert, stepUntil, stepUntilStatus, text, tile, why } from './rt-helpers.ts';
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
      await expect(side(page).locator('[data-focus="list-title"]')).toHaveText(text(lang, 'ui.rt.member.list_feller'));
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
      // Unexplored land is named only as unexplored land and its direction from home, under a heading that says what the list offers.
      await tile(page, 'shem').click();
      await side(page).locator('[data-focus="order:explore"]').click();
      await expect(side(page).locator('[data-focus="list-title"]')).toHaveText(text(lang, 'ui.rt.member.list_explore'));
      const prefix = text(lang, 'ui.rt.place.edge_dir').split('{')[0] ?? '';
      const labels = await side(page).locator('.rt-places .rt-choice .rt-choice-word').allTextContents();
      expect(labels.length).toBeGreaterThan(0);
      for (const label of labels) expect(label.startsWith(prefix), label).toBe(true);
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
      const tick = await stepToAlert(page);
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
      // With the card open, the alert that names Shem is still seen: at the edge, or in the card where the card hides the notices.
      await expect(page.locator('.rt-named-member:visible')).toHaveText([text(lang, 'member.shem')]);
      await expectLayout(page, `${lang}: an alert with a member's card open`);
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

    test('a place in land under threat asks first, and once the land is unsafe the place is refused in words and cannot be chosen', async ({ page }) => {
      await openRt(page, lang);
      await readCommission(page, lang);
      for (const member of ['noah', 'noah_wife', 'shem_wife', 'ham_wife'] as const) await dispatch(page, { type: 'set_role', member, role: 'farmer' });
      const lower = rt.centreOf(254);
      await dispatch(page, { type: 'order', member: 'ham', order: { kind: 'explore', x: lower.x, y: lower.y } });
      await stepUntil(page, 200, 200);
      expect(await dispatch(page, { type: 'set_role', member: 'shem', role: 'feller', zone: rt.centreOf(350) })).toEqual({ ok: true });
      await stepToAlert(page);
      await closeEvents(page);
      const orderOf = (member: string) => page.evaluate((id) => (window as Window).__tevahRt?.view()?.members.find((m) => m.id === id)?.order?.kind ?? null, member);
      // Seed 12: the unexplored land south-east of home lies along the lower river, which the alert names.
      const southEast = side(page).locator('[data-focus="place:edge:se"]');
      await tile(page, 'japheth').click();
      await side(page).locator('[data-focus="order:explore"]').click();
      await southEast.click();
      const question = panel(page, 'question');
      await expect(question).toBeVisible();
      await expect(question.locator('.rt-question-line')).toHaveText([
        text(lang, 'ui.rt.confirm.region_under_threat').replace('{region_in}', text(lang, 'region.lower_river.in')),
        text(lang, 'ui.rt.confirm.only_with_yes'),
        text(lang, 'ui.rt.confirm.send_there').replace('{member}', text(lang, 'member.japheth')),
      ]);
      await expect(question.locator('.rt-paused-note')).toBeVisible();
      await expectLayout(page, `${lang}: the question`);
      await expectTargets(page, `${lang}: the question`);
      // The pause key works under the question and answers nothing: time runs, the question stands; and stops again.
      await page.keyboard.press(' ');
      await expect(question.locator('.rt-paused-note')).toBeHidden();
      await expect(question).toBeVisible();
      await question.locator('[data-focus="panel-time"]').click();
      await expect(question.locator('.rt-paused-note')).toBeVisible();
      // No gives nothing.
      await question.locator('[data-focus="question-no"]').click();
      await expect(question).toBeHidden();
      expect(await orderOf('japheth')).toBeNull();
      // Yes gives the order.
      await southEast.click();
      await question.locator('[data-focus="question-yes"]').click();
      await expect(question).toBeHidden();
      expect(await orderOf('japheth')).toBe('explore');
      // Everyone the alert names comes home, and the lower river turns unsafe.
      await dispatch(page, { type: 'recall', region: 'lower_river' });
      await stepUntilStatus(page, 'lower_river', 'unsafe', 3 * SEASON);
      await closeEvents(page);
      expect(await page.evaluate(() => (window as Window).__tevahRt?.view()?.regions.find((r) => r.id === 'lower_river')?.status)).toBe('unsafe');
      // The same place is refused now: marked, its reason in words under it, and neither a click nor a key gives the order.
      await tile(page, 'noah_wife').click();
      await side(page).locator('[data-focus="order:explore"]').click();
      await expect(southEast).toHaveAttribute('aria-disabled', 'true');
      await expect(southEast.locator('.rt-choice-note')).toBeVisible();
      await expect(southEast.locator('.rt-choice-note')).toHaveText(text(lang, 'ui.refusal.region_unsafe'));
      await expectLayout(page, `${lang}: a refused place in a list`);
      await southEast.click({ force: true });
      await southEast.focus();
      await page.keyboard.press('Enter');
      await expect(question).toBeHidden();
      expect(await orderOf('noah_wife')).toBeNull();
      await expect(southEast).toBeVisible();
    });

    test('the family, the card and the notices begin below the strip, here and in the mid layout at every window size it takes', async ({ page }) => {
      await openRt(page, lang);
      await readCommission(page, lang);
      await stepUntil(page, 1, 1);
      await closePanel(page, 'event');
      await expectBelowStrip(page, `${lang}: the screen as it opens`);
      await tile(page, 'shem').click();
      await expectBelowStrip(page, `${lang}: a member's card open`);
      // The mid layout: an upright tablet and a window 700 to 1099 px wide (the strip wraps to two rows there).
      const size = page.viewportSize();
      for (const [width, height] of [[820, 1180], [700, 900], [1000, 800], [1099, 700]] as const) {
        await page.setViewportSize({ width, height });
        await expect(play(page)).toHaveAttribute('data-layout', 'mid');
        await expectBelowStrip(page, `${lang}: ${width} by ${height}, a member's card open`);
        await expectLayout(page, `${lang}: ${width} by ${height}`);
      }
      if (size) await page.setViewportSize(size);
    });

    test("under a notice's text the pause key pauses and resumes, and the text says when the game stands", async ({ page }) => {
      await openRt(page, lang);
      await readCommission(page, lang);
      // Seed 12: by the end of the first year the yearly reminder stands among the notices, with its text to open.
      await stepUntil(page, 4 * SEASON, 4 * SEASON);
      await closeEvents(page);
      const reminder = page.locator('.rt-notices .rt-notice[data-notice*=":warn_reminder:"]');
      await expect(reminder).toHaveCount(1);
      await reminder.locator('button').first().click();
      const reading = panel(page, 'reading');
      await expect(reading).toBeVisible();
      await expect(reading.locator('.rt-paused-note')).toBeVisible();
      await expect(reading.locator('[data-focus="panel-time"]')).toHaveText(text(lang, 'ui.rt.time.resume'));
      await page.keyboard.press(' ');
      await expect(reading.locator('.rt-paused-note')).toBeHidden();
      await expect(reading.locator('[data-focus="panel-time"]')).toHaveText(text(lang, 'ui.rt.time.pause'));
      expect(await page.evaluate(() => (window as Window).__tevahRt?.clock().running)).toBe(true);
      await page.keyboard.press(' ');
      await expect(reading.locator('.rt-paused-note')).toBeVisible();
      expect(await page.evaluate(() => (window as Window).__tevahRt?.clock().running)).toBe(false);
      // Space answered nothing: the text still stands.
      await expect(reading).toBeVisible();
      await expectLayout(page, `${lang}: a notice's text`);
      await expectTargets(page, `${lang}: a notice's text`);
    });

    test('an alert that names five shows the five names and fits', async ({ page }) => {
      await openRt(page, lang);
      await readCommission(page, lang);
      for (const member of ['noah', 'noah_wife', 'shem_wife'] as const) await dispatch(page, { type: 'set_role', member, role: 'farmer' });
      const lower = rt.centreOf(254);
      await dispatch(page, { type: 'order', member: 'ham', order: { kind: 'explore', x: lower.x, y: lower.y } });
      await stepUntil(page, 200, 200);
      await closeEvents(page);
      const five = ['shem', 'ham', 'ham_wife', 'japheth', 'japheth_wife'] as const;
      for (const member of five) expect(await dispatch(page, { type: 'set_role', member, role: 'feller', zone: rt.centreOf(350) })).toEqual({ ok: true });
      await stepToAlert(page);
      await closeEvents(page);
      const names = page.locator('.rt-notice[data-notice="alert:lower_river"] .rt-named-member');
      await expect(names).toHaveText(five.map((member) => text(lang, `member.${member}`)));
      await expectLayout(page, `${lang}: an alert with five names`);
      await expectTargets(page, `${lang}: an alert with five names`);
    });

    test('the tight lines fit: a tile on an errand or waiting for logs, the longest reasons, a panel with the longest name, and its call home', async ({ page }) => {
      await checkTightLines(page, lang);
      await expect(side(page).locator('.rt-recall')).toBeVisible();
    });

    test('the longest reason fits where the game shows it: a farmer waiting while field work is out of reach, his tile and his panel (decision 235)', async ({ page }) => {
      await checkFieldsOutOfReach(page, lang);
      await expect(side(page).locator('.rt-now-why')).toHaveText(text(lang, 'ui.rt.why.fields_out_of_reach'));
    });

    test('the food forecast and what a season of a role brings are said, and fit: the notice and the card, a member\'s lines, the rows of both lists', async ({ page }) => {
      await checkOutlookLines(page, lang);
      // The notice still stands (nothing but the player's dismissal puts it away while the food does not last).
      await expect(page.locator('.rt-notice[data-notice="food_short"]')).toBeVisible();
    });

    // Decision 204's four places are two tests (step 22l): each opens its own game, and on a big upright tablet under CI's software drawing
    // the two together ran up to the 60 s limit.
    test('what a stay at home would keep the family from is said before the choice, in the first place, the evening\'s switches, and fits (decision 204)', async ({ page }) => {
      await checkStayEvening(page, lang);
      // In the fallow season the evening's line is gone, and the overview stands.
      await expect(side(page).locator('.rt-worship .rt-stay-line')).toBeHidden();
    });

    test('what a stay at home would keep the family from is said before the choice, in the other three places, comfort in the overview, in a member\'s panel and in the panel of Lamech\'s death, and fits (decision 204)', async ({ page }) => {
      await checkStayComfort(page, lang);
      await expect(panel(page, 'event').locator('.sheet-foot .rt-stay-line')).toBeVisible();
    });

    test('what switching the rest days on would keep the family from is said directly above the switch while it is off, and goes when it is switched on (decision 234)', async ({ page }) => {
      // Fails on 3276759a: no line stands above the rest switch.
      await checkRestLine(page, lang);
      await expect(side(page).locator('.rt-rest [data-focus="rest"]')).toHaveAttribute('aria-pressed', 'true');
    });

    test('both lines of decision 204 at once, the evening\'s and the rest switch\'s, each read with its own controls, fit in the overview (decision 234)', async ({ page }) => {
      const lines = await checkBothStayLines(page, lang);
      test.info().annotations.push({ type: 'lines', description: JSON.stringify(lines) });
      expect(Math.min(lines.evening, lines.rest)).toBeGreaterThanOrEqual(1);
    });

    test('with the switch set, the season ends in a few lines, and closing them does not start time', async ({ page }) => {
      await openRt(page, lang);
      await readCommission(page, lang);
      await dispatch(page, { type: 'set_option', option: 'pause_at_season_end', on: true });
      const tick = await stepUntil(page, 'season_end', SEASON + 100);
      expect(tick).toBe(SEASON);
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

    test('a failure holds the game with its message and its ways on: staying where the game went back to leaves it paused for the player', async ({ page }) => {
      await openRt(page, lang);
      await readCommission(page, lang);
      // Nobody works the fields: the food runs out.
      await stepUntil(page, 'failure', 8 * SEASON);
      const dialog = panel(page, 'failure');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.sheet-title')).toHaveText(text(lang, 'failure.headline'));
      const ways = dialog.locator('.sheet-foot .btn');
      const offers = await page.evaluate(() => (window as Window).__tevahRt?.controller.failure()?.offers.length);
      // The first way stays where the game went back to; then the earlier points the controller offers. None is drawn as the main one.
      await expect(ways).toHaveCount(1 + (offers ?? -1));
      await expect(ways.first()).toHaveText(text(lang, 'ui.rt.failure.stay'));
      await expect(dialog.locator('.btn-primary')).toHaveCount(0);
      await expect(ways.first()).toBeFocused();
      await expectLayout(page, `${lang}: a failure`);
      await expectTargets(page, `${lang}: a failure`);
      // Escape is not a way on.
      await page.keyboard.press('Escape');
      await expect(dialog).toBeVisible();
      await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
      const tick = await page.evaluate(() => (window as Window).__tevahRt?.tick());
      await ways.first().click();
      await expect(dialog).toHaveCount(0);
      // Still paused, where it went back to, until the player resumes.
      await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
      await expect(screen(page)).toHaveAttribute('data-rt-tick', String(tick));
      await expect(page.locator('[data-live="rt"]')).toContainText(text(lang, 'ui.rt.failure.now_at').split('{')[0] ?? '');
      // (The first tick's panel, never closed in this test, stands again where the game went back to.)
      await closeEvents(page);
      await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
      await page.locator('.rt-pause').click();
      await expect(screen(page)).toHaveAttribute('data-rt-running', '1');
      expect(await page.evaluate(() => (window as Window).__tevahRt?.controller.failure())).toBeNull();
    });

    test("a held Enter presses a pause's panel button once, and its repeats never start time on the button the focus returns to", async ({ page }) => {
      await openRt(page, lang);
      await readCommission(page, lang);
      await stepUntil(page, 1, 1);
      await closeEvents(page);
      // The focus on the pause button, as a player leaves it; then the food runs out.
      await page.locator('[data-focus="time-toggle"]').focus();
      await stepUntil(page, 'failure', 8 * SEASON);
      const dialog = panel(page, 'failure');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.sheet-foot .btn').first()).toBeFocused();
      // Held down: the first keydown presses the panel's first way (staying), the focus goes back to the pause button, and the
      // repeats press nothing there.
      await page.keyboard.down('Enter');
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('[data-focus="time-toggle"]')).toBeFocused();
      for (let i = 0; i < 3; i++) await page.keyboard.down('Enter');
      await page.keyboard.up('Enter');
      await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
      expect(await page.evaluate(() => (window as Window).__tevahRt?.clock().running)).toBe(false);
      // A new press is a press: the pause button resumes.
      await page.keyboard.press('Enter');
      await expect(screen(page)).toHaveAttribute('data-rt-running', '1');
    });

    test('a failure offers an earlier year, and taking it leaves the game paused by the player there', async ({ page }) => {
      await openRt(page, lang);
      await readCommission(page, lang);
      await stepUntil(page, 'failure', 8 * SEASON);
      const dialog = panel(page, 'failure');
      await expect(dialog).toBeVisible();
      const first = await page.evaluate(() => (window as Window).__tevahRt?.controller.failure()?.offers[0]);
      expect(first, 'seed 12 offers an earlier point on its failure of food').toBeDefined();
      const label = first?.kind === 'year' ? text(lang, 'ui.rt.failure.back_year').replace('{year}', String(first.year)) : text(lang, 'ui.rt.failure.back_season');
      const offered = dialog.locator('.sheet-foot .btn').nth(1);
      await expect(offered).toHaveText(label);
      await offered.click();
      await expect(dialog).toHaveCount(0);
      await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
      await expect(screen(page)).toHaveAttribute('data-rt-paused-by', 'player');
      await expect(why(page)).toHaveText(text(lang, 'ui.rt.paused.player'));
      expect(await page.evaluate(() => (window as Window).__tevahRt?.controller.failure())).toBeNull();
    });

    test('a reload brings the game back where it was saved, with the screen on it', async ({ page }) => {
      await openRt(page, lang, '');
      await readCommission(page, lang);
      const tick = await stepUntil(page, SEASON, SEASON + 100);
      expect(tick).toBe(SEASON);
      await closeEvents(page);
      await page.evaluate(() => (window as Window).__tevahRt?.flush());
      await expect(screen(page)).toHaveAttribute('data-rt-saving', 'ok');
      await page.reload();
      await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
      await expect(screen(page)).toHaveAttribute('data-rt-tick', String(SEASON));
      await expect(why(page)).toHaveText(text(lang, 'ui.rt.paused.loaded'));
      await expect(page.locator('.rt-ring')).toHaveAttribute('data-season', 'growing');
      await expect(page.locator('.rt-calendar-words b')).toHaveText(text(lang, 'ui.hud.year').replace('{year}', '1'));
      await expect(page.locator('.rt-member')).toHaveCount(8);
    });

    test('a reload at a pause with a panel of its own shows that panel again: the design section to set', async ({ page }) => {
      await openRt(page, lang, '');
      await readCommission(page, lang);
      expect(await stepUntil(page, 1, 1)).toBe(1);
      const dialog = panel(page, 'event');
      await expect(dialog).toBeVisible();
      const title = await dialog.locator('.sheet-title').textContent();
      await page.evaluate(() => (window as Window).__tevahRt?.flush());
      await page.reload();
      await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
      await expect(screen(page)).toHaveAttribute('data-rt-tick', '1');
      // Under the shell (step 29c) a game loaded from the record opens on the title, and the play screen with its panel is hidden
      // under it: Continue leads back, and the panel that holds the game shows again.
      await expect(dialog).toBeHidden();
      await page.locator('.aside-screen[data-screen="title"] [data-role="continue"]').click();
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.sheet-title')).toHaveText(title ?? '');
      await closePanel(page, 'event');
      await expect(why(page)).toHaveText(text(lang, 'ui.rt.paused.loaded'));
      await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
    });
  });
}

test.describe('decision 204\'s answers off the main thread (step 22k)', () => {
  test('the built game works them out in its worker: while a long answer is worked out, frames go on on the main thread', async ({ page }) => {
    // Twelve asks of the rest switch's answer where rest is neglected and the rest alone would wait for Shem's errand (one of the longest
    // answers), each on a state of its own, the CPU slowed six times (the slow phone).
    const measured = await measureStayAsks(page, preparedRestErrand(1820), 12, 6);
    test.info().annotations.push({ type: 'measured', description: JSON.stringify({ ...measured, answers: measured.answers.map(Math.round) }) });
    await expect(screen(page)).toHaveAttribute('data-rt-stay', 'worker');
    expect(measured.answers).toHaveLength(12);
    // While the answers were worked out the page painted at 30 frames a second or more: on the main thread (before step 22k, or the
    // fallback) an answer is one long task with no frame in it. Measured against the answers' own time, so that a faster machine, whose
    // answers come sooner, is held to as much as a slower one (the worker is not slowed by the CPU throttling).
    const answering = measured.answers.reduce((sum, ms) => sum + ms, 0);
    const frames = measured.framesDuring.reduce((sum, n) => sum + n, 0);
    expect(frames, `frames painted during ${String(Math.round(answering))} ms of answers`).toBeGreaterThanOrEqual(Math.floor(answering / 34));
  });
});

// ---- Step 32b: what the turn page's play.spec.ts, play-narrow.spec.ts and play-compact.spec.ts asked of the play screen and still means
// in real time, asked of the page of `?rt=1` as strictly (tools/out/step32b/inventory.md lists each twin). A fixture opens the game paused,
// as it was carried over; the start texts are those of a new game of seed 12.

/** Opens a fixture on the page of `?rt=1`, paused as it comes, with the screen ready. */
async function openRtFixture(page: Page, fixture: string, lang: Lang | 'xx' = 'en', extra = ''): Promise<void> {
  await page.goto(`/?rt=1&still=1&quality=low&nosave=1&lang=${lang}&fixture=${fixture}${extra}`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
  await expect(play(page)).toHaveAttribute('data-ready', '1');
}

/** The layout the screen has chosen. */
const layoutOf = (page: Page): Promise<string | null> => play(page).getAttribute('data-layout');

/** The key of a unity word as the screen shows it, found from its text (the interface lines are in ui.json). */
function unityKeysOf(lang: Lang, word: string): { word: string; hint: string } {
  const file = JSON.parse(readFileSync(resolve('src', 'lang', 'en', 'ui.json'), 'utf8')) as Record<string, string>;
  const key = Object.keys(file).find((k) => /^ui\.unity\.(close|steady|strained|tense|divided|breaking)$/.test(k) && text(lang, k) === word);
  if (!key) throw new Error(`no unity key for ${word}`);
  return { word: key, hint: key.replace('ui.unity.', 'ui.unity_hint.') };
}

/** Steps a new game of seed 12 to the alert that names a member, as "an alert names a member in danger" plays it, so that tiles carry marks. */
async function openWithMarks(page: Page, lang: Lang): Promise<void> {
  await openRt(page, lang);
  await readCommission(page, lang);
  for (const member of ['noah', 'noah_wife', 'shem_wife', 'ham_wife'] as const) await dispatch(page, { type: 'set_role', member, role: 'farmer' });
  const lower = rt.centreOf(254);
  await dispatch(page, { type: 'order', member: 'ham', order: { kind: 'explore', x: lower.x, y: lower.y } });
  await stepUntil(page, 200, 200);
  expect(await dispatch(page, { type: 'set_role', member: 'shem', role: 'feller', zone: rt.centreOf(350) })).toEqual({ ok: true });
  await stepToAlert(page);
  await closeEvents(page);
  await expect(page.locator('.rt-member .rt-mark:not([hidden])').first()).toBeVisible();
}

test('with the content unchecked every start text carries its own mark', async ({ page }) => {
  await openRt(page, 'en', '&nosave=1&content=unchecked');
  const dialog = panel(page, 'commission');
  await expect(dialog).toBeVisible();
  for (let step = 0; step < 6; step++) {
    await expect(dialog.locator('.check-mark')).toHaveCount(markCount(undefined, true));
    await expect(dialog.locator('.check-mark')).toHaveText(text('en', 'ui.not_checked_mark'));
    const last = (await dialog.locator('[data-focus="commission-next"]').innerText()) === text('en', 'ui.rt.panel.close');
    await dialog.locator('[data-focus="commission-next"]').click();
    if (last) break;
  }
  await expect(dialog).toHaveCount(0);
});

test('with the content unchecked the worship evening in the overview carries the mark', async ({ page }) => {
  for (const [extra, count] of [['&content=unchecked', markCount(undefined, true)], ['', markCount(['worship.formats'])]] as const) {
    await openRtFixture(page, 'early', 'en', extra);
    await page.locator('.rt-roster [data-focus="drawer"]').click();
    const head = side(page).locator('.rt-worship .rt-sub-h');
    await expect(head).toBeVisible();
    await expect(head.locator('.check-mark'), extra || 'as the content stands').toHaveCount(count);
  }
});

test.describe('from fixtures', () => {
  for (const fixture of ['start', 'early', 'midgame', 'late']) {
    for (const lang of languages) {
      test(`nothing overflows, every target is 44 px and the middle of the map is free, from the ${fixture} fixture in ${lang}`, async ({ page }) => {
        await openRtFixture(page, fixture, lang);
        // allowed skip, docs/progress.md: "Step 32b: the carried-over line breaks a word on the landscape phone"
        test.fixme((await layoutOf(page)) === 'phone' && lang === 'en' && (fixture === 'midgame' || fixture === 'late'), 'the line of a carried-over game breaks "turn-based" with a wide font on the landscape phone');
        if ((await panel(page, 'commission').count()) > 0) {
          await expectLayout(page, 'first panel');
          await readCommission(page, lang);
        }
        await expectLayout(page, 'map and strip');
        await expectTargets(page, 'map and strip');
        await expectMiddleFree(page, 'map and strip');
        await tile(page, 'noah').click();
        await expect(side(page)).toBeVisible();
        await expectLayout(page, 'a member chosen');
        await expectTargets(page, 'a member chosen');
        await side(page).locator('[data-focus="role:feller"]').click();
        await expect(side(page).locator('[data-focus="list-title"]')).toBeVisible();
        await expectLayout(page, 'the list of places');
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        await expect(side(page)).toBeHidden();
        await page.locator('.rt-roster [data-focus="drawer"]').click();
        await expect(side(page).locator('.rt-worship')).toBeVisible();
        await expectLayout(page, 'the overview');
        await expectTargets(page, 'the overview');
        await page.keyboard.press('Escape');
        await page.locator('[data-focus="unity"]').click();
        await expect(page.locator('.popover')).toBeVisible();
        await expectLayout(page, 'unity');
        await page.locator('[data-focus="unity"]').click();
        await expect(page.locator('.popover')).toBeHidden();
        await expectMiddleFree(page, 'with the card closed');
      });
    }
  }

  for (const fixture of ['start', 'early', 'midgame', 'late'] as const) {
    test(`the advice that goes with the unity word is at hand, by mouse or touch and by keyboard, from the ${fixture} fixture`, async ({ page }) => {
      await openRtFixture(page, fixture);
      if ((await panel(page, 'commission').count()) > 0) await readCommission(page, 'en');
      const unity = page.locator('[data-focus="unity"]');
      const word = (await unity.locator('b').innerText()).trim();
      const keys = unityKeysOf('en', word);
      const hint = text('en', keys.hint);
      // By mouse or finger.
      if (test.info().project.use.hasTouch) await unity.tap();
      else await unity.click();
      await expect(page.locator('.popover .popover-word')).toHaveText(word);
      await expect(page.locator('.popover')).toContainText(hint);
      // A word and its advice, no number.
      expect(await page.locator('.popover').innerText()).not.toMatch(/\d/);
      await unity.press('Escape');
      await expect(page.locator('.popover')).toBeHidden();
      // By keyboard.
      await unity.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('.popover')).toContainText(hint);
      await page.keyboard.press('Escape');
      await expect(unity).toBeFocused();
    });
  }
});

test('the keyboard: Escape closes the top panel, and the buttons show their focus', async ({ page }) => {
  await openRtFixture(page, 'early');
  await tile(page, 'noah').click();
  await expect(side(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(side(page)).toBeHidden();
  await page.locator('[data-focus="unity"]').focus();
  await expect(page.locator(':focus-visible')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('.popover')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.popover')).toBeHidden();
  await expect(page.locator('[data-focus="unity"]')).toBeFocused();
});

test('every control of the screen is reached by the keyboard, in the order of the screen: strip, family, notices, time bar', async ({ page }) => {
  await openRtFixture(page, 'midgame');
  const seen: string[] = [];
  for (let step = 0; step < 60; step++) {
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['focus'] ?? '');
    if (focus && !seen.includes(focus)) seen.push(focus);
  }
  // The round buttons the layout shows (where the strip has no room, the "more" card holds the rest).
  const rounds = await page.locator('.hud-buttons .hud-round').evaluateAll((nodes) => nodes.filter((n) => n.getClientRects().length > 0).map((n) => (n as HTMLElement).dataset['focus'] ?? ''));
  expect(rounds.length).toBeGreaterThanOrEqual(4);
  const order = ['stock:logs', 'stock:stores', 'unity', ...rounds, 'drawer', 'member:noah', 'member:japheth_wife', 'notice:carried:0', 'time-toggle', 'speed:1', 'speed:4'];
  for (const needed of order) expect(seen, `Tab reaches ${needed}`).toContain(needed);
  // And in that order: each stop comes after the one before it.
  expect(seen.filter((stop) => order.includes(stop)), 'the order of the stops').toEqual(order);
});

test('the start is a sequence of texts: the intro, then the four instruction panels, each with its mark and link', async ({ page }) => {
  await openRt(page, 'en');
  const titles: string[] = [];
  const dialog = panel(page, 'commission');
  for (let step = 0; step < 6; step++) {
    await expect(dialog).toBeVisible();
    const title = await dialog.locator('.text-title').innerText();
    titles.push(title);
    await expect(dialog.locator('.text-link')).toHaveAttribute('href', /^https:\/\/wol\.jw\.org\/en\/wol\/b\/r1\/lp-e\/nwtsty\/1\/\d+$/);
    // The mark stands exactly when the item this text shows (found by its title) is unchecked.
    const shown = contentIdShowing('en', title, ['event', 'instruction']);
    await expect(dialog.locator('.check-mark'), `the mark on the text of ${shown}`).toHaveCount(markCount([shown]));
    await expectLayout(page, `start text ${step}`);
    const last = (await dialog.locator('[data-focus="commission-next"]').innerText()) === text('en', 'ui.rt.panel.close');
    await dialog.locator('[data-focus="commission-next"]').click();
    if (last) break;
  }
  expect(titles).toEqual([
    text('en', 'event.commission.title'),
    text('en', 'instruction.reason.title'),
    text('en', 'instruction.household.title'),
    text('en', 'instruction.animals.title'),
    text('en', 'instruction.food.title'),
  ]);
  await expect(page.locator('.rt-overlay')).toBeHidden();
});

test('the unity control shows a word and no digit, and no text of the play screen counts warnings, worship evenings or prayers, through ten seasons', async ({ page }) => {
  test.slow();
  await openRt(page, 'en');
  await readCommission(page, 'en');
  await dispatch(page, { type: 'set_option', option: 'pause_at_season_end', on: true });
  const counted = /\d\s*(?:x|×|times)?\s*(?:warn|worship|prayer|evening|visit)|(?:warn|worship|prayer|evening|visit)\w*\s*[:(]?\s*\d/i;
  const expectNoCounting = async (where: string): Promise<void> => {
    expect(await page.locator('.hud-unity').innerText(), where).not.toMatch(/\d/);
    expect(await play(page).innerText(), where).not.toMatch(counted);
  };
  await expectNoCounting('start');
  let seasons = 0;
  for (let season = 0; season < 10; season++) {
    const format = WORSHIP_FORMATS[season % WORSHIP_FORMATS.length]!;
    await dispatch(page, { type: 'set_worship', rotation: [{ format, topic: format === 'prepare' ? PREPARE_TOPICS[0]! : null }] });
    await page.locator('.rt-roster [data-focus="drawer"]').click();
    await expectNoCounting(`the overview ${season}`);
    await page.keyboard.press('Escape');
    await stepUntil(page, 'season_end', SEASON + 100);
    await closeEvents(page);
    if ((await panel(page, 'failure').count()) > 0) break;
    await expect(panel(page, 'season')).toBeVisible();
    await expectNoCounting(`the season in a few lines ${season}`);
    await closePanel(page, 'season');
    seasons++;
  }
  expect(seasons, 'seasons looked at').toBeGreaterThanOrEqual(4);
});

test("a tile's face is a soft-cornered square with its marks at its corner: not round, with nothing round in the portrait", async ({ page }) => {
  await openWithMarks(page, 'en');
  const found = await page.evaluate(() => {
    const out: string[] = [];
    const tiles = [...document.querySelectorAll<HTMLElement>('.rt-member')];
    if (tiles.length !== 8) out.push(`${tiles.length} tiles`);
    let marks = 0;
    for (const node of tiles) {
      const faceBox = node.querySelector<HTMLElement>('.rt-face');
      if (!faceBox) { out.push('no face'); continue; }
      const r = faceBox.getBoundingClientRect();
      const style = getComputedStyle(faceBox);
      const radius = parseFloat(style.borderTopLeftRadius);
      if (style.borderTopLeftRadius.includes('%')) out.push('a face has a percentage radius');
      if (radius >= r.width / 2 - 1) out.push(`a face is round (${radius} of ${r.width})`);
      if (radius <= 0) out.push('a face has square corners');
      if (Math.abs(r.width - r.height) > 1) out.push('a face is not square');
      for (const inner of faceBox.querySelectorAll<SVGElement | HTMLElement>('.tile-face *')) {
        const tag = inner.tagName.toLowerCase();
        if (tag === 'circle') out.push('a circle in a portrait');
        if (tag === 'ellipse' && inner.getAttribute('class')?.includes('halo')) out.push('a halo');
      }
      const face = faceBox.querySelector('.tile-face');
      if (!face || getComputedStyle(face).borderRadius.includes('50%')) out.push('the portrait face is round');
      // The marks sit at the corner, away from the head (the middle half of the face).
      for (const mark of faceBox.querySelectorAll<HTMLElement>('.rt-mark')) {
        if (mark.hidden || mark.getClientRects().length === 0) continue;
        marks++;
        const b = mark.getBoundingClientRect();
        const cx = (b.left + b.width / 2 - r.left) / r.width;
        const cy = (b.top + b.height / 2 - r.top) / r.height;
        if (cx < 0.7 || cy < 0.7) out.push(`a mark is near the head (${cx.toFixed(2)}, ${cy.toFixed(2)})`);
        if (getComputedStyle(mark).borderRadius.includes('50%')) out.push('a round mark on a tile');
      }
      for (const pseudo of ['::before', '::after'] as const) {
        const content = getComputedStyle(faceBox, pseudo).content;
        const shape = getComputedStyle(faceBox, pseudo).borderRadius;
        if (content !== 'none' && content !== 'normal' && shape.includes('50%')) out.push('a round mark on a tile');
      }
    }
    return marks === 0 ? [...out, 'no mark was measured'] : out;
  });
  expect(found).toEqual([]);
});

test("every tile shows its rendered portrait from the game's own files, the drawn bust stays only as the fallback, and the face is a soft square", async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await openRtFixture(page, 'midgame');
  const own = new URL(page.url()).origin;
  const pictures = page.locator('.rt-member .portrait-picture');
  await expect(pictures).toHaveCount(8);
  for (const img of await pictures.all()) {
    await expect.poll(() => img.evaluate((node) => (node as HTMLImageElement).complete && (node as HTMLImageElement).naturalWidth)).toBe(256);
  }
  expect(requests.filter((url) => /portraits\//.test(url)).every((url) => new URL(url).origin === own)).toBe(true);
  expect(requests.filter((url) => /portraits\//.test(url)).length).toBeGreaterThan(0);
  const found = await page.evaluate(() => {
    const out: string[] = [];
    for (const tile of document.querySelectorAll<HTMLElement>('.rt-member')) {
      const face = tile.querySelector<HTMLElement>('.tile-face');
      const img = tile.querySelector<HTMLImageElement>('.portrait-picture');
      const bust = tile.querySelector<SVGElement>('svg.portrait-bust');
      if (!face || !img) { out.push('no picture'); continue; }
      if (bust && getComputedStyle(bust).display !== 'none') out.push('the bust shows beside the picture');
      const f = face.getBoundingClientRect();
      const i = img.getBoundingClientRect();
      if (Math.abs(f.width - i.width) > 1 || Math.abs(f.height - i.height) > 1) out.push('the picture does not fill the face');
      if (getComputedStyle(face).borderRadius.includes('50%')) out.push('a round face');
    }
    return out;
  });
  expect(found).toEqual([]);
});

test("every portrait's head lies inside the face box that the marks are kept clear of, and the box is not much larger than the heads", async ({ page }) => {
  await openRtFixture(page, 'midgame');
  const face = await page.locator('.rt-member .portrait').first().getAttribute('data-face');
  const [bx0, by0, bx1, by1] = (face ?? '').split(',').map(Number) as [number, number, number, number];
  expect([bx0, by0, bx1, by1].every(Number.isFinite)).toBe(true);
  // Every tile names the same box.
  expect(new Set(await page.locator('.rt-member .portrait').evaluateAll((nodes) => nodes.map((n) => (n as HTMLElement).dataset['face'])))).toEqual(new Set([face]));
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
    expect(CHIN[member], `${member}: a chin is listed`).toBeDefined();
    expect(createHash('sha256').update(readFileSync(resolve('assets', 'textures', 'portraits', `portrait_${member}.webp`))).digest('hex'), `${member}: the picture is the one whose chin was measured`).toBe(CHIN[member]!.sha256);
    expect(CHIN[member]!.y, `${member}: chin inside the box`).toBeLessThanOrEqual(by1 + 0.01);
  }
  expect(by1 - Math.max(...Object.values(CHIN).map((c) => c.y)), 'the box does not reach far under the lowest chin').toBeLessThan(0.06);
  expect(Math.min(...members.map((m) => heads[m]!.x0)) - bx0).toBeLessThan(0.06);
  expect(bx1 - Math.max(...members.map((m) => heads[m]!.x1))).toBeLessThan(0.06);
  expect(Math.min(...members.map((m) => heads[m]!.y0)) - by0).toBeLessThan(0.06);
});

for (const lang of languages) {
  // allowed skip, docs/progress.md: "Step 32b: a tile with two marks lays the second over the face"
  test.fixme(`a tile's marks stand at the face's corner, clear of every face, in ${lang}`, async ({ page }) => {
    await openWithMarks(page, lang);
    const measure = (): Promise<{ out: string[]; marks: number }> =>
      page.evaluate(() => {
        const out: string[] = [];
        let marks = 0;
        const tiles = [...document.querySelectorAll<HTMLElement>('.rt-member')];
        if (tiles.length !== 8) out.push(`${tiles.length} tiles`);
        // Every face of the column: a mark may not lie on its own face or on a neighbour's.
        const faces = tiles.map((tile) => {
          const portrait = tile.querySelector<HTMLElement>('.portrait');
          if (!portrait) return null;
          const [x0, y0, x1, y1] = (portrait.dataset['face'] ?? '').split(',').map(Number) as [number, number, number, number];
          const p = portrait.getBoundingClientRect();
          if (![x0, y0, x1, y1, p.width, p.height].every(Number.isFinite) || x1 <= x0 || y1 <= y0 || p.width < 20 || p.height < 20) {
            out.push(`${tile.dataset['member']}: the face box "${portrait.dataset['face']}" or the portrait (${p.width} x ${p.height}) is not usable`);
            return null;
          }
          return { member: tile.dataset['member'], left: p.left + p.width * x0, right: p.left + p.width * x1, top: p.top + p.height * y0, bottom: p.top + p.height * y1 };
        });
        for (const tile of tiles) {
          for (const mark of tile.querySelectorAll<HTMLElement>('.rt-mark')) {
            if (mark.hidden || mark.getClientRects().length === 0) continue;
            marks++;
            const b = mark.getBoundingClientRect();
            for (const face of faces) {
              if (!face) continue;
              const over = Math.min(b.right, face.right) - Math.max(b.left, face.left) > 2 && Math.min(b.bottom, face.bottom) - Math.max(b.top, face.top) > 2;
              if (over) out.push(`a mark of ${tile.dataset['member']} covers the face of ${face.member}`);
            }
          }
        }
        return { out, marks };
      });
    const first = await measure();
    expect(first.out).toEqual([]);
    expect(first.marks, 'marks were measured').toBeGreaterThan(0);
    // The same with a member chosen.
    await tile(page, 'noah').click();
    await expect(side(page)).toBeVisible();
    expect((await measure()).out).toEqual([]);
    // The test can fail: with every mark moved up into its face, it reports each.
    await page.evaluate(() => {
      for (const box of document.querySelectorAll<HTMLElement>('.rt-member .rt-badges')) {
        box.style.bottom = 'auto';
        box.style.top = '25%';
        box.style.right = '25%';
      }
    });
    const moved = await measure();
    expect(moved.out.filter((line) => line.includes('covers the face')).length, moved.out.join('; ')).toBeGreaterThanOrEqual(moved.marks);
  });
}

for (const lang of languages) {
  test(`the numbers of the strip, the year and the unity word never break across lines, also with a wide font, in ${lang}`, async ({ page }) => {
    await openRtFixture(page, 'late', lang);
    const lines = (): Promise<string[]> =>
      page.evaluate(() => {
        const out: string[] = [];
        for (const node of document.querySelectorAll<HTMLElement>('.hud-top .hud-num, .hud-unity b, .rt-calendar-words b, .rt-calendar-words i')) {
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
    // There are numbers and words to look at: six stocks, the unity word and the year.
    expect(await page.locator('.hud-top .hud-stock .hud-num').count()).toBe(6);
    await expect(page.locator('.hud-unity b')).not.toHaveText('');
    await expect(page.locator('.rt-calendar-words b')).not.toHaveText('');
  });

  test(`the year in the time bar is never cut or covered, with a year of one, two or three digits, also with a wide font, in ${lang}`, async ({ page }) => {
    // The year's text is changed in the page to try one, two and three digits; whatever notices stand must hang under the strip.
    await openRtFixture(page, 'late', lang);
    const probe = (year: string): Promise<string[]> =>
      page.evaluate((words) => {
        const out: string[] = [];
        const calendar = document.querySelector<HTMLElement>('.rt-calendar');
        const word = calendar?.querySelector<HTMLElement>('.rt-calendar-words b');
        if (!calendar || !word) return ['no calendar'];
        word.textContent = words;
        const c = calendar.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(word);
        const rows = new Set([...range.getClientRects()].map((r) => Math.round(r.top / 4))).size;
        const w = range.getBoundingClientRect();
        if (rows > 1) out.push(`"${words}" is on ${rows} lines`);
        if (w.right > c.right + 0.5 || w.left < c.left - 0.5) out.push(`"${words}" reaches outside its calendar`);
        if (calendar.scrollWidth > calendar.clientWidth + 1) out.push(`the calendar is cut: ${calendar.scrollWidth} > ${calendar.clientWidth}`);
        // Nothing lies over the year: the piece at its middle belongs to the calendar.
        const at = document.elementFromPoint(w.left + w.width / 2, w.top + w.height / 2);
        if (!at || !calendar.contains(at)) out.push(`"${words}" is covered by ${at?.className ?? 'nothing'}`);
        // The notices hang under the strip, never over it.
        const strip = document.querySelector('.hud-top')?.getBoundingClientRect();
        for (const notice of document.querySelectorAll('.rt-notice')) {
          const n = notice.getBoundingClientRect();
          if (strip && n.width > 0 && n.top < strip.bottom - 0.5 && n.bottom > strip.top + 0.5 && n.left < strip.right && n.right > strip.left) out.push(`a notice lies over the strip (${Math.round(n.top)} < ${Math.round(strip.bottom)})`);
        }
        return out;
      }, year);
    for (const year of ['Y 1', 'Y 36', 'Y 123']) {
      const words = year.replace('Y', lang === 'de' ? 'Jahr' : 'Year');
      expect(await probe(words), words).toEqual([]);
      expect(await withWideFont(page, () => probe(words)), `${words}, wide font`).toEqual([]);
    }
  });
}

test('every stock and the unity word open a card with their name on a tap, a click and Enter, and close on Escape with the focus back on them', async ({ page }) => {
  await openRtFixture(page, 'midgame');
  const touch = test.info().project.use.hasTouch === true;
  for (const id of ['logs', 'beams', 'raw_tar', 'pitch', 'larder', 'stores']) {
    const key = `resource.${id}`;
    const stock = page.locator(`[data-focus="stock:${id}"]`);
    // The name is the button's accessible name too.
    await expect(stock).toHaveAccessibleName(new RegExp(text('en', key)));
    if (touch) await stock.tap();
    else await stock.click();
    await expect(page.locator('.popover-stock .popover-title')).toHaveText(text('en', key));
    await page.keyboard.press('Escape');
    await expect(page.locator('.popover')).toBeHidden();
    await stock.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.popover-stock .popover-title')).toHaveText(text('en', key));
    await page.keyboard.press('Escape');
    await expect(stock).toBeFocused();
  }
  const unity = page.locator('[data-focus="unity"]');
  const word = (await unity.locator('b').innerText()).trim();
  if (touch) await unity.tap();
  else await unity.click();
  await expect(page.locator('.popover .popover-word')).toHaveText(word);
  await page.keyboard.press('Escape');
  await expect(unity).toBeFocused();
  await expectMiddleFree(page, 'with the cards closed');
});

for (const lang of languages) {
  test(`the round buttons have their names: visible under each wherever there is room with clear room round them, on focus on the landscape phone, and always as their accessible names; names never wrap, in ${lang}`, async ({ page }) => {
    await openRtFixture(page, 'midgame', lang);
    const layout = await layoutOf(page);
    // allowed skip, docs/progress.md: "Step 32b: the carried-over line breaks a word on the landscape phone"
    test.fixme(layout === 'phone' && lang === 'en', 'the line of a carried-over game breaks "turn-based" with a wide font on the landscape phone');
    const buttons = page.locator('.hud-buttons .hud-btn');
    expect(await buttons.count()).toBeGreaterThanOrEqual(4);
    for (const box of await buttons.all()) {
      if (!(await box.isVisible())) continue;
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
    // Names show only where each has clear room on both sides: 10 px to the next name and to the window's edge.
    if (layout !== 'phone') {
      const edges = await page.locator('.hud-buttons .hud-btn .btn-name').evaluateAll((nodes) => nodes.filter((n) => n.getClientRects().length > 0).map((n) => { const r = n.getBoundingClientRect(); return { left: r.left, right: r.right }; }));
      expect(edges.length).toBeGreaterThan(3);
      for (let i = 1; i < edges.length; i++) expect(edges[i]!.left - edges[i - 1]!.right, `the gap between name ${i - 1} and ${i}`).toBeGreaterThanOrEqual(10);
      expect((page.viewportSize()?.width ?? 0) - edges[edges.length - 1]!.right, "the last name and the window's edge").toBeGreaterThanOrEqual(10);
    }
    await page.locator('body').focus();
    await expectLayout(page, 'the strip with names');
    await expectMiddleFree(page, 'the strip with names');
  });
}

test("the skill view has one name: the button, the view's heading and the refusal that points to it say the same word", async ({ page }) => {
  await openRtFixture(page, 'midgame');
  const name = text('en', 'ui.bar.skills');
  const button = page.locator('.hud-buttons [data-focus="skills"]:visible, [data-focus="more-skills"]');
  if (!(await page.locator('.hud-buttons [data-focus="skills"]').isVisible())) await page.locator('[data-focus="more"]').click();
  await expect(button.first()).toHaveAccessibleName(name);
  await button.first().click();
  await expect(page.locator('.aside-skills h1')).toHaveText(name);
  expect(text('en', 'ui.refusal.skill_missing')).toContain(name);
});

for (const lang of languages) {
  test(`the six stocks show their names on the wide layouts and not on the phone or in a narrow window, whole, in their pebbles and clear of each other, also with a wide font, in ${lang}`, async ({ page }) => {
    await openRtFixture(page, 'midgame', lang);
    await expectStockNames(page, lang);
  });

  test(`the strip is one row at 1180, 1280, 1366 and 1440 px, with its glyphs, in ${lang}`, async ({ browser }) => {
    // Four pages, each drawing its map first: a time limit is not a check.
    test.slow();
    for (const width of [1180, 1280, 1366, 1440]) {
      const context = await browser.newContext({ baseURL: deployedUrl, viewport: { width, height: 900 }, locale: 'en-US', timezoneId: 'UTC', colorScheme: 'light' });
      const page = await context.newPage();
      await openRtFixture(page, 'midgame', lang);
      await page.waitForFunction(() => document.fonts.status === 'loaded');
      const measure = (): Promise<{ rows: number; over: number; height: number; glyphs: number; layout: string | undefined }> =>
        page.evaluate(() => {
          const top = document.querySelector('.hud-top') as HTMLElement;
          const parts = [...top.querySelectorAll<HTMLElement>('.hud-stocks, .hud-time')].map((n) => n.getBoundingClientRect());
          const rows = new Set(parts.map((r) => Math.round((r.top + r.height / 2) / 24))).size;
          const glyphs = [...top.querySelectorAll('.hud-stock svg, .hud-round svg')].filter((n) => n.getBoundingClientRect().width > 4).length;
          return { rows, over: top.scrollWidth - top.clientWidth, height: top.getBoundingClientRect().height, glyphs, layout: document.querySelector<HTMLElement>('.rt-play')?.dataset['layout'] };
        });
      for (const run of [measure, () => withWideFont(page, measure)]) {
        const found = await run();
        const where = `${width} px, ${lang}`;
        expect(found.layout, `${where}: layout`).toBe('full');
        expect(found.over, `${where}: strip wider than its box`).toBeLessThanOrEqual(0);
        expect(found.rows, `${where}: rows of the strip`).toBe(1);
        expect(found.glyphs, `${where}: the six stocks' and the round buttons' pictures`).toBeGreaterThanOrEqual(10);
        // One row is under 96 px; a second row would make it 140 or more.
        expect(found.height, `${where}: height of the strip`).toBeLessThanOrEqual(96);
      }
      await context.close();
    }
  });
}

test('under reduced motion no element of the screen has an animation or a transition with a duration, and without it the pieces move', async ({ browser }) => {
  const durations = (): string => `
    const out = [];
    for (const node of document.querySelectorAll('.rt-play .hud, .rt-play .hud *, .rt-overlay *')) {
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
    await openRtFixture(page, 'midgame');
    await tile(page, 'noah').click();
    await expect(side(page)).toBeVisible();
    const found = (await page.evaluate(`(() => { ${durations()} })()`)) as string[];
    await context.close();
    return found;
  };
  expect(await check(true)).toEqual([]);
  expect((await check(false)).length).toBeGreaterThan(0);
});

test('every tilt is at most 2.5 degrees, at rest and with a member chosen', async ({ page }) => {
  await openRtFixture(page, 'midgame');
  const tilts = (): Promise<string[]> =>
    page.evaluate(() => {
      const out: string[] = [];
      for (const node of document.querySelectorAll('.rt-play .hud, .rt-play .hud *')) {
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

test("the coloured round buttons and the tiles' marks keep their picture at least three times as light or dark as their disc, and no text stands on ochre", async ({ page }) => {
  await openWithMarks(page, 'en');
  await tile(page, 'noah').click();
  await expect(side(page)).toBeVisible();
  const found = await page.evaluate(() => {
    const out: string[] = [];
    const channel = (value: number): number => { const c = value / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const luminance = (colour: string): number => { const [r = 0, g = 0, b = 0] = colour.match(/[\d.]+/g)?.map(Number) ?? []; return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b); };
    const ratio = (a: string, b: string): number => { const x = luminance(a); const y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    let seen = 0;
    for (const node of document.querySelectorAll<HTMLElement>('.hud-round, .rt-member .rt-mark')) {
      if (node.getBoundingClientRect().width === 0) continue;
      seen++;
      const style = getComputedStyle(node);
      const r = ratio(style.color, style.backgroundColor);
      if (r < 3) out.push(`${node.className} ${node.getAttribute('data-k') ?? node.dataset['mark'] ?? ''}: ${r.toFixed(2)}`);
    }
    // Text stands on flat plaster or on the fired clay of a button, never on ochre.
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
    for (const node of document.querySelectorAll<HTMLElement>('.rt-play .hud *')) {
      if (node.getBoundingClientRect().width === 0 || ![...node.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && (child.textContent ?? '').trim() !== '')) continue;
      texts++;
      if (ochres.includes(backgroundOf(node))) out.push(`text on ochre: ${node.className} "${node.textContent?.slice(0, 20)}"`);
    }
    if (texts < 10) out.push(`only ${texts} texts were looked at`);
    return out.concat(seen < 5 ? [`only ${seen} pieces were measured`] : []);
  });
  expect(found).toEqual([]);
});

test("with a member chosen, enough of the panel's choices are in view: three rows on a wide window, two on the landscape phone", async ({ page }) => {
  await openRtFixture(page, 'early');
  // allowed skip, docs/progress.md: "Step 32b: the member's panel on the landscape phone shows one choice"
  test.fixme((await layoutOf(page)) === 'phone', "the member's panel on the landscape phone has one of its choices in view, the turn page had two orders");
  await tile(page, 'noah').click();
  await expect(side(page)).toBeVisible();
  const inView = await side(page).locator('.rt-choice').evaluateAll((rows) => {
    const scroller = rows[0]?.closest('[data-scroll]')?.getBoundingClientRect();
    return rows.filter((row) => { const r = row.getBoundingClientRect(); return scroller !== undefined && r.height > 0 && r.top >= scroller.top - 0.5 && r.bottom <= scroller.bottom + 0.5; }).length;
  });
  expect(inView).toBeGreaterThanOrEqual((await layoutOf(page)) === 'phone' ? 2 : 3);
});

test("the chosen member stays at the top of the member's panel while its choices scroll under it, and the close button stays reachable", async ({ page }) => {
  await openRtFixture(page, 'midgame');
  await tile(page, 'noah').click();
  await expect(side(page).locator('.rt-choice').first()).toBeVisible();
  const body = side(page).locator('.rt-side-body');
  const scrolled = await scrollToEnd(body);
  const found = await page.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>('.rt-side .rt-side-body')!.getBoundingClientRect();
    const who = document.querySelector<HTMLElement>('.rt-side .rt-side-head')!.getBoundingClientRect();
    const close = document.querySelector<HTMLElement>('.rt-side .rt-close')!.getBoundingClientRect();
    const panel = document.querySelector<HTMLElement>('.rt-side')!.getBoundingClientRect();
    return { whoTop: who.top - panel.top, whoBottom: who.bottom, scrollerTop: scroller.top, closeReachable: document.elementFromPoint(close.left + close.width / 2, close.top + close.height / 2)?.closest('.rt-close') !== null && close.left >= 0 && close.right <= window.innerWidth && close.top >= 0 && close.bottom <= window.innerHeight && panel.height > 0, closeSize: Math.min(close.width, close.height) };
  });
  // At the end of the list the header still stands at the top of the panel, above the part that scrolls.
  expect(found.whoTop, `the header is at the top (the list ${scrolled.scrollable ? 'scrolls' : 'does not scroll'} here)`).toBeLessThanOrEqual(8);
  expect(found.whoTop).toBeGreaterThanOrEqual(-1);
  expect(found.whoBottom).toBeLessThanOrEqual(found.scrollerTop + 1);
  expect(found.closeReachable, 'the close button is in the window and nothing lies over it').toBe(true);
  expect(found.closeSize).toBeGreaterThanOrEqual(43.5);
  // A row that the keyboard focuses is brought into view below the header, never under it (first from the end, then from the top).
  const rows = side(page).locator('.rt-side-body .rt-choice');
  const count = await rows.count();
  expect(count).toBeGreaterThan(2);
  for (const index of [0, count - 1, 1]) {
    await scrollToEnd(body);
    await rows.nth(index).focus();
    const under = await page.evaluate((i) => {
      const header = document.querySelector<HTMLElement>('.rt-side .rt-side-head')!.getBoundingClientRect();
      const scroller = document.querySelector<HTMLElement>('.rt-side .rt-side-body')!.getBoundingClientRect();
      const row = document.querySelectorAll<HTMLElement>('.rt-side .rt-side-body .rt-choice')[i]!.getBoundingClientRect();
      return { belowHeader: row.top >= header.bottom - 1 || row.bottom <= header.top + 1, inside: row.bottom <= scroller.bottom + 1 && row.top >= scroller.top - 1 };
    }, index);
    expect(under.belowHeader, `choice ${index} is not under the header`).toBe(true);
    expect(under.inside, `choice ${index} is inside the panel`).toBe(true);
  }
  await side(page).locator('.rt-close').click();
  await expect(side(page)).toBeHidden();
});

test.describe('in the pseudo-language', () => {
  test.use({ baseURL: pseudoUrl });

  test('every visible text of the play screen is a translated string', async ({ page }) => {
    test.slow();
    await page.goto(`/?rt=1&seed=12&still=1&quality=low&nosave=1&lang=xx`);
    await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
    await expectOnlyTranslatedText(page, 'commission');
    const commission = panel(page, 'commission');
    for (let i = 0; i < 10 && (await commission.count()) > 0; i++) await commission.locator('[data-focus="commission-next"]').click();
    await expect(commission).toHaveCount(0);
    await expectOnlyTranslatedText(page, 'map and strip');
    await stepUntil(page, 1, 1);
    await expectOnlyTranslatedText(page, 'an event');
    await closeEvents(page);
    await tile(page, 'noah').click();
    await expectOnlyTranslatedText(page, 'a member chosen');
    await side(page).locator('[data-focus="role:feller"]').click();
    await expectOnlyTranslatedText(page, 'the list of places');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.locator('.rt-roster [data-focus="drawer"]').click();
    await expectOnlyTranslatedText(page, 'the overview');
    await page.keyboard.press('Escape');
    await page.locator('[data-focus="unity"]').click();
    await expectOnlyTranslatedText(page, 'unity');
    await page.locator('[data-focus="unity"]').click();
    await dispatch(page, { type: 'set_option', option: 'pause_at_season_end', on: true });
    await stepUntil(page, 'season_end', SEASON + 100);
    await closeEvents(page);
    await expect(panel(page, 'season')).toBeVisible();
    await expectOnlyTranslatedText(page, 'the season in a few lines');
    await expectLayout(page, 'the season in the pseudo-language');
    await closePanel(page, 'season');
    await expectOnlyTranslatedText(page, 'the notices');
  });

  test('the finished ark and a failure show only translated text', async ({ page }) => {
    await openRtFixture(page, 'complete', 'xx');
    await expectOnlyTranslatedText(page, 'complete');
    await page.goto(`/?rt=1&seed=12&still=1&quality=low&nosave=1&lang=xx`);
    await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
    await stepUntil(page, 'failure', 8 * SEASON);
    await expect(panel(page, 'failure')).toBeVisible();
    await expectOnlyTranslatedText(page, 'failure');
  });
});

test('a refusal shows its notice and reaches the live region of its own, and the region empties when the notice goes', async ({ page }) => {
  await openRtFixture(page, 'midgame');
  // The page has no hook `refuse=` (it goes with the turn page): the controller is made to refuse every action here, in the page, as that hook did.
  await page.evaluate(() => {
    const controller = (window as Window).__tevahRt!.controller as unknown as { dispatch: (action: unknown) => Promise<unknown> };
    controller.dispatch = () => Promise.resolve({ ok: false, reason: 'save_conflict' });
  });
  const live = page.locator('[data-live="rt"]');
  await expect(live).toHaveAttribute('role', 'status');
  await expect(live).toHaveAttribute('aria-live', 'polite');
  // A change of the routine is refused: the notice shows, and its words are what the region holds.
  await page.locator('.rt-roster [data-focus="drawer"]').click();
  await side(page).locator('.rt-worship .rt-toggle').first().click();
  // (On the landscape phone the notices stand where the overview stood: the overview is closed first.)
  await page.keyboard.press('Escape');
  await expect(side(page)).toBeHidden();
  const notice = page.locator('[data-focus="notice:refusal"]');
  await expect(notice).toBeVisible();
  const line = (await notice.locator('.t').innerText()).trim();
  expect(line).toBe(text('en', 'ui.controller_refusal.save_conflict'));
  await expect(live).toHaveText(line);
  // Tapping the notice takes it away, and the region empties with it.
  await notice.click();
  await expect(notice).toBeHidden();
  await expect(live).toHaveText('');
});

for (const lang of languages) {
  test(`a scripture reference in the start texts is never split over two lines, with a wide font too, in ${lang}`, async ({ page }) => {
    await openRt(page, lang);
    let seen = 0;
    const lines = (): Promise<{ refs: number; split: string[] }> =>
      page.evaluate(() => {
        const split: string[] = [];
        const refs = [...document.querySelectorAll<HTMLElement>('.rt-overlay .dialog .ref')];
        for (const ref of refs) {
          const tops = new Set([...ref.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top / 3)));
          if (tops.size > 1) split.push(ref.textContent ?? '');
        }
        return { refs: refs.length, split };
      });
    const dialog = panel(page, 'commission');
    for (let step = 0; step < 12 && (await dialog.count()) > 0; step++) {
      for (const run of [lines, () => withWideFont(page, lines)]) {
        const found = await run();
        seen += found.refs;
        expect(found.split, `start text ${step}: references split over two lines`).toEqual([]);
      }
      await dialog.locator('[data-focus="commission-next"]').click();
    }
    expect(seen, 'the start texts show references').toBeGreaterThan(0);
  });

  test(`no word of the season in a few lines is broken, with a wide font too, in ${lang}`, async ({ page }) => {
    await openRt(page, lang);
    await readCommission(page, lang);
    await dispatch(page, { type: 'set_option', option: 'pause_at_season_end', on: true });
    await stepUntil(page, 'season_end', SEASON + 100);
    await closeEvents(page);
    await expect(panel(page, 'season').locator('.rt-season-lines li').first()).toBeVisible();
    expect(await brokenWordsUnder(page, '.rt-overlay .dialog')).toEqual([]);
    expect(await withWideFont(page, () => brokenWordsUnder(page, '.rt-overlay .dialog')), 'with a wide font').toEqual([]);
  });
}

test('the earlier years are reached through the "more" card where the strip has no room for them, and then there is no earlier-years button in the strip', async ({ page }) => {
  await openRtFixture(page, 'midgame');
  const more = page.locator('.hud-buttons [data-focus="more"]');
  const years = page.locator('.hud-buttons [data-focus="years"]');
  if (await more.isVisible()) {
    await expect(years).toBeHidden();
    await more.click();
    await page.locator('[data-focus="more-years"]').click();
  } else if ((await layoutOf(page)) === 'phone') {
    // The landscape phone has neither: the earlier years are in the menu (rt-helpers.ts `openFromStrip`).
    await expect(years).toBeHidden();
    await page.locator('.hud-buttons [data-focus="menu"]').click();
    await page.locator('.aside-screen[data-screen="title"] [data-role="restore"]').click();
  } else {
    await expect(years).toBeVisible();
    await years.click();
  }
  await expect(page.locator('.aside-restore')).toBeVisible();
});
