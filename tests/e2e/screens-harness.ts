import type { Page } from '@playwright/test';
import { openGame } from './fixtures.ts';

/**
 * Opens a side screen alone through the page's own hook: `?fixture=<name>&screen=<screen>` (`src/app/main.ts`, `src/ui/preview.ts`).
 * With `lang=xx` the page must come from the pseudo-language build: the spec selects it with `test.use({ baseURL: pseudoUrl })`.
 */
export async function openScreen(page: Page, screen: string, fixture: string, lang = 'en'): Promise<void> {
  await openGame(page, `lang=${lang}&fixture=${fixture}&screen=${screen}`);
}
