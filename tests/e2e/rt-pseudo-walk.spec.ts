import { FIXTURES } from '../../src/sim/index.ts';
import { expect, expectOnlyTranslatedText, openGame, pseudoUrl, test } from './fixtures.ts';

/**
 * The walk over every fixture, against the pseudo-language build, on the page of the game in real time (`?rt=1`, each fixture carried
 * over): the twin of `pseudo-walk.spec.ts` (step 32b), where its twin runs (every project but phone-landscape-slow and the heavy map's).
 */
test.use({ baseURL: pseudoUrl });

test('every fixture the page knows shows only translated text', async ({ page }) => {
  // Each fixture mounts the whole 3D map with its model set; the walk over all of them needs more than one page's time.
  test.slow();
  expect(FIXTURES.length).toBeGreaterThan(0);
  for (const name of FIXTURES) {
    // The lowest quality and a still map: the text on screen does not depend on either, and the walk is cheaper.
    await openGame(page, `rt=1&lang=xx&fixture=${name}&quality=low&still=1`);
    await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-ready', '1');
    await expectOnlyTranslatedText(page, `fixture ${name}`);
  }
  expect(FIXTURES.every((name) => /^[a-z0-9_]+$/.test(name))).toBe(true);
});
