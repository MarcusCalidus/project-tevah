/**
 * Scripture references are never split over two lines, in either language ("1 Peter 3:20", "1. Mose 6:14-16, 22", "Hebräer 11:7").
 * The content texts are the maintainer's to check as written, so nothing in them is changed: when a text is rendered, each reference
 * in it is put in a span with `white-space: nowrap` (play.css, `.ref`). The characters stay exactly as they were.
 *
 * A reference is: an optional number of the book ("1" or "1."), the book's name, chapter and verse ("6:16"), a verse range ("14-16")
 * and further verses after commas ("7:1, 4, 10").
 */
const REFERENCE = /(?:\d\.? )?[A-ZÄÖÜ][A-Za-zÄÖÜäöüß]+ \d+:\d+(?:[-–]\d+)?(?:, \d+(?:[-–]\d+)?)*/g;

export interface Piece {
  readonly text: string;
  readonly reference: boolean;
}

/** The text cut into plain stretches and references, in order; the pieces put together are the text. */
export function splitReferences(text: string): readonly Piece[] {
  const pieces: Piece[] = [];
  let from = 0;
  for (const match of text.matchAll(REFERENCE)) {
    const at = match.index ?? 0;
    if (at > from) pieces.push({ text: text.slice(from, at), reference: false });
    pieces.push({ text: match[0], reference: true });
    from = at + match[0].length;
  }
  if (from < text.length) pieces.push({ text: text.slice(from), reference: false });
  return pieces;
}

