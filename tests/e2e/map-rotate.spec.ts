import { expect, languages, openGame, test } from './fixtures.ts';
import { map } from './map-helpers.ts';

/** On the upright phone the rotate screen hides the map; the map's own specs do not run there (playwright.config.ts). */
for (const lang of languages) {
  test(`on an upright phone the rotate screen hides the map, in ${lang}`, async ({ page }, testInfo) => {
    expect(testInfo.project.metadata['rotateScreen']).toBe(true);
    await openGame(page, `lang=${lang}&fixture=early&quality=low`);
    await expect(map(page)).toBeHidden();
  });
}
