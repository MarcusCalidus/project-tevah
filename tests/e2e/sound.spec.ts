import type { Page } from '@playwright/test';
import { rt } from '../../src/sim/index.ts';
import type { RtSoundHooks } from '../../src/app/rt/page.ts';
import { expect, reportMemory, test, text } from './fixtures.ts';
import { LEAVING_TITLE, SEED, leftTitle, closeEvents, dispatch, expectSaved, newGameFromTitle, openFromStrip, openRt, panel, readCommission, screen, side, stepToAlert, stepUntil, tile } from './rt-helpers.ts';
import type { Window } from './rt-helpers.ts';

// The page of the game in real time mounts the 3D map on every visit, and a software renderer paints slowly: the longer limit of the specs
// that open the map (playwright.config.ts). A limit is not a check. On a slow runner of CI a test of 35 to 53 seconds ran past one minute
// (step 32b, CI's third run on pull request 133).
test.describe.configure({ timeout: 120_000 });

/**
 * The sound of the game in real time (step 30): what the page asks of the sound engine, read from `window.__tevahSound`
 * (the pieces, rotations, pieces in between, holds and releases, the short sounds, and what the narration fetched). The game is driven by
 * `window.__tevahRt.step`, never by real time. What is heard is judged by ear, not here. Seed 12, wherever sound.spec.ts ran (step 32c).
 */

/** The projects that are phones, as sound.spec.ts named them: a phone fetches no recording. */
const PHONES = ['phone-landscape', 'phone-landscape-slow', 'phone-portrait'];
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
  // The page opens on the title (step 32c), as the turn-based page did: nothing is made there before a gesture.
  await page.goto(`/?seed=${SEED}&still=1&lang=en&nosave=1`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
  await expect(page.locator('.aside-screen[data-screen="title"] [data-role="sound"]')).toBeVisible();
  await page.waitForTimeout(300);
  expect(await contexts(page)).toBe(0);
  expect(await page.locator('audio, video').count()).toBe(0);
  await page.keyboard.press('Tab');
  // A key that only moves the focus or modifies does not begin it either (sound.spec.ts).
  await page.keyboard.press('Shift');
  await page.waitForTimeout(200);
  expect(await contexts(page)).toBe(0);
  await page.keyboard.press('a');
  await expect.poll(() => contexts(page)).toBe(1);
  // Later presses and taps wake it again; they never make a second one: a new game with its commission neither.
  await page.keyboard.press('a');
  await page.mouse.click(2, 2);
  await newGameFromTitle(page);
  await expect(panel(page, 'commission')).toBeVisible();
  await page.waitForTimeout(200);
  expect(await contexts(page)).toBe(1);
  expect(await page.locator('audio, video').count()).toBe(0);
});

test('the opening under the commission, silence from the first instruction panel, then the stage\'s rotation on the map', async ({ page }) => {
  await openRt(page, 'en');
  expect(await texts(page)).toEqual(['event.commission']);
  // The first gesture is the click on "New game" on the title (step 32c): the title's theme begins with it, and the opening, the music
  // of the commission's first page, follows as the commission stands.
  expect(await music(page)).toEqual(['playMusic "music.title_theme" {"loop":true}', 'playMusic "music.opening"']);
  await panel(page, 'commission').locator('[data-focus="commission-next"]').click();
  expect(await texts(page)).toEqual(['instruction.reason']);
  // The first instruction panel holds the sound; the opening gives way to the rotation, which begins only at the release.
  expect(await since(page, 2)).toEqual(['hold', 'playRotation ["music.clearing","music.seasons"] {"pauseMs":30000}']);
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
  await page.goto('/?fixture=stage_end&still=1&lang=en');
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

test('Lamech\'s death with the compartments finished: the mourning once, no cue, and the coating\'s rotation asked for', async ({ page }) => {
  // The turn-based fixture `lamech` carried over: the compartments a few beams short, with the beams at the site. Four joiners finish them
  // in the first season, and the death comes at the end of the season in which the coating became the current stage (src/sim/rt/season.ts).
  await page.goto('/?fixture=lamech&still=1&lang=en');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
  await page.mouse.click(2, 2);
  expect(await music(page)).toEqual(['playRotation ["music.compartments","music.seasons"] {"pauseMs":30000}']);
  expect((await sounds(page)).asked).toEqual([]);
  for (const member of ['noah', 'shem', 'ham', 'japheth'] as const) expect(await dispatch(page, { type: 'set_role', member, role: 'joiner' })).toEqual({ ok: true });
  for (const member of ['noah_wife', 'shem_wife', 'ham_wife', 'japheth_wife'] as const) expect(await dispatch(page, { type: 'set_role', member, role: 'farmer' })).toEqual({ ok: true });
  const reached = await page.evaluate(async () => {
    const hooks = (window as Window).__tevahRt;
    for (let i = 0; i < 120 && hooks; i++) {
      const result = await hooks.step(100);
      if (result.stoppedBy.some((p) => p.event?.id === 'lamech_death')) return true;
      if (result.ran === 0) return false;
    }
    return false;
  });
  expect(reached, 'the death of Lamech came').toBe(true);
  // The panels stand one after the other (the checked stage, the part of the design needed, then the death): read them in order.
  const dialog = panel(page, 'event');
  for (let i = 0; i < 6 && !(await texts(page)).includes('event.lamech_death'); i++) {
    await dialog.locator('[data-focus="panel-close"]').click();
    await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
  }
  await expect.poll(() => texts(page)).toEqual(['event.lamech_death']);
  const all = await music(page);
  // Exactly the coating's two rotation calls and the mourning, in this order, and the mourning once.
  const at = all.indexOf('playRotation ["music.coating"] {"pauseMs":30000}');
  expect(at).toBeGreaterThanOrEqual(0);
  expect(all.slice(at)).toEqual(['playRotation ["music.coating"] {"pauseMs":30000}', 'playRotation ["music.coating","music.seasons"] {"pauseMs":30000}', 'playInterlude "music.mourning"']);
  expect(all.filter((call) => call === 'playRotation ["music.coating","music.seasons"] {"pauseMs":30000}')).toHaveLength(1);
  // The mourning is the only interlude of the whole run.
  expect(all.filter((call) => call.startsWith('playInterlude'))).toEqual(['playInterlude "music.mourning"']);
  // No cue for the stage that was finished and checked: the mourning stands in its place.
  expect(all.some((call) => call.includes('sound.stage_checked'))).toBe(false);
});

test('an alert that concerns a member: the danger piece, once; the game paused by it asks nothing more', async ({ page }) => {
  // The scenario of play.spec.ts: seed 12, Ham explores towards the lower river, Shem fells in a wood there; the region comes under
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
  const asked = (await sounds(page)).asked;
  await page.evaluate(() => (window.location.hash = '#design'));
  await expect(page.locator('.design-screen')).toBeVisible();
  await expect.poll(() => texts(page)).toEqual([expect.stringMatching(/^instruction\./)]);
  // While the design is open the screen is not the map (sound.spec.ts: the design screen holds the silence).
  expect((await said(page))?.screen).toBe('cover');
  expect(await since(page, at)).toEqual(['hold']);
  await page.locator('.design-screen .step-back').click();
  await expect(page.locator('.design-screen')).toHaveCount(0);
  // After leaving it the texts reported are empty again and the screen is the play screen.
  await expect.poll(async () => (await said(page))?.texts).toEqual([]);
  expect((await said(page))?.screen).toBe('play');
  expect(await since(page, at)).toEqual(['hold', 'release']);
  // The design screen asks for no short sound of its own (the twin's "none for the design screen").
  expect((await sounds(page)).asked).toEqual(asked);
  // The notes view too (decision 150).
  await page.evaluate(() => (window.location.hash = '#notes'));
  await expect(page.locator('.aside-screen[data-screen="notes"]')).toBeVisible();
  expect(await since(page, at)).toEqual(['hold', 'release', 'hold']);
  await page.evaluate(() => (window.location.hash = '#play'));
  await expect.poll(() => since(page, at)).toEqual(['hold', 'release', 'hold', 'release']);
  // The notes view asks for no short sound either.
  expect((await sounds(page)).asked).toEqual(asked);
  // A member's panel opened and closed asks for none (the twin's "selection panel").
  await tile(page, 'noah').click();
  await expect(side(page)).toBeVisible();
  await side(page).locator('[data-focus="side-close"]').click();
  await expect(side(page)).toBeHidden();
  expect((await sounds(page)).asked).toEqual(asked);
});

test('the menu, the skills and the earlier years open and close with the two panel sounds; the options and the title have none', async ({ page }, info) => {
  // Over the title (a stored game, the page opened again): none, to the options and back, nor at Continue.
  await openRt(page, 'en', '');
  await readCommission(page, 'en');
  expect(await stepUntil(page, 300, 400)).toBe(300);
  await closeEvents(page);
  await page.evaluate(() => (window as Window).__tevahRt?.flush());
  await expectSaved(screen(page));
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
  await leftTitle(page);
  await expect(title).toHaveCount(0, { timeout: LEAVING_TITLE });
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

// Step 34: the album's recordings are in every build, and the fixture blocks them (tests/e2e/fixtures.ts): here a desktop or a tablet asks
// for the music's index from the start, gets no answer and asks for nothing more of the music. music.spec.ts lets them arrive.
test('the ambience and the music\'s index are asked for from the start except on a phone, and the narration fetches nothing', async ({ page }, info) => {
  const asked: string[] = [];
  const answered: string[] = [];
  // Enough memory for the recordings wherever the test runs (decision 115): the index is asked for on a desktop or a tablet.
  await reportMemory(page, 8);
  page.on('request', (request) => {
    if (request.url().includes('/audio/')) asked.push(request.url());
  });
  // Each recording's answer is a 200 (sound.spec.ts), so that a missing file is not passed by a request alone.
  page.on('response', (response) => {
    if (response.url().includes('/audio/')) answered.push(`${response.status()} ${new URL(response.url()).pathname}`);
  });
  await openRt(page, 'en');
  await readCommission(page, 'en');
  await page.waitForTimeout(500);
  const files = asked.map((url) => url.split('/audio/')[1] ?? '');
  if (PHONES.includes(info.project.name)) {
    expect(files).toEqual([]);
    expect(answered).toEqual([]);
  } else {
    expect([...files].sort()).toEqual([...AMBIENCE.map((file) => `ambience/${file}`), 'music/index.json'].sort());
    // The index was blocked by the fixture: it has no answer, and the ambience's answers are all there is.
    await expect.poll(() => answered.length, { timeout: 15_000 }).toBe(AMBIENCE.length);
    expect([...answered].sort()).toEqual(AMBIENCE.map((file) => `200 /audio/ambience/${file}`).sort());
  }
  expect(await fetched(page)).toEqual([]);
  expect(asked.filter((url) => url.includes('/narration/'))).toEqual([]);
});

// ---- Step 32b: the twins of sound.spec.ts on the page of the game in real time. The sound switch stands in the menu (the title's screen over a game) and in the
// options; a visit without `nosave=1` stores the options, as the turn page's does.

/** The options a visit left behind, as the page stores them. */
const stored = (page: Page): Promise<unknown> => page.evaluate(() => JSON.parse(window.localStorage.getItem('tevah.options') ?? 'null'));
const soundSwitch = (page: Page) => page.locator('.aside-screen[data-screen="title"] [data-role="sound"]');
const said = (page: Page) => page.evaluate(() => (window as SoundWindow).__tevahSound?.situation());

/** The page with the menu open over a fixture (in memory), or without one the title of a fresh visit (step 32c), its options stored. */
async function openMenu(page: Page, query: string): Promise<void> {
  await page.goto(`/?still=1&quality=low&${query}#menu`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
  await expect(soundSwitch(page)).toBeVisible();
}

test('the sound is on for a new player, and the switch turns it off and on, says so in both states, and is stored', async ({ page }) => {
  await countContexts(page);
  await openMenu(page, 'lang=en');
  await expect(soundSwitch(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(soundSwitch(page)).toHaveText(text('en', 'ui.title.sound_on'));
  expect(await stored(page)).toBeNull();
  await soundSwitch(page).click();
  await expect(soundSwitch(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(soundSwitch(page)).toHaveText(text('en', 'ui.title.sound_off'));
  expect(await stored(page)).toEqual({ sound: false });
  // The choice is kept: the next visit has the sound off, and a tap makes no sound engine.
  await openMenu(page, 'lang=en');
  await expect(soundSwitch(page)).toHaveText(text('en', 'ui.title.sound_off'));
  await page.keyboard.press('Shift');
  await page.mouse.click(2, 2);
  await page.waitForTimeout(300);
  expect(await contexts(page)).toBe(0);
  // On again: the tap that turns it on is the one that lets it begin.
  await soundSwitch(page).click();
  await expect(soundSwitch(page)).toHaveText(text('en', 'ui.title.sound_on'));
  expect(await stored(page)).toEqual({ sound: true });
  await expect.poll(() => contexts(page)).toBe(1);
});

test('a stored text from before the switch existed keeps loading, with the sound on, and the language stays', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('tevah.options', JSON.stringify({ lang: 'de' })));
  await openMenu(page, '');
  await expect(soundSwitch(page)).toHaveText(text('de', 'ui.title.sound_on'));
  await soundSwitch(page).click();
  expect(await stored(page)).toEqual({ lang: 'de', sound: false });
});

test('the language and the sound keep each other in the stored options', async ({ page }) => {
  await openMenu(page, 'lang=en');
  await soundSwitch(page).click();
  await page.getByRole('button', { name: text('de', 'ui.language_name_de') }).click();
  await expect(soundSwitch(page)).toHaveText(text('de', 'ui.title.sound_off'));
  expect(await stored(page)).toEqual({ sound: false, lang: 'de' });
});

test('the game plays with the sound off: a new game, its texts and the map, with no sound engine made', async ({ page }) => {
  await countContexts(page);
  await page.addInitScript(() => window.localStorage.setItem('tevah.options', JSON.stringify({ sound: false })));
  await page.goto('/?lang=en&quality=low');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await newGameFromTitle(page);
  // A slow phone paints the map behind the commission slowly.
  await expect(panel(page, 'commission')).toBeVisible({ timeout: 30_000 });
  await readCommission(page, 'en');
  await expect(page.locator('.map-view')).toHaveAttribute('data-map-ready', '1', { timeout: 30_000 });
  expect(await contexts(page)).toBe(0);
});

test('a failure, the closing and the notes view are reported as what they are', async ({ page }) => {
  // A failure: `not yet` is asked for (the phase says so).
  await openRt(page, 'en', '&nosave=1&quality=low');
  await readCommission(page, 'en');
  await stepUntil(page, 'failure', 8 * rt.SEASON_TICKS);
  await expect(panel(page, 'failure')).toBeVisible();
  await expect.poll(async () => (await said(page))?.phase).toBe('failed');
  expect(await said(page)).toMatchObject({ screen: 'play', phase: 'failed' });
  // The closing: its first page, then the last panel (held), then "Look at the ark": the phase is complete throughout.
  await page.goto('/?nosave=1&lang=en&quality=low&fixture=complete');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.locator('.aside-complete')).toBeVisible();
  await expect.poll(async () => (await said(page))?.texts).toEqual(['event.complete']);
  expect(await said(page)).toMatchObject({ screen: 'play', phase: 'complete', texts: ['event.complete'] });
  await page.locator('[data-role="next"]').click();
  await expect.poll(async () => (await said(page))?.texts).toEqual(['instruction.did_so']);
  await page.locator('[data-role="look"]').click();
  await expect.poll(async () => (await said(page))?.texts).toEqual([]);
  expect(await said(page)).toMatchObject({ screen: 'play', phase: 'complete' });
  await page.goto('/?nosave=1&lang=en&quality=low&fixture=complete&panel=none');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.locator('.rt-play')).toBeVisible();
  await expect.poll(async () => (await said(page))?.phase).toBe('complete');
  expect((await said(page))?.screen).toBe('play');
  await page.goto('/?nosave=1&lang=en&quality=low&fixture=start#notes');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect.poll(async () => (await said(page))?.notes).toBe(true);
});

test('the switch as the very first gesture, by click and by key, turns the sound off and makes no audio context', async ({ page }) => {
  await countContexts(page);
  await openMenu(page, 'lang=en&nosave=1&fixture=start');
  await soundSwitch(page).click();
  await expect(soundSwitch(page)).toHaveText(text('en', 'ui.title.sound_off'));
  await page.waitForTimeout(400);
  expect(await contexts(page)).toBe(0);
  // Turned on again by a tap on the switch: that is the gesture that lets it begin.
  await soundSwitch(page).click();
  await expect.poll(() => contexts(page)).toBe(1);

  // By keyboard: the switch is focused by the script (no gesture), Space turns it off first of all. (Another address than the first: the
  // same one would only move to its #menu without loading the page again, and the audio context of the first half would stay.)
  await openMenu(page, 'nosave=1&lang=en&fixture=start');
  await soundSwitch(page).focus();
  await page.keyboard.press('Space');
  await expect(soundSwitch(page)).toHaveText(text('en', 'ui.title.sound_off'));
  await page.waitForTimeout(400);
  expect(await contexts(page)).toBe(0);
  await page.keyboard.press('Enter');
  await expect(soundSwitch(page)).toHaveText(text('en', 'ui.title.sound_on'));
  await expect.poll(() => contexts(page)).toBe(1);
});

test('tabbing to the switch makes no audio context, Enter turns the sound off, and Enter again turns it on and begins it', async ({ page }) => {
  await countContexts(page);
  await openMenu(page, 'lang=en&nosave=1&fixture=start');
  for (let stops = 0; stops < 30 && !(await soundSwitch(page).evaluate((node) => node === document.activeElement)); stops++) await page.keyboard.press('Tab');
  await expect(soundSwitch(page)).toBeFocused();
  await page.waitForTimeout(300);
  expect(await contexts(page)).toBe(0);
  await page.keyboard.press('Enter');
  await expect(soundSwitch(page)).toHaveText(text('en', 'ui.title.sound_off'));
  await page.waitForTimeout(300);
  expect(await contexts(page)).toBe(0);
  await page.keyboard.press('Enter');
  await expect(soundSwitch(page)).toHaveText(text('en', 'ui.title.sound_on'));
  await expect.poll(() => contexts(page)).toBe(1);
});

test("a new game begun from the menu over a running game shows the commission's first text again, reported as a new opening", async ({ page }) => {
  await page.goto('/?nosave=1&lang=en&quality=low&fixture=midgame');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.locator('.rt-play')).toBeVisible();
  await expect.poll(async () => (await said(page))?.screen).toBe('play');
  expect((await said(page))?.texts).toEqual([]);
  await openFromStrip(page, 'menu');
  await page.locator('[data-role="new_game"]').click();
  await page.locator('[data-role="confirm_new"]').click();
  await leftTitle(page);
  await expect.poll(async () => (await said(page))?.texts, { timeout: 30_000 }).toEqual(['event.commission']);
  expect(await said(page)).toMatchObject({ screen: 'play' });
  // A new opening: the opening's music is asked for again.
  await page.mouse.click(2, 2);
  await expect.poll(async () => (await music(page)).at(-1)).toBe('playMusic "music.opening"');
});

test('the commission and the instruction panels of a new game make no short sound', async ({ page }) => {
  await openRt(page, 'en', '&nosave=1&quality=low');
  await expect(panel(page, 'commission')).toBeVisible({ timeout: 30_000 });
  await readCommission(page, 'en');
  expect((await sounds(page)).asked).toEqual([]);
});

// ---- Step 32b, phase 6: sound.spec.ts's "the interface says which texts stand on the screen".
test('the interface says which texts stand on the screen: the commission, each instruction panel in order, and then the map; its fields are named', async ({ page }) => {
  await openRt(page, 'en');
  // The commission over the play screen (the map is in view: `play`). The fields are named, so that an extra one is caught.
  await expect.poll(async () => (await said(page))?.texts).toEqual(['event.commission']);
  expect(Object.keys((await said(page)) ?? {}).sort()).toEqual(['build', 'happenings', 'screen', 'texts', 'tick']);
  expect(await said(page)).toMatchObject({ screen: 'play', texts: ['event.commission'] });
  const next = panel(page, 'commission').locator('[data-focus="commission-next"]');
  const seen: string[] = [];
  for (const id of ['instruction.reason', 'instruction.household', 'instruction.animals', 'instruction.food']) {
    await next.click();
    await expect.poll(async () => (await said(page))?.texts[0]).toBe(id);
    seen.push(id);
  }
  expect(seen).toHaveLength(4);
  await next.click();
  await expect(panel(page, 'commission')).toHaveCount(0);
  await expect.poll(async () => (await said(page))?.texts).toEqual([]);
  expect(Object.keys((await said(page)) ?? {}).sort()).toEqual(['build', 'happenings', 'screen', 'texts', 'tick']);
  expect(await said(page)).toMatchObject({ screen: 'play', texts: [] });
});
