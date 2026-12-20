import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { RtControllerAction } from '../../src/app/rt-interface.ts';
import type { RtHooks } from '../../src/app/rt/page.ts';
import { getMap, rt, rtEngine, rtSaves, WORSHIP_FORMATS } from '../../src/sim/index.ts';
import type { MemberId, RtCampaign, RtOrder } from '../../src/sim/index.ts';
import { expect, withWideFont } from './fixtures.ts';
import type { Lang } from './fixtures.ts';
import { expectLayout } from './hud-helpers.ts';

/** Helpers of the browser tests of the game in real time (rt-play, rt-play-compact, rt-rotate, rt-screens). */

export type Window = { __tevahRt?: RtHooks };
/**
 * The game every test plays. With the values of step 22b, seed 12 brings, for a household of four farmers with Ham exploring towards
 * the lower river (hex 254) and a feller in its wood (hex 350), the threat of the lower river at the end of its sixth season (tick 3600),
 * which names the feller; with nobody farming, its food runs out at the end of the fifth (tick 3000). Found through the hook: a survey of
 * seeds 1 to 60 with that household over twelve seasons (seeds 5, 14, 28, 32, 33, 42, 51, 52, 57 bring the same alert, some sooner).
 */
export const SEED = 12;
/** A season in ticks, and how far a test steps before it says that the seed no longer brings what it waits for. */
export const SEASON = rt.SEASON_TICKS;
export const ALERT_BY = 8 * rt.SEASON_TICKS;

/** Steps to the alert that names members (see SEED); fails with a message that says so when the seed no longer brings it. */
export async function stepToAlert(page: Page): Promise<number> {
  const tick = await stepUntil(page, 'alert', ALERT_BY);
  const named = await page.evaluate(() => (window as Window).__tevahRt?.view()?.alerts.some((a) => a.members.length > 0) ?? false);
  expect(named, `seed ${SEED} no longer brings an alert that names a member by tick ${ALERT_BY} (it stopped at ${tick}): find another seed`).toBe(true);
  return tick;
}

/** The text of a key in a language, from the interface's file or the content's (names, seasons, regions, the failure). */
export function text(lang: Lang, key: string): string {
  for (const file of ['ui', 'content']) {
    const entries = JSON.parse(readFileSync(resolve('src', 'lang', lang, `${file}.json`), 'utf8')) as Record<string, string | [string, string]>;
    const entry = entries[key];
    if (entry !== undefined) return typeof entry === 'string' ? entry : entry[0];
  }
  throw new Error(`No ${lang} text for ${key}`);
}

export const screen = (page: Page): Locator => page.locator('.rt-screen');
export const play = (page: Page): Locator => page.locator('.rt-play');
export const panel = (page: Page, kind: string): Locator => page.locator(`.rt-overlay .dialog[data-kind="${kind}"]`);
export const tile = (page: Page, member: string): Locator => page.locator(`.rt-member[data-member="${member}"]`);
export const why = (page: Page): Locator => page.locator('.rt-why');
export const side = (page: Page): Locator => page.locator('.rt-side');

/**
 * Opens the game (seed 12, still) as a player starts it: every address but a fixture's opens on the title (step 32c), where "New game"
 * starts the game at its commission; a fixture opens on the play screen. With `nosave=1` (the default) the game lives in memory, without
 * it in the browser's IndexedDB, empty in a new browser context.
 */
export async function openRt(page: Page, lang: Lang, query = '&nosave=1'): Promise<void> {
  await page.goto(`/?seed=${SEED}&still=1&lang=${lang}${query}`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
  if (!/(^|&)fixture=/.test(query)) await newGameFromTitle(page);
  await expect(play(page)).toHaveAttribute('data-ready', '1');
}

/**
 * Waits until the game is being saved (`data-rt-saving="ok"` on the screen's root), for longer than an ordinary expectation. Every
 * storage operation of the game has a limit of four seconds (`STORAGE_TIMEOUT_MS`, src/app/controller/slot.ts); one that runs out leaves
 * the root at `unavailable` until the late answer has been read again, which the game does by itself. On a machine under load the page's
 * main thread is busy for seconds at a time while the map is built, so that limit does run out now and then, and the way back took up to
 * ten and a half seconds in a probe of 18 runs (step 32b, after CI's second run on pull request 133: 14 ran out, all 14 came back by
 * themselves). What a test asserts after this stays as it is: the game is saved, and a reload brings it back. Never read a stored record,
 * or reload, before this holds.
 */
export async function expectSaved(root: Locator): Promise<void> {
  await expect(root, 'the game is being saved (a storage operation that ran out of time is read again by the game itself)').toHaveAttribute('data-rt-saving', 'ok', { timeout: 30_000 });
}

/**
 * The limit of the first wait after the title is left ("New game", "Continue"). The map is made when the play screen is first seen
 * (step 32c), so that wait holds the map's making, which blocks the page for seconds on a slow device: about three on the throttled
 * phone alone, more than ten beside other work (the lead's gate on step 32c). The limit of the map specs' own first wait
 * (map-helpers.ts); a limit is not a check.
 */
export const LEAVING_TITLE = 60_000;

/**
 * Waits until the title has let go (step 33): after the press that leads into the game (`New game`, its question's Yes, `Continue`, "take the
 * stored game") the title stands in front, with its button saying the map is being prepared, until the map shows whole (or the shell's
 * limit of 20 s has passed). The shell's page root carries `data-rt-wait` from the press to that moment. Every test that goes on to act on
 * the game after a press on the title waits here, with the limit it has for leaving the title. It never assumes how long the wait lasts.
 */
export async function leftTitle(page: Page): Promise<void> {
  await expect(screen(page), 'the title has been taken away (the map shows whole, or the limit of the wait has passed)').not.toHaveAttribute('data-rt-wait', '1', { timeout: LEAVING_TITLE });
}

/** "New game" on the title of a visit with nothing stored: the game starts, paused at tick 0 with its commission. */
export async function newGameFromTitle(page: Page): Promise<void> {
  const title = page.locator('.aside-screen[data-screen="title"]');
  await expect(title).toBeVisible();
  await expect(title.locator('[data-role="continue"]')).toHaveCount(0);
  await title.locator('[data-role="new_game"]').click();
  await leftTitle(page);
  await expect(screen(page)).toHaveAttribute('data-rt-tick', '0', { timeout: LEAVING_TITLE });
  await expect(screen(page)).toHaveAttribute('data-rt-paused-by', 'start');
}

/** Reads the commission to its end with the panel's own button: the game stays paused. */
export async function readCommission(page: Page, lang: Lang): Promise<void> {
  const dialog = panel(page, 'commission');
  // Some tests read it right after the title was left.
  await expect(dialog).toBeVisible({ timeout: LEAVING_TITLE });
  const close = text(lang, 'ui.rt.panel.close');
  for (let i = 0; i < 10; i++) {
    const button = dialog.locator('[data-focus="commission-next"]');
    const label = (await button.textContent()) ?? '';
    await button.click();
    if (label === close) break;
  }
  await expect(dialog).toHaveCount(0);
}

/** Closes every panel of an event that paused the game (with its own Close, beside what it may offer), so that the screen can be used. */
export async function closeEvents(page: Page): Promise<void> {
  const open = panel(page, 'event');
  for (let i = 0; i < 10 && (await open.count()) > 0; i++) await open.locator('[data-focus="panel-close"]').click();
  await expect(open).toHaveCount(0);
}

/** Runs ticks through the hook, also through pauses, until `done` holds in the page or `max` ticks ran. */
export async function stepUntil(page: Page, until: 'alert' | 'season_end' | 'failure' | number, max: number): Promise<number> {
  return page.evaluate(
    async ({ until: goal, max: limit }) => {
      const hooks = (window as Window).__tevahRt;
      if (!hooks) return -1;
      let left = limit;
      while (left > 0) {
        const goalTick = typeof goal === 'number' ? goal - (hooks.tick() ?? 0) : left;
        if (goalTick <= 0) break;
        const result = await hooks.step(Math.min(left, goalTick, 100));
        left -= result.ran;
        if (typeof goal === 'string' && result.stoppedBy.some((p) => p.cause === goal)) break;
        if (result.ran === 0) break;
      }
      return hooks.tick() ?? -1;
    },
    { until, max },
  );
}

/** Steps the game through every pause until a region has the status, at most `max` ticks; returns the tick. */
export async function stepUntilStatus(page: Page, region: string, status: string, max: number): Promise<number> {
  return page.evaluate(
    async ({ region: id, status: wanted, max: limit }) => {
      const hooks = (window as Window).__tevahRt;
      if (!hooks) return -1;
      const reached = (): boolean => hooks.view()?.regions.find((r) => r.id === id)?.status === wanted;
      let left = limit;
      while (left > 0 && !reached()) {
        const result = await hooks.step(Math.min(left, 50));
        left -= result.ran;
        if (result.ran === 0) break;
      }
      return hooks.tick() ?? -1;
    },
    { region, status, max },
  );
}

export async function dispatch(page: Page, action: RtControllerAction): Promise<unknown> {
  return page.evaluate((a) => (window as Window).__tevahRt?.dispatch(a), action);
}

/** Closes the panel of a pause with its own button; the game stays paused. */
export async function closePanel(page: Page, kind: string): Promise<void> {
  await panel(page, kind).locator('[data-focus="panel-close"]').click();
  await expect(panel(page, kind)).toHaveCount(0);
  await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
}

/** Every control of the play screen is at least 44 by 44 on a touch screen; on a mouse screen the strip's own rules hold. */
export async function expectTargets(page: Page, where: string): Promise<void> {
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.rt-play button, .rt-play a[href]')]
      .filter((node) => node.getBoundingClientRect().width > 0 && !node.closest('[hidden], .visually-hidden'))
      .map((node) => ({ label: `${node.className} "${(node.textContent ?? '').slice(0, 20)}"`, box: node.getBoundingClientRect() }))
      .filter(({ box }) => box.width < 43.5 || box.height < 43.5)
      .map(({ label, box }) => `${label} is ${Math.round(box.width)} x ${Math.round(box.height)}`),
  );
  expect(small, where).toEqual([]);
}

/** The time bar's controls are never covered: at the middle of each, the control itself is what a tap reaches. */
export async function expectTimeBarFree(page: Page, where: string): Promise<void> {
  const covered = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.rt-timebar .rt-pause, .rt-timebar .rt-speed')]
      .filter((node) => {
        const r = node.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !hit || !node.contains(hit);
      })
      .map((node) => `${node.className} "${node.textContent ?? ''}" is covered`),
  );
  expect(covered, where).toEqual([]);
}

/**
 * The lines the German pass named as tight, each in a state that shows it, measured for overflow, broken words and 44 px targets (in
 * English too): the time bar's two sentences at the start; a tile on an errand and one waiting for logs at the ark site (seed 12 reaches
 * both by tick 121); three reasons no seed reaches this early, put into tiles as they would stand there; the panel of the member with
 * the longest name, with its close button; and, after the alert names her, her call home.
 */
export async function checkTightLines(page: Page, lang: Lang): Promise<void> {
  await openRt(page, lang);
  // The time bar's line at the start is two sentences.
  await readCommission(page, lang);
  await expect(why(page)).toHaveText(text(lang, 'ui.rt.paused.start'));
  for (const member of ['noah', 'noah_wife', 'shem_wife', 'ham_wife'] as const) await dispatch(page, { type: 'set_role', member, role: 'farmer' });
  expect(await dispatch(page, { type: 'set_role', member: 'shem', role: 'hewer' })).toEqual({ ok: true });
  const lower = rt.centreOf(254);
  await dispatch(page, { type: 'order', member: 'ham', order: { kind: 'explore', x: lower.x, y: lower.y } });
  await stepUntil(page, 121, 121);
  await closeEvents(page);
  // Ham is on his errand; Shem waits at the ark site for logs (seed 12 reaches both by tick 121).
  await expect(tile(page, 'ham').locator('.rt-doing')).toHaveText(text(lang, 'ui.rt.doing.walk_to_errand'));
  await expect(tile(page, 'shem').locator('.rt-why-line')).toHaveText(text(lang, 'ui.rt.why.no_logs'));
  // Three reasons no seed reaches this early (no prepared tar, called home to talk, cut off from home) are put into three tiles as they
  // would stand there, to measure them: the game is paused, so nothing writes over them. The longest reason, a farmer's field work out of
  // reach, is measured where the game itself shows it (`checkFieldsOutOfReach`).
  const longest: readonly [string, string][] = [
    ['noah', 'ui.rt.why.no_pitch'],
    ['noah_wife', 'ui.rt.why.talk_called'],
    ['ham_wife', 'ui.rt.why.cut_off'],
  ];
  for (const [member, key] of longest) {
    await tile(page, member).locator('.rt-why-line').evaluate((node, line) => {
      (node as HTMLElement).hidden = false;
      node.textContent = line;
    }, text(lang, key));
  }
  await expectLayout(page, `${lang}: the tight tile lines`);
  await expectTargets(page, `${lang}: the tight tile lines`);
  // The panel of the member with the longest name: the name, the close button and the marks in words beside it.
  await tile(page, 'japheth_wife').click();
  await expect(side(page).locator('.rt-side-head .hud-h')).toHaveText(text(lang, 'member.japheth_wife'));
  await expect(side(page).locator('.rt-close')).toHaveText(text(lang, 'ui.rt.panel.close'));
  await side(page).locator('.rt-now-marks').evaluate((node, line) => {
    (node as HTMLElement).hidden = false;
    node.textContent = line;
  }, text(lang, 'ui.rt.mark.cut_off'));
  await expectLayout(page, `${lang}: the panel with the longest name`);
  await expectTargets(page, `${lang}: the panel with the longest name`);
  await expectTimeBarFree(page, `${lang}: the panel with the longest name`);
  await page.keyboard.press('Escape');
  // Japheth's wife fells in the wood along the lower river until the alert names her: her call home is the longest button.
  await stepUntil(page, 200, 200);
  await closeEvents(page);
  expect(await dispatch(page, { type: 'set_role', member: 'japheth_wife', role: 'feller', zone: rt.centreOf(350) })).toEqual({ ok: true });
  await stepToAlert(page);
  await closeEvents(page);
  const notice = page.locator('.rt-notice[data-notice="alert:lower_river"]');
  await expect(notice.locator('.rt-named-member')).toContainText([text(lang, 'member.japheth_wife')]);
  await expectLayout(page, `${lang}: an alert that names the longest name`);
  await expectTargets(page, `${lang}: an alert that names the longest name`);
  await tile(page, 'japheth_wife').click();
  const recall = side(page).locator('.rt-recall');
  await expect(recall).toHaveText(text(lang, 'ui.rt.member.recall').replace('{member}', text(lang, 'member.japheth_wife')));
  await expectLayout(page, `${lang}: the call home with the longest name`);
  await expectTargets(page, `${lang}: the call home with the longest name`);
  await expectTimeBarFree(page, `${lang}: the call home with the longest name`);
}

/**
 * Decision 235: the longest reason, a farmer's field work left out of reach, where the game shows it. Seed 12 with four farmers: late in
 * the first sowing Noah waits at a done field while sowing is left on a field he cannot reach before the season ends, and his tile and his
 * panel say so (the role, "waiting", the reason): measured for overflow and 44 px targets, and read as part of the tile's name.
 */
export async function checkFieldsOutOfReach(page: Page, lang: Lang): Promise<void> {
  await openRt(page, lang);
  await readCommission(page, lang);
  for (const member of STAY_FARMERS) expect(await dispatch(page, { type: 'set_role', member, role: 'farmer', zone: null })).toEqual({ ok: true });
  await stepUntil(page, 570, 570);
  await closeEvents(page);
  const said = text(lang, 'ui.rt.why.fields_out_of_reach');
  const noah = tile(page, 'noah');
  await expect(noah.locator('.rt-role')).toHaveText(text(lang, 'ui.rt.role.farmer'));
  await expect(noah.locator('.rt-doing')).toHaveText(text(lang, 'ui.rt.doing.idle'));
  await expect(noah.locator('.rt-why-line')).toHaveText(said);
  await expect(noah).toHaveAccessibleName(new RegExp(said.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await noah.scrollIntoViewIfNeeded();
  await expectLayout(page, `${lang}: a farmer waiting while field work is out of reach, his tile`);
  await expectTargets(page, `${lang}: a farmer waiting while field work is out of reach, his tile`);
  await noah.click();
  await expect(side(page).locator('.rt-now-why')).toHaveText(said);
  await expectLayout(page, `${lang}: a farmer waiting while field work is out of reach, his panel`);
  await expectTargets(page, `${lang}: a farmer waiting while field work is out of reach, his panel`);
}

// ---- Step 29c: the other screens of the game in real time.

/** Problems with the boxes of a screen over the play screen: nothing wider than its box or outside the window, every control 44 px. */
export async function measureScreen(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) out.push(`page scrolls sideways: ${root.scrollWidth} > ${root.clientWidth}`);
    if (root.scrollHeight > root.clientHeight) out.push(`page scrolls: ${root.scrollHeight} > ${root.clientHeight}`);
    for (const node of document.querySelectorAll<HTMLElement>('.aside-screen *, .design-screen *')) {
      if (node.closest('svg')) continue;
      if (node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX === 'visible' && node.clientWidth > 0) out.push(`${node.className || node.tagName} is wider than its box: ${node.scrollWidth} > ${node.clientWidth}`);
      const r = node.getBoundingClientRect();
      if (r.width > 0 && (r.right > window.innerWidth + 0.5 || r.left < -0.5)) out.push(`${node.className || node.tagName} is outside the window sideways`);
    }
    for (const node of document.querySelectorAll<HTMLElement>('.aside-screen button, .aside-screen a, .design-screen button, .design-screen a')) {
      const r = node.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.width < 43.5 || r.height < 43.5) out.push(`${node.className} "${(node.textContent ?? '').slice(0, 20)}" is ${Math.round(r.width)} x ${Math.round(r.height)}`);
    }
    return out;
  });
}

export async function expectScreenFits(page: Page, where: string): Promise<void> {
  expect(await measureScreen(page), where).toEqual([]);
  expect(await withWideFont(page, () => measureScreen(page)), `${where}, wide font`).toEqual([]);
}

/** The strip's round button for a screen, or the row of its "more" card where the window has no room for it. */
export async function openFromStrip(page: Page, name: 'design' | 'skills' | 'notes' | 'years' | 'menu'): Promise<void> {
  const round = page.locator(`.rt-strip .hud-buttons [data-focus="${name}"]`);
  if (await round.isVisible()) {
    await round.click();
    return;
  }
  const more = page.locator('.rt-strip .hud-buttons [data-focus="more"]');
  if (await more.isVisible()) {
    await more.click();
    await page.locator(`[data-focus="more-${name}"]`).click();
    return;
  }
  // The phone has the earlier years in the menu.
  expect(name).toBe('years');
  await openFromStrip(page, 'menu');
  await page.locator('.aside-screen[data-screen="title"]').locator('[data-role="restore"]').click();
}

/**
 * Nothing under the strip is cut by it: the family, the side card and the notices (and the family's heading) begin below the strip's
 * lower edge (a pixel of its rim allowed), in the layouts where they stand apart from it (in the narrow layout they follow it in one
 * column).
 */
export async function expectBelowStrip(page: Page, where: string): Promise<void> {
  const cut = await page.evaluate(() => {
    const strip = document.querySelector('.rt-head')?.getBoundingClientRect().bottom ?? 0;
    const found: string[] = [];
    for (const selector of ['.rt-roster', '.rt-roster .hud-h', '.rt-side', '.rt-notices']) {
      const node = document.querySelector<HTMLElement>(selector);
      if (!node || node.closest('[hidden]') || getComputedStyle(node).display === 'none') continue;
      const top = node.getBoundingClientRect().top;
      if (top < strip - 1) found.push(`${selector} at ${top} under the strip's edge at ${strip}`);
    }
    return found;
  });
  expect(cut, where).toEqual([]);
}

// ---- Step 29d: the food forecast and what a role brings in a season.

/** The two lines of the food forecast as the view tells them now, in a language (the card's and the notice's lines). */
export async function foodLinesNow(page: Page, lang: Lang): Promise<string[]> {
  const food = await page.evaluate(() => (window as Window).__tevahRt?.view()?.food);
  if (!food) throw new Error('no view');
  if (food.foodLastsToHarvest) return [text(lang, 'ui.forecast.food_lasts')];
  // Not even this season's meal, with or without the crop: the first line stops at the harvest and the crop's line says the rest.
  if (food.foodSeasons <= 0 && food.expectedCrop > 0 && food.foodSeasonsWithCrop <= 0) return [text(lang, 'ui.rt.forecast.food_short_lead'), text(lang, 'ui.rt.forecast.food_short_crop_none')];
  const lines = [food.foodSeasons > 0 ? text(lang, 'ui.forecast.food_short').replace('{seasons}', String(food.foodSeasons)) : text(lang, 'ui.rt.forecast.food_short_none')];
  if (food.expectedCrop > 0) lines.push(food.foodSeasonsWithCrop > 0 ? text(lang, 'ui.forecast.food_short_crop').replace('{seasons}', String(food.foodSeasonsWithCrop)) : text(lang, 'ui.rt.forecast.food_short_crop_none'));
  return lines;
}

/**
 * What a season of a role brings and the food forecast, in a state that shows them all, measured for overflow, broken words and 44 px
 * targets in both languages: a member's panel with the role they have (a hewer), the list of roles with a line in each row, a list of
 * places with a line in each row, a hauler that finds no work; then, with nobody on the fields, the notice for food that will not last
 * (at the start of the harvest, seed 12) and the card of the Food stock, and again when not even this season's meal is covered.
 */
export async function checkOutlookLines(page: Page, lang: Lang): Promise<void> {
  await openRt(page, lang);
  await readCommission(page, lang);
  await stepUntil(page, 1, 1);
  await closeEvents(page);
  // A hewer: the lines under what they do now, and a line in every row of the list of roles that can be given without a place.
  await tile(page, 'shem').click();
  await side(page).locator('[data-focus="role:hewer"]').click();
  await expect(tile(page, 'shem')).toHaveAttribute('data-role', 'hewer');
  const now = side(page).locator('.rt-brings-now');
  await expect(now).toBeVisible();
  await expect(now.locator('.rt-brings-gives .rt-brings-item').first()).toBeVisible();
  await expect(now.locator('.rt-brings-gives .rt-brings-label')).toHaveText(text(lang, 'ui.outlook.gives_title'));
  await expect(now.locator('.rt-brings-takes .rt-brings-label')).toHaveText(text(lang, 'ui.outlook.takes_title'));
  await expect(side(page).locator('.rt-brings-note')).toHaveText(text(lang, 'ui.rt.brings.pace_note'));
  // Each amount is a line of its own, the name first and the amount worded as "about" (a separator is never written: no comma in the text).
  const about = lang === 'en' ? 'about' : 'etwa';
  await expect(now.locator('.rt-brings-gives .rt-brings-item:visible')).toHaveText([new RegExp(`^${lang === 'en' ? 'Beams' : 'Balken'}: ${about} \\d+([.,]\\d)?$`)]);
  await expect(now.locator('.rt-brings-takes .rt-brings-item:visible')).toHaveText([new RegExp(`^${lang === 'en' ? 'Logs' : 'Stämme'}: ${about} \\d+([.,]\\d)?$`)]);
  expect(await now.innerText()).not.toContain(',,');
  // The button of a row reads as separate words to a screen reader: the role, its hint, "Gives", the amount, "Takes", the amount.
  const hewerRow = side(page).locator('[data-focus="role:hewer"]');
  const roleName = text(lang, 'ui.rt.role.hewer');
  await expect(hewerRow).toHaveAccessibleName(new RegExp(`^${roleName} .+ ${text(lang, 'ui.outlook.gives_title')} .+: ${about} \\d+([.,]\\d)? ${text(lang, 'ui.outlook.takes_title')} .+: ${about} \\d+([.,]\\d)?$`));
  for (const role of ['hewer', 'hauler', 'farmer']) await expect(side(page).locator(`[data-focus="role:${role}"] .rt-choice-brings`)).toBeVisible();
  // The role that needs a skill says why and shows no outlook; the role that needs a place says it in its list.
  await expect(side(page).locator('[data-focus="role:joiner"] .rt-choice-brings')).toBeHidden();
  await expect(side(page).locator('[data-focus="role:feller"] .rt-choice-brings')).toBeHidden();
  await expectLayout(page, `${lang}: a member's panel with what a season brings`);
  await expectTargets(page, `${lang}: a member's panel with what a season brings`);
  await expectTimeBarFree(page, `${lang}: a member's panel with what a season brings`);
  // A list of places: a line in each row, the same parts in each.
  await side(page).locator('[data-focus="role:feller"]').click();
  await expect(side(page).locator('[data-focus="list-title"]')).toHaveText(text(lang, 'ui.rt.member.list_feller'));
  const rows = side(page).locator('.rt-places .rt-choice');
  expect(await rows.count()).toBeGreaterThan(0);
  for (let i = 0; i < (await rows.count()); i++) await expect(rows.nth(i).locator('.rt-choice-brings')).toBeVisible();
  await expect(rows.first().locator('.rt-brings-gives .rt-brings-item').first()).not.toHaveText('');
  await expectLayout(page, `${lang}: the list of places with what a season there brings`);
  await expectTargets(page, `${lang}: the list of places with what a season there brings`);
  await rows.first().click();
  await expect(tile(page, 'shem')).toHaveAttribute('data-role', 'feller');
  await expect(side(page).locator('.rt-brings-now .rt-brings-gives .rt-brings-item').first()).toBeVisible();
  await expectLayout(page, `${lang}: a feller's panel`);
  // A hauler with no pile to fetch from finds no work, and says so in one line.
  await tile(page, 'japheth').click();
  await side(page).locator('[data-focus="role:hauler"]').click();
  await expect(side(page).locator('.rt-brings-now .rt-brings-none')).toHaveText(text(lang, 'ui.rt.brings.no_work'));
  await expectLayout(page, `${lang}: a role that finds no work`);
  await expectTargets(page, `${lang}: a role that finds no work`);
  await page.keyboard.press('Escape');
  await expect(side(page)).toBeHidden();
  // The food: the notice at the harvest's start (nobody works the fields), then the card of the Food stock.
  await stepUntil(page, 1250, 1250);
  await closeEvents(page);
  expect(await page.evaluate(() => (window as Window).__tevahRt?.view()?.food.foodLastsToHarvest)).toBe(false);
  const notice = page.locator('.rt-notice[data-notice="food_short"]');
  await expect(notice).toBeVisible();
  await expect(notice.locator('.t')).toHaveText(await foodLinesNow(page, lang));
  await expect(notice.locator('button')).toHaveText([text(lang, 'ui.hud.dismiss')]);
  await expectLayout(page, `${lang}: the notice for food that will not last`);
  await expectTargets(page, `${lang}: the notice for food that will not last`);
  await page.locator('.hud-stock[data-stock="larder"]').click();
  const card = page.locator('.popover-stock');
  await expect(card.locator('.popover-forecast')).toHaveText(await foodLinesNow(page, lang));
  await expectLayout(page, `${lang}: the card of the Food stock, the food does not last`);
  await page.keyboard.press('Escape');
  // Not even this season's meal is covered (seed 12, nobody on the fields, tick 3000): the line says so in words.
  await stepUntil(page, 3050, 1900);
  await closeEvents(page);
  expect(await page.evaluate(() => (window as Window).__tevahRt?.view()?.food.foodSeasons)).toBe(0);
  await page.locator('.hud-stock[data-stock="stores"]').click();
  await expect(card.locator('.popover-forecast')).toHaveText(await foodLinesNow(page, lang));
  await expect(card.locator('.popover-forecast').first()).toHaveText(text(lang, 'ui.rt.forecast.food_short_none'));
  await expectLayout(page, `${lang}: the card of the stores, not even this season's meal is covered`);
  await expectTargets(page, `${lang}: the card of the stores, not even this season's meal is covered`);
  await page.keyboard.press('Escape');
}

// ---------------------------------------------------------------- Decision 204: the line of what a stay at home would keep the family from

/** The four farmers of the prepared games of decision 204's line. */
const STAY_FARMERS: readonly MemberId[] = ['noah', 'noah_wife', 'shem_wife', 'ham_wife'];

/**
 * A prepared game for decision 204's line, as the text of a saved campaign: seed 12 with four farmers and no evening arranged, played to
 * `tick` in Node (1200 is the start of the harvest of year 1). With `comfort`, Lamech's death is put into the season before, so that
 * comfort can be taken now: the game reaches it only late, and the line needs only the choice.
 */
export function preparedStay(tick: number, comfort: boolean): string {
  let c: RtCampaign = rtEngine.newRtCampaign(SEED);
  for (const member of STAY_FARMERS) {
    const r = rtEngine.actCampaign(c, { type: 'set_role', member, role: 'farmer', zone: null });
    if (!r.ok) throw new Error(r.reason);
    c = r.campaign;
  }
  while (c.current.tick < tick) {
    const r = rtEngine.tickCampaign(c);
    if (!r.ok) throw new Error(`seed ${SEED} stopped at tick ${c.current.tick}`);
    c = r.campaign;
  }
  if (comfort) c = { ...c, current: { ...c.current, lamechDeathSeason: rt.seasonIndexOf(c.current.tick) - 1 } };
  return rtSaves.serializeRtCampaign(c);
}

/**
 * A prepared game for the rest switch's line (decision 234), as the text of a saved campaign: seed 12 with four farmers and the rest days
 * switched off, rest made neglected by play as the engine's cases make it (tests/unit/sim/rt/stay-rest-cases.ts): 60 ticks in, a coming
 * home made due with no evening arranged, the evening arranged and so called at once and held without its rest; then played to `tick` with
 * the evening still arranged (so the evening's line does not stand). At 300, in the first sowing, switching the rest days on would call
 * the family home from the sowing under way.
 */
export function preparedRest(tick: number): string {
  let c: RtCampaign = rtEngine.newRtCampaign(SEED);
  const act = (action: Parameters<typeof rtEngine.actCampaign>[1]): void => {
    const r = rtEngine.actCampaign(c, action);
    if (!r.ok) throw new Error(r.reason);
    c = r.campaign;
  };
  const tickOnce = (): void => {
    const r = rtEngine.tickCampaign(c);
    if (!r.ok) throw new Error(`seed ${SEED} stopped at tick ${c.current.tick}`);
    c = r.campaign;
  };
  for (const member of STAY_FARMERS) act({ type: 'set_role', member, role: 'farmer', zone: null });
  act({ type: 'set_rest', on: false });
  while (c.current.tick < 60) tickOnce();
  c = { ...c, current: { ...c.current, routine: { ...c.current.routine, worshipKept: false, dueSeason: rt.seasonIndexOf(c.current.tick) } } };
  act({ type: 'set_worship', rotation: [{ format: WORSHIP_FORMATS[0], topic: null }] });
  for (let i = 0; i < 2000 && c.current.routine.stay !== 'none'; i++) tickOnce();
  while (c.current.tick < tick) tickOnce();
  if (c.current.routine.rest || c.current.routine.restKept !== false || c.current.routine.stay !== 'none') throw new Error('rest did not come to be neglected');
  return rtSaves.serializeRtCampaign(c);
}

/**
 * Step 22k: the prepared game of `preparedRest`, played on to `tick` with the evening arranged, and then Shem sent on an errand (to warn
 * the first settlement, or where it is not explored yet, to explore the farthest hex that can be explored), one tick after he has set off: switching the rest days on would call the family home for a rest alone, which waits for his
 * errand (the engine's case "rest 12 errand", one of the longest answers: the play runs until the errand is over and everybody is back).
 */
export function preparedRestErrand(tick: number): string {
  const loaded = rtSaves.loadRtCampaign(preparedRest(tick));
  if (!loaded.ok) throw new Error(loaded.reason);
  let c = loaded.campaign;
  // To warn the first settlement where it is explored (as the engine's case does), otherwise to explore the farthest hex from home that
  // can be explored now.
  const map = getMap();
  const settlement = map.settlements[0] as number;
  const home = rt.centreOf(map.home);
  let order: RtOrder = { kind: 'warn', settlement };
  if (c.current.explored[settlement] !== 1) {
    let far = -1;
    c.current.explored.forEach((seen, hex) => {
      if (seen === 1) return;
      const point = rt.centreOf(hex);
      const distance = rt.distanceMm(home, point);
      const explore: RtOrder = { kind: 'explore', x: point.x, y: point.y };
      if (distance > far && rtEngine.checkOrder(c.current, 'shem', explore).ok) {
        far = distance;
        order = explore;
      }
    });
  }
  const sent = rtEngine.actCampaign(c, { type: 'order', member: 'shem', order });
  if (!sent.ok) throw new Error(sent.reason);
  c = sent.campaign;
  for (let i = 0; i < 300 && !c.current.members.some((m) => m.order !== null && m.order.stage !== 'waiting'); i++) {
    const r = rtEngine.tickCampaign(c);
    if (!r.ok) throw new Error(`seed ${SEED} stopped at tick ${c.current.tick}`);
    c = r.campaign;
  }
  if (c.current.routine.stay !== 'none' || !c.current.members.some((m) => m.order !== null && m.order.stage !== 'waiting')) throw new Error('no errand under way');
  return rtSaves.serializeRtCampaign(c);
}

/**
 * Both switches off past a missed coming home, as the text of a saved campaign (the twin of rt-stay-line.test.ts `preparedBothOff`): seed
 * 12 with four farmers, rest off from the start, a coming home made due at tick 60 with no evening arranged, so that nobody is called and
 * worship and rest count as neglected; then played to `tick`. At 1200 arranging the evening and switching the rest days on would each
 * call the family home from the harvest under way: both lines of decision 204 stand in the overview.
 */
export function preparedBothOff(tick: number): string {
  let c: RtCampaign = rtEngine.newRtCampaign(SEED);
  const act = (action: Parameters<typeof rtEngine.actCampaign>[1]): void => {
    const r = rtEngine.actCampaign(c, action);
    if (!r.ok) throw new Error(r.reason);
    c = r.campaign;
  };
  const tickOnce = (): void => {
    const r = rtEngine.tickCampaign(c);
    if (!r.ok) throw new Error(`seed ${SEED} stopped at tick ${c.current.tick}`);
    c = r.campaign;
  };
  for (const member of STAY_FARMERS) act({ type: 'set_role', member, role: 'farmer', zone: null });
  act({ type: 'set_rest', on: false });
  while (c.current.tick < 60) tickOnce();
  c = { ...c, current: { ...c.current, routine: { ...c.current.routine, dueSeason: rt.seasonIndexOf(c.current.tick) } } };
  while (c.current.tick < tick) tickOnce();
  if (c.current.routine.worshipKept !== false || c.current.routine.restKept !== false || c.current.routine.stay !== 'none') throw new Error('both did not come to be neglected');
  return rtSaves.serializeRtCampaign(c);
}

/** The line of decision 204 for one kind of work, or two, as the language has it (`ui.rt.stay_fields.*`). */
export function stayText(lang: Lang, first: string, second?: string): string {
  const item = (key: string): string => text(lang, `ui.rt.stay_fields.${key}`);
  return second
    ? text(lang, 'ui.rt.stay_fields.two').replace('{first}', item(first)).replace('{second}', item(second))
    : text(lang, 'ui.rt.stay_fields.one').replace('{first}', item(first));
}

/**
 * Loads a campaign text through the save slot's own record (`campaign`, since step 32c; the hook's record `rt_hook_campaign` before) and
 * the controller's `load_save`: the page must save (no `nosave`). The text is written behind the controller's back, so it finds another
 * game there and plays it.
 */
export async function loadPrepared(page: Page, campaignText: string): Promise<void> {
  await page.evaluate(async (campaign) => {
    const db = await new Promise<IDBDatabase>((done, fail) => {
      const request = indexedDB.open('tevah-game', 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('tevah-saves')) request.result.createObjectStore('tevah-saves');
      };
      request.onsuccess = () => done(request.result);
      request.onerror = () => fail(request.error);
    });
    try {
      const tx = db.transaction('tevah-saves', 'readwrite');
      tx.objectStore('tevah-saves').put(campaign, 'campaign');
      await new Promise<void>((done, fail) => {
        tx.oncomplete = () => done();
        tx.onerror = () => fail(tx.error);
      });
    } finally {
      db.close();
    }
  }, campaignText);
  expect(await dispatch(page, { type: 'load_save', replace: true })).toEqual({ ok: true });
  await expect(screen(page)).toHaveAttribute('data-rt-paused-by', 'loaded');
}

/** Opens the overview (the drawer) from the family's column. */
async function openDrawer(page: Page): Promise<void> {
  await page.locator('[data-focus="drawer"]').click();
  await expect(side(page)).toHaveAttribute('data-kind', 'drawer');
}

/** The line stands, is in view when scrolled to, is read with `control`, and nothing on the screen overflows or is too small. */
async function expectStayLine(page: Page, line: Locator, control: Locator, expected: string, where: string): Promise<void> {
  await expect(line).toBeVisible();
  await expect(line).toHaveText(expected);
  await line.scrollIntoViewIfNeeded();
  await expect(line).toBeInViewport();
  // A screen reader reads it with the choice, as its description, and not as an announcement.
  await expect(control).toHaveAccessibleDescription(expected);
  expect(await line.evaluate((node) => node.closest('[aria-live], [role="status"], [role="alert"]') === null)).toBe(true);
  await expectLayout(page, where);
  await expectTargets(page, where);
}

/**
 * The family's column and the notices' column say whether they scroll (step 29f): `data-more` stands while there is more below, and then
 * their lower edge fades (a mask). On a phone held sideways both are cut; elsewhere the sign follows what is there. Each is measured as it
 * stands, scrolled to its top.
 */
export async function expectMoreSigns(page: Page, where: string): Promise<void> {
  for (const selector of ['.rt-roster-list', '.rt-notice-list']) {
    const column = page.locator(selector);
    if (!(await column.isVisible())) continue;
    await column.evaluate((node) => node.scrollTo(0, 0));
    await expect
      .poll(
        () =>
          column.evaluate((node) => {
            const more = node.scrollHeight - node.scrollTop - node.clientHeight > 2;
            const masked = getComputedStyle(node).maskImage !== 'none';
            return `${node.dataset['more'] ?? 'unset'} ${String(more)} ${String(masked)}`;
          }),
        { message: `${where}: ${selector} says whether it scrolls` },
      )
      .toMatch(/^(true true true|false false false)$/);
  }
}

/**
 * A column that does overflow says so while it is scrolled (play-compact.spec.ts, the twin's reading of its card): at the top there is more
 * below, with the sign, the content and the fade (the mask) all saying so; scrolled to its end there is none and the sign and the fade are
 * gone; scrolled back to the top they are back. Says whether the column was shown and overflowed at all (nothing is asserted for one that
 * does not), so that a caller can require it.
 */
export async function expectMoreFollowsScrolling(page: Page, selector: string, where: string): Promise<boolean> {
  const column = page.locator(selector);
  if (!(await column.isVisible())) return false;
  if (!(await column.evaluate((node) => node.scrollHeight - node.clientHeight > 2))) return false;
  const state = (): Promise<string> =>
    column.evaluate((node) => {
      const more = node.scrollHeight - node.scrollTop - node.clientHeight > 2;
      const masked = getComputedStyle(node).maskImage !== 'none';
      return `${node.dataset['more'] ?? 'unset'} ${String(more)} ${String(masked)}`;
    });
  await column.evaluate((node) => node.scrollTo(0, 0));
  await expect.poll(state, { message: `${where}: ${selector} at the top` }).toBe('true true true');
  await column.evaluate((node) => node.scrollTo(0, node.scrollHeight));
  await expect.poll(state, { message: `${where}: ${selector} at the end` }).toBe('false false false');
  await column.evaluate((node) => node.scrollTo(0, 0));
  await expect.poll(state, { message: `${where}: ${selector} back at the top` }).toBe('true true true');
  return true;
}

/**
 * What a season of a joiner brings, with the stage's name in the line (the turn page's building card showed the stage's name whole,
 * play.spec.ts: not cut, not out of its box, not broken inside a word, also with a wide font): the fixture `stage_end` has the hull's frame
 * a few beams from done, and a joiner there gives that stage. Every line of the "gives" part is measured, in the system's font and a wide one.
 */
export async function checkJoinerStageLine(page: Page, lang: Lang): Promise<void> {
  await openRt(page, lang, '&nosave=1&fixture=stage_end');
  await closeEvents(page);
  expect(await dispatch(page, { type: 'set_role', member: 'noah', role: 'joiner' })).toEqual({ ok: true });
  await tile(page, 'noah').click();
  await expect(side(page)).toBeVisible();
  const items = side(page).locator('.rt-brings-now .rt-brings-gives .rt-brings-item:visible');
  await expect(items.first()).toBeVisible();
  const measure = (): Promise<string[]> =>
    items.evaluateAll((nodes) => {
      const out: string[] = [];
      const panelBox = document.querySelector<HTMLElement>('.rt-side')?.getBoundingClientRect();
      for (const node of nodes as HTMLElement[]) {
        const name = (node.textContent ?? '').trim();
        const r = node.getBoundingClientRect();
        if (node.scrollWidth > node.clientWidth + 1) out.push(`"${name}" is cut sideways: ${node.scrollWidth} > ${node.clientWidth}`);
        if (panelBox && (r.right > panelBox.right + 0.5 || r.left < panelBox.left - 0.5)) out.push(`"${name}" is out of its panel`);
        if (getComputedStyle(node).textOverflow === 'ellipsis' && node.scrollWidth > node.clientWidth) out.push(`"${name}" ends in an ellipsis`);
        const range = document.createRange();
        range.selectNodeContents(node);
        const rows = new Set([...range.getClientRects()].map((q) => Math.round(q.top / 4))).size;
        const words = name.split(/\s+/).length;
        if (rows > words) out.push(`"${name}" is on ${rows} lines for ${words} words`);
      }
      return out;
    });
  expect(await measure(), `${lang}: a joiner's lines`).toEqual([]);
  expect(await withWideFont(page, measure), `${lang}: a joiner's lines, wide font`).toEqual([]);
  // The line names a stage of the ark, in this language.
  const stages = ['frame', 'deck_1', 'deck_2', 'deck_3', 'deck_4', 'compartments', 'coating', 'window', 'door'].map((id) => text(lang, `stage.${id}`));
  const shown = await items.allInnerTexts();
  expect(shown.some((line) => stages.some((stage) => line.includes(stage))), `${lang}: a line names a stage of the ark (${shown.join(' | ')})`).toBe(true);
}

// Decision 204's line stands in four places: the evening's (`checkStayEvening`) and the three of comfort (`checkStayComfort`). The two halves
// each open their own game and are two tests wherever they run (step 22l): together they ran up to the 60 s limit on a big upright tablet
// under CI's software drawing, with every assertion kept.

/**
 * The first place of decision 204's line: under the evening's switches where arranging it would call the family from the harvest under way
 * (seed 12, four farmers, the start of the harvest), and none in the fallow season after it. The game is stepped through the hook; no test
 * waits for real time.
 */
export async function checkStayEvening(page: Page, lang: Lang): Promise<void> {
  // The evening, from a game played to the harvest with the hook.
  await openRt(page, lang);
  await readCommission(page, lang);
  for (const member of STAY_FARMERS) expect(await dispatch(page, { type: 'set_role', member, role: 'farmer', zone: null })).toEqual({ ok: true });
  await stepUntil(page, 1200, 1300);
  await closeEvents(page);
  expect(await page.evaluate(() => (window as Window).__tevahRt?.view()?.season)).toBe('harvest');
  await expectMoreSigns(page, `${lang}: the harvest`);
  await openDrawer(page);
  const evening = side(page).locator('.rt-worship .rt-stay-line');
  const harvest = stayText(lang, 'harvest_this');
  // Before any switch is thrown: the line stands under the switches, and each switch is read with it.
  await expect(side(page).locator('.rt-worship .rt-toggle[aria-pressed="true"]')).toHaveCount(0);
  await expectStayLine(page, evening, side(page).locator('.rt-worship .rt-toggle').first(), harvest, `${lang}: the evening's line in the overview`);
  // Into the fallow season, with the focus on a switch (a keyboard user stays there): arranging the evening keeps the family from nothing,
  // and the line and the description go at once; the focus holds nothing.
  const firstSwitch = side(page).locator('.rt-worship .rt-toggle').first();
  await firstSwitch.focus();
  await stepUntil(page, 1800, 700);
  await expect(side(page)).toHaveAttribute('data-kind', 'drawer');
  await expect(firstSwitch).toBeFocused();
  await expect(evening).toBeHidden();
  await expect(firstSwitch).toHaveAccessibleDescription('');
}

/**
 * The other three places: in a prepared game where comfort can be taken, under comforting in the overview, in a member's panel and in the
 * panel of Lamech's death, after its buttons. Two seasons at home keep the family from the harvest under way and from the sowing after the
 * fallow season. The game is loaded and stepped through the hook; no test waits for real time.
 */
export async function checkStayComfort(page: Page, lang: Lang): Promise<void> {
  // Comfort, in a prepared game where it can be taken at the start of the harvest.
  await openRt(page, lang, '');
  await readCommission(page, lang);
  await loadPrepared(page, preparedStay(1200, true));
  expect(await page.evaluate(() => (window as Window).__tevahRt?.view()?.comfortPossible)).toBe(true);
  const both = stayText(lang, 'harvest_this', 'sowing_next');
  await watchMoves(page, '[data-focus="drawer-comfort"]');
  await openDrawer(page);
  const inDrawer = side(page).locator('.rt-together .rt-stay-line');
  await expectStayLine(page, inDrawer, side(page).locator('[data-focus="drawer-comfort"]'), both, `${lang}: comfort's line in the overview`);
  await expectDirectlyAbove(inDrawer, 'drawer-comfort');
  await expectMovedOnce(page, inDrawer, `${lang}: the overview`);
  // A member's panel.
  await page.keyboard.press('Escape');
  await watchMoves(page, '[data-focus="member-comfort"]');
  await tile(page, 'shem').click();
  await expect(side(page)).toHaveAttribute('data-kind', 'member');
  const inMember = side(page).locator('.rt-together .rt-stay-line');
  await expectStayLine(page, inMember, side(page).locator('[data-focus="member-comfort"]'), both, `${lang}: comfort's line in a member's panel`);
  await expectDirectlyAbove(inMember, 'member-comfort');
  await expectMovedOnce(page, inMember, `${lang}: a member's panel`);
  // Here time can run: a new season asks again while the panel is open. With the pointer resting on the button, nothing under it moves;
  // the line keeps its box, empty, until the pointer has left, and then says what the new answer says.
  const memberComfort = side(page).locator('[data-focus="member-comfort"]');
  await memberComfort.hover();
  // What the line itself moves: its height, and the button's distance from its top (other lines of the panel follow the season too).
  const box = (): Promise<number[]> =>
    inMember.evaluate((node) => {
      const button = node.nextElementSibling as HTMLElement;
      return [node.getBoundingClientRect().height, button.getBoundingClientRect().top - node.getBoundingClientRect().top];
    });
  const hovered = await box();
  const asked = (await movesSoFar(page)).asked;
  expect(await page.evaluate(async () => (await (window as Window).__tevahRt?.step(600))?.tick)).toBe(1800);
  await closeEvents(page);
  expect(await page.evaluate(() => (window as Window).__tevahRt?.view()?.comfortPossible)).toBe(true);
  await expect.poll(async () => (await movesSoFar(page)).asked, { message: `${lang}: asked again at the new season` }).toBe(asked + 1);
  await afterFrames(page);
  // The box keeps its height (its width falls in, being empty: nothing shows), and says nothing.
  expect(await box(), `${lang}: the line moved nothing under the pointer`).toEqual(hovered);
  expect(await inMember.evaluate((node) => !(node as HTMLElement).hidden && node.isConnected)).toBe(true);
  await expect(inMember).toHaveText('');
  await expect(memberComfort).toHaveAccessibleDescription('');
  // The pointer leaves: the line says what keeps the family from the fields now, in the fallow season: the sowing about to begin.
  const next = stayText(lang, 'sowing_next');
  await page.mouse.move(1, 1);
  await expect(inMember).toHaveText(next);
  await expect(memberComfort).toHaveAccessibleDescription(next);
  await expectLayout(page, `${lang}: comfort's line in a member's panel, the season after`);
  await page.keyboard.press('Escape');
  // The panel of Lamech's death: its pause is put over the controller's clock, as the event brings it, and the screen is told.
  await watchMoves(page, '.rt-overlay [data-focus="offer:comfort"]');
  await page.evaluate(async () => {
    const hooks = (window as Window).__tevahRt;
    if (!hooks) return;
    const controller = hooks.controller as { clock: typeof hooks.controller.clock };
    const real = controller.clock.bind(controller);
    const tick = hooks.tick() ?? 0;
    controller.clock = () => ({ ...real(), running: false, pausedBy: [...real().pausedBy, { cause: 'event', tick, event: { id: 'lamech_death', params: {} } }] });
    await hooks.dispatch({ type: 'set_speed', speed: 2 });
  });
  const dialog = panel(page, 'event');
  await expect(dialog).toBeVisible();
  const inPanel = dialog.locator('.sheet-foot .rt-stay-line');
  await expectStayLine(page, inPanel, dialog.locator('[data-focus="offer:comfort"]'), next, `${lang}: comfort's line in the panel of Lamech's death`);
  // Before the buttons, read before the choice: the line is the foot's first part.
  expect(await dialog.locator('.sheet-foot > *').evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset['focus'] ?? node.className))).toEqual(['rt-stay-line', 'offer:comfort', 'panel-close']);
  await expectMovedOnce(page, inPanel, `${lang}: the panel of Lamech's death`);
  // While the game stands on the panel, nothing asks again and nothing moves: refreshes of the screen change neither the line nor the buttons.
  const before = await movesSoFar(page);
  const resting = await topOf(page);
  for (const speed of [1, 4, 2] as const) expect(await dispatch(page, { type: 'set_speed', speed })).toEqual({ ok: true });
  await page.evaluate(() => (window as Window).__tevahRt?.flush());
  await afterFrames(page);
  const after = await movesSoFar(page);
  expect(after.asked, `${lang}: nothing is asked again under the panel`).toBe(before.asked);
  expect(await topOf(page), `${lang}: the buttons stand where they stood`).toBe(resting);
  await expect(inPanel).toHaveText(next);
}

/**
 * Decision 234's line above the rest switch, in one language: none in a new game (the rest days are on); in a prepared game where rest is
 * neglected and switching the rest days on would call the family home from the sowing under way, the line directly above the switch, read
 * with it, in view with the switch, nothing overflowing and every control 44 px; switched on, the line goes at once. The game is loaded
 * through the hook; no test waits for real time.
 */
export async function checkRestLine(page: Page, lang: Lang): Promise<void> {
  await openRt(page, lang, '');
  await readCommission(page, lang);
  // A new game: the rest days are on, and nothing stands above the switch.
  await openDrawer(page);
  const toggle = side(page).locator('.rt-rest [data-focus="rest"]');
  const line = side(page).locator('.rt-rest .rt-stay-line');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toBeHidden();
  await expect(toggle).toHaveAccessibleDescription('');
  await page.keyboard.press('Escape');
  // Rest neglected, the switch off, in the sowing.
  await loadPrepared(page, preparedRest(300));
  expect(await page.evaluate(() => (window as Window).__tevahRt?.view()?.routine.restNeglected)).toBe(true);
  await openDrawer(page);
  const sowing = stayText(lang, 'sowing_this');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  // The evening is arranged: its line does not stand.
  await expect(side(page).locator('.rt-worship .rt-stay-line')).toBeHidden();
  await expectStayLine(page, line, toggle, sowing, `${lang}: the rest switch's line in the overview`);
  await expectDirectlyAbove(line, 'rest');
  // The line and the switch are in view together: the line pushes the switch out of nobody's reach.
  await toggle.scrollIntoViewIfNeeded();
  await expect(toggle).toBeInViewport();
  await expect(line).toBeInViewport();
  const [lineBox, toggleBox] = [await line.boundingBox(), await toggle.boundingBox()];
  expect(toggleBox?.height ?? 0, `${lang}: the rest switch is 44 px high`).toBeGreaterThanOrEqual(44);
  expect(toggleBox?.width ?? 0, `${lang}: the rest switch is 44 px wide`).toBeGreaterThanOrEqual(44);
  // The line wraps inside its panel: no wider than the switch's group.
  const groupWidth = await side(page).locator('.rt-rest').evaluate((node) => node.getBoundingClientRect().width);
  expect(lineBox?.width ?? 0, `${lang}: the line stays inside its group`).toBeLessThanOrEqual(groupWidth + 0.5);
  // Switched on: the line goes at once, and the switch is read alone.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toBeHidden();
  await expect(toggle).toHaveAccessibleDescription('');
}

/**
 * Both lines of decision 204 at once, in one language (both switches off past a missed coming home, seed 12, tick 1200): the evening's
 * line under its switches and the rest switch's line above it, each the description of its own controls only; neither wider than its box
 * nor the overview's column, nothing cut sideways; the switches 44 px high on a touch screen; each line with its control brought into view
 * by scrolling the overview's own column. Returns how many lines of text each takes, for the report of a layout.
 */
export async function checkBothStayLines(page: Page, lang: Lang): Promise<{ evening: number; rest: number }> {
  await openRt(page, lang, '');
  await readCommission(page, lang);
  await loadPrepared(page, preparedBothOff(1200));
  await openDrawer(page);
  const harvest = stayText(lang, 'harvest_this');
  const evening = side(page).locator('.rt-worship .rt-stay-line');
  const rest = side(page).locator('.rt-rest .rt-stay-line');
  const eveningSwitches = side(page).locator('.rt-worship .rt-toggle');
  const restSwitch = side(page).locator('.rt-rest [data-focus="rest"]');
  await expect(evening).toHaveText(harvest);
  await expect(rest).toHaveText(harvest);
  // Each is the description of its own controls only.
  const eveningId = await evening.getAttribute('id');
  const restId = await rest.getAttribute('id');
  expect(eveningId).not.toBeNull();
  expect(restId).not.toBeNull();
  expect(eveningId).not.toBe(restId);
  expect(await eveningSwitches.count()).toBeGreaterThan(0);
  for (const toggle of await eveningSwitches.all()) expect(await toggle.getAttribute('aria-describedby')).toBe(eveningId);
  expect(await restSwitch.getAttribute('aria-describedby')).toBe(restId);
  const describedBy = await page.evaluate((ids) => ids.map((id) => [...document.querySelectorAll(`[aria-describedby~="${id}"]`)].length), [eveningId ?? '', restId ?? '']);
  expect(describedBy).toEqual([await eveningSwitches.count(), 1]);
  // Neither line overflows its box or the overview's column, and nothing of either is cut sideways.
  const column = side(page).locator('.rt-side-body');
  const overflow = await column.evaluate((body) => {
    const out: string[] = [];
    if (body.scrollWidth > body.clientWidth) out.push(`the overview's column scrolls sideways: ${body.scrollWidth} > ${body.clientWidth}`);
    const edge = body.getBoundingClientRect();
    for (const node of body.querySelectorAll<HTMLElement>('.rt-stay-line')) {
      if (node.hidden) continue;
      if (node.scrollWidth > node.clientWidth) out.push(`a line is wider than its box: ${node.scrollWidth} > ${node.clientWidth}`);
      const box = node.getBoundingClientRect();
      if (box.left < edge.left - 0.5 || box.right > edge.right + 0.5) out.push(`a line is cut sideways: ${box.left}..${box.right} in ${edge.left}..${edge.right}`);
    }
    return out;
  });
  expect(overflow, `${lang}: both lines`).toEqual([]);
  // The switches are 44 px high on a touch screen.
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0)) {
    for (const toggle of [...(await eveningSwitches.all()), restSwitch]) expect((await toggle.boundingBox())?.height ?? 0, `${lang}: a switch on a touch screen`).toBeGreaterThanOrEqual(44);
  }
  // Each line with its control is brought into view by scrolling the overview's own column.
  for (const [line, control] of [
    [evening, eveningSwitches.last()],
    [rest, restSwitch],
  ] as const) {
    await line.evaluate((node, target) => {
      const body = node.closest('.rt-side-body') as HTMLElement;
      const top = node.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
      body.scrollTop = target === 'rest' ? top - 8 : top - body.clientHeight + node.getBoundingClientRect().height + 8;
    }, line === rest ? 'rest' : 'evening');
    await expect(line).toBeInViewport();
    await expect(control).toBeInViewport();
  }
  await expectLayout(page, `${lang}: both lines in the overview`);
  await expectTargets(page, `${lang}: both lines in the overview`);
  const linesOf = (line: Locator): Promise<number> =>
    line.evaluate((node) => {
      const style = getComputedStyle(node);
      const height = parseFloat(style.lineHeight);
      return Math.round(node.getBoundingClientRect().height / (Number.isNaN(height) ? parseFloat(style.fontSize) * 1.2 : height));
    });
  return { evening: await linesOf(evening), rest: await linesOf(rest) };
}

// The buttons a line of decision 204 stands above, watched while the line comes in (`watchMoves`, `expectMovedOnce`).
interface Moves {
  /** The button's top, in CSS px: when the question was asked (the line not yet there), then at each look afterwards. */
  readonly tops: (number | null)[];
  /** How often comfort was asked since the watch began. */
  readonly asked: number;
}

type StayWindow = { __stayMoves?: { selector: string; tops: (number | null)[]; asked: number } };

/** Watches the button `selector` names: its top is taken when comfort is asked, before the answer is there (the line still hidden). */
async function watchMoves(page: Page, selector: string): Promise<void> {
  await page.evaluate((watched) => {
    const hooks = (window as Window).__tevahRt;
    if (!hooks) return;
    const controller = hooks.controller as { comfortCost: () => unknown };
    const marked = controller as { __stayReal?: () => unknown };
    const real = marked.__stayReal ?? controller.comfortCost.bind(controller);
    marked.__stayReal = real;
    (window as StayWindow).__stayMoves = { selector: watched, tops: [], asked: 0 };
    controller.comfortCost = () => {
      const moves = (window as StayWindow).__stayMoves;
      if (moves) {
        moves.asked++;
        moves.tops.push(document.querySelector(moves.selector)?.getBoundingClientRect().top ?? null);
      }
      return real();
    };
  }, selector);
}

async function topOf(page: Page): Promise<number | null> {
  return page.evaluate(() => {
    const moves = (window as StayWindow).__stayMoves;
    return moves ? (document.querySelector(moves.selector)?.getBoundingClientRect().top ?? null) : null;
  });
}

async function afterFrames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}

async function movesSoFar(page: Page): Promise<Moves> {
  return page.evaluate(() => ({ tops: [...((window as StayWindow).__stayMoves?.tops ?? [])], asked: (window as StayWindow).__stayMoves?.asked ?? 0 }));
}

/**
 * The line came in once with its final height: the button under it moved once, from where it stood when the question was asked, and not
 * again when the fade has ended (its animations are run to their end, no real time is waited for) or after the frames that follow.
 */
async function expectMovedOnce(page: Page, line: Locator, where: string): Promise<void> {
  await expect(line).toBeVisible();
  const shown = await topOf(page);
  const height = await line.evaluate((node) => node.getBoundingClientRect().height);
  await line.evaluate((node) => {
    for (const animation of node.getAnimations()) animation.finish();
  });
  await afterFrames(page);
  const ended = await topOf(page);
  const { tops, asked } = await movesSoFar(page);
  expect(asked, `${where}: asked once`).toBe(1);
  const asTheQuestionWasAsked = tops[0] ?? null;
  expect(asTheQuestionWasAsked, `${where}: the button stood when the question was asked`).not.toBeNull();
  expect(shown, `${where}: the button moved when the line came in`).not.toBe(asTheQuestionWasAsked);
  expect(ended, `${where}: and not again after the fade`).toBe(shown);
  expect(await line.evaluate((node) => node.getBoundingClientRect().height), `${where}: the line kept its height`).toBe(height);
}

/** The line stands directly above the button `focus` names, and its box ends above the button's. */
async function expectDirectlyAbove(line: Locator, focus: string): Promise<void> {
  const next = await line.evaluate((node) => (node.nextElementSibling as HTMLElement | null)?.dataset['focus'] ?? null);
  expect(next).toBe(focus);
  const [lineBox, buttonBox] = await line.evaluate((node) => [node.getBoundingClientRect().bottom, (node.nextElementSibling as HTMLElement).getBoundingClientRect().top]);
  expect(lineBox ?? 0).toBeLessThanOrEqual(buttonBox ?? 0);
}

// ---------------------------------------------------------------- Step 22k: decision 204's answers off the main thread

/** What the main thread did while the rest switch's answer was asked again and again (`measureStayAsks`), in milliseconds. */
export interface StayAsksMeasured {
  /** How long each answer took, from the ask to the answer. */
  readonly answers: readonly number[];
  /** The frame callbacks that ran while each answer was being worked out (after the ask, before the answer). */
  readonly framesDuring: readonly number[];
  /** The longest main-thread task the browser reported (`longtask`, 50 ms and more; 0 where there was none). */
  readonly longestTask: number;
  /** The longest time between two frame callbacks. */
  readonly longestFrameGap: number;
  /** Every main-thread task of 50 ms and more, in order (its duration); and how long each step of a tick through the hook took. */
  readonly tasks: readonly number[];
  readonly steps: readonly number[];
}

/**
 * Asks the rest switch's answer `count` times on a prepared game where rest is neglected (`campaignText`: `preparedRest` or
 * `preparedRestErrand`), as the play screen asks it: the overview open, the game paused, one tick stepped through the hook before each
 * ask, so that each is asked on a state of its own and nothing kept is found. Measures what the main thread did meanwhile. A
 * `cpuThrottle` slows the CPU as the slow phone's project does. The answer is awaited as it comes (a value before step 22k, a promise
 * since), so the same measure runs on both.
 */
export async function measureStayAsks(page: Page, campaignText: string, count: number, cpuThrottle = 1): Promise<StayAsksMeasured> {
  await openRt(page, 'en', '');
  await readCommission(page, 'en');
  await loadPrepared(page, campaignText);
  await openDrawer(page);
  // The screen's first ask answered (the controller hands back the screen's own for the state it stands on).
  await page.evaluate(async () => {
    await ((window as Window).__tevahRt?.controller as unknown as { restCost: () => unknown }).restCost();
  });
  if (cpuThrottle > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
  return page.evaluate(async (n) => {
    const hooks = (window as Window).__tevahRt;
    if (!hooks) throw new Error('no hooks');
    const controller = hooks.controller as unknown as { restCost: () => unknown };
    const real = controller.restCost.bind(controller);
    const answers: number[] = [];
    const framesDuring: number[] = [];
    let frames = 0;
    let lastFrame = performance.now();
    let longestFrameGap = 0;
    let running = true;
    const frame = (at: number): void => {
      frames++;
      longestFrameGap = Math.max(longestFrameGap, at - lastFrame);
      lastFrame = at;
      if (running) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    const tasks: number[] = [];
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) tasks.push(entry.duration);
    });
    observer.observe({ type: 'longtask' });
    // The answer awaited now (set by the wrapped `restCost`).
    const ask: { pending: Promise<void> | null } = { pending: null };
    const steps: number[] = [];
    controller.restCost = () => {
      const start = performance.now();
      const startFrames = frames;
      const answer = real();
      ask.pending = Promise.resolve(answer).then(() => {
        answers.push(performance.now() - start);
        framesDuring.push(frames - startFrames);
      });
      return answer;
    };
    try {
      for (let i = 0; i < n; i++) {
        ask.pending = null;
        const stepped = performance.now();
        await hooks.step(1);
        steps.push(performance.now() - stepped);
        // The ask runs after a painted frame: wait for it, then for its answer.
        for (let k = 0; k < 600 && ask.pending === null; k++) await new Promise((resolve) => setTimeout(resolve, 5));
        if (ask.pending === null) throw new Error(`ask ${String(i + 1)} never came`);
        await ask.pending;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    } finally {
      running = false;
      observer.disconnect();
      controller.restCost = real;
    }
    return { answers, framesDuring, longestTask: Math.max(0, ...tasks), longestFrameGap, tasks: tasks.map(Math.round), steps: steps.map(Math.round) };
  }, count);
}

// ---- Step 37b: the symbol on each tile for what the member is doing.

const DOINGS = ['idle', 'walk_home', 'walk_to_work', 'walk_to_pile', 'carry', 'fell', 'hew', 'join', 'gather_tar', 'boil_tar', 'coat', 'sow', 'tend', 'reap', 'store', 'walk_to_errand', 'warn', 'worship', 'rest', 'talk', 'comfort', 'hurry_home'] as const;

/**
 * Every tile's symbol agrees with its words: no role is "no_work", a role and nothing to do is "waits", and anything else is the doing
 * the words tell. The words are read from the tile in the language of the test and matched to the key's text, never from the game's
 * state. Returns what was seen, member by member, for the test to say what it covered.
 */
export async function expectSymbols(page: Page, lang: Lang, where: string): Promise<Record<string, string>> {
  const seen: Record<string, string> = {};
  const members = await page.locator('.rt-member').evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset['member'] ?? ''));
  for (const member of members) {
    const node = tile(page, member);
    const chip = node.locator('.rt-act');
    await expect(chip, `${where}: ${member} shows a symbol`).toBeVisible();
    const box = await chip.boundingBox();
    expect(box && box.width > 0 && box.height > 0, `${where}: ${member}'s symbol has a size`).toBe(true);
    await expect(chip).toHaveAttribute('aria-hidden', 'true');
    const doingWords = (await node.locator('.rt-doing').textContent()) ?? '';
    const doing = DOINGS.find((id) => text(lang, `ui.rt.doing.${id}`) === doingWords);
    expect(doing, `${where}: ${member}'s words "${doingWords}" are a doing`).toBeDefined();
    const role = await node.getAttribute('data-role');
    const expected = doing !== 'idle' ? doing : role === 'none' ? 'no_work' : 'waits';
    await expect(chip, `${where}: ${member}`).toHaveAttribute('data-act', expected!);
    await expect(chip).toHaveAttribute('data-group', expected === 'no_work' ? 'no_work' : expected === 'waits' ? 'waits' : 'works');
    // The chip does not cover the portrait or the words.
    const face = await node.locator('.rt-face').boundingBox();
    const words = await node.locator('.rt-words').boundingBox();
    expect(box && face && box.x + box.width <= face.x + 0.5, `${where}: ${member}'s symbol stands before the portrait`).toBe(true);
    expect(box && words && face && box.x + box.width <= words.x, `${where}: ${member}'s symbol does not reach the words`).toBe(true);
    seen[member] = expected!;
  }
  return seen;
}
