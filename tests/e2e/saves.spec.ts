import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';
import type { RtHooks } from '../../src/app/rt/page.ts';
import { expect, test, text } from './fixtures.ts';
import { LEAVING_TITLE, expectSaved, leftTitle, openFromStrip, readCommission } from './rt-helpers.ts';

// These tests open the play screen, which paints the 3D map behind the interface: on a slow runner that takes twice what it takes here.
// A time limit is not a check (playwright.config.ts: specs that open the map set a longer limit of their own).
test.describe.configure({ timeout: 120_000 });

/**
 * The saved games of the published versions on the real save slot (step 32c; CONTRIBUTING section 5, decisions 175 and 225,
 * docs/rtwp-rules.md section 18). Every test here works on the browser's own IndexedDB: the records are written into the save slot's
 * database before the page opens and read back from it, byte for byte, never through the game's code. The recorded saves are those
 * of `tests/unit/sim/saves/` (formats 3, 4 and 5; format 5 with the plan record the published turn-based game kept beside it).
 *
 * Each page logs the calls that write to the database (`put` and `delete` of an object store, with their keys, in order), installed
 * before the game's own code runs: so a test can say which record was written first, and that one was never written at all.
 * Runs on `desktop` only (playwright.config.ts): it tests the save slot, not a layout.
 */

type Window = { __tevahRt?: RtHooks; __idbLog?: [string, string][] };

const SAVES = resolve('tests', 'unit', 'sim', 'saves');
const read = (name: string): string => readFileSync(resolve(SAVES, name), 'utf8');
/** The recorded games, as the published versions wrote them. */
const FORMAT: Readonly<Record<3 | 4 | 5, string>> = {
  3: read('format3-seed5-turn22.json'),
  4: read('format4-seed7-complete.json'),
  5: read('format5-seed11-turn17.json'),
};
/** The plan record the published turn-based game kept beside its format-5 game. */
const PLAN = read('format5-seed11-turn17.plan.json');

/** The save slot's database and object store (`src/app/controller/idb.ts`), and the kept records' keys (`src/app/rt/kept.ts`). */
const DB = { name: 'tevah-game', version: 1, store: 'tevah-saves' } as const;
const KEPT = ['turn_based_campaign_1', 'turn_based_campaign_2', 'turn_based_campaign_3', 'turn_based_campaign_4'] as const;
const ALL = ['campaign', 'plan', ...KEPT] as const;
/** The record the page kept its game in before step 32c (`src/app/rt/hook-record.ts`): left as it is. */
const HOOK = 'rt_hook_campaign';

const SHELL = '.rt-screen';
const title = (page: Page) => page.locator('.aside-screen[data-screen="title"]');
const isRt6 = (value: unknown): boolean => typeof value === 'string' && value.startsWith('{"formatVersion":6,');

/** Every `put` and `delete` on an object store, with its key, in the order the page asked for them. Installed before the page's own code. */
async function logWrites(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const log: [string, string][] = [];
    (window as unknown as Window).__idbLog = log;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      log.push(['put', String(key)]);
      return put.call(this, value, key);
    };
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (this: IDBObjectStore, key: IDBValidKey | IDBKeyRange) {
      log.push(['delete', String(key)]);
      return remove.call(this, key);
    };
  });
}

const writes = (page: Page): Promise<[string, string][]> => page.evaluate(() => [...((window as Window).__idbLog ?? [])]);

/** Reads (and with `put`, first writes; with `remove`, first deletes) records of the save slot's database, straight from IndexedDB. */
async function records(page: Page, keys: readonly string[], put: Readonly<Record<string, string>> = {}, remove: readonly string[] = []): Promise<Record<string, string | null>> {
  return page.evaluate(
    async ({ db: where, keys: wanted, put: writes, remove: gone }) => {
      const db = await new Promise<IDBDatabase>((done, fail) => {
        const request = indexedDB.open(where.name, where.version);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(where.store)) request.result.createObjectStore(where.store);
        };
        request.onsuccess = () => done(request.result);
        request.onerror = () => fail(request.error);
      });
      try {
        const tx = db.transaction(where.store, 'readwrite');
        const store = tx.objectStore(where.store);
        // Only `store()` writes, from a page of its own: what the log of that page holds is gone with the next page.
        for (const key of gone) store.delete(key);
        for (const [key, value] of Object.entries(writes)) store.put(value, key);
        const out: Record<string, string | null> = {};
        for (const key of wanted) {
          const request = store.get(key);
          request.onsuccess = () => (out[key] = typeof request.result === 'string' ? request.result : request.result === undefined ? null : JSON.stringify(request.result));
        }
        await new Promise<void>((done, fail) => {
          tx.oncomplete = () => done();
          tx.onerror = () => fail(tx.error);
        });
        return out;
      } finally {
        db.close();
      }
    },
    { db: DB, keys, put, remove },
  );
}

/** Puts records into the save slot before the game opens (from a page with `nosave=1`, which opens no database of its own). */
async function store(page: Page, put: Readonly<Record<string, string>>): Promise<void> {
  await page.goto('/?nosave=1&lang=en');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await records(page, [], put);
}

/** Opens the game as a visitor does, on the real save slot. */
async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/?lang=en&seed=12&still=1&quality=low${query}`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.locator(SHELL)).toHaveAttribute('data-rt-ready', '1');
}

/** "Continue" on the title: the stored game, on the play screen (a complete game on its closing, over the play screen). */
async function enter(page: Page): Promise<void> {
  await title(page).locator('[data-role="continue"]').click();
  await leftTitle(page);
  const complete = (await page.locator(SHELL).getAttribute('data-rt-status')) === 'complete';
  await expect(page.locator(complete ? '.aside-complete' : '.rt-play')).toBeVisible({ timeout: LEAVING_TITLE });
}

/** Hides the page and shows it again, as the browser tells it: a save moment (rules section 18), also while paused. Waits for the write. */
async function hideAndShow(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (const state of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
      document.dispatchEvent(new Event('visibilitychange'));
    }
    await (window as Window).__tevahRt?.flush();
  });
}

const flush = (page: Page): Promise<void> => page.evaluate(() => (window as Window).__tevahRt?.flush());

/**
 * A save moment whose copy of the old game is refused, made again until the game says so. Right after "Continue" the map is still
 * being made (since step 32c it is made when the play screen is first seen) and the page's main thread is busy for seconds at a time,
 * past the four seconds a storage operation has. A write held past that limit is tried again once by the slot itself, reading first
 * (`src/app/controller/slot.ts`, `LATE_REJECTED_RETRIES`); where that second try is held too, its read or its write, `saving()` stays
 * `unavailable` until the next save moment. That is the slot's rule, held by `tests/unit/app/rt/controller-late.test.ts` ("it ends:
 * where every write fails late…") and `tests/unit/app/timeouts.test.ts` ("it ends: a store whose every write fails late…"), and this
 * spec does not test it: on a slow runner one save moment here ended at `unavailable` for good (CI on pull request 135, 2026-12-18).
 * So the test makes the next save moment itself, as a player's next pause would. What is expected is unchanged: the game says
 * `keep_failed`, and nothing was written, after however many save moments it took. That one save moment is enough where storage
 * answers in time is held in the unit (`tests/unit/app/rt/controller-kept.test.ts`, "with all four records taken…").
 */
async function refusedSaveMoment(page: Page): Promise<void> {
  await expect(async () => {
    await hideAndShow(page);
    await expect(page.locator(SHELL)).toHaveAttribute('data-rt-saving', 'keep_failed', { timeout: 10_000 });
  }).toPass({ timeout: 60_000 });
}

/** The keys of the game's writes that touched the campaign record or a kept one, in order. */
const slotWrites = (log: readonly [string, string][]): string[] => log.filter(([, key]) => key === 'campaign' || key.startsWith('turn_based_campaign_')).map(([kind, key]) => `${kind} ${key}`);

for (const format of [3, 4, 5] as const) {
  test(`a stored game of format ${format} opens on the title with Continue, and loads paused and carried over; the load writes nothing`, async ({ page }) => {
    await logWrites(page);
    const before = { campaign: FORMAT[format], ...(format === 5 ? { plan: PLAN } : {}) };
    await store(page, before);
    await open(page);
    await expect(title(page).locator('[data-role="continue"]')).toBeVisible();
    await expect(title(page).locator('[data-role="continue"]')).toBeFocused();
    await enter(page);
    await expect(page.locator(SHELL)).toHaveAttribute('data-rt-running', '0');
    await expect(page.locator(SHELL)).toHaveAttribute('data-rt-paused-by', 'carried_over');
    await expect(page.locator(SHELL)).toHaveAttribute('data-rt-status', format === 4 ? 'complete' : 'playing');
    expect(await page.evaluate(() => (window as Window).__tevahRt?.controller.rtNotice())).toBe('carried_over');
    // The one notice that the game now runs in real time, with the pause at each season's end offered (decisions 175 and 200); the
    // complete game of format 4 opens on its closing, over the play screen.
    if (format !== 4) {
      const notice = page.locator('.rt-play [data-notice="carried"]');
      await expect(notice).toBeVisible();
      await expect(notice).toContainText(text('en', 'ui.rt.notice.carried_title'));
      await expect(notice).toContainText(text('en', 'ui.rt.notice.carried_pause'));
    }
    await flush(page);
    // Nothing was written: the records are as the published version left them, byte for byte, and nothing is kept yet.
    expect(await records(page, ALL)).toEqual({ campaign: FORMAT[format], plan: format === 5 ? PLAN : null, ...Object.fromEntries(KEPT.map((k) => [k, null])) });
    expect(await writes(page)).toEqual([]);
  });

  test(`format ${format}: before the first write in the new format the old text stands in a kept record byte for byte; the menu lists it and deletes it behind its question`, async ({ page }) => {
    await logWrites(page);
    await store(page, { campaign: FORMAT[format], ...(format === 5 ? { plan: PLAN } : {}) });
    await open(page);
    await enter(page);
    await hideAndShow(page);
    await expectSaved(page.locator(SHELL));
    const after = await records(page, ALL);
    expect(after['turn_based_campaign_1']).toBe(FORMAT[format]);
    expect(isRt6(after['campaign'])).toBe(true);
    expect(after['plan']).toBe(format === 5 ? PLAN : null);
    for (const key of KEPT.slice(1)) expect(after[key]).toBeNull();
    // The copy was written first, and only then the game in the new format: in the order the page asked the database.
    expect(slotWrites(await writes(page))).toEqual(['put turn_based_campaign_1', 'put campaign']);

    // The menu lists the kept game, and deletes it only behind its own question. (Under load the list read after the copy can run out of
    // its time limit; it is read again at the next write, which this second save moment makes: the controller's rule since step 32c.)
    await hideAndShow(page);
    await expectSaved(page.locator(SHELL));
    if (format === 4) {
      // The complete game opens on its closing: its way to the title leads to the menu.
      await page.locator('.aside-complete [data-role="next"]').click();
      await page.locator('.aside-complete [data-role="title"]').click();
    } else await openFromStrip(page, 'menu');
    const menu = title(page);
    const kept = menu.locator('.rt-kept .rt-kept-game');
    await expect(kept).toHaveCount(1);
    await menu.locator('[data-role="delete_kept-0"]').click();
    await expect(menu.locator('#delete_kept-0-heading')).toHaveText(text('en', 'ui.rt.kept.ask_heading'));
    expect((await records(page, ['turn_based_campaign_1']))['turn_based_campaign_1']).toBe(FORMAT[format]);
    await menu.locator('[data-role="delete_kept-0-confirm"]').click();
    await expect(menu.locator('.rt-kept')).toHaveCount(0);
    const gone = await records(page, ['campaign', 'plan', 'turn_based_campaign_1']);
    expect(gone['turn_based_campaign_1']).toBeNull();
    expect(gone['campaign']).toBe(after['campaign']);
    expect(gone['plan']).toBe(format === 5 ? PLAN : null);
  });
}

test('a copy that fails blocks the write: with every kept record taken the old game stays as it was, after a reload too, and the player is told', async ({ page }) => {
  const taken = Object.fromEntries(KEPT.map((key, i) => [key, `{"formatVersion":3,"another game":${i}}`]));
  await store(page, { campaign: FORMAT[5], plan: PLAN, ...taken });
  await open(page);
  await enter(page);
  await refusedSaveMoment(page);
  // The strip says it in words; the card it opens says why.
  const word = page.locator('.rt-strip').getByText(text('en', 'ui.bar.saving_off'), { exact: true });
  await expect(word).toBeVisible();
  await word.click();
  await expect(page.getByText(text('en', 'ui.rt.saving.keep_failed'), { exact: true })).toBeVisible();
  expect(await records(page, ALL)).toEqual({ campaign: FORMAT[5], plan: PLAN, ...taken });
  // After a reload the old game is still there, byte for byte, and opens as before.
  await page.reload();
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(title(page).locator('[data-role="continue"]')).toBeVisible();
  expect(await records(page, ALL)).toEqual({ campaign: FORMAT[5], plan: PLAN, ...taken });
});

test('a copy that fails blocks the write: when IndexedDB refuses the copy the old game stays as it was after a reload; once the copy can be made the game is saved', async ({ page, context }) => {
  // Every put of a kept record aborts its transaction, as a full disk or a refused write does.
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      if (String(key).startsWith('turn_based_campaign_')) {
        this.transaction.abort();
        return {} as IDBRequest<IDBValidKey>;
      }
      return put.call(this, value, key);
    };
  });
  await store(page, { campaign: FORMAT[5], plan: PLAN });
  await open(page);
  await enter(page);
  await refusedSaveMoment(page);
  // A pause is another save moment: it is tried again, and refused again.
  await page.evaluate(async () => {
    const hooks = (window as Window).__tevahRt;
    await hooks?.dispatch({ type: 'resume' });
    await hooks?.dispatch({ type: 'pause' });
    await hooks?.flush();
  });
  await expect(page.locator(SHELL)).toHaveAttribute('data-rt-saving', 'keep_failed', { timeout: 30_000 });
  expect(await records(page, ALL)).toEqual({ campaign: FORMAT[5], plan: PLAN, ...Object.fromEntries(KEPT.map((k) => [k, null])) });
  await page.reload();
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(title(page).locator('[data-role="continue"]')).toBeVisible();
  expect((await records(page, ['campaign']))['campaign']).toBe(FORMAT[5]);
  // In a page where the database takes the copy, the next save moment copies the old game and then saves the new one.
  const second = await context.newPage();
  await open(second);
  await enter(second);
  await hideAndShow(second);
  await expectSaved(second.locator(SHELL));
  const saved = await records(second, ALL);
  expect(saved['turn_based_campaign_1']).toBe(FORMAT[5]);
  expect(isRt6(saved['campaign'])).toBe(true);
  expect(saved['plan']).toBe(PLAN);
  await second.close();
});

test('the plan record is never written, changed or deleted: through a played and saved season, the earlier years, deleting the game and a new game', async ({ page }) => {
  await logWrites(page);
  await store(page, { campaign: FORMAT[5], plan: PLAN });
  await open(page);
  await enter(page);
  // A season played to its end: the next season's start is a save moment.
  const reached = await page.evaluate(async () => {
    const hooks = (window as Window).__tevahRt;
    if (!hooks) return -1;
    const goal = (Math.floor((hooks.tick() ?? 0) / hooks.seasonTicks) + 1) * hooks.seasonTicks;
    while ((hooks.tick() ?? 0) < goal) {
      const result = await hooks.step(goal - (hooks.tick() ?? 0));
      if (result.ran === 0) break;
    }
    await hooks.flush();
    return (hooks.tick() ?? 0) % hooks.seasonTicks;
  });
  expect(reached).toBe(0);
  await expectSaved(page.locator(SHELL));
  let now = await records(page, ['campaign', 'plan']);
  expect(isRt6(now['campaign'])).toBe(true);
  expect(now['plan']).toBe(PLAN);
  // The earlier years: the start of the first year.
  const back = await page.evaluate(async () => {
    const hooks = (window as Window).__tevahRt;
    const year = hooks?.controller.returnYears()?.[0];
    if (!hooks || year === undefined) return null;
    const result = await hooks.dispatch({ type: 'return_to', point: { kind: 'year', year } });
    await hooks.flush();
    return result;
  });
  expect(back).toEqual({ ok: true });
  now = await records(page, ['campaign', 'plan']);
  expect(isRt6(now['campaign'])).toBe(true);
  expect(now['plan']).toBe(PLAN);
  // Deleting the game, from the menu behind its question.
  await openFromStrip(page, 'menu');
  await title(page).locator('[data-role="delete_saved"]').click();
  await title(page).locator('[data-role="delete_saved-confirm"]').click();
  await expect(title(page).locator('[data-role="delete_saved"]')).toHaveCount(0);
  now = await records(page, ['campaign', 'plan']);
  expect(now).toEqual({ campaign: null, plan: PLAN });
  // A new game from the title.
  await title(page).locator('[data-role="new_game"]').click();
  await leftTitle(page);
  await readCommission(page, 'en');
  await flush(page);
  now = await records(page, ['campaign', 'plan']);
  expect(isRt6(now['campaign'])).toBe(true);
  expect(now['plan']).toBe(PLAN);
  // Not once did the game ask the database to write or delete the plan record.
  expect((await writes(page)).filter(([, key]) => key === 'plan')).toEqual([]);
});

test('a new game over a carried-over game asks first, and with the Yes keeps the old text before it writes over it', async ({ page }) => {
  await logWrites(page);
  await store(page, { campaign: FORMAT[5], plan: PLAN });
  await open(page);
  const start = title(page);
  await start.locator('[data-role="new_game"]').click();
  await expect(start.locator('[data-role="confirm_new"]')).toBeVisible();
  await start.locator('[data-role="cancel_new"]').click();
  expect(await records(page, ['campaign'])).toEqual({ campaign: FORMAT[5] });
  await start.locator('[data-role="new_game"]').click();
  await start.locator('[data-role="confirm_new"]').click();
  await leftTitle(page);
  await expect(page.locator(SHELL)).toHaveAttribute('data-rt-tick', '0', { timeout: LEAVING_TITLE });
  await expect(page.locator(SHELL)).toHaveAttribute('data-rt-paused-by', 'start');
  await flush(page);
  await expectSaved(page.locator(SHELL));
  const after = await records(page, ALL);
  expect(after['turn_based_campaign_1']).toBe(FORMAT[5]);
  expect(isRt6(after['campaign'])).toBe(true);
  expect(after['plan']).toBe(PLAN);
  expect(slotWrites(await writes(page))).toEqual(['put turn_based_campaign_1', 'put campaign']);
});

test('the earlier years of a carried-over game keep the old text before the year returned to is written', async ({ page }) => {
  await logWrites(page);
  await store(page, { campaign: FORMAT[3] });
  await open(page);
  await enter(page);
  await openFromStrip(page, 'years');
  const years = page.locator('.aside-restore');
  await expect(years).toBeVisible();
  await years.locator('.year-button[data-year="1"]').click();
  await years.locator('[data-role="confirm"]').click();
  await expect(page.locator('.rt-play')).toBeVisible();
  await flush(page);
  await expectSaved(page.locator(SHELL));
  const after = await records(page, ['campaign', 'turn_based_campaign_1']);
  expect(after['turn_based_campaign_1']).toBe(FORMAT[3]);
  expect(isRt6(after['campaign'])).toBe(true);
  expect(slotWrites(await writes(page))).toEqual(['put turn_based_campaign_1', 'put campaign']);
});

test('a stored text that cannot be read is told on the title, and a new game keeps it before it writes over it, only after the question', async ({ page }) => {
  await logWrites(page);
  const broken = '{"formatVersion":5,"current":{"seed":11,"turn":';
  await store(page, { campaign: broken });
  await open(page);
  const start = title(page);
  await expect(start).toContainText(text('en', 'ui.notice.save_unreadable'));
  await expect(start.locator('[data-role="continue"]')).toHaveCount(0);
  expect(await records(page, ['campaign'])).toEqual({ campaign: broken });
  await start.locator('[data-role="new_game"]').click();
  await expect(start).toContainText(text('en', 'ui.title.ask_stored_unreadable'));
  await start.locator('[data-role="confirm_new"]').click();
  await leftTitle(page);
  await expect(page.locator(SHELL)).toHaveAttribute('data-rt-tick', '0', { timeout: LEAVING_TITLE });
  await flush(page);
  await expectSaved(page.locator(SHELL));
  const after = await records(page, ['campaign', 'turn_based_campaign_1']);
  expect(after['turn_based_campaign_1']).toBe(broken);
  expect(isRt6(after['campaign'])).toBe(true);
  expect(slotWrites(await writes(page))).toEqual(['put turn_based_campaign_1', 'put campaign']);
});

test('two tabs that carried the same game over: the first keeps the old text and saves, the second finds another game and writes nothing', async ({ page, context }) => {
  await store(page, { campaign: FORMAT[5], plan: PLAN });
  const second: Page = await (context as BrowserContext).newPage();
  await open(page);
  await open(second);
  await enter(page);
  await enter(second);
  await hideAndShow(page);
  await expectSaved(page.locator(SHELL));
  const first = await records(page, ALL);
  expect(first['turn_based_campaign_1']).toBe(FORMAT[5]);
  expect(isRt6(first['campaign'])).toBe(true);
  // One tick on in the second tab: the same game at the same tick would be the same text, which is no conflict (the slot's rule).
  await second.evaluate(() => (window as Window).__tevahRt?.step(1));
  await hideAndShow(second);
  await expect(second.locator(SHELL)).toHaveAttribute('data-rt-saving', 'conflict', { timeout: 30_000 });
  // The second tab wrote nothing over the first one's game, and kept no second copy.
  expect(await records(second, ALL)).toEqual(first);
  await second.close();
});

test('deleting the carried-over game is the player\'s word, behind the question that says it cannot be brought back; the plan record is left', async ({ page }) => {
  await logWrites(page);
  await store(page, { campaign: FORMAT[5], plan: PLAN });
  await open(page);
  await enter(page);
  await openFromStrip(page, 'menu');
  const menu = title(page);
  await menu.locator('[data-role="delete_saved"]').click();
  await expect(menu).toContainText(text('en', 'ui.rt.menu.delete_warning'));
  await menu.locator('[data-role="delete_saved-cancel"]').click();
  expect(await records(page, ['campaign'])).toEqual({ campaign: FORMAT[5] });
  await menu.locator('[data-role="delete_saved"]').click();
  await menu.locator('[data-role="delete_saved-confirm"]').click();
  await expect(menu.locator('[data-role="delete_saved"]')).toHaveCount(0);
  // As the controller does it (kept.ts, `keepingStores`; decision 224): a delete is the player's word with the text's token, and no
  // copy is made for it. The plan record and the kept records are not touched.
  expect(await records(page, ALL)).toEqual({ campaign: null, plan: PLAN, ...Object.fromEntries(KEPT.map((k) => [k, null])) });
  expect(slotWrites(await writes(page))).toEqual(['delete campaign']);
});

test('a game saved in real time loads again after a reload, as it was saved; the record the hook kept is left as it was', async ({ page }) => {
  const hooked = '{"formatVersion":6,"a game of the hook":true}';
  await store(page, { [HOOK]: hooked });
  await open(page);
  // Nothing stored: the title offers a new game and nothing to continue.
  await expect(title(page).locator('[data-role="continue"]')).toHaveCount(0);
  await title(page).locator('[data-role="new_game"]').click();
  await leftTitle(page);
  await readCommission(page, 'en');
  const saved = await page.evaluate(async () => {
    const hooks = (window as Window).__tevahRt;
    if (!hooks) return -1;
    while ((hooks.tick() ?? 0) < hooks.seasonTicks) {
      const result = await hooks.step(hooks.seasonTicks - (hooks.tick() ?? 0));
      if (result.ran === 0) break;
    }
    await hooks.flush();
    return hooks.tick() ?? -1;
  });
  await expectSaved(page.locator(SHELL));
  const stored = (await records(page, ['campaign']))['campaign'];
  expect(isRt6(stored)).toBe(true);
  await page.reload();
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await enter(page);
  await expect(page.locator(SHELL)).toHaveAttribute('data-rt-tick', String(saved));
  expect(await page.evaluate(() => (window as Window).__tevahRt?.controller.rtNotice())).toBeNull();
  expect(await records(page, ['campaign', HOOK, ...KEPT])).toEqual({ campaign: stored, [HOOK]: hooked, ...Object.fromEntries(KEPT.map((k) => [k, null])) });
});

test('the options stored before the switch keep loading, and stay apart from saved games', async ({ page }) => {
  // As the published turn-based game stored them: the language and the sound, one JSON text under one key of localStorage.
  const old = '{"lang":"de","sound":false}';
  await page.goto('/?nosave=1');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await page.evaluate((value) => window.localStorage.setItem('tevah.options', value), old);
  await records(page, [], { campaign: FORMAT[5] });
  await page.goto('/?still=1&quality=low');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(title(page).getByRole('heading', { level: 1 })).toHaveText(text('de', 'ui.game_title'));
  await expect(title(page).locator('[data-role="sound"]')).toHaveAttribute('aria-pressed', 'false');
  // A save writes nothing into the options, and the options write nothing into the save slot.
  await enter(page);
  await hideAndShow(page);
  await expectSaved(page.locator(SHELL));
  expect(await page.evaluate(() => window.localStorage.getItem('tevah.options'))).toBe(old);
  const kept = await records(page, ['campaign', 'turn_based_campaign_1']);
  expect(kept['turn_based_campaign_1']).toBe(FORMAT[5]);
  expect(kept['campaign']).not.toContain('"lang"');
  expect(await page.evaluate(() => Object.keys(window.localStorage))).toEqual(['tevah.options']);
});
