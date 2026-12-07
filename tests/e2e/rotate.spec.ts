import { expect, languages, noticeKey, openGame, test, text } from './fixtures.ts';

for (const lang of languages) {
  test(`rotate screen matches the orientation in ${lang}`, async ({ page }, testInfo) => {
    const rotateScreen = testInfo.project.metadata['rotateScreen'] === true;
    await openGame(page, `lang=${lang}`);
    const rotate = page.getByText(text(lang, 'ui.rotate_device'), { exact: true });
    const title = page.getByRole('heading', { level: 1 });
    if (rotateScreen) {
      await expect(rotate).toBeVisible();
      await expect(title).toBeHidden();
      await expect(page.getByText(text(lang, noticeKey()), { exact: true })).toBeHidden();
      await expect(page.locator('button').first()).toBeHidden();
    } else {
      await expect(rotate).toBeHidden();
      await expect(title).toBeVisible();
    }
  });
}
