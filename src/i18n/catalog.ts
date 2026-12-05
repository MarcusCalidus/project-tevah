import enContent from '../lang/en/content.json' with { type: 'json' };
import enUi from '../lang/en/ui.json' with { type: 'json' };
import deContent from '../lang/de/content.json' with { type: 'json' };
import deUi from '../lang/de/ui.json' with { type: 'json' };

/** Every English line, by key. Add each new file of `src/lang/en` here. */
const en = { ...enUi, ...enContent };

/** A key that has text in English. Passing any other literal to `t()` fails the type check. */
export type TextKey = keyof typeof en;

/**
 * German entries are `[text, fingerprint of the English line it was made from]`. A key can be missing here
 * for a while after an English line was added; `npm run strings` fails on it, and `t()` shows the English line.
 */
const de: Readonly<Partial<Record<TextKey, readonly string[]>>> = { ...deUi, ...deContent };

export const english: Readonly<Record<TextKey, string>> = en;

export const german: Readonly<Partial<Record<TextKey, string>>> = Object.fromEntries(
  Object.entries(de).map(([key, entry]) => [key, entry?.[0] ?? '']),
) as Partial<Record<TextKey, string>>;
