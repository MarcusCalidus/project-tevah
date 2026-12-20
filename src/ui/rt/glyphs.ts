/**
 * The few line pictures the screen of the game in real time adds to those of the turn-based screen (`../play/glyphs.ts`, reused), drawn
 * the same way: SVG in the text's colour. CONTRIBUTING section 3: the pause sign is two upright bars side by side that never touch; the
 * resume sign a plain triangle; the sign for "cut off" two short strokes of a way with a gap between them, on one line; the sign for
 * danger a small solid diamond. No line crosses another.
 */
import { svg } from '../dom.ts';

const wrap = (inner: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" class="glyph">${inner}</svg>`;

const RT_GLYPHS = {
  pause: wrap('<rect x="6.5" y="5" width="3.8" height="14" rx="1.6" class="glyph-fill"/><rect x="13.7" y="5" width="3.8" height="14" rx="1.6" class="glyph-fill"/>'),
  resume: wrap('<path d="M8 5.2 L18.5 12 L8 18.8 Z" class="glyph-fill"/>'),
  cut_off: wrap('<path d="M3.5 15.5 L9 11.5"/><path d="M15 8.5 L20.5 4.5"/>'),
  danger: wrap('<path d="M12 4 L20 12 L12 20 L4 12 Z" class="glyph-fill"/>'),
  // What a member is doing (activity.ts): without work a single short dash; waiting two short upright bars; resting a figure lying down;
  // a worship evening three figures side by side; comforting a larger figure and a smaller one close together; talking two bubbles, one
  // lower than the other, that do not touch. Faces are not drawn, and nobody holds a book, a light or a thing to be awarded.
  no_work: wrap('<path d="M7 12 H17"/>'),
  // Three dots in a row, not two upright bars: those are the pause sign of the time bar, and a member who waits is not the game paused.
  waits: wrap('<circle cx="6.5" cy="12" r="1.8" class="glyph-fill"/><circle cx="12" cy="12" r="1.8" class="glyph-fill"/><circle cx="17.5" cy="12" r="1.8" class="glyph-fill"/>'),
  rest: wrap('<rect x="3" y="14" width="18" height="4.5" rx="2.2" class="glyph-fill"/><circle cx="7.5" cy="9.5" r="2.6" class="glyph-fill"/>'),
  worship: wrap(
    '<circle cx="5.5" cy="7" r="2" class="glyph-fill"/><rect x="3.3" y="11" width="4.4" height="9" rx="2.2" class="glyph-fill"/>' +
      '<circle cx="12" cy="6" r="2.2" class="glyph-fill"/><rect x="9.6" y="10.2" width="4.8" height="9.8" rx="2.4" class="glyph-fill"/>' +
      '<circle cx="18.5" cy="7" r="2" class="glyph-fill"/><rect x="16.3" y="11" width="4.4" height="9" rx="2.2" class="glyph-fill"/>',
  ),
  comfort: wrap(
    '<circle cx="8" cy="6.5" r="2.5" class="glyph-fill"/><rect x="5" y="10.5" width="6" height="10" rx="3" class="glyph-fill"/>' +
      '<circle cx="17" cy="11" r="2" class="glyph-fill"/><rect x="14.6" y="14.5" width="4.8" height="6" rx="2.4" class="glyph-fill"/>' +
      '<path d="M11 13 Q12.8 12 14.2 13.6"/>',
  ),
  talk: wrap('<rect x="3" y="4" width="11" height="7" rx="3.2"/><rect x="10" y="13" width="11" height="7" rx="3.2" class="glyph-fill"/>'),
} as const;

export type RtGlyphName = keyof typeof RT_GLYPHS;

export function rtGlyph(name: RtGlyphName): SVGSVGElement {
  return svg(RT_GLYPHS[name]);
}
