import { t } from '../../i18n/index.ts';
import { sectionKey } from '../../i18n/keys.ts';
import type { TextKey } from '../../i18n/index.ts';
import type { SectionId } from '../../sim/index.ts';

/**
 * A line that names the design parts still to be set before the stage that waits can be worked on: one part, or two (the hull's
 * frame waits for the hull and the entrance, decision 91). `keys` holds the line's key for one part and for two. Null when none is missing.
 */
export function missingLine(missing: readonly SectionId[], keys: { readonly one: TextKey; readonly two: TextKey }, extra: Readonly<Record<string, string | number>> = {}): string | null {
  const [first, second] = missing;
  if (first === undefined) return null;
  if (second === undefined) return t(keys.one, { ...extra, part: t(sectionKey(first)), section: t(sectionKey(first)) });
  return t(keys.two, { ...extra, first: t(sectionKey(first)), second: t(sectionKey(second)) });
}
