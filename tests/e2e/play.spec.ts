import type { Page } from '@playwright/test';
import { getMap, rt } from '../../src/sim/index.ts';
import { expect, languages, test, withWideFont } from './fixtures.ts';
import type { Lang } from './fixtures.ts';
import { expectLayout, expectMiddleFree, expectStockNames } from './hud-helpers.ts';
import { LEAVING_TITLE, SEASON, leftTitle, checkJoinerStageLine, checkOutlookLines, checkBothStayLines, checkFieldsOutOfReach, checkRestLine, checkStayComfort, checkStayEvening, checkTightLines, closeEvents, expectSymbols, closePanel, dispatch, expectBelowStrip, expectSaved, expectTargets, measureStayAsks, openFromStrip, openRt, preparedRestErrand, panel, play, readCommission, screen, side, stepToAlert, stepUntil, stepUntilStatus, text, tile, why } from './rt-helpers.ts';
import type { Window } from './rt-helpers.ts';

// The page of the game in real time mounts the 3D map on every visit, and a software renderer paints slowly: the longer limit of the specs
// that open the map (playwright.config.ts). A limit is not a check. On a slow runner of CI a test of 35 to 53 seconds ran past one minute
// (step 32b, CI's third run on pull request 133).
test.describe.configure({ timeout: 120_000 });

/**
 * The play screen of the game in real time (step 29a), without the map: the strip, the family, a member's panel, the
 * notices, the time bar and the panels that stand while the game is paused for them, in English and German, in every layout the gate
 * measures (desktop, tablet, the phone held sideways, an upright tablet and two narrow windows; the compact wide window has
 * play-compact.spec.ts). The game is driven by `window.__tevahRt.step`; no test waits for real time to pass: each waits on an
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

    test('every tile shows a symbol that agrees with its words: without work, waiting, or what the member is doing', async ({ page }) => {
      await openRt(page, lang);
      await readCommission(page, lang);
      // Nobody has a role yet: eight tiles without work.
      const start = await expectSymbols(page, lang, `${lang}: at the start`);
      expect(new Set(Object.values(start))).toEqual(new Set(['no_work']));
      await expectLayout(page, `${lang}: the symbols at the start`);
      await expectTargets(page, `${lang}: the symbols at the start`);
      for (const member of ['noah', 'noah_wife', 'shem_wife', 'ham_wife'] as const) await dispatch(page, { type: 'set_role', member, role: 'farmer' });
      expect(await dispatch(page, { type: 'set_role', member: 'shem', role: 'hewer' })).toEqual({ ok: true });
      const lower = rt.centreOf(254);
      await dispatch(page, { type: 'order', member: 'ham', order: { kind: 'explore', x: lower.x, y: lower.y } });
      await stepUntil(page, 121, 121);
      await closeEvents(page);
      // Seed 12 at tick 121: Ham is on his errand, Shem waits for logs, the others have work or wait; Japheth and his wife have no role.
      const later = await expectSymbols(page, lang, `${lang}: at tick 121`);
      expect(later['ham']).toBe('walk_to_errand');
      expect(later['shem']).toBe('waits');
      expect(later['japheth']).toBe('no_work');
      expect(new Set(Object.values(later)).size).toBeGreaterThanOrEqual(3);
      await expectLayout(page, `${lang}: the symbols at tick 121`);
      await expectTargets(page, `${lang}: the symbols at tick 121`);
    });

    test('"Show on the map" moves the view so that the member\'s figure lies in the part of the map that nothing covers', async ({ page }) => {
      await openRt(page, lang);
      await readCommission(page, lang);
      expect(await dispatch(page, { type: 'set_role', member: 'shem', role: 'hewer' })).toEqual({ ok: true });
      const lower = rt.centreOf(254);
      await dispatch(page, { type: 'order', member: 'ham', order: { kind: 'explore', x: lower.x, y: lower.y } });
      await stepUntil(page, 121, 121);
      await closeEvents(page);
      for (const member of ['ham', 'noah'] as const) {
        await tile(page, member).click();
        const button = side(page).locator('.rt-show-on-map');
        await expect(button).toHaveText(text(lang, 'ui.rt.member.show_on_map'));
        const box = await button.boundingBox();
        expect(box && box.height >= 44, `${lang}: the control is at least 44 px high`).toBe(true);
        await expectLayout(page, `${lang}: the panel with its control`);
        await expectTargets(page, `${lang}: the panel with its control`);
        await button.click();
        // The map moves at once under ?still=1; wait for a frame that drew it, then read the figure's place on the screen.
        await page.waitForTimeout(500);
        const where = await page.evaluate((key) => {
          type Hook = { rtFigures(): { key: string; x: number; y: number }[]; screenOfPoint(p: { x: number; y: number }): { x: number; y: number; visible: boolean } | null };
          const map = (window as unknown as { __tevahMap: Hook }).__tevahMap;
          const figure = map.rtFigures().find((f) => f.key === key);
          const at = figure ? map.screenOfPoint(figure) : null;
          const rect = (selector: string) => {
            const r = document.querySelector(selector)?.getBoundingClientRect();
            return r && r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
          };
          const stage = document.querySelector('.rt-stage')?.getBoundingClientRect();
          return { at, stage: stage ? { left: stage.left, top: stage.top } : null, covers: ['.rt-head', '.rt-roster', '.rt-side', '.rt-notices', '.rt-timebar'].map(rect) };
        }, member);
        expect(where.at, `${lang}: ${member}'s figure is drawn`).not.toBeNull();
        expect(where.at!.visible, `${lang}: ${member}'s figure is on the screen`).toBe(true);
        // The stage is the whole window, so the figure's place is a window place: it lies under none of the panels.
        const x = where.at!.x + (where.stage?.left ?? 0);
        const y = where.at!.y + (where.stage?.top ?? 0);
        for (const c of where.covers) if (c) expect(x < c.left || x > c.right || y < c.top || y > c.bottom, `${lang}: ${member}'s figure (${Math.round(x)}, ${Math.round(y)}) is under a panel ${JSON.stringify(where.covers)}`).toBe(true);
        await page.keyboard.press('Escape');
      }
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
      // The tile is no longer the chosen one once its panel has closed (play.spec.ts: aria-pressed false again).
      await expect(tile(page, 'shem')).toHaveAttribute('aria-pressed', 'false');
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

    test("a joiner's lines name the stage they give, whole and inside the panel, also with a wide font", async ({ page }) => {
      await checkJoinerStageLine(page, lang);
      await expect(side(page).locator('.rt-brings-now')).toBeVisible();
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
      await expectSaved(screen(page));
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
      await leftTitle(page);
      await expect(dialog).toBeVisible({ timeout: LEAVING_TITLE });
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

// ---- Step 32b: what the turn page's play-narrow.spec.ts asked of the play screen in every layout and still means in real time (and what
// play.spec.ts asked that play-narrow.spec.ts asked too), asked of the page of the game in real time as strictly. What play.spec.ts alone asked, in the
// gate's three sizes, is in play-wide.spec.ts. A fixture opens the game paused, as it was carried over.

/** Opens a fixture on the page of the game in real time, paused as it comes, with the screen ready. */
async function openRtFixture(page: Page, fixture: string, lang: Lang | 'xx' = 'en', extra = ''): Promise<void> {
  await page.goto(`/?still=1&quality=low&nosave=1&lang=${lang}&fixture=${fixture}${extra}`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
  await expect(play(page)).toHaveAttribute('data-ready', '1');
}

/** The layout the screen has chosen. */
const layoutOf = (page: Page): Promise<string | null> => play(page).getAttribute('data-layout');

test.describe('from fixtures', () => {
  for (const fixture of ['start', 'early', 'midgame', 'late']) {
    for (const lang of languages) {
      test(`nothing overflows, every target is 44 px and the middle of the map is free, from the ${fixture} fixture in ${lang}`, async ({ page }) => {
        await openRtFixture(page, fixture, lang);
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
});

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

}

for (const lang of languages) {
  test(`the six stocks show their names on the wide layouts and not on the phone or in a narrow window, whole, in their pebbles and clear of each other, also with a wide font, in ${lang}`, async ({ page }) => {
    await openRtFixture(page, 'midgame', lang);
    await expectStockNames(page, lang);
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

// What is left of play.spec.ts '"Earlier years" has a picture of its own, and the turning arrow is the end of the season only' (step 32c's
// review): real time has no end button to keep apart, and the strip's round buttons each have a picture that no other has.
test('every round button of the strip has a drawn picture of its own, "Earlier years" too where the strip has room for it', async ({ page }) => {
  await openRtFixture(page, 'midgame');
  const shown = await page.locator('.hud-buttons .hud-round:visible').evaluateAll((nodes) => nodes.map((node) => ({ focus: (node as HTMLElement).dataset['focus'] ?? '', picture: node.querySelector('svg')?.innerHTML ?? '' })));
  expect(shown.length, 'round buttons in the strip').toBeGreaterThan(0);
  for (const { focus, picture } of shown) expect(picture.length, `the picture of "${focus}"`).toBeGreaterThan(40);
  expect(new Set(shown.map((button) => button.picture)).size, 'two round buttons share a picture').toBe(shown.length);
  if ((await layoutOf(page)) === 'full') expect(shown.map((button) => button.focus), 'the wide strip shows "Earlier years"').toContain('years');
});

// ---- Step 32b, phase 6: what play-narrow.spec.ts asked of the folds of the narrow layouts and still means in real time.

/** The layout each project of this spec stands in (playwright.config.ts): the names the screen gives itself. */
const LAYOUT_OF_PROJECT: Readonly<Record<string, string>> = {
  desktop: 'full',
  tablet: 'full',
  'phone-landscape': 'phone',
  'tablet-portrait': 'mid',
  'desktop-narrow': 'narrow',
  'tablet-slide-over': 'narrow',
};

test('the layout is named by its window, and in the mid and narrow layouts the "more" card holds what the strip folds away, measured open, closed by Escape with the focus back on its button', async ({ page }) => {
  await openRtFixture(page, 'midgame');
  const layout = await layoutOf(page);
  const width = page.viewportSize()?.width ?? 0;
  expect(layout).toBe(LAYOUT_OF_PROJECT[test.info().project.name]);
  if (layout === 'mid' || layout === 'narrow') expect(layout).toBe(width >= 700 ? 'mid' : 'narrow');
  const more = page.locator('.hud-buttons [data-focus="more"]');
  if (layout !== 'mid' && layout !== 'narrow') {
    await expect(more).toHaveCount(0);
    return;
  }
  if (layout === 'mid') {
    await expect(page.locator('.hud-buttons [data-focus="skills"]')).toBeVisible();
    await expect(page.locator('.hud-buttons [data-focus="notes"]')).toBeVisible();
    await more.click();
    await expect(page.locator('[data-focus="more-skills"]')).toHaveCount(0);
    await expect(page.locator('[data-focus="more-menu"]')).toBeVisible();
  } else {
    await expect(page.locator('.hud-buttons [data-focus="skills"]')).toHaveCount(0);
    await expect(page.locator('.hud-buttons [data-focus="notes"]')).toHaveCount(0);
    await more.click();
    for (const entry of ['more-skills', 'more-notes', 'more-menu']) await expect(page.locator(`[data-focus="${entry}"]`)).toBeVisible();
  }
  await expectLayout(page, 'the more card');
  await page.keyboard.press('Escape');
  await expect(page.locator('.popover')).toBeHidden();
  await expect(more).toBeFocused();
});

for (const lang of languages) {
  test(`the menu, the notes, the skills and the design open from the strip, hide the play screen and close again by their own Back button, in ${lang}`, async ({ page }) => {
    await openRtFixture(page, 'midgame', lang);
    for (const [entry, screenSelector, back] of [
      ['menu', '.aside-title', '[data-role="back"]'],
      ['notes', '.aside-notes', '[data-role="back"]'],
      ['skills', '.aside-skills', '[data-role="back"]'],
    ] as const) {
      await openFromStrip(page, entry);
      await expect(page.locator(screenSelector)).toBeVisible();
      await expect(play(page)).toBeHidden();
      await page.locator(`${screenSelector} ${back}`).click();
      await expect(play(page)).toBeVisible();
      await expect(page.locator(screenSelector)).toHaveCount(0);
    }
    await openFromStrip(page, 'design');
    await expect(page.locator('.design-screen')).toBeVisible();
    await expect(play(page)).toBeHidden();
    await page.locator('.step-back').click();
    await expect(play(page)).toBeVisible();
    await expect(page.locator('.rt-play .rt-stage .map-view')).toHaveAttribute('data-map-ready', '1');
  });
}

// Step 32b, phase 6: play.spec.ts "the focus goes to the map when the start texts close, by button and by Escape". The map is no focus stop in
// real time; the code sends the focus to the pause button of the time bar (src/ui/rt/screen.ts, `closePanel`: `focusOn('time-toggle')` when
// nothing opened the panel), so that it is on a control of the play screen and not lost on the body. The Escape half does not exist: Escape
// closes nothing at the commission (src/ui/rt/panels.ts: "where Escape closes nothing (a failure, the commission)"), which is asserted here.
test('the focus goes to the time bar\'s pause button when the start texts close by the panel\'s own button; Escape closes nothing at the commission', async ({ page }) => {
  const focused = (): Promise<string | undefined> => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['focus']);
  await openRt(page, 'en');
  await expect(panel(page, 'commission')).toBeVisible();
  await panel(page, 'commission').locator('[data-focus="commission-next"]').focus();
  await page.keyboard.press('Escape');
  await expect(panel(page, 'commission')).toBeVisible();
  await readCommission(page, 'en');
  await expect.poll(focused).toBe('time-toggle');
});

// Step 32d's review: the deletion of the turn-based screen took the play screen's focus ring (src/ui/play/play.css) for every control but
// the map. A round button of the strip, a stock, the unity word and a `.btn` (the time bar's pause button among them) are reached by Tab
// from the page, and each shows the game's own outline, not the browser's: 3 px, solid, in the palette's dusk.
test('the keyboard reaches a round button, a stock, the unity word and a button, and each shows the game\'s focus ring', async ({ page }) => {
  await openRtFixture(page, 'midgame');
  const dusk = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--tevah-dusk)';
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  expect(dusk, 'the palette names its dusk').toMatch(/^rgb/);
  const kinds = ['hud-round', 'hud-stock', 'hud-unity', 'btn'] as const;
  const found = new Map<string, { focus: string; style: string; width: string; colour: string }>();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let i = 0; i < 80 && found.size < kinds.length; i++) {
    await page.keyboard.press('Tab');
    const now = await page.evaluate(() => {
      const node = document.activeElement as HTMLElement | null;
      if (!node || node === document.body || !node.matches(':focus-visible')) return null;
      const style = getComputedStyle(node);
      return { classes: [...node.classList], focus: node.dataset['focus'] ?? node.className, style: style.outlineStyle, width: style.outlineWidth, colour: style.outlineColor };
    });
    if (!now) continue;
    for (const kind of kinds) if (!found.has(kind) && now.classes.includes(kind)) found.set(kind, now);
  }
  for (const kind of kinds) {
    const reached = found.get(kind);
    expect(reached, `Tab reaches a .${kind}`).toBeDefined();
    expect({ style: reached?.style, width: reached?.width, colour: reached?.colour }, `the focus ring of .${kind} (${reached?.focus})`).toEqual({ style: 'solid', width: '3px', colour: dusk });
  }
});
