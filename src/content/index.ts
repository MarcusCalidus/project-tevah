import { contentItems } from './items.ts';
import status from './status.json' with { type: 'json' };

export type { ContentItem, ContentKind } from './items.ts';
export { contentItems } from './items.ts';
export type { LinkLanguage } from './links.ts';
export { chapterAddress } from './links.ts';

const recorded: ReadonlySet<string> = new Set<string>(status.checked);
let checked: ReadonlySet<string> = recorded;

/** True once the maintainer has cleared the item in `docs/content-check.md` (written by `npm run content:sync`). */
export function isChecked(id: string): boolean {
  return checked.has(id);
}

/** True when every item of the content index is cleared; the title then drops the sentence about unchecked content. */
export function allChecked(): boolean {
  return contentItems.every((item) => checked.has(item.id));
}

/**
 * For tests only (the page hook `content=unchecked`, `src/app/main.ts`; unit tests): treats every item as not yet checked
 * (`'none'`), or goes back to the recorded status (`'recorded'`). The recorded status in `status.json` is never changed.
 */
export function forceChecked(state: 'none' | 'recorded'): void {
  checked = state === 'none' ? new Set<string>() : recorded;
}
