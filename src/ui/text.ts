import { formatNumber, isMarked, t } from '../i18n/index.ts';
import type { Params, TextKey } from '../i18n/index.ts';

/**
 * Sets the text of an element from a translation key. Everything that `t()` returns, the markers of the
 * pseudo-language included, goes into the element unchanged.
 */
export function label(element: Element, key: TextKey, params?: Params): void {
  element.textContent = t(key, params);
}

/**
 * A number that stands alone in its own element, in the current language's format ("1.234,5" or "1,234.5").
 * A number that belongs to a sentence goes through a template parameter instead, never glued on in code.
 */
export function number(value: number): string {
  return formatNumber(value);
}

/** A word with a hyphen inside it ("turn-based"), with whatever stands round it up to the spaces. */
const HYPHENATED = /^\S*\p{L}-\p{L}\S*$/u;

/**
 * Sets an element's text so that no word with a hyphen inside it ("turn-based") is broken over two lines at its hyphen: each such word
 * stands in a `.word-whole` span that does not wrap (style.css), and the rest stays plain text, so the element's `textContent` is the
 * line as it is. A short line breaks between words only (step 32b); the box gives a whole word room on the next line. Does nothing
 * when the element already says the line. (The pseudo-language marks every text with brackets that must stay in one piece; it is not
 * played, so such a line is set as it is, as `wrapReferences` leaves it.)
 */
export function setWordsWhole(element: Element, text: string): void {
  if (element.textContent === text) return;
  if (isMarked(text)) {
    element.textContent = text;
    return;
  }
  const nodes: (Node | string)[] = [];
  let plain = '';
  for (const part of text.split(/(\s+)/)) {
    if (part !== '' && HYPHENATED.test(part)) {
      if (plain) nodes.push(plain);
      plain = '';
      const whole = document.createElement('span');
      whole.className = 'word-whole';
      whole.textContent = part;
      nodes.push(whole);
    } else plain += part;
  }
  if (plain) nodes.push(plain);
  element.replaceChildren(...nodes);
}
