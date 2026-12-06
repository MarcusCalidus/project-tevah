/**
 * The small line pictures of the play screen: the round buttons, the turns of the year and the orders. Drawn here as
 * SVG that takes its colour from the text (`currentColor`), so that the palette stays the only place of colours.
 *
 * CONTRIBUTING section 3, item by item: no line crosses another; a stair is one polyline; the measure is a slanted
 * arrow, not an I-beam (that would be a T at each end); a tool is slanted, never hanging; a sprout's leaves are slanted;
 * a sheaf has no tie; the end of a path is a hollow diamond; the mark for "no order" is a dashed rounded square.
 */
import type { SeasonId, TaskId } from '../../sim/index.ts';
import { svg } from '../dom.ts';

const wrap = (inner: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" class="glyph">${inner}</svg>`;
const line = (d: string): string => `<path d="${d}"/>`;
const soft = (d: string): string => `<path d="${d}" class="glyph-fill"/>`;

const GLYPHS = {
  design: wrap(soft('M3 9 L7 5.5 H21 L17 9 Z') + line('M3 9 V18 H17 V9 M17 18 L21 14.5 V5.5')),
  skills: wrap(line('M4 19 H9 V14 H14 V9 H19 V5')),
  notes: wrap(`<rect x="5" y="3" width="14" height="18" rx="2.5"/>` + line('M8.5 8 H15.5 M8.5 12 H15.5 M8.5 16 H12.5')),
  years: wrap(line('M5.5 12 A6.8 6.8 0 1 0 8.5 6.4') + line('M8.8 3.8 L8.5 6.4 L5.9 6.9')),
  // Earlier years: two pages, one lower than the other and not touching, and an arrow that points back under them.
  earlier: wrap(`<rect x="3" y="3" width="8" height="9" rx="1.5"/><rect x="13" y="6" width="8" height="9" rx="1.5" class="glyph-fill"/>` + line('M20 20 H5 M9.5 16.5 L5 20 L9.5 23.5')),
  // The season's card: three settings, each a line with a knob (not the year's medallion, not the menu's plain lines).
  plan: wrap(line('M4 7 H20 M4 12 H20 M4 17 H20') + `<circle cx="9" cy="7" r="2.3" class="glyph-fill"/><circle cx="15" cy="12" r="2.3" class="glyph-fill"/><circle cx="8" cy="17" r="2.3" class="glyph-fill"/>`),
  menu: wrap(line('M4.5 7 H19.5 M4.5 12 H19.5 M4.5 17 H19.5')),
  more: wrap(line('M5 12 H5.01 M12 12 H12.01 M19 12 H19.01')),
  back: wrap(line('M19 12 H6 M11 7 L5.5 12 L11 17')),
  turn: wrap(line('M18.5 9 A7 7 0 1 0 19 14') + line('M19.5 4.5 L18.7 9.2 L14.2 8.4')),
  arrow: wrap(line('M5 12 H18 M13 7 L18.5 12 L13 17')),
  check: wrap(line('M5 12.5 L10 17.5 L19 7')),
  empty: wrap(`<rect x="6" y="6" width="12" height="12" rx="3" class="glyph-dashed"/>`),
  note: wrap(`<rect x="3.5" y="4.5" width="17" height="11" rx="3"/>` + soft('M8 15.5 L7 20 L12.5 15.5') + line('M8 9 H16')),
  sowing: wrap(soft('M6.5 17.5 C4.5 11.5 10.5 5.5 18 6 C18.5 13 12.5 19.5 6.5 17.5 Z') + line('M7 17 L13 11')),
  growing: wrap(line('M12 21 C12 17 12 14 12 11') + soft('M12 14 C8 14 5.5 11.5 5.5 7.5 C9.5 7.5 12 10 12 14 Z') + soft('M12 11 C13 7.5 16 5 19 5 C19 8.5 16.5 11 12 11 Z')),
  harvest: wrap(
    line('M12 21 L5 7 M12 21 L9.5 4 M12 21 L14.5 4 M12 21 L19 7') +
      `<ellipse cx="5" cy="6" rx="1.4" ry="2.4" transform="rotate(-25 5 6)" class="glyph-fill"/><ellipse cx="9.2" cy="3.6" rx="1.2" ry="2.2" class="glyph-fill"/><ellipse cx="14.8" cy="3.6" rx="1.2" ry="2.2" class="glyph-fill"/><ellipse cx="19.2" cy="6" rx="1.4" ry="2.4" transform="rotate(25 19.2 6)" class="glyph-fill"/>`,
  ),
  fallow: wrap(soft('M4 18.5 L8.5 7.5 H20 L15.5 18.5 Z') + line('M6 13.5 H17.8 M7.2 10.4 H18.9')),
  // The parts of the design (pictures by the kind of choice, never by the commanded value).
  measure: wrap(line('M4.5 19.5 L19.5 4.5 M4.5 19.5 L4.8 15.5 M4.5 19.5 L8.5 19.2 M19.5 4.5 L19.2 8.5 M19.5 4.5 L15.5 4.8')),
  decks: wrap(`<rect x="3" y="4" width="16" height="4.5" rx="1"/><rect x="5" y="9.8" width="16" height="4.5" rx="1"/><rect x="3" y="15.6" width="16" height="4.5" rx="1"/>`),
  window: wrap(`<rect x="3" y="6" width="18" height="12" rx="2.5" class="glyph-fill"/>` + line('M3 10.5 H21')),
  // Orders.
  fell: wrap(soft('M6 8 H16 A3 5 0 0 1 16 18 H6 A3 5 0 0 1 6 8 Z') + `<ellipse cx="16" cy="13" rx="3" ry="5"/>` + line('M7.5 11 H12 M7.5 15 H11.5')),
  haul: wrap(`<rect x="5" y="7" width="13" height="6.5" rx="3.2"/>` + line('M3.5 18 H19 Q21.5 18 21.5 15.2')),
  hew: wrap(`<rect x="3" y="7.5" width="18" height="9" rx="1.5" class="glyph-fill"/>` + line('M6 12 H17')),
  join: wrap(`<rect x="3" y="4.5" width="14" height="6" rx="1.2"/><rect x="7" y="13.5" width="14" height="6" rx="1.2"/>`),
  gather_tar: wrap(soft('M3.5 17.5 C2.5 12.5 7.5 9.5 11.5 10.5 C14 6 20 8.5 20 13 C22 15.5 20.5 19 17 19 H7 C5 19 4 18.5 3.5 17.5 Z')),
  boil_tar: wrap(soft('M5.5 10 H18.5 C19.5 14.5 18.5 19 15 20.5 H9 C5.5 19 4.5 14.5 5.5 10 Z') + `<ellipse cx="12" cy="10" rx="6.5" ry="2.2"/>` + line('M15.5 9 L20 3')),
  coat: wrap(`<rect x="11" y="5" width="9" height="6" rx="1.5" transform="rotate(40 15.5 8)" class="glyph-fill"/>` + line('M5 20 L12.5 12.5')),
  farm: wrap(line('M12 21 C12 17 12 14 12 11') + soft('M12 14 C8 14 5.5 11.5 5.5 7.5 C9.5 7.5 12 10 12 14 Z') + soft('M12 11 C13 7.5 16 5 19 5 C19 8.5 16.5 11 12 11 Z')),
  store: wrap(`<circle cx="9" cy="9" r="3"/><circle cx="14.5" cy="8" r="3"/>` + soft('M3.5 12.5 H20.5 L18.5 20.5 H5.5 Z') + line('M4.5 16 H19.5')),
  explore: wrap(line('M4 19 L7 16 M10 13 L12 11') + `<path d="M17 4.5 L20.5 8 L17 11.5 L13.5 8 Z"/>`),
  warn: wrap(`<rect x="3.5" y="4.5" width="17" height="11" rx="3"/>` + soft('M8 15.5 L7 20 L12.5 15.5') + line('M8 9 H16')),
  visit_smith: wrap(`<rect x="11.5" y="3.5" width="9" height="5.5" rx="1.4" transform="rotate(42 16 6.3)" class="glyph-fill"/>` + line('M5 20 L14 11')),
  stay: wrap(soft('M5 20 V10 H19 V20 Z') + line('M3.8 10 H20.2 M10 20 V15 H14 V20')),
} as const;

export type GlyphName = keyof typeof GLYPHS;

export function glyph(name: GlyphName): SVGSVGElement {
  return svg(GLYPHS[name]);
}

/** The glyph of a turn of the year, by its id. */
export const turnGlyph = (season: SeasonId): GlyphName => season;

const ORDER_GLYPHS: Readonly<Record<TaskId, GlyphName>> = {
  fell: 'fell',
  haul: 'haul',
  hew: 'hew',
  join: 'join',
  gather_tar: 'gather_tar',
  boil_tar: 'boil_tar',
  coat: 'coat',
  farm: 'farm',
  store: 'store',
  explore: 'explore',
  warn: 'warn',
  visit_smith: 'visit_smith',
  stay: 'stay',
};

/** The glyph of an order's task. */
export const orderGlyph = (task: TaskId): GlyphName => ORDER_GLYPHS[task];
