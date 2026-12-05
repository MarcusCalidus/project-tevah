/**
 * The rule that decides whether one string, as it appears on screen in the pseudo-language, came from the
 * translation files. Pure: it is used by the page walk (tests/e2e/pseudo-check.ts), by the recorder of
 * text that appears later (tests/e2e/recorder.ts) and by unit tests.
 *
 * What the i18n layer produces in `lang=xx` (src/i18n/index.ts):
 *  - the literal parts of a looked-up template are wrapped in ⟦ ⟧;
 *  - a value that came from `t()` is a marked segment of its own;
 *  - a number that is filled into a template inside `t()` is wrapped in ⟪ ⟫ (a number formatted outside a
 *    template is bare, so it fails next to a translated word);
 *  - a string that code passed in, or wrote itself, has no marker.
 *
 * The rule:
 *  1. Remove every marked segment (nested ones too). A ⟪ ⟫ segment must hold a number (ASCII digits and separators).
 *  2. If anything was removed, only white space may be left. A number or a sign next to a translated
 *     word is a line put together in code, with its word order fixed there (CONTRIBUTING section 8);
 *     it belongs in a template parameter.
 *  3. If nothing was removed, the string may still be made only of digits, punctuation, math signs,
 *     currency signs and the degree sign: a count in its own element, a separator in its own element.
 *     Any letter, emoji or other symbol must come from a translation.
 */

export const OPEN = '⟦';
export const CLOSE = '⟧';
export const NUM_OPEN = '⟪';
export const NUM_CLOSE = '⟫';

const text = /⟦[^⟦⟧⟪⟫]*⟧/g;
const number = /⟪([^⟦⟧⟪⟫]*)⟫/g;
/** A number from `Intl.NumberFormat` of en and de: ASCII digits, the separators `.` `,`, a minus, and spaces. */
const numberContent = /^[\s\u00a0\u202f.,'\-\u2212]*[0-9][\s\u00a0\u202f.,'0-9\-\u2212]*$/;
const bareLeftover = /^[\s\p{N}\p{P}\p{Sm}\p{Sc}°]*$/u;

export interface Verdict {
  /** The string held at least one marked segment. */
  readonly marked: boolean;
  /** Why the string is not clean; undefined when it is. */
  readonly problem?: string;
}

export function judge(value: string): Verdict {
  let rest = value;
  let badNumber: string | undefined;
  for (let previous = ''; previous !== rest; ) {
    previous = rest;
    rest = rest.replace(text, '').replace(number, (_whole, inner: string) => {
      if (!numberContent.test(inner)) badNumber = inner;
      return '';
    });
  }
  const marked = rest !== value;
  if (badNumber !== undefined) return { marked, problem: `the number markers hold something that is not a number: ${JSON.stringify(badNumber)}` };
  if ([OPEN, CLOSE, NUM_OPEN, NUM_CLOSE].some((mark) => rest.includes(mark))) {
    return { marked, problem: `unbalanced marker, left over: ${JSON.stringify(rest.trim())}` };
  }
  if (marked) {
    return rest.trim() === '' ? { marked } : { marked, problem: `text outside the markers: ${JSON.stringify(rest.trim())}` };
  }
  return bareLeftover.test(rest) ? { marked } : { marked, problem: `not translated: ${JSON.stringify(rest.trim())}` };
}
