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
} as const;

export type RtGlyphName = keyof typeof RT_GLYPHS;

export function rtGlyph(name: RtGlyphName): SVGSVGElement {
  return svg(RT_GLYPHS[name]);
}
