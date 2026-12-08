import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { RtControllerAction } from '../../src/app/rt-interface.ts';
import type { RtHooks } from '../../src/app/rt/page.ts';
import { expect } from './fixtures.ts';
import type { Lang } from './fixtures.ts';

/** Helpers of the browser tests of the play screen of the game in real time (rt-play, rt-play-compact, rt-rotate). */

export type Window = { __tevahRt?: RtHooks };
export const SEED = 12;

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
    const button = dialog.locator('.sheet-foot .btn-primary');
    const label = (await button.textContent()) ?? '';
    await button.click();
    if (label === close) break;
  }
  await expect(dialog).toHaveCount(0);
}

/** Closes every panel of an event that paused the game (with its own button), so that the screen can be used. */
export async function closeEvents(page: Page): Promise<void> {
  const open = panel(page, 'event');
  for (let i = 0; i < 10 && (await open.count()) > 0; i++) await open.locator('.sheet-foot .btn-primary').click();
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

export async function dispatch(page: Page, action: RtControllerAction): Promise<unknown> {
  return page.evaluate((a) => (window as Window).__tevahRt?.dispatch(a), action);
}

/** Closes the panel of a pause with its own button; the game stays paused. */
export async function closePanel(page: Page, kind: string): Promise<void> {
  await panel(page, kind).locator('.sheet-foot .btn-primary').click();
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
