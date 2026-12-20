import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { contentItems } from '../../src/content/index.ts';
import { DESIGN_PARAMETERS, rt } from '../../src/sim/index.ts';
import { PICTURE_SIZE } from '../../src/ui/title/layout.ts';
import { expect, expectOnlyTranslatedText, languages, markCount, noticeKey, openGame, pseudoUrl, test, withWideFont } from './fixtures.ts';
import type { Lang } from './fixtures.ts';
import { brokenWordsUnder, expectLayout } from './hud-helpers.ts';
import { layoutProblems } from './screens-harness.ts';
import { LEAVING_TITLE, closeEvents, dispatch, leftTitle, expectBelowStrip, expectSaved, expectScreenFits, expectTargets, newGameFromTitle, openFromStrip, openRt, panel, play, readCommission, screen, stepUntil, text, why } from './rt-helpers.ts';
import type { Window } from './rt-helpers.ts';

// The page of the game in real time mounts the 3D map on every visit, and a software renderer paints slowly: the longer limit of the specs
// that open the map (playwright.config.ts). A limit is not a check. On a slow runner of CI a test of 35 to 53 seconds ran past one minute
// (step 32b, CI's third run on pull request 133).
test.describe.configure({ timeout: 120_000 });

/**
 * The other screens of the game in real time (step 29c): the shell (src/ui/rt/shell.ts) mounts the turn-based game's
 * title and menu, design, skills, notes, earlier years and closing on the controller of the game in real time, with the options and the
 * round buttons of the strip. In English and German, in the projects play.spec.ts runs in (desktop, tablet, the phone held sideways,
 * an upright tablet and two narrow windows). The game is driven by `window.__tevahRt.step`, never by real time. Seed 12.
 */

const SHELL = '.rt-screen';
const SEASON = rt.SEASON_TICKS;
const YEAR = 4 * SEASON;
const aside = (page: Page, name: string): Locator => page.locator(`.aside-screen[data-screen="${name}"]`);
const live = (page: Page): Locator => page.locator('[data-live="shell"]');
/** The title's picture, as title.spec.ts names it. */
const TITLE_PICTURE = '/textures/title/title_backdrop.webp';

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
      await expectSaved(page.locator(SHELL));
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
      await leftTitle(page);
      await expect(play(page)).toBeVisible({ timeout: LEAVING_TITLE });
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
      // The notice names the part that is needed (the twin's reading of the tracker's card: play.spec.ts, "names the parts still to set").
      await expect(page.locator('.rt-notice[data-notice="design:hull"]')).toContainText(text(lang, 'design.section.hull'));
      await page.locator('.rt-notice[data-notice="design:hull"] button', { hasText: text(lang, 'ui.plan.open_design') }).click();
      const design = page.locator('.design-screen');
      await expect(design).toBeVisible();
      // Opening it paused the game, as the player.
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '0');
      await expect(page.locator(SHELL)).toHaveAttribute('data-rt-paused-by', 'player');
      // The play screen is hidden while the design is open, and the address says so (play.spec.ts: the design screen).
      await expect(play(page)).toBeHidden();
      await expect(page).toHaveURL(/#design$/);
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
      // The map is at the window's full width again (play.spec.ts: "the map at full width after coming back").
      await expect(page.locator('.rt-play .rt-stage .map-view')).toHaveAttribute('data-map-ready', '1');
      expect((await page.locator('.rt-play .rt-stage .map-view').boundingBox())?.width).toBe(page.viewportSize()?.width);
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
      // A season later the focus is still the same skill and the notice stays away (decision 123; play.spec.ts: "stays in focus into the next
      // season"); put back to none, the notice that none is in focus returns.
      expect(await stepUntil(page, SEASON + 1, SEASON + 100)).toBe(SEASON + 1);
      await closeEvents(page);
      expect(await page.evaluate(() => (window as Window).__tevahRt?.view()?.focus)).toEqual(focus);
      await expect(page.locator('.rt-notice[data-notice="focus"]')).toHaveCount(0);
      await openFromStrip(page, 'skills');
      await expect(skills.locator('.skill-card.is-focus')).toHaveCount(1);
      await skills.locator('.skill-card.is-focus .skill-focus').click();
      await expect(skills.locator('.skill-card.is-focus')).toHaveCount(0);
      expect(await page.evaluate(() => (window as Window).__tevahRt?.view()?.focus)).toBeNull();
      await skills.locator('[data-role="back"]').click();
      await expect(play(page)).toBeVisible();
      await expect(page.locator('.rt-notice[data-notice="focus"]')).toHaveCount(1);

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

  // The twin's (play.spec.ts: "the menu over a running game, and the way to an earlier year with its question"), on every layout: the earlier
  // years opened from the menu, Escape leaves the question and then the years, back in the menu, and its Back button goes to the play screen.
  test(`${lang}: Escape from the earlier years opened from the menu goes back to the menu, and its Back goes to the play screen`, async ({ page }) => {
    await freshGame(page, lang, '&nosave=1');
    await stepUntil(page, SEASON + 40, SEASON + 200);
    await closeEvents(page);
    await openFromStrip(page, 'menu');
    const menu = aside(page, 'title');
    await expect(menu).toBeVisible();
    await expect(menu.locator('[data-role="new_game"]')).toBeVisible();
    await menu.locator('[data-role="restore"]').click();
    const restore = aside(page, 'restore');
    await expect(restore).toBeVisible();
    await restore.locator('.year-button').first().click();
    await expect(restore.locator('.restore-warning')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(restore.locator('.restore-warning')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(restore).toHaveCount(0);
    await expect(menu).toBeVisible();
    await menu.locator('[data-role="back"]').click();
    await expect(play(page)).toBeVisible();
    await expect(page.locator('.aside-screen')).toHaveCount(0);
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

// ---- Step 32b: the twins of screens.spec.ts and of the title's own tests that mean something on the page of the game in real time. The side screens open
// through the interface (the address's routes and the menu's buttons), never through the turn page's `screen=` hook; each assertion is
// its twin's.

const SIDE_FIXTURES = ['start', 'midgame', 'late', 'complete'] as const;
const SIDE = ['menu', 'notes', 'skills', 'restore', 'credits', 'howto'] as const;
type Side = (typeof SIDE)[number] | 'complete';
/** The class of a screen's root: the menu, the credits and "How to play" are the title's (the last two open in its place). */
const rootOf = (name: Side): string => `.aside-${name === 'menu' || name === 'credits' || name === 'howto' ? 'title' : name}`;

/** A fixture carried over, with a side screen opened as the player opens it: the menu, notes and skills by their route; the earlier years and the credits from the menu; the closing by itself (the complete fixture). */
async function openSide(page: Page, name: Side, fixture: string, lang: Lang | 'xx' = 'en'): Promise<void> {
  const route = name === 'notes' || name === 'skills' ? `#${name}` : name === 'complete' ? '' : '#menu';
  await openGame(page, `lang=${lang}&fixture=${fixture}&quality=low&still=1${route}`);
  await expect(page.locator(SHELL)).toHaveAttribute('data-rt-ready', '1');
  if (name === 'credits') await page.locator('.aside-title [data-role="credits"]').click();
  if (name === 'howto') await page.locator('.aside-title [data-role="how_to_play"]').click();
  if (name === 'restore') await page.locator('.aside-title [data-role="restore"]').click();
  await expect(page.locator(rootOf(name))).toBeVisible();
}

/** Reads the commission to its end in any language (the pseudo-language's labels are not the English ones `readCommission` compares). */
async function readAll(page: Page): Promise<void> {
  const dialog = panel(page, 'commission');
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 12 && (await dialog.count()) > 0; i++) await dialog.locator('[data-focus="commission-next"]').click();
  await expect(dialog).toHaveCount(0);
}

/** A game stored in the hook's record at the second season's start, and the page loaded again: the title over the stored game. */
async function storedTitle(page: Page, lang: Lang | 'xx'): Promise<Locator> {
  await page.goto(`/?seed=12&still=1&quality=low&lang=${lang}`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.locator(SHELL)).toHaveAttribute('data-rt-ready', '1');
  await newGameFromTitle(page);
  await readAll(page);
  expect(await stepUntil(page, SEASON, SEASON + 100)).toBe(SEASON);
  await closeEvents(page);
  await page.evaluate(() => (window as Window).__tevahRt?.flush());
  await expectSaved(page.locator(SHELL));
  await page.reload();
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  const title = aside(page, 'title');
  await expect(title).toBeVisible();
  return title;
}

/** A new game of seed 12 played until its food runs out: the failure's panel stands. */
async function toFailure(page: Page, lang: Lang | 'xx', query = ''): Promise<Locator> {
  await page.goto(`/?seed=12&still=1&quality=low&nosave=1&lang=${lang}${query}`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.locator(SHELL)).toHaveAttribute('data-rt-ready', '1');
  await newGameFromTitle(page);
  await readAll(page);
  // Nobody works the fields: the food runs out.
  await stepUntil(page, 'failure', 8 * SEASON);
  const dialog = panel(page, 'failure');
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe('side screens', () => {
  for (const name of SIDE) {
    for (const fixture of SIDE_FIXTURES) {
      test(`${name} opens from the ${fixture} fixture, fits, and has big enough targets`, async ({ page }) => {
        await openSide(page, name, fixture);
        if (name === 'credits') await expect(page.locator('.title-credits')).toBeVisible();
        if (name === 'howto') await expect(page.locator('.title-howto')).toBeVisible();
        expect(await layoutProblems(page)).toEqual([]);
      });
    }
  }
  // The closing stands only over a finished ark in real time.
  test('complete opens from the complete fixture, fits, and has big enough targets', async ({ page }) => {
    await openSide(page, 'complete', 'complete');
    expect(await layoutProblems(page)).toEqual([]);
  });

  // German is longer: nothing overflows, nothing is cut off, every target is 44 px.
  for (const name of SIDE) {
    for (const fixture of ['start', 'late']) {
      test(`${name} fits in German, from the ${fixture} fixture`, async ({ page }) => {
        await openSide(page, name, fixture, 'de');
        expect(await layoutProblems(page)).toEqual([]);
      });
    }
  }
  test('complete fits in German, from the complete fixture', async ({ page }) => {
    await openSide(page, 'complete', 'complete', 'de');
    expect(await layoutProblems(page)).toEqual([]);
    await page.locator('[data-role="next"]').click();
    expect(await layoutProblems(page)).toEqual([]);
  });

  for (const lang of languages) {
    test(`the title over a stored game fits, and has big enough targets, in ${lang}`, async ({ page }) => {
      await storedTitle(page, lang);
      expect(await layoutProblems(page)).toEqual([]);
    });
  }
});

test.describe('in the pseudo-language', () => {
  test.use({ baseURL: pseudoUrl });
  for (const name of SIDE) {
    test(`${name} shows only translated text`, async ({ page }) => {
      await openSide(page, name, 'late', 'xx');
      if (name === 'credits') {
        // Every disclosure open, so that every licence text and every row is read (the twin of the credits' own pseudo-language test).
        await page.locator('.title-credits details').evaluateAll((nodes) => nodes.forEach((node) => node.setAttribute('open', '')));
        await expect(page.locator('.title-credits details pre').first()).toBeVisible();
        await expect(page.locator('.title-credits .credits-notice p')).toHaveCount(1);
      }
      if (name === 'howto') await expect(page.locator('.title-howto .howto-row')).not.toHaveCount(0);
      await expectOnlyTranslatedText(page, name);
      expect(await layoutProblems(page)).toEqual([]);
    });
  }
  test('complete shows only translated text', async ({ page }) => {
    await openSide(page, 'complete', 'complete', 'xx');
    await expectOnlyTranslatedText(page, 'complete');
    expect(await layoutProblems(page)).toEqual([]);
    await page.locator('[data-role="next"]').click();
    await expectOnlyTranslatedText(page, 'complete, Genesis 6:22');
    expect(await layoutProblems(page)).toEqual([]);
  });
  test('title shows only translated text', async ({ page }) => {
    await storedTitle(page, 'xx');
    await expectOnlyTranslatedText(page, 'title');
    expect(await layoutProblems(page)).toEqual([]);
  });
  test('failure shows only translated text', async ({ page }) => {
    await toFailure(page, 'xx');
    await expectOnlyTranslatedText(page, 'failure');
    await expectLayout(page, 'failure');
    await expectTargets(page, 'failure');
  });
});

// Step 32b, phase 6: screens.spec.ts measured the sample failure `design_mismatch` (section hull) from the four fixtures in English and from two
// in German: every element's overflow, the sideways bounds, 44 px targets and the wide font. The food failure is measured above and in
// play.spec.ts; this is the other failure the game in real time has, reached as the design test above reaches it.
test('no fixture of the side screens opens on a failure: the controller holds none and the failure panel does not stand', async ({ page }) => {
  for (const fixture of SIDE_FIXTURES) {
    await openGame(page, `lang=en&fixture=${fixture}&quality=low&still=1`);
    await expect(page.locator(SHELL)).toHaveAttribute('data-rt-ready', '1');
    expect(await page.evaluate(() => (window as Window).__tevahRt?.controller.failure()), fixture).toBeNull();
    await expect(panel(page, 'failure'), fixture).toHaveCount(0);
  }
});

for (const lang of languages) {
  test(`the failure of a design that does not match fits, has big enough targets and is not cut with a wide font, in ${lang}`, async ({ page }) => {
    await openRt(page, lang, '&fixture=stage_end');
    await dispatch(page, { type: 'set_design', section: 'hull', values: { hull_material: 'any_wood' } });
    await page.evaluate(() => (window as Window).__tevahRt?.step(1));
    const failure = panel(page, 'failure');
    await expect(failure).toBeVisible();
    expect(await page.evaluate(() => (window as Window).__tevahRt?.controller.failure()?.failure.id)).toBe('design_mismatch');
    expect(await layoutProblems(page)).toEqual([]);
    await expectLayout(page, `${lang}: the failure of a design that does not match`);
    await expectTargets(page, `${lang}: the failure of a design that does not match`);
  });
}

test('the title over a stored game shows the prototype notice, the stored game and the links', async ({ page }) => {
  const title = await storedTitle(page, 'en');
  await expect(title.getByRole('heading', { level: 1 })).toHaveText(text('en', 'ui.game_title'));
  await expect(title.locator('.prototype-notice')).toHaveText(text('en', noticeKey()));
  await expect(title.locator('.title-stored')).toContainText('year 1');
  await expect(title.locator('a[href="https://github.com/MarcusCalidus/project-tevah"]')).toHaveAttribute('target', '_blank');
  await title.locator('[data-role="new_game"]').click();
  await expect(title.locator('#title-ask-heading')).toBeVisible();
  await title.locator('[data-role="confirm_new"]').click();
  await leftTitle(page);
  await expect(panel(page, 'commission')).toBeVisible({ timeout: LEAVING_TITLE });
});

test("the title over a stored game stands on its picture from the game's own address, which is only a picture, and has the sound switch", async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  await storedTitle(page, 'en');
  const picture = page.locator('.title-backdrop');
  await expect(picture).toHaveAttribute('aria-hidden', 'true');
  const image = picture.locator('img.title-backdrop-image');
  await expect(image).toHaveAttribute('alt', '');
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth)).toBe(PICTURE_SIZE.width);
  expect(await image.evaluate((node: HTMLImageElement) => node.naturalHeight)).toBe(PICTURE_SIZE.height);
  await expect(picture).toHaveAttribute('data-picture', /^(ready|shown)$/);
  await expect.poll(() => image.evaluate((node) => getComputedStyle(node).opacity)).toBe('1');
  // From the game's own address (asked for once on each of the two visits); no request leaves the game's address.
  const origin = new URL(page.url()).origin;
  const pictures = asked.filter((url) => url.endsWith(TITLE_PICTURE));
  expect(pictures.length).toBeGreaterThan(0);
  for (const url of pictures) expect(url).toBe(`${origin}${TITLE_PICTURE}`);
  expect(asked.filter((url) => !url.startsWith(origin) && !/^(data|blob):/.test(url))).toEqual([]);
  // Only a picture: no text, caption or figure of the interface's own in it.
  await expect(picture.locator('p, span, h1, h2, figcaption, text')).toHaveCount(0);
  expect((await picture.textContent())?.trim()).toBe('');
  await expect(page.locator('[data-role="sound"]')).toBeVisible();
});

test('the menu offers the way back and the return to an earlier year, and asks before a new game replaces this one', async ({ page }) => {
  await openSide(page, 'menu', 'late');
  await expect(page.locator('[data-role="back"]')).toBeVisible();
  await expect(page.locator('[data-role="restore"]')).toBeVisible();
  await page.locator('[data-role="new_game"]').click();
  await expect(page.locator('#title-ask-heading')).toHaveText(text('en', 'ui.title.ask_heading'));
  await expect(page.locator('[data-role="cancel_new"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#title-ask-heading')).toHaveCount(0);
  await expect(page.locator('[data-role="new_game"]')).toBeFocused();
  await page.locator('[data-role="restore"]').click();
  await expect(page.locator('.aside-restore')).toBeVisible();
});

test('with the content unchecked the menu carries the long notice and the notes, the failure and the closing carry the mark', async ({ page }) => {
  await openGame(page, 'lang=en&fixture=start&quality=low&content=unchecked#menu');
  await expect(page.locator('.prototype-notice')).toHaveText(text('en', 'ui.prototype_notice'));
  await openGame(page, 'lang=en&fixture=start&quality=low&content=unchecked#notes');
  const first = contentItems.find((i) => i.kind === 'note');
  expect(first).toBeDefined();
  await page.locator(`.notes-item[data-id="${first?.id}"]`).click();
  await expect(page.locator('.notes-entry .check-mark')).toHaveCount(1);
  const failure = await toFailure(page, 'en', '&content=unchecked');
  await expect(failure.locator('.check-mark')).toHaveCount(1);
  await openGame(page, 'lang=en&fixture=complete&quality=low&content=unchecked');
  await page.locator('[data-role="next"]').click();
  await expect(page.locator('.aside-complete .check-mark')).toHaveCount(1);
});

test('the notes view lists every note of the content index, each with its mark when unchecked, and opens links in a new tab', async ({ page }) => {
  await openSide(page, 'notes', 'start');
  const notes = contentItems.filter((item) => item.kind === 'note');
  expect(notes.length).toBeGreaterThan(30);
  // The instruction panels have a group of their own (all but the one that belongs to the closing only).
  const instructions = contentItems.filter((item) => item.kind === 'instruction' && item.placement !== 'complete');
  expect(instructions.length).toBeGreaterThan(8);
  const entryIds = [...notes.map((n) => n.id), ...instructions.map((i) => i.id), 'term.glossary'];
  await expect(page.locator('.notes-item')).toHaveCount(entryIds.length);
  for (const id of entryIds) {
    await page.locator(`.notes-item[data-id="${id}"]`).click();
    await expect(page.locator('.notes-entry h2')).toBeVisible();
    await expect(page.locator('.notes-entry .check-mark')).toHaveCount(markCount([id]));
    const item = contentItems.find((i) => i.id === id);
    if (item && item.references.length > 0) {
      const links = page.locator('.notes-entry .aside-link');
      expect(await links.count()).toBeGreaterThan(0);
      for (const link of await links.all()) {
        await expect(link).toHaveAttribute('href', /^https:\/\/wol\.jw\.org\/en\/wol\/b\/r1\/lp-e\/nwtsty\/\d+\/\d+$/);
        await expect(link).toHaveAttribute('target', '_blank');
      }
    }
  }
  await expect(page.locator('.notes-entry p')).not.toHaveCount(0);
});

test('the skill view shows the ten skills in four branches, joined by six link lines', async ({ page }) => {
  await openSide(page, 'skills', 'late');
  await expect(page.locator('.skill-card')).toHaveCount(10);
  await expect(page.locator('.skill-branch')).toHaveCount(4);
  await expect(page.locator('.skill-link svg line')).toHaveCount(6);
});

test('the skill view can be used by keyboard: a focus button sets the focus and the card says so', async ({ page }) => {
  await openSide(page, 'skills', 'start');
  const first = page.locator('.skill-focus').first();
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.skill-card.is-focus')).toHaveCount(1);
  await expect(page.locator('.skill-card.is-focus .skill-focus')).toHaveText(text('en', 'ui.skills.unfocus'));
});

test('the failure panel shows the fixed headline, the text with its link and mark, and the ways on', async ({ page }) => {
  const dialog = await toFailure(page, 'en');
  await expect(dialog.locator('.sheet-title')).toHaveText(text('en', 'failure.headline'));
  await expect(dialog.locator('.aside-link')).toHaveAttribute('href', /wol\.jw\.org\/en\/wol\/b\/r1\/lp-e\/nwtsty\/1\/6$/);
  // One mark when the headline or the failure's own text is unchecked.
  const id = await page.evaluate(() => (window as Window).__tevahRt?.controller.failure()?.failure.id);
  expect(id).toBeDefined();
  await expect(dialog.locator('.check-mark'), `the mark on the failure panel of failure.${id ?? ''}`).toHaveCount(markCount([`failure.${id ?? ''}`, 'failure.headline']));
  await expect(dialog.locator('button')).not.toHaveCount(0);
});

test('the completion panels come in order: the event, then Genesis 6:22 with its link and mark, then the way back to the title', async ({ page }) => {
  await openSide(page, 'complete', 'complete');
  await expect(page.locator('#complete-title')).toHaveText(text('en', 'event.complete.title'));
  await page.locator('[data-role="next"]').click();
  await expect(page.locator('#complete-title')).toHaveText(text('en', 'instruction.did_so.title'));
  await expect(page.locator('.aside-complete .aside-link')).toHaveAttribute('href', /wol\.jw\.org\/en\/wol\/b\/r1\/lp-e\/nwtsty\/1\/6$/);
  await expect(page.locator('.aside-complete .check-mark')).toHaveCount(markCount(['instruction.did_so']));
  // The second panel tells Genesis 6:22 in its own words (play.spec.ts: the body of the panel).
  await expect(page.locator('.aside-complete')).toContainText(text('en', 'instruction.did_so.body'));
  await page.locator('[data-role="title"]').click();
  await expect(page.locator('.aside-title')).toBeVisible();
  await expect(page.locator('[data-role="restore"]')).toBeVisible();
  // Back from the menu goes to where it was opened from: the closing, which stands until the player looks at the ark (src/ui/rt/shell.ts
  // `back`, shell-logic.ts `rtScreenFor`), on the page it was left on and with the focus on the control that opened the menu. The turn
  // page's twin returned to the play screen; in real time that is "Look at the ark" (above).
  await page.locator('[data-role="back"]').click();
  await expect(aside(page, 'complete')).toBeVisible();
  await expect(aside(page, 'title')).toHaveCount(0);
  await expect(aside(page, 'complete')).toHaveAttribute('data-page', 'did_so');
  await expect(aside(page, 'complete').locator('[data-role="title"]')).toBeFocused();
  await aside(page, 'complete').locator('[data-role="look"]').click();
  await expect(play(page)).toBeVisible();
  await expect(page.locator('.aside-screen')).toHaveCount(0);
});

test('returning to an earlier year says what is lost and asks once; Escape leaves the question', async ({ page }) => {
  await openSide(page, 'restore', 'late');
  const years = page.locator('.year-button');
  expect(await years.count()).toBeGreaterThan(0);
  await years.first().click();
  await expect(page.locator('.restore-warning')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.restore-warning')).toHaveCount(0);
  await expect(page.locator('.year-button').first()).toBeFocused();
  const year = await page.locator('.year-button').first().getAttribute('data-year');
  await page.locator('.year-button').first().click();
  await page.locator('[data-role="confirm"]').click();
  // The game is at that year, on the play screen.
  await expect(play(page)).toBeVisible();
  await expect(page.locator('.rt-calendar-words b')).toContainText(year ?? '');
});

test('the years to return to stand in reading order: no two buttons overlap, none is under 44 px, the dialog holds, with few years and with forty', async ({ page }) => {
  await openSide(page, 'restore', 'late');
  // The late fixture has some years; the same list is tried with more (a late campaign has forty), and with odd and even counts.
  for (const count of [7, 15, 16, 23, 40]) {
    const found = await page.evaluate((wanted) => {
      const list = document.querySelector<HTMLElement>('.year-list')!;
      const first = list.querySelector<HTMLElement>('.year-button')!;
      while (list.children.length > wanted) list.lastElementChild!.remove();
      while (list.children.length < wanted) list.append(first.cloneNode(true));
      const rects = [...list.querySelectorAll<HTMLElement>('.year-button')].map((n) => n.getBoundingClientRect());
      const problems: string[] = [];
      rects.forEach((r, i) => {
        // Reading order: no button stands higher than the one before it.
        if (i > 0 && r.top < rects[i - 1]!.top - 1) problems.push(`button ${i} stands higher than button ${i - 1}`);
        if (r.width < 43.5 || r.height < 43.5) problems.push(`button ${i} is ${Math.round(r.width)} x ${Math.round(r.height)}`);
        if (r.right > window.innerWidth + 0.5 || r.left < -0.5) problems.push(`button ${i} is outside the window sideways`);
        for (let j = i + 1; j < rects.length; j++) {
          const o = rects[j]!;
          if (Math.min(r.right, o.right) - Math.max(r.left, o.left) > 0.5 && Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top) > 0.5) problems.push(`buttons ${i} and ${j} overlap`);
        }
      });
      // The dialog stays inside the window and its way back can be reached; the long list scrolls inside it.
      const panelBox = document.querySelector<HTMLElement>('.aside-restore .aside-panel')!.getBoundingClientRect();
      if (panelBox.bottom > window.innerHeight + 0.5 || panelBox.top < -0.5 || panelBox.right > window.innerWidth + 0.5 || panelBox.left < -0.5) problems.push('the dialog is not inside the window');
      for (const back of document.querySelectorAll<HTMLElement>('.aside-restore .aside-panel .aside-button')) {
        const q = back.getBoundingClientRect();
        if (q.bottom > window.innerHeight + 0.5 || q.top < -0.5) problems.push('the way back is outside the window');
      }
      if (list.scrollWidth > list.clientWidth + 1) problems.push('the list is wider than its box');
      return { count: rects.length, problems };
    }, count);
    expect(found.count).toBe(count);
    expect(found.problems, `${count} years`).toEqual([]);
  }
});

for (const fixture of ['start', 'late'] as const) {
  test(`the skill view shows each skill's tool and its progress as pebbles, from the ${fixture} fixture`, async ({ page }) => {
    await openSide(page, 'skills', fixture);
    const cards = page.locator('.skill-card');
    await expect(cards).toHaveCount(10);
    for (const card of await cards.all()) {
      await expect(card.locator('.skill-head svg.tool-pic')).toHaveCount(1);
      const bar = card.locator('.pebbles');
      await expect(bar).toHaveAttribute('role', 'progressbar');
      const now = Number(await bar.getAttribute('aria-valuenow'));
      expect(now).toBeGreaterThanOrEqual(0);
      expect(now).toBeLessThanOrEqual(100);
      if ((await card.getAttribute('data-state')) === 'learned') expect(now).toBe(100);
      await expect(bar.locator('i')).toHaveCount(5);
    }
  });
}

test('the years to return to, with forty: the list opens at its newest year, and the focus ring of the first has room', async ({ page }) => {
  await openSide(page, 'restore', 'complete');
  const found = await page.evaluate(() => {
    const list = document.querySelector<HTMLElement>('.year-list')!;
    const buttons = [...list.querySelectorAll<HTMLElement>('.year-button')];
    const box = list.getBoundingClientRect();
    const last = buttons[buttons.length - 1]!.getBoundingClientRect();
    const overflows = list.scrollHeight > list.clientHeight + 1;
    const newestInView = last.top >= box.top - 1 && last.bottom <= box.bottom + 1;
    const allInView = buttons.every((n) => {
      const r = n.getBoundingClientRect();
      return r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
    });
    const active = document.activeElement as HTMLElement | null;
    const focusedYear = active?.dataset['year'] ?? '';
    const focusedRole = active?.dataset['role'] ?? '';
    const focusedText = active?.textContent ?? '';
    // Scrolled to the top, the first button stands clear of the box's edge by more than its ring (3 px and 2 px of offset).
    list.scrollTop = 0;
    const first = buttons[0]!.getBoundingClientRect();
    return { count: buttons.length, overflows, allInView, focusedYear, focusedRole, focusedText, newestInView, left: first.left - box.left, top: first.top - box.top };
  });
  expect(found.count).toBe(40);
  // Either the list scrolls (and then it stands at its end), or all forty fit in view; on the low phone they cannot all fit.
  expect(found.overflows || found.allInView, 'the list scrolls or shows every year').toBe(true);
  if ((page.viewportSize()?.height ?? 900) <= 500) expect(found.overflows, 'forty years do not fit on a low phone: the list scrolls').toBe(true);
  // In real time the start of this season stands first, as the nearest point to go back to, and holds the focus (src/ui/panels/restore.ts);
  // the year list under it still opens at its newest year.
  expect(found.focusedRole, 'the focus is on the start of this season, the nearest point').toBe('season');
  expect(found.focusedText, 'the start of the season of year 40').toMatch(/\b40\b/);
  expect(found.newestInView, 'the newest year is in view when the dialog opens').toBe(true);
  expect(found.left, 'room for the ring at the left').toBeGreaterThanOrEqual(5);
  expect(found.top, 'room for the ring above').toBeGreaterThanOrEqual(5);
});

for (const lang of languages) {
  for (const name of ['menu', 'skills', 'notes'] as const) {
    test(`no word of a short line is broken on the ${name} screen, with a wide font too, in ${lang}`, async ({ page }) => {
      await openSide(page, name, 'late', lang);
      await expect(page.locator('.aside-screen')).toBeVisible();
      expect(await brokenWordsUnder(page, '.aside-screen')).toEqual([]);
      expect(await withWideFont(page, () => brokenWordsUnder(page, '.aside-screen')), 'with a wide font').toEqual([]);
    });
  }
  test(`no word of a short line is broken on the title over a stored game, with a wide font too, in ${lang}`, async ({ page }) => {
    await storedTitle(page, lang);
    expect(await brokenWordsUnder(page, '.aside-screen')).toEqual([]);
    expect(await withWideFont(page, () => brokenWordsUnder(page, '.aside-screen')), 'with a wide font').toEqual([]);
  });
  // The credits: every short line, in the header, the sections and the foot, and the independence notice too, which may break after a
  // hyphen its text holds ("non-commercial") and nowhere else.
  test(`no word of a short line is broken on the credits screen, with a wide font too, in ${lang}`, async ({ page }) => {
    await openSide(page, 'credits', 'late', lang);
    await expect(page.locator('.title-credits')).toBeVisible();
    await expect(page.locator('.title-credits .credits-notice p')).toHaveCount(1);
    const broken = async (): Promise<string[]> =>
      (
        await Promise.all([
          ...['.credits-head', '.credits-section', '.credits-foot'].map((root) => brokenWordsUnder(page, `.title-credits ${root}`)),
          brokenWordsUnder(page, '.title-credits .credits-notice', { afterHyphen: true }),
        ])
      ).flat();
    expect(await broken()).toEqual([]);
    expect(await withWideFont(page, broken), 'with a wide font').toEqual([]);
    // A work's title that is a file name ("zurna_0001_[turkish]_4_shots_mono.flac") is one word that no narrow line holds, in the wide
    // font least of all. It may break after an underscore it holds (step 34, the lead's reading: U103), and the screen gives it those
    // break places and no other: every one stands in a work's title, right after text that ends in an underscore. The pieces between
    // them are judged above as words, each whole on its line.
    const breakPlaces = await page.locator('.title-credits wbr').evaluateAll((nodes) =>
      nodes.map((node) => ({ inTitle: node.parentElement?.matches('.credits-row:not(.is-own):not([data-kind="library"]) > .credits-what:first-child') === true, before: node.previousSibling?.nodeType === Node.TEXT_NODE ? (node.previousSibling.textContent ?? '') : '' })),
    );
    for (const place of breakPlaces) {
      expect(place.inTitle, "a break place stands in a work's title").toBe(true);
      expect(place.before.replace(/⟧$/, ''), 'a break place follows an underscore').toMatch(/_$/);
    }
    const titles = await page.locator('.title-credits .credits-row:not(.is-own):not([data-kind="library"]) > .credits-what:first-child').evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ''));
    expect(breakPlaces.length).toBe(titles.reduce((count, title) => count + (title.match(/_+(?=[^_])/g)?.length ?? 0), 0));
    expect(breakPlaces.length, 'the music brings one such title').toBeGreaterThan(0);
  });
}

/** The keys of the lines of "How to play" (read from the English file), to prove that no English line stands in the German screen. */
const HOWTO_KEYS = Object.keys(JSON.parse(readFileSync('src/lang/en/ui.json', 'utf8')) as Record<string, string>).filter((key) => key.startsWith('ui.howto.'));

test.describe('"How to play"', () => {
  test('opens from the menu by pointer and closes back to it, with the focus on the button that opened it', async ({ page }) => {
    await openSide(page, 'menu', 'start');
    const opener = page.locator('[data-role="how_to_play"]');
    await opener.click();
    const screen = page.getByRole('region', { name: text('en', 'ui.howto.heading') });
    await expect(screen).toBeVisible();
    await expect(page.locator('.title-plaque')).toBeHidden();
    await expect(page.locator('[data-role="howto_back"]')).toBeFocused();
    // The answer to the question that sets most players off stands first, and holds Q, E and the right button.
    await expect(screen.locator('.howto-sheet > :first-child .howto-answer')).toHaveText(text('en', 'ui.howto.camera_turn'));
    await page.locator('[data-role="howto_back"]').click();
    await expect(screen).toHaveCount(0);
    await expect(page.locator('.title-plaque')).toBeVisible();
    await expect(opener).toBeFocused();
  });

  test('opens and closes by keyboard; a game that runs is paused by the menu, stays paused under it, and the second Escape goes back to the game', async ({ page }) => {
    await openGame(page, 'lang=de&fixture=midgame&quality=low&still=1');
    await expect(page.locator(SHELL)).toHaveAttribute('data-rt-ready', '1');
    await dispatch(page, { type: 'resume' });
    await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '1');
    await openFromStrip(page, 'menu');
    await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '0');
    const opener = page.locator('[data-role="how_to_play"]');
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.title-howto')).toBeVisible();
    await expect(page.locator('[data-role="howto_back"]')).toBeFocused();
    await expect(page.locator('.howto-head h1')).toHaveText(text('de', 'ui.howto.heading'));
    await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '0');
    await page.keyboard.press('Escape');
    await expect(page.locator('.title-howto')).toHaveCount(0);
    await expect(opener).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(play(page)).toBeVisible();
    await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '0');
  });

  for (const lang of languages) {
    test(`links the full guide in ${lang} on the project's page, opens outside the game, and asks nothing of another address, with no line of the other language`, async ({ page }) => {
      const asked: string[] = [];
      page.on('request', (request) => asked.push(request.url()));
      await openSide(page, 'howto', 'start', lang);
      const link = page.locator('.title-howto a.howto-guide');
      await expect(link).toHaveText(text(lang, 'ui.howto.guide_link'));
      await expect(link).toHaveAttribute('href', `https://github.com/MarcusCalidus/project-tevah/blob/main/docs/${lang === 'de' ? 'how-to-play.de.md' : 'how-to-play.md'}`);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      const origin = new URL(page.url()).origin;
      expect(asked.filter((url) => !url.startsWith(origin) && !/^(data|blob):/.test(url))).toEqual([]);
      if (lang === 'de') {
        // No English line of this screen stands in the German one (a line the two share, such as a key's letter, is no English line).
        const shown = await page.locator('.title-howto').innerText();
        for (const key of HOWTO_KEYS) {
          const en = text('en', key);
          if (en !== text('de', key) && !/\{/.test(en) && en.length > 12) expect(shown, key).not.toContain(en);
        }
      }
    });

    test(`nothing in it is clipped and it scrolls inside its own sheet, to its last line, in ${lang}`, async ({ page }) => {
      await openSide(page, 'howto', 'start', lang);
      const sheet = page.locator('.howto-scroll');
      await expect(sheet).toBeVisible();
      const check = async (): Promise<string[]> =>
        page.evaluate(() => {
          const out: string[] = [];
          const root = document.documentElement;
          if (root.scrollHeight > root.clientHeight || root.scrollWidth > root.clientWidth) out.push('the page scrolls');
          const scroll = document.querySelector<HTMLElement>('.howto-scroll');
          if (!scroll) return ['no sheet'];
          if (scroll.scrollWidth > scroll.clientWidth + 1) out.push('the sheet scrolls sideways');
          for (const box of document.querySelectorAll<HTMLElement>('.howto-head, .howto-scroll')) {
            const r = box.getBoundingClientRect();
            if (r.left < -0.5 || r.right > window.innerWidth + 0.5 || r.top < -0.5 || r.bottom > window.innerHeight + 0.5) out.push(`${box.className} is outside the window`);
          }
          for (const node of document.querySelectorAll<HTMLElement>('.title-howto p, .title-howto h1, .title-howto h2, .title-howto h3, .title-howto dt, .title-howto dd, .title-howto a, .title-howto button')) {
            const n = node.getBoundingClientRect();
            const row = (node.closest('.howto-row, .howto-camera, .howto-foot, .howto-head, .howto-group, .howto-section') ?? scroll).getBoundingClientRect();
            if (n.width > 0 && (n.right > row.right + 0.5 || n.left < row.left - 0.5)) out.push(`${node.tagName} "${(node.textContent ?? '').slice(0, 24)}" sticks out sideways`);
            if (node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible') out.push(`${node.tagName} "${(node.textContent ?? '').slice(0, 24)}" is cut`);
          }
          return out;
        });
      expect(await check()).toEqual([]);
      await sheet.evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
      expect(await sheet.evaluate((node) => node.scrollTop > 0)).toBe(true);
      const last = await page.locator('.howto-foot').boundingBox();
      const frame = await sheet.boundingBox();
      expect((last?.y ?? 0) + (last?.height ?? 0)).toBeLessThanOrEqual((frame?.y ?? 0) + (frame?.height ?? 0) + 0.5);
      expect(await check()).toEqual([]);
      // The link and the button are targets of at least 44 px.
      for (const target of [page.locator('.howto-guide'), page.locator('[data-role="howto_back"]')]) {
        const box = await target.boundingBox();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(43.5);
      }
    });
  }
});

test.describe('the credits', () => {
  test('open from the menu by pointer and close back to it, with the focus on the button that opened them', async ({ page }) => {
    await openSide(page, 'menu', 'start');
    const opener = page.locator('[data-role="credits"]');
    await opener.click();
    const credits = page.getByRole('region', { name: text('en', 'ui.credits.heading') });
    await expect(credits).toBeVisible();
    await expect(page.locator('.title-plaque')).toBeHidden();
    await expect(page.locator('[data-role="credits_back"]')).toBeFocused();
    await expect(credits.locator('.credits-notice p')).toHaveText(text('en', 'ui.credits.independent'));
    await page.locator('[data-role="credits_back"]').click();
    await expect(credits).toHaveCount(0);
    await expect(page.locator('.title-plaque')).toBeVisible();
    await expect(opener).toBeFocused();
  });

  test('open and close by keyboard: Enter opens them, Escape closes them', async ({ page }) => {
    await openSide(page, 'menu', 'start', 'de');
    const opener = page.locator('[data-role="credits"]');
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.title-credits')).toBeVisible();
    await expect(page.locator('[data-role="credits_back"]')).toBeFocused();
    await expect(page.locator('.credits-head h1')).toHaveText(text('de', 'ui.credits.heading'));
    await page.keyboard.press('Escape');
    await expect(page.locator('.title-credits')).toHaveCount(0);
    await expect(opener).toBeFocused();
    // Space opens them as well, and "Back" closes them by Enter.
    await page.keyboard.press(' ');
    await expect(page.locator('[data-role="credits_back"]')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(opener).toBeFocused();
  });

  test('every link opens outside the game, as externalLink makes it, and opening them asks nothing of another address', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (request) => asked.push(request.url()));
    await openSide(page, 'credits', 'start');
    const links = page.locator('.title-credits a');
    expect(await links.count()).toBeGreaterThan(20);
    const attributes = await links.evaluateAll((nodes) => nodes.map((n) => [n.getAttribute('href'), n.getAttribute('target'), n.getAttribute('rel')]));
    for (const [href, target, rel] of attributes) {
      expect(href).toMatch(/^https:\/\//);
      expect(target).toBe('_blank');
      expect(rel).toBe('noopener noreferrer');
    }
    await expect(page.locator('.title-credits img, .title-credits svg')).toHaveCount(0);
    const origin = new URL(page.url()).origin;
    expect(asked.filter((url) => !url.startsWith(origin) && !/^(data|blob):/.test(url))).toEqual([]);
  });

  for (const lang of languages) {
    test(`nothing in the credits is clipped and they scroll inside their own sheet, in ${lang}`, async ({ page }) => {
      await openSide(page, 'credits', 'start', lang);
      const sheet = page.locator('.credits-scroll');
      await expect(sheet).toBeVisible();
      const check = async (): Promise<string[]> =>
        page.evaluate(() => {
          const out: string[] = [];
          const root = document.documentElement;
          if (root.scrollHeight > root.clientHeight || root.scrollWidth > root.clientWidth) out.push('the page scrolls');
          const scroll = document.querySelector<HTMLElement>('.credits-scroll');
          if (!scroll) return ['no sheet'];
          if (scroll.scrollWidth > scroll.clientWidth + 1) out.push('the sheet scrolls sideways');
          for (const box of document.querySelectorAll<HTMLElement>('.credits-head, .credits-scroll')) {
            const r = box.getBoundingClientRect();
            if (r.left < -0.5 || r.right > window.innerWidth + 0.5 || r.top < -0.5 || r.bottom > window.innerHeight + 0.5) out.push(`${box.className} is outside the window`);
          }
          for (const node of document.querySelectorAll<HTMLElement>('.title-credits p, .title-credits h1, .title-credits h2, .title-credits a, .title-credits button')) {
            const n = node.getBoundingClientRect();
            const row = (node.closest('.credits-row, .credits-notice, .credits-foot, .credits-head, .credits-section') ?? scroll).getBoundingClientRect();
            if (n.width > 0 && (n.right > row.right + 0.5 || n.left < row.left - 0.5)) out.push(`${node.tagName} "${(node.textContent ?? '').slice(0, 24)}" sticks out sideways`);
            if (node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible') out.push(`${node.tagName} "${(node.textContent ?? '').slice(0, 24)}" is cut`);
          }
          return out;
        });
      expect(await check()).toEqual([]);
      // It scrolls inside itself, to its last line.
      await sheet.evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
      expect(await sheet.evaluate((node) => node.scrollTop > 0)).toBe(true);
      const last = await page.locator('.credits-foot').boundingBox();
      const frame = await sheet.boundingBox();
      expect((last?.y ?? 0) + (last?.height ?? 0)).toBeLessThanOrEqual((frame?.y ?? 0) + (frame?.height ?? 0) + 0.5);
      expect(await check()).toEqual([]);
    });
  }

  test("each library's licence text stands behind a disclosure: closed at first, reached and opened by keyboard, a 44 px target (F4)", async ({ page }) => {
    await openSide(page, 'credits', 'start', 'de');
    const details = page.locator('.title-credits details.credits-licence-text');
    expect(await details.count()).toBeGreaterThan(0);
    const first = details.first();
    await expect(first).not.toHaveAttribute('open', '');
    await expect(first.locator('pre')).toBeHidden();
    const summary = first.locator('summary');
    await expect(summary).toHaveText(text('de', 'ui.credits.licence_text'));
    const box = await summary.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    // By keyboard: Tab reaches it from "Back", Enter opens and closes it.
    await page.locator('[data-role="credits_back"]').focus();
    for (let i = 0; i < 80 && !(await summary.evaluate((node) => node === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(summary).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(first).toHaveAttribute('open', '');
    await expect(first.locator('pre')).toBeVisible();
    expect(await first.locator('pre').innerText()).toMatch(/Copyright/);
    await page.keyboard.press('Enter');
    await expect(first).not.toHaveAttribute('open', '');
  });

  test("the German credits hold no English line of ours and none of the manifest's own descriptions (B2)", async ({ page }) => {
    await openSide(page, 'credits', 'start', 'de');
    await expect(page.locator('.title-credits')).toBeVisible();
    // Every disclosure open, so that the whole screen is read.
    await page.locator('.title-credits details').evaluateAll((nodes) => nodes.forEach((node) => node.setAttribute('open', '')));
    const shown = await page.locator('.title-credits').innerText();
    const english = JSON.parse(readFileSync('src/lang/en/ui.json', 'utf8')) as Record<string, string>;
    const german = JSON.parse(readFileSync('src/lang/de/ui.json', 'utf8')) as Record<string, [string, string]>;
    // The album's title is a name. The music's line gives it as the album has it, in German too (the credit is decision 253; that its
    // title stays as it is in the German line is the lead's reading, U103), and it holds the game's English title. Only that title,
    // between the quotation marks of that one line, is left out of what is judged below; the rest of the line, and the game's English
    // title anywhere else on the screen, are judged as every other line is.
    const album = "Noah's Ark: Cubit by Cubit — Symphonic Album";
    const music = german['ui.credits.own_music']?.[0] ?? '';
    expect(music.split(`„${album}“`)).toHaveLength(2);
    expect(english['ui.credits.own_music']).toContain(`"${album}"`);
    expect(shown.split(music)).toHaveLength(2);
    const judged = shown.replace(music, music.replace(`„${album}“`, '„“'));
    // A line of ours whose German differs: its English must not stand on the German screen (the literal parts of a template too).
    const excused: string[] = [];
    for (const [key, line] of Object.entries(english)) {
      if (german[key]?.[0] === line) continue;
      for (const part of line.split(/\{[a-z_]+\}/)) {
        if (part.trim().length < 12) continue;
        expect(judged, `${key}: "${part.trim()}"`).not.toContain(part.trim());
        if (shown.includes(part.trim())) excused.push(key);
      }
    }
    // The one line the album's title excuses is the game's own title.
    expect(excused).toEqual(['ui.game_title']);
    // What the manifest says of a file in our words (its title, what was done to it, a note) stays on docs/assets.md.
    const manifest = JSON.parse(readFileSync('assets/manifest.json', 'utf8')) as { files: Record<string, unknown>[] };
    for (const entry of manifest.files) {
      for (const field of ['title', 'conversion', 'change', 'note', 'usedFor']) {
        const value = entry[field];
        if (typeof value === 'string' && value.length >= 12) expect(shown, `${String(entry['path'])}: ${field}`).not.toContain(value);
      }
    }
  });
});

test('the language switch changes the language and is remembered', async ({ page }) => {
  // The options are stored apart from the game; a visit without `nosave=1` stores them.
  await page.goto('/?lang=en&quality=low#menu');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: text('de', 'ui.language_name_de') }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('de', 'ui.game_title'));
  // A fresh visit without ?lang= uses the saved option.
  await page.goto('/?quality=low#menu');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('de', 'ui.game_title'));
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await page.getByRole('button', { name: text('en', 'ui.language_name_en') }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('?lang= wins over the saved option and nosave=1 does not save', async ({ page }) => {
  await page.goto('/?lang=en&quality=low#menu');
  await page.getByRole('button', { name: text('de', 'ui.language_name_de') }).click();
  // (Another address than the first: the same one with its #menu would only move to the hash, without loading the page again.)
  await page.goto('/?quality=low&lang=en#menu');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('en', 'ui.game_title'));
  await page.goto('/?lang=en&nosave=1&quality=low#menu');
  await page.getByRole('button', { name: text('en', 'ui.language_name_en') }).click();
  await page.goto('/?quality=low#menu');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
});

test.describe('browser language', () => {
  test.use({ locale: 'de-DE' });
  test('a German browser starts in German', async ({ page }) => {
    await page.goto('/?nosave=1&quality=low');
    await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('de', 'ui.game_title'));
    await newGameFromTitle(page);
    await expect(panel(page, 'commission').locator('.sheet-title')).toHaveText(text('de', 'ui.reportview.before'));
  });
});
