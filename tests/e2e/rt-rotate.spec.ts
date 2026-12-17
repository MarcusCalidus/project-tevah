import type { Page } from '@playwright/test';
import { expect, languages, openGame, test } from './fixtures.ts';
import { SEASON, SEED, screen, stepUntil, text } from './rt-helpers.ts';

// The page of the game in real time mounts the 3D map on every visit, and a software renderer paints slowly: the longer limit of the specs
// that open the map (playwright.config.ts). A limit is not a check. On a slow runner of CI a test of 35 to 53 seconds ran past one minute
// (step 32b, CI's third run on pull request 133).
test.describe.configure({ timeout: 120_000 });

/** The play screen of the game in real time (step 29a) on a phone held upright: only the request to turn it, and no control. */
for (const lang of languages) {
  test(`an upright phone shows only the request to turn it, in ${lang}`, async ({ page }) => {
    await page.goto(`/?rt=1&nosave=1&seed=${SEED}&lang=${lang}`);
    await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
    await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
    await expect(page.getByText(text(lang, 'ui.rotate_device'), { exact: true })).toBeVisible();
    await expect(page.locator('.rt-play')).toBeHidden();
    for (const button of await page.locator('button').all()) await expect(button).toBeHidden();
  });
}

// ---- Step 32b: the twin of rotate-screens.spec.ts and map-rotate.spec.ts under `?rt=1`. Every screen the game in real time can show is
// opened as the player opens it (a route of the address, or a button of the menu pressed from the page's script, since nothing can be
// tapped under the request), and stays hidden under the request to turn the phone.

const FIXTURES = ['start', 'midgame', 'late', 'complete'] as const;

/** Presses a control that the request to turn the phone hides (a tap cannot reach it): what it opens must stay hidden as well. */
async function press(page: Page, selector: string): Promise<void> {
  await page.locator(selector).first().evaluate((node: HTMLElement) => node.click());
}

async function openRt(page: Page, query: string): Promise<void> {
  await openGame(page, `rt=1&quality=low&${query}`);
  await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
}

for (const name of ['menu', 'notes', 'skills', 'restore', 'credits', 'complete'] as const) {
  for (const fixture of FIXTURES) {
    // The closing stands only over a finished ark.
    if (name === 'complete' && fixture !== 'complete') continue;
    test(`on an upright phone the rotate screen hides the ${name} screen from the ${fixture} fixture`, async ({ page }) => {
      const route = name === 'notes' || name === 'skills' ? `#${name}` : name === 'complete' ? '' : '#menu';
      await openRt(page, `lang=en&fixture=${fixture}${route}`);
      if (name === 'credits') await press(page, '.aside-title [data-role="credits"]');
      if (name === 'restore') await press(page, '.aside-title [data-role="restore"]');
      const root = `.aside-${name === 'menu' || name === 'credits' ? 'title' : name}`;
      await expect(page.locator(root)).toHaveCount(1);
      if (name === 'credits') await expect(page.locator('.title-credits')).toHaveCount(1);
      await expect(page.locator('.rotate-screen')).toBeVisible();
      await expect(page.locator('.aside-screen')).toBeHidden();
    });
  }
}

test("on an upright phone the rotate screen hides the failure's panel", async ({ page }) => {
  await openRt(page, 'lang=en&nosave=1&seed=12&still=1');
  // The commission is read through its button (hidden too), then the food runs out.
  for (let i = 0; i < 12 && (await page.locator('.rt-overlay .dialog[data-kind="commission"]').count()) > 0; i++) await press(page, '[data-focus="commission-next"]');
  await stepUntil(page, 'failure', 8 * SEASON);
  await expect(page.locator('.rt-overlay .dialog[data-kind="failure"]')).toHaveCount(1);
  await expect(page.locator('.rotate-screen')).toBeVisible();
  await expect(page.locator('.rt-overlay .dialog[data-kind="failure"]')).toBeHidden();
});

for (const lang of languages) {
  for (const fixture of ['start', 'design', 'midgame', 'late']) {
    test(`on an upright phone the rotate screen hides the design screen from the ${fixture} fixture, in ${lang}`, async ({ page }) => {
      await openRt(page, `lang=${lang}&fixture=${fixture}#design`);
      await expect(page.locator('.design-screen')).toHaveCount(1);
      await expect(page.locator('.rotate-screen')).toBeVisible();
      await expect(page.locator('.design-screen')).toBeHidden();
    });
  }
  for (const fixture of ['early', 'start', 'midgame', 'late', 'complete']) {
    test(`on an upright phone the rotate screen hides the play screen from the ${fixture} fixture, in ${lang}`, async ({ page }) => {
      await openRt(page, `lang=${lang}&fixture=${fixture}`);
      await expect(page.locator('.rotate-screen')).toBeVisible();
      await expect(page.locator('.rt-play')).toBeHidden();
      // The map with it (map-rotate.spec.ts's twin).
      await expect(page.locator('.map-view')).toBeHidden();
    });
  }
}
