/**
 * The six stocks of the top strip as small pictures in the manner of clay and reed: soft edges, clay fills, a thin dark
 * outline. Every colour is a palette variable. CONTRIBUTING section 3: the log lies on its side and shows one end; the two
 * beams are staggered, never crossed; the pot's mouth is an ellipse in front of its body; the basket's bands are
 * horizontal only; the crate has horizontal courses and no strap or lock.
 */
import type { ResourceId } from '../../sim/index.ts';
import { svg } from '../dom.ts';

const v = (name: string): string => `var(--tevah-${name})`;
const OUT = v('soil-shade');

function shape(tag: string, attrs: string, fill: string, extra = ''): string {
  return `<${tag} ${attrs} style="fill:${fill};stroke:${OUT};stroke-width:1.1;stroke-linejoin:round;stroke-linecap:round;${extra}"/>`;
}
const ruling = (x1: number, y1: number, x2: number, y2: number): string =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" style="stroke:${v('soil-light')};stroke-width:.9;stroke-linecap:round"/>`;

const ICONS: Readonly<Record<ResourceId, string>> = {
  logs:
    shape('path', 'd="M17 8 H6 A3.4 5.5 0 0 0 6 19 H17 Z"', v('wall')) +
    ruling(7, 11.2, 15, 11.2) +
    ruling(6.5, 15.8, 14, 15.8) +
    shape('ellipse', 'cx="17" cy="13.5" rx="3.6" ry="5.5"', v('wood-light')) +
    shape('ellipse', 'cx="17" cy="13.5" rx="2.1" ry="3.3"', 'none', `stroke:${v('soil-light')};stroke-width:.8`) +
    `<ellipse cx="17" cy="13.5" rx="0.9" ry="1.4" style="fill:${v('soil-light')}"/>`,
  beams:
    shape('rect', 'x="2" y="3.5" width="15" height="7" rx="3"', v('wood-light')) +
    shape('rect', 'x="14.5" y="3.5" width="2.5" height="7" rx="1.2"', v('wall'), 'stroke:none') +
    ruling(4, 6, 13, 6) +
    shape('rect', 'x="7" y="13.5" width="15" height="7" rx="3"', v('wood-light')) +
    shape('rect', 'x="19.5" y="13.5" width="2.5" height="7" rx="1.2"', v('wall'), 'stroke:none') +
    ruling(9, 16, 18, 16),
  raw_tar:
    shape('path', 'd="M3.5 17.5 C2.5 12.5 7.5 9.5 11.5 10.5 C14 6 20 8.5 20 13 C22.5 15.5 21 19.5 17 19.5 H7 C4.8 19.5 3.8 18.8 3.5 17.5 Z"', v('tar')) +
    `<path d="M7.5 14.5 Q9 12 12 12.2" style="fill:none;stroke:${v('clay-pale')};stroke-width:1;stroke-linecap:round"/>` +
    `<circle cx="16" cy="14.5" r="1.5" style="fill:${v('clay-pale')}"/>`,
  pitch:
    shape('path', 'd="M5.5 10 H18.5 C19.5 14.5 18.5 19 15 20.5 H9 C5.5 19 4.5 14.5 5.5 10 Z"', v('clay')) +
    shape('ellipse', 'cx="12" cy="10" rx="6.5" ry="2.2"', v('tar')) +
    `<line x1="15.5" y1="9.5" x2="20.5" y2="2.5" style="stroke:${v('soil')};stroke-width:1.8;stroke-linecap:round"/>`,
  larder:
    shape('circle', 'cx="8.5" cy="10" r="3.3"', v('grain')) +
    shape('circle', 'cx="13" cy="8.7" r="3.3"', v('grain')) +
    shape('circle', 'cx="16.5" cy="10.5" r="3"', v('grain')) +
    shape('path', 'd="M3.5 12.5 H20.5 L18.5 20.5 H5.5 Z"', v('sand')) +
    ruling(4.4, 15.5, 19.6, 15.5) +
    ruling(5, 18, 19, 18),
  stores:
    shape('path', 'd="M3 12 H17 V20 H3 Z"', v('wood-light')) +
    shape('path', 'd="M17 12 L21 9 V17 L17 20 Z"', v('wall')) +
    shape('path', 'd="M3 12 L7 8.5 H21 L17 12 Z"', v('wall-light')) +
    ruling(3.8, 14.8, 16.2, 14.8) +
    ruling(3.8, 17.4, 16.2, 17.4),
};

/** The picture of a stock, to put beside its number. */
export function stockIcon(id: ResourceId): SVGSVGElement {
  return svg(`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" class="stock-icon">${ICONS[id]}</svg>`);
}
