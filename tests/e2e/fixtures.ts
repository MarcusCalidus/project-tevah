import { test as base, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface Options {
  /** CPU slow-down factor for the whole project; 1 means none. */
  cpuThrottle: number;
}

export const test = base.extend<Options>({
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
