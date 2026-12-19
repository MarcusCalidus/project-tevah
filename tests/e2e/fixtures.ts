import { test as base, expect } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { allChecked, contentItems, isChecked } from '../../src/content/index.ts';
import type { ContentKind } from '../../src/content/index.ts';
import { installRecorder } from './recorder.ts';
import type { Recorder } from './recorder.ts';

export interface Options {
  /** CPU slow-down factor for the whole project; 1 means none. */
  cpuThrottle: number;
  /**
   * The album's recordings (step 34): `blocked` (the default) aborts every request below `/audio/music/`, so that a page fetches its
   * music index, gets no answer and plays the synthesized music, as every build did before the recordings were in the repository; a
   * test of the sound does not fetch 58 MB per page for it. `recordings` lets the page have them: music.spec.ts and music-loop.spec.ts
   * opt in with `test.use({ music: 'recordings' })` and prove on the real files that they arrive, are unpacked and play.
   */
  music: 'blocked' | 'recordings';
}

/** The address of every request for the album's recordings: what the fixture blocks unless a test opts in. */
export const MUSIC_REQUESTS = '**/audio/music/**';

/**
 * Makes the page report `gb` gigabytes of memory (`navigator.deviceMemory`), before any script of the game runs: whether the music is
 * recorded depends on it (decision 115: under 4 GB the music is synthesized), and a test must not depend on the machine it runs on.
 */
export async function reportMemory(page: Page, gb: number): Promise<void> {
  await page.addInitScript((value) => Object.defineProperty(Navigator.prototype, 'deviceMemory', { configurable: true, get: () => value }), gb);
}

/** Blocks the album's recordings in a context, as the fixture does in its own: for a test that makes a context of its own. */
export async function blockMusic(context: BrowserContext): Promise<void> {
  await context.route(MUSIC_REQUESTS, (route) => route.abort('blockedbyclient'));
}

export const test = base.extend<Options & { recorder: Recorder }>({
  /**
   * Records every text and attribute change on the page and, when the test is over, fails it if text that was
   * written in code showed up in `lang=xx` at any moment (tests/e2e/recorder.ts). It is automatic: a spec cannot forget it.
   */
  recorder: [
    async ({ page }, use) => {
      const recorder = await installRecorder(page);
      await use(recorder);
      expect(await recorder.problems(), 'text that appeared on the page and was written in code').toEqual([]);
    },
    { auto: true },
  ],
  cpuThrottle: [1, { option: true }],
  music: ['blocked', { option: true }],
  // On the context, so that a second page of the same context (saves.spec.ts) is blocked too.
  context: async ({ context, music }, use) => {
    if (music === 'blocked') await blockMusic(context);
    await use(context);
  },
  page: async ({ page, cpuThrottle }, use, testInfo) => {
    if (cpuThrottle > 1) {
      // A limit is not a check: on the slowed phone a page with a fixture takes about a minute to load on CI's software renderer
      // (step 32c's CI: 1.2 to 1.3 minutes for one fixture's test), and a test that opens several ran past its two minutes there.
      // Playwright's own measure for a slow test: three times the limit. Every expectation keeps its own limit.
      testInfo.slow();
      const session = await page.context().newCDPSession(page);
      await session.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
    }
    await use(page);
  },
});

export { expect };
export { expectOnlyTranslatedText } from './pseudo-check.ts';
export { deployedUrl, pseudoUrl } from './ports.ts';

export type Lang = 'en' | 'de';
export const languages: readonly Lang[] = ['en', 'de'];

/** The text of a key in a language, read from the translation files. */
export function text(lang: Lang, key: string): string {
  const file = resolve('src', 'lang', lang, `${key.split('.')[0]}.json`);
  const entries = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string | [string, string]>;
  const entry = entries[key];
  if (entry === undefined) throw new Error(`No ${lang} text for ${key}`);
  return typeof entry === 'string' ? entry : entry[0];
}

/** Opens the game in a language and waits until it has drawn itself. */
export async function openGame(page: Page, query: string): Promise<void> {
  await page.goto(`/?nosave=1&${query}`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
}

/**
 * A wide font on the whole page. The interface uses the system's own font, which is narrow on a Mac and wider on Linux
 * (DejaVu Sans), Android (Roboto) and Windows (Segoe UI); a layout that holds only with the narrow one overflows for those
 * players. Verdana is as wide as DejaVu Sans, and where it is missing (on Linux) DejaVu Sans stands in for it.
 */
export const WIDE_FONT_CSS = '*, *::before, *::after { font-family: Verdana, "DejaVu Sans", sans-serif !important; }';

/** Runs a check with the wide font forced on the page, and takes the font away again. */
export async function withWideFont<T>(page: Page, check: () => Promise<T>): Promise<T> {
  await page.evaluate(async (css) => {
    const style = document.createElement('style');
    style.id = 'wide-font-for-tests';
    style.textContent = css;
    document.head.append(style);
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, WIDE_FONT_CSS);
  try {
    return await check();
  } finally {
    await page.evaluate(() => document.getElementById('wide-font-for-tests')?.remove());
  }
}

/**
 * Loads a page and fails if any request goes to another host than the game's own, or if the two bundled typefaces
 * (assets/fonts/, `/fonts/...woff2`) named in `expected` were not fetched from the game's address and loaded (a face is fetched when the
 * first text in it is drawn, so a screen with no heading in view does not load the text face). `ready` waits for what the page must show.
 */
export async function expectFontsFromOwnOrigin(page: Page, query: string, expected: readonly string[], ready: () => Promise<void>): Promise<void> {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await openGame(page, query);
  await ready();
  const own = new URL(page.url()).origin;
  const foreign = requests.filter((url) => !/^(?:data|blob|about):/.test(url) && new URL(url).origin !== own);
  expect(foreign, "a request that leaves the game's own address").toEqual([]);
  expect(requests.filter((url) => /\/fonts\/.*\.woff2$/.test(url)).length, "the bundled font files were fetched from the game's address").toBeGreaterThanOrEqual(expected.length);
  const faces = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((face) => face.status === 'loaded').map((face) => face.family.replace(/"/g, ''));
  });
  for (const family of expected) expect(faces).toContain(family);
}

/**
 * How many "not yet checked" marks the content status asks for on a panel that shows these items (none given: any item of the
 * game): one if any of them is unchecked, else none. With the page hook `content=unchecked` every item is unchecked, so a test
 * that opens the page with it expects 1 whatever the recorded status is.
 */
export function markCount(ids?: readonly string[], forcedUnchecked = false): 0 | 1 {
  if (forcedUnchecked) return 1;
  return (ids === undefined ? !allChecked() : ids.some((id) => !isChecked(id))) ? 1 : 0;
}

/**
 * The id of the one content item (`src/content/items.ts`) of one of these kinds that has `shown` as one of its text lines in
 * `lang`, as the translation files give it: so a test learns which item a panel shows from what is on screen, not from the
 * code under test. The kinds are those the panel can show (an instruction and a note may share a title). Fails when no item
 * or more than one has that line.
 */
export function contentIdShowing(lang: Lang, shown: string, kinds: readonly ContentKind[]): string {
  const line = (key: string): string | undefined => {
    const file = resolve('src', 'lang', lang, `${key.startsWith('ui.') ? 'ui' : 'content'}.json`);
    const entry = (JSON.parse(readFileSync(file, 'utf8')) as Record<string, string | [string, string]>)[key];
    return typeof entry === 'string' ? entry : entry?.[0];
  };
  const wanted = shown.trim();
  const ids = contentItems.filter((item) => kinds.includes(item.kind) && item.textKeys.some((key) => line(key)?.trim() === wanted)).map((item) => item.id);
  const [id] = ids;
  if (id === undefined || ids.length > 1) throw new Error(`${ids.length === 0 ? 'No' : 'More than one'} content item of the kinds ${kinds.join(', ')} has the ${lang} line "${wanted}"${ids.length > 0 ? `: ${ids.join(', ')}` : ''}`);
  return id;
}

/** The key of the title's notice for the content status now (`forcedUnchecked`: the page was opened with `content=unchecked`). */
export function noticeKey(forcedUnchecked = false): 'ui.prototype_notice' | 'ui.prototype_notice_checked' {
  return forcedUnchecked || !allChecked() ? 'ui.prototype_notice' : 'ui.prototype_notice_checked';
}
