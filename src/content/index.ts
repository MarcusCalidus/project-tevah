import status from './status.json' with { type: 'json' };

export type { ContentItem, ContentKind } from './items.ts';
export { contentItems } from './items.ts';
export type { LinkLanguage } from './links.ts';
export { chapterAddress } from './links.ts';

const checked: ReadonlySet<string> = new Set<string>(status.checked);

/** True once the maintainer has cleared the item in `docs/content-check.md` (written by `npm run content:sync`). */
export function isChecked(id: string): boolean {
  return checked.has(id);
}
