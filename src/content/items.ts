export type ContentKind = 'instruction' | 'event' | 'response' | 'worship' | 'note';

export interface ContentItem {
  /** Unique id, for example `event.lamech_death`. */
  readonly id: string;
  readonly kind: ContentKind;
  /** Keys in `src/lang` whose text belongs to this item. */
  readonly textKeys: readonly string[];
  /** Scripture references, written in the form of the English Study Edition. */
  readonly references: readonly string[];
}

/** Every content item of the game. Empty until the first events and texts exist. */
export const contentItems: readonly ContentItem[] = [];
