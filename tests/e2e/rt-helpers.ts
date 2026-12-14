import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { RtControllerAction } from '../../src/app/rt-interface.ts';
import type { RtHooks } from '../../src/app/rt/page.ts';
import { rt, rtEngine, rtSaves } from '../../src/sim/index.ts';
import type { MemberId, RtCampaign } from '../../src/sim/index.ts';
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

export async function openRt(page: Page, lang: Lang, query = '&nosave=1'): Promise<void> {
  await page.goto(`/?rt=1&seed=${SEED}&still=1&lang=${lang}${query}`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
  await expect(play(page)).toHaveAttribute('data-ready', '1');
}

/** Reads the commission to its end with the panel's own button: the game stays paused. */
export async function readCommission(page: Page, lang: Lang): Promise<void> {
  const dialog = panel(page, 'commission');
  await expect(dialog).toBeVisible();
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
  // would stand there, to measure them: the game is paused, so nothing writes over them.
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

/** The line of decision 204 for one kind of work, or two, as the language has it (`ui.rt.stay_fields.*`). */
export function stayText(lang: Lang, first: string, second?: string): string {
  const item = (key: string): string => text(lang, `ui.rt.stay_fields.${key}`);
  return second
    ? text(lang, 'ui.rt.stay_fields.two').replace('{first}', item(first)).replace('{second}', item(second))
    : text(lang, 'ui.rt.stay_fields.one').replace('{first}', item(first));
}

/** Loads a campaign text through the hook's own record (`rt_hook_campaign`) and the controller's `load_save`: the page must save (no `nosave`). */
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
      tx.objectStore('tevah-saves').put(campaign, 'rt_hook_campaign');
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
 * Decision 204's line in the four places where the choice is made, in one language: under the evening's switches where arranging it would
 * call the family from the harvest under way (seed 12, four farmers, the start of the harvest), and none in the fallow season after it;
 * then, in a prepared game where comfort can be taken, under comforting in the overview, in a member's panel and in the panel of Lamech's
 * death, after its buttons. The game is stepped through the hook; no test waits for real time.
 */
export async function checkStayLines(page: Page, lang: Lang): Promise<void> {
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
  // Into the fallow season: arranging the evening keeps the family from nothing, and no line stands.
  await stepUntil(page, 1800, 700);
  await closeEvents(page);
  if ((await side(page).getAttribute('data-kind')) !== 'drawer') await openDrawer(page);
  await expect(side(page).locator('.rt-worship .rt-toggle').first()).toBeVisible();
  await expect(evening).toBeHidden();
  await expect(side(page).locator('.rt-worship .rt-toggle').first()).toHaveAccessibleDescription('');

  // Comfort, in a prepared game where it can be taken at the start of the harvest: two seasons at home keep the family from the harvest
  // under way and from the sowing after the fallow season.
  await openRt(page, lang, '');
  await readCommission(page, lang);
  await loadPrepared(page, preparedStay(1200, true));
  expect(await page.evaluate(() => (window as Window).__tevahRt?.view()?.comfortPossible)).toBe(true);
  const both = stayText(lang, 'harvest_this', 'sowing_next');
  await openDrawer(page);
  await expectStayLine(page, side(page).locator('.rt-together .rt-stay-line'), side(page).locator('[data-focus="drawer-comfort"]'), both, `${lang}: comfort's line in the overview`);
  // A member's panel.
  await page.keyboard.press('Escape');
  await tile(page, 'shem').click();
  await expect(side(page)).toHaveAttribute('data-kind', 'member');
  await expectStayLine(page, side(page).locator('.rt-together .rt-stay-line'), side(page).locator('[data-focus="member-comfort"]'), both, `${lang}: comfort's line in a member's panel`);
  await page.keyboard.press('Escape');
  // The panel of Lamech's death: its pause is put over the controller's clock, as the event brings it, and the screen is told.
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
  await expectStayLine(page, inPanel, dialog.locator('[data-focus="offer:comfort"]'), both, `${lang}: comfort's line in the panel of Lamech's death`);
  // After the buttons, which stand where they were: the line is the foot's last part.
  expect(await dialog.locator('.sheet-foot > *').evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset['focus'] ?? node.className))).toEqual(['offer:comfort', 'panel-close', 'rt-stay-line']);
}
