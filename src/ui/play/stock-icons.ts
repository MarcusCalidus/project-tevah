/**
 * The six stocks of the top strip, drawn fuller and rounder in the manner of clay and reed (decision 107): plain colours of the
 * palette, a soft dark outline, a little shade. Every colour is a palette variable. CONTRIBUTING section 3: the log lies on its side
 * and shows one end; the three beams are staggered, never crossed; the pot's mouth is an ellipse in front of its belly and its stick
 * stands at a slant; the sheaf's stalks fan out from one point with no tie; the chest has horizontal courses and no strap or lock.
 */
import type { ResourceId } from '../../sim/index.ts';
import { svg } from '../dom.ts';

const v = (name: string): string => `var(--tevah-${name})`;
const OUT = v('soil-shade');
const shape = (d: string, fill: string, extra = ''): string =>
  `<path d="${d}" style="fill:${fill};stroke:${OUT};stroke-width:1.3;stroke-linejoin:round;stroke-linecap:round;${extra}"/>`;
const oval = (cx: number, cy: number, rx: number, ry: number, fill: string, extra = ''): string =>
  `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" style="fill:${fill};stroke:${OUT};stroke-width:1.3;${extra}"/>`;
const line = (d: string, colour: string, width = 1.2): string => `<path d="${d}" style="fill:none;stroke:${colour};stroke-width:${width};stroke-linecap:round"/>`;
const beam = (x: number, y: number, w: number): string =>
  shape(`M${x + 2} ${y} H${x + w - 2} A1.8 1.8 0 0 1 ${x + w} ${y + 1.8} V${y + 4.2} A1.8 1.8 0 0 1 ${x + w - 2} ${y + 6} H${x + 2} A1.8 1.8 0 0 1 ${x} ${y + 4.2} V${y + 1.8} A1.8 1.8 0 0 1 ${x + 2} ${y} Z`, v('wood-light')) +
  shape(`M${x + w - 3} ${y} H${x + w - 2} A1.8 1.8 0 0 1 ${x + w} ${y + 1.8} V${y + 4.2} A1.8 1.8 0 0 1 ${x + w - 2} ${y + 6} H${x + w - 3} Z`, v('wall'), 'stroke:none') +
  line(`M${x + 3} ${y + 3} H${x + w - 7}`, v('wall'), 1.1);

const ICONS: Readonly<Record<ResourceId, string>> = {
  logs:
    shape('M8 9.5 H21 A5.5 7.5 0 0 1 21 24.5 H8 A5.5 7.5 0 0 1 8 9.5 Z', v('bark')) +
    line('M9 13 H19 M8.5 20.5 H17', v('wall'), 1.3) +
    line('M10 16.5 H15', v('wall-light'), 1) +
    oval(21, 17, 5.5, 7.5, v('wood-light')) +
    oval(21, 17, 3.5, 4.9, 'none', `stroke:${v('wall-shade')};stroke-width:1`) +
    `<ellipse cx="21" cy="17" rx="1.5" ry="2.2" style="fill:${v('wall-shade')}"/>`,
  beams: beam(1.2, 21, 22.6) + beam(8.2, 13.5, 22.6) + beam(3.2, 6, 22.6),
  raw_tar:
    shape('M4 22 C2.5 14.5 9.5 11.5 14.5 12.5 C17.5 7 25.5 10 25.5 16 C29 19 27 25 22 25 H8 C5.5 25 4.3 23.8 4 22 Z', v('tar')) +
    line('M9 18.5 Q11 15 15 15.3', v('clay-pale'), 1.6) +
    `<circle cx="21.5" cy="18.5" r="2" style="fill:${v('clay-pale')}"/>`,
  pitch:
    shape('M9 11 H23 C27 13.5 28 19 25 24 C23 27.5 19.5 28.5 16 28.5 C12.5 28.5 9 27.5 7 24 C4 19 5 13.5 9 11 Z', v('clay')) +
    line('M6.2 19.5 H25.8', v('wall-shade'), 1.6) +
    oval(16, 11, 7, 2.6, v('tar')) +
    `<path d="M20 10.5 L27.5 3" style="stroke:${v('soil')};stroke-width:2.4;stroke-linecap:round"/>` +
    `<ellipse cx="28" cy="2.8" rx="2.2" ry="1.2" transform="rotate(-45 28 2.8)" style="fill:${v('soil')}"/>`,
  larder:
    line('M10 14 L7 4 M13 14 L11.5 2.5 M16 14 L16.5 2 M19 14 L21.5 2.5 M22 14 L26 4', v('grain'), 1.6) +
    `<ellipse cx="7" cy="3.6" rx="1.3" ry="2.2" transform="rotate(-18 7 3.6)" style="fill:${v('grain')}"/><ellipse cx="11.5" cy="2" rx="1.3" ry="2.2" style="fill:${v('grain')}"/><ellipse cx="16.5" cy="1.6" rx="1.3" ry="2.2" style="fill:${v('grain')}"/><ellipse cx="21.5" cy="2" rx="1.3" ry="2.2" style="fill:${v('grain')}"/><ellipse cx="26" cy="3.6" rx="1.3" ry="2.2" transform="rotate(18 26 3.6)" style="fill:${v('grain')}"/>` +
    shape('M3.5 15 H28.5 L25.5 28 H6.5 Z', v('sand')) +
    line('M4.6 19.5 H27.4 M5.6 24 H26.4', v('wall'), 1.4),
  stores:
    shape('M3.5 14 H24 V28 H3.5 Z', v('wood-light')) +
    shape('M24 14 L29 10 V24 L24 28 Z', v('wall')) +
    shape('M3.5 14 L8.5 8 H29 L24 14 Z', v('wall-light')) +
    line('M5 19 H22.5 M5 23.5 H22.5', v('wall'), 1.2),
};

const wrap = (inner: string, cls: string): string => `<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false" class="${cls}">${inner}</svg>`;

/** The picture of a stock, to put beside its number. */
export function stockIcon(id: ResourceId): SVGSVGElement {
  return svg(wrap(ICONS[id], 'stock-icon'));
}

/** The same drawings as a skill's tool where a skill is about the thing itself (scaffolding, tar boiling, food drying, store keeping). */
export function stockDrawing(id: ResourceId, cls: string): string {
  return wrap(ICONS[id], cls);
}
