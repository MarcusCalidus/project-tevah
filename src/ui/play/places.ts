/** What a hex or an order looks like in words. Every word is a key; this file only picks and fills. */
import { chapterAddress, contentItems } from '../../content/index.ts';
import { getLanguage, t } from '../../i18n/index.ts';
import { describeEvent, lineText, orderKey, regionNameKey, regionStateHintKey, regionStateKey, terrainKey } from '../../i18n/keys.ts';
import { getMap } from '../../sim/index.ts';
import type { GameEvent, Order, PlayerView } from '../../sim/index.ts';
import { english } from '../../i18n/catalog.ts';
import type { TextKey } from '../../i18n/index.ts';
import { contentIdOfEvent } from './logic.ts';

export function isExplored(view: PlayerView, hex: number): boolean {
  return view.explored[hex] === 1;
}

/** "Forest, Western woods", or the word for unexplored land. */
export function placeText(view: PlayerView, hex: number): string {
  const mapHex = getMap().hexes[hex];
  if (!mapHex || !isExplored(view, hex)) return t('ui.region_state.unexplored');
  return t('ui.plan.place', { terrain: t(terrainKey(mapHex.terrain)), region: t(regionNameKey(mapHex.region)) });
}

/** "Fell trees (Western woods)": what an order is, and where. */
export function orderText(view: PlayerView, order: Order): string {
  if (order.task === 'stay') return t(orderKey('stay'));
  const mapHex = getMap().hexes[order.hex];
  const place = mapHex && isExplored(view, order.hex) ? t(regionNameKey(mapHex.region)) : t('ui.region_state.unexplored');
  return t('ui.plan.order_at', { order: t(orderKey(order.task)), place });
}

export function sameOrder(a: Order | undefined, b: Order | undefined): boolean {
  return a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b);
}

export function regionTexts(view: PlayerView, hex: number): { readonly name: string; readonly state: string; readonly hint: string } | null {
  const mapHex = getMap().hexes[hex];
  if (!mapHex) return null;
  if (!isExplored(view, hex)) return { name: t('ui.region_state.unexplored'), state: t(regionStateKey('unexplored')), hint: t(regionStateHintKey('unexplored')) };
  const status = view.regions.find((region) => region.id === mapHex.region)?.status ?? 'safe';
  return { name: t(regionNameKey(mapHex.region)), state: t(regionStateKey(status)), hint: t(regionStateHintKey(status)) };
}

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

/**
 * The ids of the texts that the commission shows one at a time at the start: the opening text of each event of the first
 * turn (the commission's intro), then the instruction panels (the content ids that `report.ts` shows in the same order).
 */
export function commissionTextIds(events: readonly GameEvent[]): readonly string[] {
  return [...events.map(contentIdOfEvent), ...START_INSTRUCTIONS];
}

const isKey = (key: string): key is TextKey => key in english;

/** An instruction panel (title, text, mark, link) from the content index. */
export function instructionBlock(id: string): TextBlock | null {
  const item = contentItems.find((entry) => entry.id === id);
  const [title, body] = item?.textKeys ?? [];
  if (!item || title === undefined || body === undefined || !isKey(title) || !isKey(body)) return null;
  return { title: t(title), body: t(body), contentId: id, link: linkOf(id) };
}
