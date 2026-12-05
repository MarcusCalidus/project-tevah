import enUi from '../lang/en/ui.json' with { type: 'json' };
import deUi from '../lang/de/ui.json' with { type: 'json' };

/** Every English line, by key. Add each new file of `src/lang/en` here. */
const en = { ...enUi };

/** A key that has text in English. Passing any other literal to `t()` fails the type check. */
export type TextKey = keyof typeof en;

/** German entries are `[text, fingerprint of the English line it was made from]`. */
const de: Readonly<Record<TextKey, readonly string[]>> = { ...deUi };

export const english: Readonly<Record<TextKey, string>> = en;

export const german: Readonly<Record<TextKey, string>> = Object.fromEntries(
  Object.entries(de).map(([key, entry]) => [key, entry[0] ?? '']),
) as Record<TextKey, string>;
