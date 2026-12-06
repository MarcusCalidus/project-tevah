import { test as base, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { installRecorder } from './recorder.ts';
import type { Recorder } from './recorder.ts';

export interface Options {
  /** CPU slow-down factor for the whole project; 1 means none. */
  cpuThrottle: number;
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
  page: async ({ page, cpuThrottle }, use) => {
    if (cpuThrottle > 1) {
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
