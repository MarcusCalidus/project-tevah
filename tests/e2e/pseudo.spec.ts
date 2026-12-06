import { expectOnlyTranslatedText, openGame, pseudoUrl, test } from './fixtures.ts';

/**
 * "No text in code". These specs run against the pseudo-language build (see tests/e2e/ports.ts).
 * The check itself is `expectOnlyTranslatedText` (tests/e2e/pseudo-check.ts), which looks at the
 * page as it is at that moment.
 *
 * A screen added later is NOT covered automatically. A state that appears after a click, a panel, a dialog,
 * a report, is not on the page when the page is opened. Every spec that opens such a state must call
 * `expectOnlyTranslatedText(page, '<name of the state>')` once it is open, with the page in `lang=xx`
 * (open it with `openGame(page, 'lang=xx&...')`). States that a `fixture=` opens straight away are covered by
 * the walk over all fixtures in `pseudo-walk.spec.ts`.
 */
test.use({ baseURL: pseudoUrl });

test('every visible text on the title screen is a translated string', async ({ page }) => {
  await openGame(page, 'lang=xx');
  await expectOnlyTranslatedText(page, 'title screen');
});
