import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { judge } from './text-rules.ts';

/**
 * "No text in code", checked on a page that runs in the pseudo-language (`?lang=xx`), where the i18n layer
 * marks what it produced (see tests/e2e/text-rules.ts for the rule and for what the markers mean).
 *
 * What counts as hard-coded text, per string:
 *  - A string with a marked segment may hold nothing else but white space outside the markers. So
 *    `⟦Gold⟧ 12`, `⟦Food⟧: 40` and `⟦Gold⟧ 12 ⟦logs⟧` fail: a number that belongs to a sentence goes
 *    through a template parameter, which formats it for the language. A number formatted outside a template
 *    (`formatNumber`) is bare, and fails next to a translated word.
 *  - The direct text nodes of one element are also judged joined: `el.append(t(k), ': ', '12')` reads
 *    "Gold: 12" and fails, though each node alone looks fine.
 *  - A string with no marked segment may be made only of digits, punctuation, math signs, currency signs and
 *    the degree sign: "12", "3 / 5", "+2", "−4", "×3", "50%", "€", "°". That is a count in its own element or
 *    a separator in its own element. Any letter (in any script), emoji or pictograph needs a translation.
 *  - A value that code passes into a template as a parameter is not marked, so it is found.
 *
 * What is looked at: every visible text node (also inside open shadow roots), the attributes that the
 * browser or a screen reader presents as text, the text of elements that `aria-labelledby` and
 * `aria-describedby` point to (also hidden ones) and of the `<label>`s of a control, the `value` of
 * buttons, inputs and text areas, the `label` of options, the document title, and the computed `content`
 * of `::before`, `::after` and `::marker`, and a `list-style-type` that is a string. A submit, reset or
 * file input shows the browser's own default text and is refused. Visibility follows the computed style:
 * a child with `visibility: visible` inside a `visibility: hidden` parent is visible.
 *
 * Text that appears later in a state (a toast, delayed text) is caught by the recorder that the shared
 * fixture installs in every test (tests/e2e/recorder.ts).
 *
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

interface Collected {
  items: { where: string; value: string }[];
  /** Things that are wrong without looking at a string, such as a button that shows the browser's own text. */
  forced: string[];
}

/** Runs in the page. It must not use anything from outside its own body. */
async function collect(page: Page): Promise<Collected> {
  return page.evaluate(() => {
    const result: Collected = { items: [], forced: [] };
    const check = (where: string, value: string | null | undefined) => {
      if (value && value.trim()) result.items.push({ where, value });
    };

    /** The nearest ancestor that has a box of its own ("display: contents" has none). */
    const boxOwner = (el: Element): Element => {
      let node: Element = el;
      while (getComputedStyle(node).display === 'contents' && node.parentElement) node = node.parentElement;
      return node;
    };
    const isVisible = (el: Element): boolean => {
      // `visibility` is inherited and a child may turn it back on, so only the element's own value counts.
      const own = getComputedStyle(el).visibility;
      if (own === 'hidden' || own === 'collapse') return false;
      for (let node: Element | null = el; node; node = node.parentElement ?? ((node.getRootNode() as ShadowRoot).host ?? null)) {
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.opacity === '0') return false;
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
    const unquote = (quoted: string): string[] => [...quoted.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((match) => (match[1] ?? '').replace(/\\(.)/g, '$1'));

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
        // The direct text nodes of one element, together: they read as one line.
        const direct = [...el.childNodes].filter((child): child is Text => child.nodeType === Node.TEXT_NODE);
        if (direct.length > 1 && !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'OPTION', 'OPTGROUP'].includes(el.tagName)) {
          check('text (direct text nodes together)', direct.map((child) => child.data).join(''));
        }
        for (const name of attributes) check(name, el.getAttribute(name));
        if (el instanceof HTMLButtonElement) check('button value', el.getAttribute('value'));
        if (el instanceof HTMLInputElement) {
          if (valueTypes.includes(el.type)) check(`input ${el.type} value`, el.value);
          // The browser shows its own text ("Submit", "Reset", "Choose file"), which no translation controls.
          if ((el.type === 'submit' || el.type === 'reset') && !el.hasAttribute('value')) {
            result.forced.push(`input ${el.type} without a value: the browser shows its own default text`);
          }
          if (el.type === 'file') result.forced.push('input file: the browser shows its own text');
        }
        if (el instanceof HTMLTextAreaElement) check('textarea value', el.value);
        // Names and descriptions that come from another element count even when that element is hidden.
        const rootNode = el.getRootNode() as Document | ShadowRoot;
        for (const attribute of ['aria-labelledby', 'aria-describedby']) {
          for (const id of (el.getAttribute(attribute) ?? '').split(/\s+/).filter(Boolean)) {
            const target = rootNode.getElementById(id);
            if (!target) continue;
            check(`${attribute} -> #${id} text`, target.textContent);
            check(`${attribute} -> #${id} aria-label`, target.getAttribute('aria-label'));
          }
        }
        const labels = (el as HTMLInputElement).labels;
        if (labels) for (const label of labels) check('label for a control', label.textContent);
        for (const pseudo of ['::before', '::after', '::marker'] as const) {
          const style = getComputedStyle(el, pseudo);
          if (style.display === 'none' || style.content === 'none' || style.content === 'normal') continue;
          for (const value of unquote(style.content)) check(`${el.localName}${pseudo} content`, value);
        }
        const listStyle = getComputedStyle(el);
        if (listStyle.display === 'list-item') for (const value of unquote(listStyle.listStyleType)) check(`${el.localName} list-style-type`, value);
      }
    }
    check('document title', document.title);
    return result;
  });
}

/** Judges the strings of a page now. */
export async function findUntranslatedText(page: Page): Promise<PseudoResult> {
  const { items, forced } = await collect(page);
  const bad = [...forced];
  let marked = 0;
  for (const { where, value } of items) {
    const verdict = judge(value);
    if (verdict.marked) marked++;
    if (verdict.problem) bad.push(`${where}: ${JSON.stringify(value)}  (${verdict.problem})`);
  }
  return { bad, seen: items.length, marked };
}

/**
 * Call this after every state a test opens (a panel, a dialog, a report, a fixture) while the page runs in
 * `lang=xx`. It fails if any visible text, or any text the page presents, is not marked as translated.
 * `state` names the state in the failure message. (Text that comes and goes between two calls is caught
 * by the recorder that every test has: tests/e2e/recorder.ts.)
 */
export async function expectOnlyTranslatedText(page: Page, state: string): Promise<void> {
  const result = await findUntranslatedText(page);
  expect(result.marked, `${state}: the page should show some translated text, is it running in lang=xx?`).toBeGreaterThan(0);
  expect(result.bad, `${state}: text that was written in code`).toEqual([]);
}
