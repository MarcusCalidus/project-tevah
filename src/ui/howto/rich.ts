/**
 * A line with names of the game's own buttons and panels in it, drawn with each name in bold. The line is a template with named
 * placeholders (`{pause}`); each placeholder is filled with the name that its key has, so that the words and the button never differ.
 * The names go through the template between two private marks, which split the finished line again into text and names.
 */
import { t } from '../../i18n/index.ts';
import type { TextKey } from '../../i18n/index.ts';

const OPEN = '\u0001';
const CLOSE = '\u0002';

/** The pieces of a line: plain text, and names (true). */
export function linePieces(key: TextKey, names: Readonly<Record<string, TextKey>> = {}): { readonly text: string; readonly name: boolean }[] {
  const params: Record<string, string> = {};
  for (const [placeholder, nameKey] of Object.entries(names)) params[placeholder] = `${OPEN}${t(nameKey)}${CLOSE}`;
  const pieces: { text: string; name: boolean }[] = [];
  for (const part of t(key, params).split(OPEN)) {
    const end = part.indexOf(CLOSE);
    if (end < 0) {
      if (part !== '') pieces.push({ text: part, name: false });
      continue;
    }
    pieces.push({ text: part.slice(0, end), name: true });
    if (end + 1 < part.length) pieces.push({ text: part.slice(end + 1), name: false });
  }
  return pieces;
}

/** Puts the line into `node`: text nodes and `<strong>` for the names. */
export function fillLine(node: HTMLElement, key: TextKey, names?: Readonly<Record<string, TextKey>>): HTMLElement {
  for (const piece of linePieces(key, names)) {
    if (piece.name) {
      const strong = document.createElement('strong');
      strong.className = 'howto-name';
      strong.textContent = piece.text;
      node.append(strong);
    } else node.append(piece.text);
  }
  return node;
}
