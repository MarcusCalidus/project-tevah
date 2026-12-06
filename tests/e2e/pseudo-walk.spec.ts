import { expect, expectOnlyTranslatedText, openGame, pseudoUrl, test } from './fixtures.ts';

/**
 * The walk over every fixture the page knows, against the pseudo-language build (see pseudo.spec.ts for the
 * rule and tests/e2e/ports.ts). Runs in every project but phone-landscape-slow, which has the viewport of
 * phone-landscape: which text is shown does not depend on the processor's speed (decided by the lead,
 * docs/development.md). The narrow and upright layout projects keep it: a label may be visible only there.
 */
test.use({ baseURL: pseudoUrl });

test('every fixture the page knows shows only translated text', async ({ page }) => {
  // Each fixture mounts the whole 3D map with its model set; the walk over all of them needs more than one page's time.
  test.slow();
  await openGame(page, 'lang=xx');
  const names = await page.evaluate(() => (document.documentElement.dataset['fixtures'] ?? '').split(',').filter(Boolean));
  // With no fixtures yet this walks nothing and passes; the list lives in KNOWN_FIXTURES in src/app/main.ts.
  for (const name of names) {
    // The lowest quality and a still map: the text on screen does not depend on either, and the walk is cheaper.
    await openGame(page, `lang=xx&fixture=${name}&quality=low&still=1`);
    await expectOnlyTranslatedText(page, `fixture ${name}`);
  }
  expect(names.every((name) => /^[a-z0-9_]+$/.test(name))).toBe(true);
});
