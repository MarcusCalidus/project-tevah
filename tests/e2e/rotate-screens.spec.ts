import { expect, languages, openGame, test } from './fixtures.ts';
import { openScreen } from './screens-harness.ts';

/**
 * A phone held upright shows only the request to turn it (CONTRIBUTING section 4). Runs in phone-portrait only
 * (playwright.config.ts): the specs of the play screen, the side screens and the design screen do not run there, and
 * this spec asserts for each of their entry points that the screen is hidden and the request is shown.
 */
const SCREENS = ['title', 'credits', 'menu', 'notes', 'skills', 'failure', 'complete', 'restore'] as const;
const FIXTURES = ['start', 'midgame', 'late', 'complete'] as const;

for (const screen of SCREENS) {
  for (const fixture of FIXTURES) {
    test(`on an upright phone the rotate screen hides the ${screen} screen from the ${fixture} fixture`, async ({ page }) => {
      await openScreen(page, screen, fixture);
      await expect(page.locator('.rotate-screen')).toBeVisible();
      await expect(page.locator('.aside-screen')).toBeHidden();
    });
  }
}

for (const lang of languages) {
  for (const fixture of ['start', 'design', 'midgame', 'late']) {
    test(`on an upright phone the rotate screen hides the design screen from the ${fixture} fixture, in ${lang}`, async ({ page }) => {
      await openGame(page, `lang=${lang}&fixture=${fixture}&screen=design`);
      await expect(page.locator('.rotate-screen')).toBeVisible();
      await expect(page.locator('.design-screen')).toBeHidden();
    });
  }
  for (const fixture of ['early', 'start', 'midgame', 'late', 'complete']) {
    test(`on an upright phone the rotate screen hides the play screen from the ${fixture} fixture, in ${lang}`, async ({ page }) => {
      await openGame(page, `lang=${lang}&fixture=${fixture}&quality=low`);
      await expect(page.locator('.rotate-screen')).toBeVisible();
      await expect(page.locator('.play-screen')).toBeHidden();
    });
  }
}
