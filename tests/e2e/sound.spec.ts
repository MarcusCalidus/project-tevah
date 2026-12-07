import type { Page } from '@playwright/test';
import { expect, openGame, test, text } from './fixtures.ts';
import { dialog, map, openFixture, openSeason, orderByMember, readAndClose, selection, tapMapCentre, tile } from './hud-helpers.ts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * The sound in the page (decisions 92 to 94 and 120): nothing is made before the first tap, click or key press, the switch
 * on the title works and is stored, the game plays with the sound off, the five ambient recordings are fetched from the start
 * (and not on a phone), and the interface says which texts stand on the screen. What is heard is judged by ear, not here.
 */

const FILES = ['water/water-forest-stream.m4a', 'leaves/leaves-soft-wind.m4a', 'birds/birds-forest.m4a', 'herd/sheep-herd.m4a', 'market/market-a.m4a'];
const PHONES = ['phone-landscape', 'phone-landscape-slow', 'phone-portrait'];

/** Counts the audio contexts the page makes, and the audio and video elements it has. */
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
const contexts = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __contexts: number }).__contexts);
const said = (page: Page) =>
  page.evaluate(() => (window as unknown as { __tevahSound: { situation(): { title: boolean; map: boolean; texts: string[]; lines: string[]; phase?: string; notes?: boolean } | undefined } }).__tevahSound.situation());

/** The options a visit left behind, as the page stores them. */
const stored = (page: Page): Promise<unknown> => page.evaluate(() => JSON.parse(window.localStorage.getItem('tevah.options') ?? 'null'));

const sound = (page: Page) => page.locator('[data-role="sound"]');

test('nothing is made before the first tap, click or key press, and no audio or video element ever is', async ({ page }) => {
  await countContexts(page);
  await openGame(page, 'lang=en');
  await expect(sound(page)).toBeVisible();
  await page.waitForTimeout(500);
  expect(await contexts(page)).toBe(0);
  expect(await page.locator('audio, video').count()).toBe(0);
  // A key that only moves the focus or modifies does not begin it.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift');
  await page.waitForTimeout(200);
  expect(await contexts(page)).toBe(0);
  await page.keyboard.press('a');
  await expect.poll(() => contexts(page)).toBe(1);
  // Later taps and presses wake it again; they never make a second one.
  await page.keyboard.press('a');
  await page.mouse.click(2, 2);
  await page.waitForTimeout(200);
  expect(await contexts(page)).toBe(1);
  expect(await page.locator('audio, video').count()).toBe(0);
});

test('the sound is on for a new player, and the switch turns it off and on, says so in both states, and is stored', async ({ page }) => {
  await countContexts(page);
  await page.goto('/?lang=en');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(sound(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(sound(page)).toHaveText(text('en', 'ui.title.sound_on'));
  expect(await stored(page)).toBeNull();
  await sound(page).click();
  await expect(sound(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(sound(page)).toHaveText(text('en', 'ui.title.sound_off'));
  expect(await stored(page)).toEqual({ sound: false });
  // The choice is kept: the next visit has the sound off, and a tap makes no sound engine.
  await page.goto('/?lang=en');
  await expect(sound(page)).toHaveText(text('en', 'ui.title.sound_off'));
  await page.keyboard.press('Shift');
  await page.mouse.click(2, 2);
  await page.waitForTimeout(300);
  expect(await contexts(page)).toBe(0);
  // On again: the tap that turns it on is the one that lets it begin.
  await sound(page).click();
  await expect(sound(page)).toHaveText(text('en', 'ui.title.sound_on'));
  expect(await stored(page)).toEqual({ sound: true });
  await expect.poll(() => contexts(page)).toBe(1);
});

test('a stored text from before the switch existed keeps loading, with the sound on, and the language stays', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('tevah.options', JSON.stringify({ lang: 'de' })));
  await page.goto('/');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(sound(page)).toHaveText(text('de', 'ui.title.sound_on'));
  await sound(page).click();
  expect(await stored(page)).toEqual({ lang: 'de', sound: false });
});

test('the language and the sound keep each other in the stored options', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await sound(page).click();
  await page.getByRole('button', { name: text('de', 'ui.language_name_de') }).click();
  await expect(sound(page)).toHaveText(text('de', 'ui.title.sound_off'));
  expect(await stored(page)).toEqual({ sound: false, lang: 'de' });
});

test('the game plays with the sound off: a new game, its texts and the map, with no sound engine made', async ({ page }) => {
  await countContexts(page);
  await page.addInitScript(() => window.localStorage.setItem('tevah.options', JSON.stringify({ sound: false })));
  await page.goto('/?lang=en&quality=low');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: text('en', 'ui.title.new_game') }).click();
  // A slow phone paints the map behind the commission slowly.
  await expect(dialog(page, 'commission')).toBeVisible({ timeout: 30_000 });
  await readAndClose(page);
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 30_000 });
  expect(await contexts(page)).toBe(0);
});

test('the five ambient recordings are fetched from the start, from the game\'s own address, and not on a phone', async ({ page }, info) => {
  const asked: string[] = [];
  page.on('response', (response) => {
    if (response.url().includes('/audio/')) asked.push(`${response.status()} ${new URL(response.url()).pathname}`);
  });
  await openGame(page, 'lang=en');
  const phone = PHONES.includes(info.project.name);
  if (phone) {
    await page.waitForTimeout(1500);
    expect(asked).toEqual([]);
    return;
  }
  await expect.poll(() => asked.length, { timeout: 15_000 }).toBe(5);
  expect([...asked].sort()).toEqual(FILES.map((file) => `200 /audio/ambience/${file}`).sort());
  // They are in the build as recorded in the manifest, and nothing was asked for twice or later.
  const manifest = JSON.parse(readFileSync(resolve('assets', 'manifest.json'), 'utf8')) as { files: { path: string }[] };
  for (const file of FILES) expect(manifest.files.map((entry) => entry.path)).toContain(`assets/audio/ambience/${file}`);
  await page.keyboard.press('Shift');
  await page.waitForTimeout(500);
  expect(asked).toHaveLength(5);
});

test('the interface says which texts stand on the screen: the title, the commission, each instruction panel, and then the map', async ({ page }) => {
  await openGame(page, 'lang=en&quality=low');
  expect(await said(page)).toEqual({ title: true, map: false, texts: [], lines: [] });
  await page.getByRole('button', { name: text('en', 'ui.title.new_game') }).click();
  await expect(dialog(page, 'commission')).toBeVisible();
  // The fields are named, so that an extra one is caught.
  expect(Object.keys((await said(page)) ?? {}).sort()).toEqual(['build', 'lines', 'map', 'season', 'texts', 'title']);
  expect(await said(page)).toMatchObject({ title: false, map: true, texts: ['event.commission'], lines: [] });
  const next = page.locator('.dialog .btn-primary');
  const seen: string[] = [];
  for (const id of ['instruction.reason', 'instruction.household', 'instruction.animals', 'instruction.food']) {
    await next.click();
    await expect.poll(async () => (await said(page))?.texts[0]).toBe(id);
    seen.push(id);
  }
  expect(seen).toHaveLength(4);
  await next.click();
  await expect(page.locator('.overlay')).toBeHidden();
  expect(Object.keys((await said(page)) ?? {}).sort()).toEqual(['build', 'lines', 'map', 'season', 'texts', 'title']);
  expect(await said(page)).toMatchObject({ title: false, map: true, texts: [], lines: [] });
});

test('the design screen holds the silence with the instruction panel of the open part, and gives it back on the map', async ({ page }) => {
  await openGame(page, 'lang=en&fixture=start&quality=low&screen=design&panel=none');
  await expect(page.locator('.commission')).toBeVisible();
  const first = (await said(page))?.texts ?? [];
  expect(first).toHaveLength(1);
  expect(first[0]).toMatch(/^instruction\./);
  expect((await said(page))?.map).toBe(false);
  await page.locator('.step-back').click();
  await expect.poll(async () => (await said(page))?.texts).toEqual([]);
  expect((await said(page))?.map).toBe(true);
});

test('a failed season, the closing and the notes view are reported as what they are', async ({ page }) => {
  // A failed season: `not yet` is asked for (the phase says so), with no map in view.
  await openGame(page, 'lang=en&quality=low&fixture=design&failure=design_mismatch');
  await expect(page.locator('.aside-failure')).toBeVisible();
  expect(await said(page)).toMatchObject({ title: false, map: false, phase: 'failed' });
  // The closing: its first page, then the last panel (held), then "Look at the ark": the phase is complete throughout, the map in view.
  await openGame(page, 'lang=en&quality=low&fixture=complete');
  await expect(page.locator('.aside-complete')).toBeVisible();
  expect(await said(page)).toMatchObject({ map: true, phase: 'complete', texts: ['event.complete'] });
  await page.locator('[data-role="next"]').click();
  await expect.poll(async () => (await said(page))?.texts).toEqual(['instruction.did_so']);
  await page.locator('[data-role="look"]').click();
  await expect.poll(async () => (await said(page))?.texts).toEqual([]);
  expect(await said(page)).toMatchObject({ map: true, phase: 'complete' });
  await openGame(page, 'lang=en&quality=low&fixture=complete&panel=none');
  await expect(page.locator('.play-screen')).toBeVisible();
  await expect.poll(async () => (await said(page))?.phase).toBe('complete');
  expect((await said(page))?.map).toBe(true);
  await openGame(page, 'lang=en');
  await page.getByRole('button', { name: text('en', 'ui.title.notes') }).click();
  await expect.poll(async () => (await said(page))?.notes).toBe(true);
});

test('the notes view opened from the play screen holds the sound, and the building music is asked for again when it closes', async ({ page }) => {
  await openGame(page, 'lang=en&quality=low&fixture=midgame&panel=none');
  await expect(page.locator('.play-screen')).toBeVisible();
  await expect.poll(async () => (await said(page))?.map).toBe(true);
  expect((await said(page))?.notes).toBeUndefined();
  // The round button for the notes stands in the strip, or in the "more" card where the window is narrow.
  const notes = page.locator('.hud-buttons [data-focus="notes"]');
  if ((await notes.count()) === 0) await page.locator('.hud-buttons [data-focus="more"]').click();
  await (((await notes.count()) > 0 ? notes : page.locator('[data-focus="more-notes"]')).first()).click();
  await expect(page.locator('.aside-notes')).toBeVisible();
  await expect.poll(async () => (await said(page))?.notes).toBe(true);
  expect((await said(page))?.title).toBe(false);
  await page.getByRole('button', { name: text('en', 'ui.notes.back') }).first().click();
  await expect(page.locator('.play-screen')).toBeVisible();
  await expect.poll(async () => await said(page)).toMatchObject({ title: false, map: true, texts: [] });
  expect((await said(page))?.notes).toBeUndefined();
});

test('the switch as the very first gesture, by click and by key, turns the sound off and makes no audio context', async ({ page }) => {
  await countContexts(page);
  await openGame(page, 'lang=en');
  await sound(page).click();
  await expect(sound(page)).toHaveText(text('en', 'ui.title.sound_off'));
  await page.waitForTimeout(400);
  expect(await contexts(page)).toBe(0);
  // Turned on again by a tap on the switch: that is the gesture that lets it begin.
  await sound(page).click();
  await expect.poll(() => contexts(page)).toBe(1);

  // By keyboard: the switch is focused by the script (no gesture), Space turns it off first of all.
  await openGame(page, 'lang=en');
  await sound(page).focus();
  await page.keyboard.press('Space');
  await expect(sound(page)).toHaveText(text('en', 'ui.title.sound_off'));
  await page.waitForTimeout(400);
  expect(await contexts(page)).toBe(0);
  await page.keyboard.press('Enter');
  await expect(sound(page)).toHaveText(text('en', 'ui.title.sound_on'));
  await expect.poll(() => contexts(page)).toBe(1);
});

test('tabbing to the switch makes no audio context, Enter turns the sound off, and Enter again turns it on and begins it', async ({ page }) => {
  await countContexts(page);
  await openGame(page, 'lang=en');
  for (let stops = 0; stops < 30 && !(await sound(page).evaluate((node) => node === document.activeElement)); stops++) await page.keyboard.press('Tab');
  await expect(sound(page)).toBeFocused();
  await page.waitForTimeout(300);
  expect(await contexts(page)).toBe(0);
  await page.keyboard.press('Enter');
  await expect(sound(page)).toHaveText(text('en', 'ui.title.sound_off'));
  await page.waitForTimeout(300);
  expect(await contexts(page)).toBe(0);
  await page.keyboard.press('Enter');
  await expect(sound(page)).toHaveText(text('en', 'ui.title.sound_on'));
  await expect.poll(() => contexts(page)).toBe(1);
});

test('a new game begun from the menu over a running game shows the commission\'s first text again, reported as a new opening', async ({ page }) => {
  await openGame(page, 'lang=en&quality=low&fixture=midgame');
  await expect(page.locator('.play-screen')).toBeVisible();
  await expect.poll(async () => (await said(page))?.map).toBe(true);
  expect((await said(page))?.texts).toEqual([]);
  // The menu: by its round button, or from the "more" card where the window is narrow.
  const menu = page.locator('.hud-buttons [data-focus="menu"], .hud-time [data-focus="menu"]');
  if ((await menu.count()) === 0) {
    await page.locator('.hud-buttons [data-focus="more"]').click();
    await page.locator('[data-focus="more-menu"]').click();
  } else await menu.first().click();
  await page.locator('[data-role="new_game"]').click();
  await page.locator('[data-role="confirm_new"]').click();
  await expect.poll(async () => (await said(page))?.texts, { timeout: 30_000 }).toEqual(['event.commission']);
  expect(await said(page)).toMatchObject({ title: false, map: true });
});

const sounds = (page: Page) => page.evaluate(() => [...(window as unknown as { __tevahSound: { sounds(): readonly string[] } }).__tevahSound.sounds()]);

test('the short sounds are asked for at their actions: an order given, the end of the season, the report opening and closing, and none for the design screen', async ({ page }, info) => {
  test.slow(info.project.name === 'phone-landscape-slow', 'the throttled phone paints the map behind every step slowly');
  await openFixture(page, 'early');
  expect(await sounds(page)).toEqual([]);
  await tapMapCentre(page);
  await tile(page, 'shem').click();
  await selection(page).locator('.order-row[data-possible="true"]').first().click();
  await expect(selection(page).locator('.order-row[aria-pressed="true"]')).toHaveCount(1);
  // Orders given: one stroke for each order that is new (where the window is narrow, tapping the map already gives one), and nothing else.
  const given = await sounds(page);
  expect(given.length).toBeGreaterThan(0);
  expect(given.every((id) => id === 'sound.order_given')).toBe(true);
  // Closing the panel is none.
  await selection(page).locator('.hud-close').click();
  // The end of the season, after the question about members without an order if one is asked; then the report opens.
  await page.locator('.hud-end').click();
  const confirm = page.locator('.hud-confirm .btn-primary');
  if (await confirm.isVisible()) await confirm.click();
  await expect(page.locator('.overlay')).toBeVisible();
  const opened = await sounds(page);
  expect(opened.slice(given.length, given.length + 2)).toEqual(['sound.season_end', 'sound.panel_open']);
  await readAndClose(page);
  await expect.poll(async () => (await sounds(page)).filter((id) => id === 'sound.panel_close')).toHaveLength(1);
  // The design screen holds the sound and has none of its own.
  const before = await sounds(page);
  await page.locator('[data-focus="design"]').click();
  await expect(page.locator('.commission')).toBeVisible();
  await page.locator('.step-back').click();
  await expect(page.locator('.play-screen')).toBeVisible();
  expect(await sounds(page)).toEqual(before);
});

/** Opens a screen from the play screen's bar: by its round button, or from the "more" card where the window folds it. */
async function openFromBar(page: Page, name: string): Promise<boolean> {
  const direct = page.locator(`.hud-buttons [data-focus="${name}"]`);
  if ((await direct.count()) > 0) {
    await direct.first().click();
    return true;
  }
  // On the landscape phone "Earlier years" is offered by the menu, not by the bar: no sound of its own there (the menu has sounded).
  if ((await page.locator('.hud-buttons [data-focus="more"]').count()) === 0) return false;
  await page.locator('.hud-buttons [data-focus="more"]').click();
  await page.locator(`[data-focus="more-${name}"]`).click();
  return true;
}

test('the skills view, the menu and "Earlier years" open and close with one short sound each, and the design screen, the notes view, the commission and the selection panel with none', async ({ page }) => {
  await openFixture(page, 'late');
  await expect.poll(async () => (await said(page))?.map).toBe(true);
  // The selection panel is none.
  await tapMapCentre(page);
  await selection(page).locator('.hud-close').click();
  // (Where the window is narrow, tapping the map already gives an order and so its stroke; nothing else.)
  const start = await sounds(page);
  expect(start.every((id) => id === 'sound.order_given')).toBe(true);
  const pair = ['sound.panel_open', 'sound.panel_close'];
  let heard = start.length;
  for (const [name, back] of [['skills', '.aside-skills [data-role="back"]'], ['menu', '.aside-title [data-role="back"]'], ['years', '.aside-restore [data-role="back"]']] as const) {
    if (!(await openFromBar(page, name))) continue;
    await expect(page.locator(name === 'skills' ? '.aside-skills' : name === 'menu' ? '.aside-title' : '.aside-restore')).toBeVisible();
    await page.locator(back).click();
    await expect(page.locator('.play-screen')).toBeVisible();
    heard += 2;
    expect((await sounds(page)).slice(heard - 2), name).toEqual(pair);
    expect((await sounds(page)).length, name).toBe(heard);
  }
  // The notes view and the design screen: none.
  await openFromBar(page, 'notes');
  await expect(page.locator('.aside-notes')).toBeVisible();
  await page.getByRole('button', { name: text('en', 'ui.notes.back') }).first().click();
  await openFromBar(page, 'design');
  await expect(page.locator('.commission')).toBeVisible();
  await page.locator('.step-back').click();
  await expect(page.locator('.play-screen')).toBeVisible();
  expect((await sounds(page)).length).toBe(heard);
});

test('the commission and the instruction panels of a new game make no short sound', async ({ page }) => {
  await openGame(page, 'lang=en&quality=low');
  await page.getByRole('button', { name: text('en', 'ui.title.new_game') }).click();
  await expect(dialog(page, 'commission')).toBeVisible({ timeout: 30_000 });
  await readAndClose(page);
  expect(await sounds(page)).toEqual([]);
});

test('"Same orders as last season" gives one stroke however many orders it copies', async ({ page }, info) => {
  // Two orders, a season and a report on the throttled phone take about 23 s here and longer on a slower runner: the allowance play.spec gives its long walks.
  test.slow(info.project.name === 'phone-landscape-slow', 'the throttled phone paints the map behind every step slowly');
  await openFixture(page, 'early');
  await orderByMember(page, 'ham');
  await orderByMember(page, 'shem');
  await page.locator('.hud-end').click();
  const confirm = page.locator('.hud-confirm .btn-primary');
  if (await confirm.isVisible()) await confirm.click();
  await expect(page.locator('.overlay')).toBeVisible();
  await readAndClose(page);
  const before = (await sounds(page)).filter((id) => id === 'sound.order_given').length;
  await openSeason(page);
  await page.locator('[data-focus="same-as-last"]').click();
  await expect.poll(async () => (await sounds(page)).filter((id) => id === 'sound.order_given').length).toBe(before + 1);
  await page.waitForTimeout(300);
  expect((await sounds(page)).filter((id) => id === 'sound.order_given').length).toBe(before + 1);
});

test('closing a report that has a piece in between passes no panel sound on to the engine, though one was asked for', async ({ page }) => {
  await openFixture(page, 'early');
  await openSeason(page);
  // A prayer for the evening: the report tells it, and the worship piece plays under it.
  await page.locator('#worship-format').selectOption({ index: 1 });
  await page.locator('.hud-end').click();
  const confirm = page.locator('.hud-confirm .btn-primary');
  if (await confirm.isVisible()) await confirm.click();
  await expect(page.locator('.overlay')).toBeVisible();
  await expect.poll(async () => (await said(page))?.texts.some((id) => id.startsWith('worship.'))).toBe(true);
  const passed = (): Promise<readonly string[]> => page.evaluate(() => (window as unknown as { __tevahSound: { passed(): readonly string[] } }).__tevahSound.passed());
  await readAndClose(page);
  // Asked for, because the interface asks at every close; not passed on, because the controller still knew the piece when it was asked.
  await expect.poll(async () => (await sounds(page)).filter((id) => id === 'sound.panel_close')).toHaveLength(1);
  expect((await passed()).filter((id) => id === 'sound.panel_close' || id === 'sound.panel_open')).toEqual([]);
});

const engineMusic = (page: Page): Promise<readonly string[]> =>
  page.evaluate(() => (window as unknown as { __tevahSound: { music(): readonly string[] } }).__tevahSound.music());
const passedSounds = (page: Page): Promise<readonly string[]> =>
  page.evaluate(() => (window as unknown as { __tevahSound: { passed(): readonly string[] } }).__tevahSound.passed());

/** Ends the season with the plan the fixture came with (the question about members without an order is answered). */
async function endTheSeason(page: Page): Promise<void> {
  await page.locator('.hud-end').click();
  const confirm = page.locator('.hud-confirm .btn-primary');
  if (await confirm.isVisible()) await confirm.click();
  await expect(page.locator('.overlay')).toBeVisible();
}

test('a stage finished and checked where the next stage has the same piece: the cue once, no rotation call, and the season\'s end passed on', async ({ page }) => {
  await openFixture(page, 'stage_end');
  // The fixture's plan stands as given: its orders are no orders given, so no stroke.
  expect(await sounds(page)).toEqual([]);
  const rotations = (await engineMusic(page)).filter((call) => call.startsWith('playRotation'));
  await endTheSeason(page);
  await expect.poll(async () => (await engineMusic(page)).filter((call) => call.startsWith('playInterlude'))).toEqual(['playInterlude "sound.stage_checked"']);
  const music = await engineMusic(page);
  // The frame's end: the entrance has the frame's piece, so nothing is asked for but the cue (the two calls would begin the piece again).
  expect(music.filter((call) => call.startsWith('playRotation'))).toEqual(rotations);
  expect(music.filter((call) => /^(playMusic|stopMusic)/.test(call))).toEqual([]);
  expect(await passedSounds(page)).toContain('sound.season_end');
  // Leaving and entering the report again does not ask for the cue a second time.
  await readAndClose(page);
  expect((await engineMusic(page)).filter((call) => call.startsWith('playInterlude'))).toHaveLength(1);
});

test('Lamech\'s death with the compartments finished: the mourning once, no cue, and the coating\'s rotation asked for', async ({ page }) => {
  await openFixture(page, 'lamech');
  expect(await sounds(page)).toEqual([]);
  await endTheSeason(page);
  await expect.poll(async () => (await engineMusic(page)).filter((call) => call.startsWith('playInterlude'))).toEqual(['playInterlude "music.mourning"']);
  const music = await engineMusic(page);
  // Nothing was asked at the view's change (so the building rotation for the coating is asked once, at the report); there exactly the two calls and the mourning, in this order.
  expect(music.filter((call) => call === 'playRotation ["music.coating","music.seasons"] {"pauseMs":30000}')).toHaveLength(1);
  const at = music.indexOf('playRotation ["music.coating"] {"pauseMs":30000}');
  expect(at).toBeGreaterThanOrEqual(0);
  expect(music.slice(at)).toEqual(['playRotation ["music.coating"] {"pauseMs":30000}', 'playRotation ["music.coating","music.seasons"] {"pauseMs":30000}', 'playInterlude "music.mourning"']);
  expect(music.some((call) => call.includes('sound.stage_checked'))).toBe(false);
  expect(await passedSounds(page)).toContain('sound.season_end');
});
