import type { Locator, Page } from '@playwright/test';
import { DESIGN_PARAMETERS, rt } from '../../src/sim/index.ts';
import { expect, languages, test } from './fixtures.ts';
import type { Lang } from './fixtures.ts';
import { expectLayout } from './hud-helpers.ts';
import { closeEvents, dispatch, expectBelowStrip, expectScreenFits, expectTargets, openFromStrip, openRt, panel, play, readCommission, screen, stepUntil, text, why } from './rt-helpers.ts';
import type { Window } from './rt-helpers.ts';

/**
 * The other screens of the game in real time behind `?rt=1` (step 29c): the shell (src/ui/rt/shell.ts) mounts the turn-based game's
 * title and menu, design, skills, notes, earlier years and closing on the controller of the game in real time, with the options and the
 * round buttons of the strip. In English and German, in the projects rt-play.spec.ts runs in (desktop, tablet, the phone held sideways,
 * an upright tablet and two narrow windows). The game is driven by `window.__tevahRt.step`, never by real time. Seed 12.
 */

const SHELL = '.rt-screen';
const SEASON = rt.SEASON_TICKS;
const YEAR = 4 * SEASON;
const aside = (page: Page, name: string): Locator => page.locator(`.aside-screen[data-screen="${name}"]`);
const live = (page: Page): Locator => page.locator('[data-live="shell"]');

/** Opens the page with the hook's IndexedDB record (empty in a new browser context), reads the commission and stands at tick 0. */
async function freshGame(page: Page, lang: Lang, query = ''): Promise<void> {
  await openRt(page, lang, query);
  await readCommission(page, lang);
}

for (const lang of languages) {
  test.describe(`in ${lang}`, () => {
    test('a reload opens on the title with Continue; a new game replaces the stored one only after the question, and starts with the commission', async ({ page }) => {
      await freshGame(page, lang);
      // To the second season's start (a save moment), through the pauses on the way.
      expect(await stepUntil(page, SEASON, SEASON + 100)).toBe(SEASON);
      await closeEvents(page);
      await page.evaluate(() => (window as Window).__tevahRt?.flush());
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-saving', 'ok');
      await page.reload();
      await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
      const title = aside(page, 'title');
      await expect(title).toBeVisible();
      await expect(play(page)).toBeHidden();
      await expect(title.locator('.title-stored')).toHaveText(text(lang, 'ui.title.stored_game').replace('{year}', '1').replace('{season}', text(lang, 'season.growing')));
      // The sentence about the unfinished prototype, as the turn-based title has it.
      await expect(title.locator('.prototype-notice')).toBeVisible();
      await expect(title.locator('[data-role="continue"]')).toBeFocused();
      await expectScreenFits(page, `${lang}: the title over a stored game`);

      // A new game asks first; No leaves everything as it was.
      await title.locator('[data-role="new_game"]').click();
      await expect(title.locator('[data-role="confirm_new"]')).toBeVisible();
      await expect(title).toContainText(text(lang, 'ui.title.ask_current').replace('{year}', '1').replace('{season}', text(lang, 'season.growing')));
      await expectScreenFits(page, `${lang}: the question before a new game`);
      await title.locator('[data-role="cancel_new"]').click();
      await expect(title.locator('[data-role="confirm_new"]')).toHaveCount(0);
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-tick', String(SEASON));

      // Continue: the game as it was saved, paused.
      await title.locator('[data-role="continue"]').click();
      await expect(play(page)).toBeVisible();
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-paused-by', 'loaded');
      await expect(why(page)).toHaveText(text(lang, 'ui.rt.paused.loaded'));
      await expect(live(page)).toHaveText(text(lang, 'ui.rt.shell.play'));

      // From the menu, a new game after the question's Yes: the commission again, at tick 0, and it is the game stored now.
      await openFromStrip(page, 'menu');
      const menu = aside(page, 'title');
      await expect(menu.locator('.menu-heading')).toHaveText(text(lang, 'ui.menu.heading'));
      await menu.locator('[data-role="new_game"]').click();
      await menu.locator('[data-role="confirm_new"]').click();
      await expect(panel(page, 'commission')).toBeVisible();
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-tick', '0');
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-paused-by', 'start');
      await page.evaluate(() => (window as Window).__tevahRt?.flush());
      expect(await page.evaluate(() => (window as Window).__tevahRt?.controller.stored())).toMatchObject({ state: 'present', kind: 'ours', tick: 0 });
    });

    test('the design opens from its notice at the part needed; a part is set; back on the play screen the game is still paused', async ({ page }) => {
      await freshGame(page, lang, '&nosave=1');
      // The first tick tells that the hull's design is needed (a pause with its panel); then the game runs until the design is opened.
      await stepUntil(page, 1, 1);
      await closeEvents(page);
      await dispatch(page, { type: 'resume' });
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '1');
      await page.locator('.rt-notice[data-notice="design:hull"] button', { hasText: text(lang, 'ui.plan.open_design') }).click();
      const design = page.locator('.design-screen');
      await expect(design).toBeVisible();
      // Opening it paused the game, as the player.
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '0');
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-paused-by', 'player');
      await expect(design.locator('.step[data-section="hull"]')).toHaveAttribute('aria-current', 'step');
      await expect(live(page)).toHaveText(text(lang, 'ui.design.title'));
      // The instruction panel is the existing text, with its reference's link.
      await expect(design.locator('.commission-link')).toHaveAttribute('href', /wol\.jw\.org/);
      await expectScreenFits(page, `${lang}: the design`);
      for (const parameter of DESIGN_PARAMETERS.filter((p) => p.section === 'hull')) {
        await design.locator(`.option[data-parameter="${parameter.id}"][data-value="${String(parameter.commanded)}"]`).click();
        await expect(design.locator(`.option[data-parameter="${parameter.id}"][data-value="${String(parameter.commanded)}"]`)).toHaveAttribute('aria-pressed', 'true');
      }
      expect(await page.evaluate(() => (window as Window).__tevahRt?.view()?.design.hull_length)).toBe(300);
      // Escape goes back to the game; closing the design does not start time.
      await page.keyboard.press('Escape');
      await expect(design).toHaveCount(0);
      await expect(play(page)).toBeVisible();
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '0');
      await expect(why(page)).toHaveText(text(lang, 'ui.rt.paused.player'));
      await expect(page.locator('.rt-notice[data-notice="design:hull"]')).toHaveCount(0);
      await expectLayout(page, `${lang}: back from the design`);
    });

    test('a skill is put in focus from the notice that none is; the notes open from the strip and close with the focus back on their button', async ({ page }) => {
      await freshGame(page, lang, '&nosave=1');
      await page.locator('.rt-notice[data-notice="focus"] button', { hasText: text(lang, 'ui.rt.notice.open_skills') }).click();
      const skills = aside(page, 'skills');
      await expect(skills).toBeVisible();
      await expectScreenFits(page, `${lang}: the skills`);
      await skills.locator('.skill-focus[data-skill]').first().click();
      await expect(skills.locator('.skill-card.is-focus')).toHaveCount(1);
      const focus = await page.evaluate(() => (window as Window).__tevahRt?.view()?.focus);
      expect(focus).not.toBeNull();
      await skills.locator('[data-role="back"]').click();
      await expect(play(page)).toBeVisible();
      await expect(page.locator('.rt-notice[data-notice="focus"]')).toHaveCount(0);
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '0');

      await openFromStrip(page, 'notes');
      const notes = aside(page, 'notes');
      await expect(notes).toBeVisible();
      await expect(live(page)).toHaveText(text(lang, 'ui.notes.heading'));
      await expectScreenFits(page, `${lang}: the notes`);
      await page.keyboard.press('Escape');
      await expect(notes).toHaveCount(0);
      // The focus is back on what opened the notes: their round button, or the button of the "more" card that held them.
      const opener = page.locator('.rt-strip .hud-buttons [data-focus="notes"]');
      await expect(page.locator(await opener.isVisible() ? '.rt-strip [data-focus="notes"]' : '.rt-strip [data-focus="more"]')).toBeFocused();
      await expectLayout(page, `${lang}: back from the notes`);
      await expectTargets(page, `${lang}: the strip's round buttons`);
    });

    test('the options show the two switches with their lines; the pause at a season’s end then really pauses there', async ({ page }) => {
      await freshGame(page, lang, '&nosave=1');
      await openFromStrip(page, 'menu');
      await aside(page, 'title').locator('[data-role="options"]').click();
      const options = aside(page, 'options');
      await expect(options).toBeVisible();
      const alert = options.locator('[data-role="option-pause_on_alert"]');
      const season = options.locator('[data-role="option-pause_at_season_end"]');
      // On for a new player (decision 174), and off (decision 200).
      await expect(alert).toHaveAttribute('aria-checked', 'true');
      await expect(season).toHaveAttribute('aria-checked', 'false');
      await expect(alert).toContainText(text(lang, 'ui.rt.options.pause_on_alert'));
      await expect(season).toContainText(text(lang, 'ui.rt.notice.carried_pause'));
      await expect(options.locator('#option-line-pause_on_alert')).toHaveText(text(lang, 'ui.rt.options.pause_on_alert_line'));
      await expect(options.locator('#option-line-pause_at_season_end')).toHaveText(text(lang, 'ui.rt.options.pause_at_season_end_line'));
      await expectScreenFits(page, `${lang}: the options`);
      await season.click();
      await expect(season).toHaveAttribute('aria-checked', 'true');
      expect(await page.evaluate(() => (window as Window).__tevahRt?.controller.options())).toEqual({ pause_on_alert: true, pause_at_season_end: true });
      // Back: to the menu, then to the game; still paused.
      await page.keyboard.press('Escape');
      await expect(aside(page, 'title')).toBeVisible();
      await aside(page, 'title').locator('[data-role="back"]').click();
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '0');
      // To the season's end: the game stops there, with the season in a few lines.
      const stopped = await page.evaluate(async () => {
        const hook = (window as Window).__tevahRt;
        if (!hook) return [];
        for (let i = 0; i < 40; i++) {
          const result = await hook.step(400);
          if (result.stoppedBy.some((p) => p.cause === 'season_end') || result.ran === 0) return [result.tick, ...result.stoppedBy.map((p) => p.cause)];
        }
        return [];
      });
      expect(stopped).toEqual([SEASON, 'season_end']);
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-paused-by', /season_end/);
      // The panels of the events on the way stand first; then the season's.
      await closeEvents(page);
      await expect(panel(page, 'season')).toBeVisible();
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '0');
    });

    test('the earlier years after two years of ticks: a year is chosen, the question warns, and the game stands at that year’s start, paused', async ({ page }) => {
      await freshGame(page, lang, '&nosave=1');
      // Farmers, so that the household eats through two years.
      for (const member of ['noah', 'noah_wife', 'shem_wife', 'ham_wife', 'japheth_wife'] as const) await dispatch(page, { type: 'set_role', member, role: 'farmer' });
      const tick = await stepUntil(page, 2 * YEAR + 5, 2 * YEAR + 200);
      expect(tick).toBe(2 * YEAR + 5);
      await closeEvents(page);
      expect(await page.evaluate(() => (window as Window).__tevahRt?.controller.failure())).toBeNull();
      await openFromStrip(page, 'years');
      const restore = aside(page, 'restore');
      await expect(restore).toBeVisible();
      await expect(restore.locator('.year-button')).toHaveText([1, 2, 3].map((year) => text(lang, 'ui.restore.year').replace('{year}', String(year))));
      // The start of this season comes first (rules section 13), with the season the game is in.
      await expect(restore.locator('[data-role="season"]')).toHaveText(text(lang, 'ui.rt.restore.season').replace('{season}', text(lang, 'season.sowing')).replace('{year}', '3'));
      await expectScreenFits(page, `${lang}: the earlier years`);
      await restore.locator('.year-button[data-year="2"]').click();
      await expect(restore.locator('.restore-warning')).toHaveText(text(lang, 'ui.restore.warning').replace('{year}', '2'));
      await expectScreenFits(page, `${lang}: the question before a return`);
      await restore.locator('[data-role="confirm"]').click();
      await expect(restore).toHaveCount(0);
      await expect(play(page)).toBeVisible();
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-tick', String(YEAR));
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-paused-by', 'player');
    });

    test('a design that does not match: "Correct the design" opens the design at the part, which can be set right', async ({ page }) => {
      // The fixture `stage_end` carried over: the hull's frame is two beams from done.
      await openRt(page, lang, '&fixture=stage_end');
      await openFromStrip(page, 'design');
      const design = page.locator('.design-screen');
      await design.locator('.option[data-parameter="hull_material"][data-value="any_wood"]').click();
      await expect(design.locator('.option[data-parameter="hull_material"][data-value="any_wood"]')).toHaveAttribute('aria-pressed', 'true');
      await design.locator('.step-back').click();
      await expect(play(page)).toBeVisible();
      // The next tick finds the finished hull's design not as commanded.
      await page.evaluate(() => (window as Window).__tevahRt?.step(1));
      const failure = panel(page, 'failure');
      await expect(failure).toBeVisible();
      await expect(failure.locator('.sheet-title')).toHaveText(text(lang, 'failure.headline'));
      await failure.locator('[data-focus="restore:stay"]').click();
      await expect(design).toBeVisible();
      await expect(design.locator('.step[data-section="hull"]')).toHaveAttribute('aria-current', 'step');
      await expectScreenFits(page, `${lang}: the design after a failure`);
      await design.locator('.option[data-parameter="hull_material"][data-value="resinous"]').click();
      await expect(design.locator('.option[data-parameter="hull_material"][data-value="resinous"]')).toHaveAttribute('aria-pressed', 'true');
      await design.locator('.step-back').click();
      // The notice that stands leads to the design again, at the same part.
      const notice = page.locator('.rt-notice[data-notice="design_fix:hull"]');
      await expect(notice).toBeVisible();
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '0');
      await notice.locator('button', { hasText: text(lang, 'ui.rt.failure.to_design') }).click();
      await expect(design.locator('.step[data-section="hull"]')).toHaveAttribute('aria-current', 'step');
    });

    test('the closing of a complete ark: its two panels, "Look at the ark" with the strip’s way back, and the way to the title', async ({ page }) => {
      // The fixture `complete` carried over: the ark stands.
      await openRt(page, lang, '&fixture=complete');
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-status', 'complete');
      const closing = aside(page, 'complete');
      await expect(closing).toBeVisible();
      await expect(closing).toHaveAttribute('data-page', 'event');
      await expect(closing.locator('h1')).toHaveText(text(lang, 'event.complete.title'));
      await expectScreenFits(page, `${lang}: the closing`);
      await closing.locator('[data-role="next"]').click();
      await expect(closing).toHaveAttribute('data-page', 'did_so');
      await expectScreenFits(page, `${lang}: the closing on Genesis 6:22`);
      await closing.locator('[data-role="look"]').click();
      await expect(closing).toHaveCount(0);
      await expect(play(page)).toBeVisible();
      await expect(page.locator('.rt-strip .hud-buttons .hud-round')).toHaveCount(3);
      await expect(page.locator('.rt-timebar')).toBeHidden();
      await expectLayout(page, `${lang}: looking at the ark`);
      await expectTargets(page, `${lang}: looking at the ark`);
      await page.locator('.rt-strip [data-focus="closing"]').click();
      await expect(aside(page, 'complete')).toHaveAttribute('data-page', 'did_so');
      await aside(page, 'complete').locator('[data-role="title"]').click();
      await expect(aside(page, 'title')).toBeVisible();
    });

    test('a covering screen keeps the play screen alive: an open member’s panel is still open, and the time bar says who paused', async ({ page }) => {
      await freshGame(page, lang, '&nosave=1');
      // Past the first tick's pause (the hull's design is needed), so that no panel of it comes up while the game runs.
      await stepUntil(page, 1, 1);
      await closeEvents(page);
      await page.locator('.rt-member[data-member="shem"]').click();
      await expect(page.locator('.rt-side')).toBeVisible();
      await dispatch(page, { type: 'resume' });
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '1');
      await openFromStrip(page, 'menu');
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-paused-by', 'player');
      await expect(aside(page, 'title')).toBeVisible();
      await expectScreenFits(page, `${lang}: the menu`);
      // Escape closes the menu; the play screen is as it was, and the game stays paused.
      await page.keyboard.press('Escape');
      await expect(play(page)).toBeVisible();
      await expect(page.locator('.rt-side')).toBeVisible();
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '0');
      await expect(why(page)).toHaveText(text(lang, 'ui.rt.paused.player'));
    });
  });
}

test('Space and the digits on a screen over the game are not the play screen’s keys', async ({ page }) => {
  await freshGame(page, 'en', '&nosave=1');
  await openFromStrip(page, 'notes');
  await expect(aside(page, 'notes')).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Space');
  await page.keyboard.press('3');
  await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
  await expect(screen(page)).toHaveAttribute('data-rt-speed', '1');
});

for (const lang of languages) {
  test(`${lang}: every covering screen takes the focus and closes on Escape at once, opened by pointer and by keyboard`, async ({ page }) => {
    await freshGame(page, lang, '&nosave=1');
    await stepUntil(page, 1, 1);
    await closeEvents(page);
    const covering: readonly [Parameters<typeof openFromStrip>[1], string][] = [['design', '.design-screen'], ['skills', '.aside-skills'], ['notes', '.aside-notes'], ['years', '.aside-restore'], ['menu', '.aside-title']];
    let closed = 0;
    for (const by of ['pointer', 'keyboard'] as const) {
      for (const [name, selector] of covering) {
        const round = page.locator(`.rt-strip .hud-buttons [data-focus="${name}"]`);
        const viaStrip = (await round.isVisible()) || (await page.locator('.rt-strip .hud-buttons [data-focus="more"]').isVisible());
        if (by === 'keyboard' && (await round.isVisible())) {
          await round.focus();
          await page.keyboard.press('Enter');
        } else await openFromStrip(page, name);
        const node = page.locator(selector);
        await expect(node).toBeVisible();
        // The focus is in the screen that opened (its own control, or its way back).
        expect(await node.evaluate((n) => n.contains(document.activeElement)), `${by}: ${name} takes the focus`).toBe(true);
        await page.keyboard.press('Escape');
        await expect(node).toHaveCount(0);
        // The phone has the earlier years in the menu: Escape goes back there first, to where they were opened from.
        if (name === 'years' && !viaStrip) {
          await expect(page.locator('.aside-title [data-role="restore"]')).toBeFocused();
          await page.keyboard.press('Escape');
        }
        await expect(play(page)).toBeVisible();
        closed += 1;
      }
    }
    expect(closed).toBe(2 * covering.length);
  });

  test(`${lang}: the earlier years go back to the start of this season after the question, and the game stands there, paused`, async ({ page }) => {
    await freshGame(page, lang, '&nosave=1');
    const tick = await stepUntil(page, SEASON + 40, SEASON + 200);
    expect(tick).toBe(SEASON + 40);
    await closeEvents(page);
    await openFromStrip(page, 'years');
    const restore = aside(page, 'restore');
    const row = restore.locator('[data-role="season"]');
    await expect(row).toHaveText(text(lang, 'ui.rt.restore.season').replace('{season}', text(lang, 'season.growing')).replace('{year}', '1'));
    await expect(row).toBeFocused();
    await expectScreenFits(page, `${lang}: the earlier years with the season's row`);
    await row.click();
    await expect(restore.locator('.restore-warning')).toHaveText(text(lang, 'ui.rt.restore.season_warning').replace('{season}', text(lang, 'season.growing')).replace('{year}', '1'));
    await expectScreenFits(page, `${lang}: the question before the season's start`);
    await restore.locator('[data-role="cancel"]').click();
    await expect(page.locator(SHELL)).toHaveAttribute('data-rt-tick', String(SEASON + 40));
    await restore.locator('[data-role="season"]').click();
    await restore.locator('[data-role="confirm"]').click();
    await expect(restore).toHaveCount(0);
    await expect(page.locator(SHELL)).toHaveAttribute('data-rt-tick', String(SEASON));
    await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '0');
  });

  test(`${lang}: the design opened from the failure takes the focus on its way back, and Escape closes it at once`, async ({ page }) => {
    await openRt(page, lang, '&fixture=stage_end');
    await dispatch(page, { type: 'set_design', section: 'hull', values: { hull_material: 'any_wood' } });
    await page.evaluate(() => (window as Window).__tevahRt?.step(1));
    await panel(page, 'failure').locator('[data-focus="restore:stay"]').click();
    const design = page.locator('.design-screen');
    await expect(design).toBeVisible();
    await expect(design.locator('.step-back')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(design).toHaveCount(0);
    await expect(play(page)).toBeVisible();
  });
}

// The strip is longer in another language. The language is changed in the options, where the play screen is hidden and cannot be
// measured: back on the play screen, the family, the side card and the notices are fitted under the new strip (the second review look).
for (const lang of languages) {
  test(`in ${lang}: after the language is changed in the options, nothing of the play screen is cut under the strip`, async ({ page }) => {
    const other: Lang = lang === 'en' ? 'de' : 'en';
    await freshGame(page, lang, '&nosave=1');
    await expectBelowStrip(page, `${lang}: before the change`);
    await openFromStrip(page, 'menu');
    await aside(page, 'title').locator('[data-role="options"]').click();
    await aside(page, 'options').locator(`.language-switch button[lang="${other}"]`).click();
    await expect(aside(page, 'options')).toContainText(text(other, 'ui.rt.options.pause_on_alert'));
    await page.keyboard.press('Escape');
    await aside(page, 'title').locator('[data-role="back"]').click();
    await expect(play(page)).toBeVisible();
    // The fit follows the strip's size within a frame; a single reading could fall between the strip's new text and its fit.
    await expect(async () => expectBelowStrip(page, `${lang} to ${other}: back on the play screen`)).toPass({ timeout: 3000 });
  });
}
