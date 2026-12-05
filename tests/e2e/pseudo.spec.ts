import { expect, openGame, test } from './fixtures.ts';

/**
 * "No text in code": in the pseudo-language every looked-up string is wrapped in the markers,
 * so any visible text on the page without them was written in code. The check walks the whole
 * page, so screens added later are covered without changing it.
 */
test('every visible text is wrapped in the pseudo-language markers', async ({ page }) => {
  await openGame(page, 'lang=xx');

  const unwrapped = await page.evaluate(() => {
    const open = '⟦';
    const close = '⟧';
    const wrapped = (s: string) => s.startsWith(open) && s.endsWith(close);
    const isVisible = (el: Element): boolean => {
      for (let node: Element | null = el; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const bad: string[] = [];
    let seen = 0;

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const value = (node.textContent ?? '').trim();
      const parent = node.parentElement;
      if (!value || !parent || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(parent.tagName)) continue;
      if (!isVisible(parent)) continue;
      seen++;
      if (!wrapped(value)) bad.push(`text: ${value}`);
    }
    for (const el of document.body.querySelectorAll('*')) {
      if (!isVisible(el)) continue;
      for (const attr of ['aria-label', 'title', 'alt', 'placeholder']) {
        const value = el.getAttribute(attr);
        if (value) {
          seen++;
          if (!wrapped(value)) bad.push(`${attr}: ${value}`);
        }
      }
    }
    if (!wrapped(document.title)) bad.push(`document title: ${document.title}`);
    return { bad, seen };
  });

  expect(unwrapped.seen, 'the page should show some text').toBeGreaterThan(0);
  expect(unwrapped.bad).toEqual([]);
});
