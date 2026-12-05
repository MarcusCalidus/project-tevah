import { expect, expectOnlyTranslatedText, openGame, pseudoUrl, test } from './fixtures.ts';

/**
 * "No text in code". These specs run against the pseudo-language build (see tests/e2e/ports.ts).
 * The check itself is `expectOnlyTranslatedText` (tests/e2e/pseudo-check.ts), which looks at the
 * page as it is at that moment.
 *
 * A screen added later is NOT covered automatically. A state that appears after a click, a panel, a dialog,
 * a report, is not on the page when the page is opened. Every spec that opens such a state must call
 * `expectOnlyTranslatedText(page, '<name of the state>')` once it is open, with the page in `lang=xx`
 * (open it with `openGame(page, 'lang=xx&...')`). States that a `fixture=` opens straight away are covered by
 * the walk over all fixtures below.
 */
test.use({ baseURL: pseudoUrl });

test('every visible text on the title screen is a translated string', async ({ page }) => {
  await openGame(page, 'lang=xx');
  await expectOnlyTranslatedText(page, 'title screen');
});

test('every fixture the page knows shows only translated text', async ({ page }) => {
  // Each fixture mounts the whole 3D map with its model set; the walk over all of them needs more than one page's time.
  test.slow();
  await openGame(page, 'lang=xx');
  const names = await page.evaluate(() => (document.documentElement.dataset['fixtures'] ?? '').split(',').filter(Boolean));
  // With no fixtures yet this walks nothing and passes; the list lives in KNOWN_FIXTURES in src/app/main.ts.
  for (const name of names) {
    await openGame(page, `lang=xx&fixture=${name}`);
    await expectOnlyTranslatedText(page, `fixture ${name}`);
  }
  expect(names.every((name) => /^[a-z0-9_]+$/.test(name))).toBe(true);
});
