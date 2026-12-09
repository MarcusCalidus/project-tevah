import type { Page } from '@playwright/test';
import { rt } from '../../src/sim/index.ts';
import type { RtSoundHooks } from '../../src/app/rt/page.ts';
import { expect, test } from './fixtures.ts';
import { closeEvents, dispatch, openRt, panel, readCommission, screen, stepToAlert, stepUntil } from './rt-helpers.ts';
import type { Window } from './rt-helpers.ts';

/**
 * The sound of the game in real time behind `?rt=1` (step 30): what the page asks of the sound engine, read from `window.__tevahSound`
 * (the pieces, rotations, pieces in between, holds and releases, the short sounds, and what the narration fetched). The game is driven by
 * `window.__tevahRt.step`, never by real time. What is heard is judged by ear, not here. Seed 12, in the gate's three sizes.
 */

const PHONES = ['phone-landscape'];
const AMBIENCE = ['water/water-forest-stream.m4a', 'leaves/leaves-soft-wind.m4a', 'birds/birds-forest.m4a', 'herd/sheep-herd.m4a', 'market/market-a.m4a'];

type SoundWindow = { __tevahSound?: RtSoundHooks; __contexts?: number };
const music = (page: Page): Promise<readonly string[]> => page.evaluate(() => (window as SoundWindow).__tevahSound?.music() ?? []);
const sounds = (page: Page): Promise<{ asked: readonly string[]; passed: readonly string[] }> =>
  page.evaluate(() => ({ asked: (window as SoundWindow).__tevahSound?.sounds() ?? [], passed: (window as SoundWindow).__tevahSound?.passed() ?? [] }));
const fetched = (page: Page): Promise<readonly string[]> => page.evaluate(() => (window as SoundWindow).__tevahSound?.fetched() ?? []);
const texts = (page: Page): Promise<readonly string[]> => page.evaluate(() => (window as SoundWindow).__tevahSound?.situation()?.texts ?? []);

/** Counts the audio contexts the page makes. */
async function countContexts(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const world = window as unknown as { AudioContext: new (...args: unknown[]) => unknown; __contexts: number };
    world.__contexts = 0;
    const Original = world.AudioContext;
    world.AudioContext = class extends (Original as new (...args: unknown[]) => object) {
      constructor(...args: unknown[]) {
        super(...args);
        world.__contexts++;
      }
    } as unknown as typeof world.AudioContext;
  });
}
const contexts = (page: Page): Promise<number> => page.evaluate(() => (window as SoundWindow).__contexts ?? 0);

/** What was asked of the engine's music after the first `from` calls. */
const since = async (page: Page, from: number): Promise<readonly string[]> => (await music(page)).slice(from);

test('nothing is made before the first tap, click or key press, and no audio or video element ever is', async ({ page }) => {
  await countContexts(page);
  await openRt(page, 'en');
  await expect(panel(page, 'commission')).toBeVisible();
  await page.waitForTimeout(300);
  expect(await contexts(page)).toBe(0);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(200);
  expect(await contexts(page)).toBe(0);
  await page.keyboard.press('a');
  await expect.poll(() => contexts(page)).toBe(1);
  await page.mouse.click(2, 2);
  await page.waitForTimeout(200);
  expect(await contexts(page)).toBe(1);
  expect(await page.locator('audio, video').count()).toBe(0);
});

test('the opening under the commission, silence from the first instruction panel, then the stage\'s rotation on the map', async ({ page }) => {
  await openRt(page, 'en');
  expect(await texts(page)).toEqual(['event.commission']);
  // The opening is the music of the commission's first page (it begins at the first gesture).
  expect(await music(page)).toEqual(['playMusic "music.opening"']);
  await panel(page, 'commission').locator('[data-focus="commission-next"]').click();
  expect(await texts(page)).toEqual(['instruction.reason']);
  // The first instruction panel holds the sound; the opening gives way to the rotation, which begins only at the release.
  expect(await since(page, 1)).toEqual(['hold', 'playRotation ["music.clearing","music.seasons"] {"pauseMs":30000}']);
  const at = (await music(page)).length;
  await readCommission(page, 'en');
  // One panel after another is one silence (the hold for the next before the release of the one before), released when the map is free.
  const after = await since(page, at);
  expect(after.filter((call) => call === 'hold').length).toBe(after.filter((call) => call === 'release').length - 1);
  expect(after.at(-1)).toBe('release');
  expect(after.filter((call) => !['hold', 'release'].includes(call))).toEqual([]);
  expect(await texts(page)).toEqual([]);
});

test('a stage finished and checked: the cue, as a piece in between', async ({ page }) => {
  // The turn-based fixture `stage_end` carried over: a few beams short of the hull's frame, with the beams at the site.
  await page.goto('/?rt=1&fixture=stage_end&still=1&lang=en');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
  await page.mouse.click(2, 2);
  // What stood in the carried-over game when the page opened is not played.
  expect(await music(page)).toEqual(['playRotation ["music.frame","music.seasons"] {"pauseMs":30000}']);
  expect(await dispatch(page, { type: 'set_role', member: 'noah', role: 'joiner' })).toEqual({ ok: true });
  const stopped = await page.evaluate(async () => {
    const hooks = (window as Window).__tevahRt;
    for (let i = 0; i < 30 && hooks; i++) {
      const result = await hooks.step(100);
      if (result.stoppedBy.length > 0) return result.stoppedBy.map((p) => p.event?.id ?? p.cause);
    }
    return [];
  });
  expect(stopped).toEqual(['section_passed']);
  // The door takes the frame's piece: the cue, and no new rotation.
  expect(await since(page, 1)).toEqual(['playInterlude "sound.stage_checked"']);
});

test('an alert that concerns a member: the danger piece, once; the game paused by it asks nothing more', async ({ page }) => {
  // The scenario of rt-play.spec.ts: seed 12, Ham explores towards the lower river, Shem fells in a wood there; the region comes under
  // threat while Shem is in it, and its alert lists him (found by stepping that scenario to the first alert that names somebody).
  await openRt(page, 'en');
  await readCommission(page, 'en');
  for (const member of ['noah', 'noah_wife', 'shem_wife', 'ham_wife'] as const) await dispatch(page, { type: 'set_role', member, role: 'farmer' });
  const lower = rt.centreOf(254);
  await dispatch(page, { type: 'order', member: 'ham', order: { kind: 'explore', x: lower.x, y: lower.y } });
  await stepUntil(page, 200, 200);
  expect(await dispatch(page, { type: 'set_role', member: 'shem', role: 'feller', zone: rt.centreOf(350) })).toEqual({ ok: true });
  const at = (await music(page)).length;
  // As far as the play screen's own tests step for it (the balance of step 22b made the seasons longer: `ALERT_BY` in rt-helpers.ts).
  await stepToAlert(page);
  const concerns = await page.evaluate(() => (window as Window).__tevahRt?.view()?.alerts.filter((a) => a.members.length > 0).map((a) => a.region));
  expect(concerns).toEqual(['lower_river']);
  const asked = (await since(page, at)).filter((call) => call.startsWith('playInterlude'));
  expect(asked).toEqual(['playInterlude "music.danger"']);
  await closeEvents(page);
  await page.waitForTimeout(300);
  expect((await since(page, at)).filter((call) => call.startsWith('playInterlude'))).toEqual(['playInterlude "music.danger"']);
});

test('the design screen holds the sound for as long as it is open', async ({ page }) => {
  await openRt(page, 'en');
  await readCommission(page, 'en');
  const at = (await music(page)).length;
  await page.evaluate(() => (window.location.hash = '#design'));
  await expect(page.locator('.design-screen')).toBeVisible();
  await expect.poll(() => texts(page)).toEqual([expect.stringMatching(/^instruction\./)]);
  expect(await since(page, at)).toEqual(['hold']);
  await page.locator('.design-screen .step-back').click();
  await expect(page.locator('.design-screen')).toHaveCount(0);
  expect(await since(page, at)).toEqual(['hold', 'release']);
  // The notes view too (decision 150).
  await page.evaluate(() => (window.location.hash = '#notes'));
  await expect(page.locator('.aside-screen[data-screen="notes"]')).toBeVisible();
  expect(await since(page, at)).toEqual(['hold', 'release', 'hold']);
  await page.evaluate(() => (window.location.hash = '#play'));
  await expect.poll(() => since(page, at)).toEqual(['hold', 'release', 'hold', 'release']);
});

test('the menu, the skills and the earlier years open and close with the two panel sounds; the options and the title have none', async ({ page }, info) => {
  // Over the title (a stored game, the page opened again): none, to the options and back, nor at Continue.
  await openRt(page, 'en', '');
  await readCommission(page, 'en');
  expect(await stepUntil(page, 300, 400)).toBe(300);
  await closeEvents(page);
  await page.evaluate(() => (window as Window).__tevahRt?.flush());
  await expect(screen(page)).toHaveAttribute('data-rt-saving', 'ok');
  await page.reload();
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  const title = page.locator('.aside-screen[data-screen="title"]');
  await expect(title).toBeVisible();
  await page.mouse.click(2, 2);
  await title.locator('[data-role="options"]').click();
  await expect(page.locator('.aside-screen[data-screen="options"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(title).toBeVisible();
  await title.locator('[data-role="continue"]').click();
  await expect(title).toHaveCount(0);
  // The pause the game was saved at has a panel of its own (a part of the design is needed), and it shows again over the play screen
  // (step 29a): closed as a player closes it, without a sound, so that the strip's buttons can be reached below.
  await closeEvents(page);
  await page.waitForTimeout(200);
  expect((await sounds(page)).asked).toEqual([]);

  const asked = async (): Promise<readonly string[]> => (await sounds(page)).asked;
  await page.evaluate(() => (window.location.hash = '#menu'));
  await expect.poll(asked).toEqual(['sound.panel_open']);
  // From the menu to the options and back: none.
  await page.locator('.aside-screen[data-screen="title"] [data-role="options"]').click();
  await expect(page.locator('.aside-screen[data-screen="options"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.aside-screen[data-screen="options"]')).toHaveCount(0);
  expect(await asked()).toEqual(['sound.panel_open']);
  await page.evaluate(() => (window.location.hash = '#play'));
  await expect.poll(asked).toEqual(['sound.panel_open', 'sound.panel_close']);
  await page.evaluate(() => (window.location.hash = '#skills'));
  await expect.poll(asked).toEqual(['sound.panel_open', 'sound.panel_close', 'sound.panel_open']);
  await page.evaluate(() => (window.location.hash = '#play'));
  await expect.poll(asked).toEqual(['sound.panel_open', 'sound.panel_close', 'sound.panel_open', 'sound.panel_close']);
  // The earlier years, where the strip has their round button (a phone has them in the menu: from the menu, none).
  const years = page.locator('.rt-strip .hud-buttons [data-focus="years"]');
  if (info.project.name === 'desktop') await expect(years).toBeVisible();
  if (await years.isVisible()) {
    await years.click();
    await expect(page.locator('.aside-screen[data-screen="restore"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.aside-screen[data-screen="restore"]')).toHaveCount(0);
    await expect.poll(asked).toEqual(['sound.panel_open', 'sound.panel_close', 'sound.panel_open', 'sound.panel_close', 'sound.panel_open', 'sound.panel_close']);
  }
});

test('a role given by its button gives the stroke for an order, once', async ({ page }) => {
  await openRt(page, 'en');
  await readCommission(page, 'en');
  await page.locator('.rt-member[data-member="noah"]').click();
  await page.locator('.rt-side [data-focus="role:farmer"]').click();
  await expect(page.locator('.rt-member[data-member="noah"]')).toHaveAttribute('data-role', 'farmer');
  await expect.poll(async () => (await sounds(page)).asked).toEqual(['sound.order_given']);
});

test('the options offer no narration switch while nothing can be spoken', async ({ page }) => {
  await openRt(page, 'en');
  await readCommission(page, 'en');
  await page.evaluate(() => (window.location.hash = '#options'));
  await expect(page.locator('.aside-screen[data-screen="options"]')).toBeVisible();
  await expect(page.locator('.aside-screen[data-screen="options"] [data-option="pause_on_alert"]')).toBeVisible();
  await expect(page.locator('[data-option="narration"]')).toHaveCount(0);
});

test('nothing at a season\'s end: no short sound, and the music is not asked again', async ({ page }) => {
  await openRt(page, 'en');
  await readCommission(page, 'en');
  const at = (await music(page)).length;
  const before = await sounds(page);
  const tick = await stepUntil(page, rt.SEASON_TICKS + 5, rt.SEASON_TICKS + 5);
  expect(tick).toBe(rt.SEASON_TICKS + 5);
  await closeEvents(page);
  expect(await sounds(page)).toEqual(before);
  expect((await sounds(page)).asked).not.toContain('sound.season_end');
  expect(await since(page, at)).toEqual([]);
});

test('the ambience is fetched from the start except on a phone, and the narration fetches nothing', async ({ page }, info) => {
  const asked: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/audio/')) asked.push(request.url());
  });
  await openRt(page, 'en');
  await readCommission(page, 'en');
  await page.waitForTimeout(500);
  const files = asked.map((url) => url.split('/audio/')[1] ?? '');
  if (PHONES.includes(info.project.name)) expect(files).toEqual([]);
  else expect([...files].sort()).toEqual(AMBIENCE.map((file) => `ambience/${file}`).sort());
  expect(await fetched(page)).toEqual([]);
  expect(asked.filter((url) => url.includes('/narration/'))).toEqual([]);
});
