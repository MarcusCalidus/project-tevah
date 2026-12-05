import { formatNumber, t } from '../i18n/index.ts';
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
