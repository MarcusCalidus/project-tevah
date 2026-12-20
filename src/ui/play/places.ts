/** What a hex or an order looks like in words. Every word is a key; this file only picks and fills. */
import { chapterAddress, contentItems } from '../../content/index.ts';
import { getLanguage, t } from '../../i18n/index.ts';
import { describeEvent, lineText } from '../../i18n/keys.ts';
import type { GameEvent } from '../../sim/index.ts';
import { english } from '../../i18n/catalog.ts';
import type { TextKey } from '../../i18n/index.ts';
import { contentIdOfEvent } from './logic.ts';

/** A text from the content files, as it is looked up: title, text, content id (for the mark) and the passage's address. */
export interface TextBlock {
  readonly title: string;
  readonly body: string;
  readonly contentId: string | null;
  readonly link: string | undefined;
}

/** An event, or the commission, as a text with its address and the content id of its mark. */
export function textBlockOf(event: GameEvent): TextBlock {
  const { title, body } = describeEvent(event);
  const contentId = contentIdOfEvent(event);
  return { title: lineText(title), body: lineText(body), contentId, link: linkOf(contentId) };
}

/** The address on wol.jw.org of the first passage that a content item names. */
export function linkOf(contentId: string): string | undefined {
  const reference = contentItems.find((item) => item.id === contentId)?.references[0];
  return reference ? chapterAddress(reference, getLanguage() === 'de' ? 'de' : 'en') : undefined;
}

/**
 * The instruction panels that follow the commission's intro at the start (`src/content/items.ts`: an instruction without a
 * `placement` is shown with the commission). The parts of the ark are read in the design screen, each with its own part.
 */
export const START_INSTRUCTIONS: readonly string[] = ['instruction.reason', 'instruction.household', 'instruction.animals', 'instruction.food'];

const isKey = (key: string): key is TextKey => key in english;

/** An instruction panel (title, text, mark, link) from the content index. */
export function instructionBlock(id: string): TextBlock | null {
  const item = contentItems.find((entry) => entry.id === id);
  const [title, body] = item?.textKeys ?? [];
  if (!item || title === undefined || body === undefined || !isKey(title) || !isKey(body)) return null;
  return { title: t(title), body: t(body), contentId: id, link: linkOf(id) };
}
