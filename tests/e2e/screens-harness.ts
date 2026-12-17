import type { Page } from '@playwright/test';
import { openGame, withWideFont } from './fixtures.ts';

/**
 * Opens a side screen alone through the page's own hook: `?fixture=<name>&screen=<screen>` (`src/app/main.ts`, `src/ui/preview.ts`).
 * With `lang=xx` the page must come from the pseudo-language build: the spec selects it with `test.use({ baseURL: pseudoUrl })`.
 */
export async function openScreen(page: Page, screen: string, fixture: string, lang = 'en'): Promise<void> {
  await openGame(page, `lang=${lang}&fixture=${fixture}&screen=${screen}`);
}

/** Problems with the box model of what is on the page now. */
export async function measureLayout(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) out.push(`page scrolls sideways: ${root.scrollWidth} > ${root.clientWidth}`);
    if (root.scrollHeight > root.clientHeight) out.push(`page scrolls: ${root.scrollHeight} > ${root.clientHeight}`);
    for (const node of document.querySelectorAll<HTMLElement>('.aside-screen *')) {
      if (node.closest('svg')) continue;
      if (node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX === 'visible' && node.clientWidth > 0) out.push(`${node.className || node.tagName} is wider than its box: ${node.scrollWidth} > ${node.clientWidth}`);
      const r = node.getBoundingClientRect();
      if (r.width > 0 && (r.right > window.innerWidth + 0.5 || r.left < -0.5)) out.push(`${node.className || node.tagName} is outside the window sideways`);
    }
    for (const node of document.querySelectorAll<HTMLElement>('.aside-screen button, .aside-screen a')) {
      const r = node.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.width < 44 || r.height < 44) out.push(`${node.className} is ${Math.round(r.width)} x ${Math.round(r.height)}`);
    }
    return out;
  });
}

/** The same with the system's own font and with a wide one (Linux, Android and Windows have wider fonts than a Mac). */
export async function layoutProblems(page: Page): Promise<string[]> {
  const narrow = await measureLayout(page);
  const wide = await withWideFont(page, () => measureLayout(page));
  return [...narrow, ...wide.map((problem) => `wide font: ${problem}`)];
}
