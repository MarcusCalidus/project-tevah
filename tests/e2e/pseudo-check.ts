import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * "No text in code", checked on a page that runs in the pseudo-language (`?lang=xx`), where
 * every looked-up string comes wrapped in the markers ⟦ ⟧.
 *
 * What counts as hard-coded text: whatever is left of a visible string after every marked
 * segment (also nested ones) is removed, if it holds a letter or a marker or anything that is not
 * white space, a digit, punctuation, a math sign (such as + − × ÷ = < >), a currency sign or the
 * degree sign. So these are allowed without markers, because they are not words and need no
 * translation: "12", "3 / 5", "+2", "−4", "×3", "50%", "€", "°". These are not: any letter
 * (in any script), an emoji or pictograph, a letter-like symbol. A number that sits next to a
 * word must be part of the translated line (a template with a placeholder), not glued on in code.
 *
 * What is looked at: every visible text node (also inside open shadow roots), the attributes that
 * the browser or a screen reader presents as text, the `value` of buttons and inputs, the `label` of
 * options, the document title, and the computed `content` of `::before` and `::after`.
 * Not covered: pixels (text on the map canvas is kept out of the code by the ESLint rule
 * `tevah/no-canvas-text`) and text inside the browser's own interface.
 */

export interface PseudoResult {
  /** What was found that is not translated text, one line each. */
  readonly bad: string[];
  /** How many strings were looked at. */
  readonly seen: number;
  /** How many of them carried the markers. */
  readonly marked: number;
}

/** Runs in the page. It must not use anything from outside its own body. */
export async function findUntranslatedText(page: Page): Promise<PseudoResult> {
  return page.evaluate(() => {
    const open = '⟦';
    const close = '⟧';
    const innermost = /⟦[^⟦⟧]*⟧/g;
    const allowedLeftover = /^[\s\p{N}\p{P}\p{Sm}\p{Sc}°]*$/u;
    const result: { bad: string[]; seen: number; marked: number } = { bad: [], seen: 0, marked: 0 };

    const check = (where: string, value: string | null | undefined) => {
      if (!value || !value.trim()) return;
      result.seen++;
      let rest = value;
      for (let previous = ''; previous !== rest; ) {
        previous = rest;
        rest = rest.replace(innermost, '');
      }
      if (rest !== value) result.marked++;
      // Markers left over mean an unbalanced marker; either way the string is not clean.
      if (rest.includes(open) || rest.includes(close) || !allowedLeftover.test(rest)) {
        result.bad.push(`${where}: ${JSON.stringify(value)}  (not translated: ${JSON.stringify(rest.trim())})`);
      }
    };

    /** The nearest ancestor that has a box of its own ("display: contents" has none). */
    const boxOwner = (el: Element): Element => {
      let node: Element = el;
      while (getComputedStyle(node).display === 'contents' && node.parentElement) node = node.parentElement;
      return node;
    };
    const isVisible = (el: Element): boolean => {
      for (let node: Element | null = el; node; node = node.parentElement ?? ((node.getRootNode() as ShadowRoot).host ?? null)) {
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      }
      const rect = boxOwner(el).getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const roots: (Document | ShadowRoot)[] = [document];
    for (let i = 0; i < roots.length; i++) {
      for (const el of (roots[i] as Document | ShadowRoot).querySelectorAll('*')) {
        if (el.shadowRoot) roots.push(el.shadowRoot);
      }
    }

    const attributes = ['aria-label', 'title', 'alt', 'placeholder', 'aria-description', 'aria-placeholder', 'aria-valuetext', 'aria-roledescription'];
    const valueTypes = ['button', 'submit', 'reset', 'text', 'search', 'email', 'url', 'tel'];

    for (const root of roots) {
      const walker = document.createTreeWalker(root === document ? document.body : root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!parent || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(parent.tagName)) continue;
        if (parent.closest('svg') && ['title', 'desc'].includes(parent.localName)) continue; // handled below
        if (parent.tagName === 'OPTION' || parent.tagName === 'OPTGROUP') {
          const select = parent.closest('select');
          if (select && isVisible(select)) check('option text', node.textContent);
          continue;
        }
        if (isVisible(parent)) check('text', node.textContent);
      }
      for (const el of root.querySelectorAll('*')) {
        const svgTitle = el.closest('svg') && ['title', 'desc'].includes(el.localName);
        const shown = svgTitle ? isVisible(el.closest('svg') as Element) : isVisible(el);
        if (svgTitle) check(`svg ${el.localName}`, el.textContent);
        if (el.tagName === 'OPTION') {
          const select = el.closest('select');
          if (select && isVisible(select)) check('option label', el.getAttribute('label'));
          continue;
        }
        if (!shown) continue;
        for (const name of attributes) check(name, el.getAttribute(name));
        if (el instanceof HTMLButtonElement) check('button value', el.getAttribute('value'));
        if (el instanceof HTMLInputElement && valueTypes.includes(el.type)) check(`input ${el.type} value`, el.value);
        for (const pseudo of ['::before', '::after'] as const) {
          const style = getComputedStyle(el, pseudo);
          if (style.display === 'none' || style.content === 'none' || style.content === 'normal') continue;
          for (const match of style.content.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
            check(`${el.localName}${pseudo} content`, (match[1] ?? '').replace(/\\(.)/g, '$1'));
          }
        }
      }
    }
    check('document title', document.title);
    return result;
  });
}

/**
 * Call this after every state a test opens (a panel, a dialog, a report, a fixture) while the page runs in
 * `lang=xx`. It fails if any visible text, or any text the page presents, is not marked as translated.
 * `state` names the state in the failure message.
 */
export async function expectOnlyTranslatedText(page: Page, state: string): Promise<void> {
  const result = await findUntranslatedText(page);
  expect(result.marked, `${state}: the page should show some translated text, is it running in lang=xx?`).toBeGreaterThan(0);
  expect(result.bad, `${state}: text that was written in code`).toEqual([]);
}
