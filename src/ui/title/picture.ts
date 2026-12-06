/**
 * The title's own picture, drawn in code from the game's own shapes (decision 107): the ark's building ground in the household's
 * valley: the ark as a long box with a flat bottom, square ends and a roof of slight slope, in courses of planks with staggered
 * joints, two flat-roofed mud houses, cypresses and a leafy tree, a pile of logs, and the river. Palette variables only.
 *
 * CONTRIBUTING sections 3 and 4: no figure, nothing that stands for Jehovah, no ray, no glow, no rain, no cold; the sun is not
 * drawn (a round shape behind a head would be a halo, and here nothing may be one); no cross shape: the planks' joints stop at
 * their own course, no trunk stands across the horizon (every tree is wholly in the field, below the far hills), a log shows one end,
 * the ark has no keel, no pointed bow, no rudder and no sail. Nothing here tells anything of a design the player has not set.
 */
import { svg } from '../dom.ts';

const v = (name: string): string => `var(--tevah-${name})`;
const OUT = v('soil-shade');
const stroke = `stroke:${OUT};stroke-width:1.2;stroke-linejoin:round`;

function planksOf(x: number, y: number, width: number, rows: number, rowHeight: number): string {
  let out = '';
  for (let row = 0; row < rows; row++) {
    const top = y + row * rowHeight;
    out += `<rect x="${x}" y="${top}" width="${width}" height="${rowHeight}" style="fill:${row % 2 ? v('wood-light') : v('wood')};${stroke}"/>`;
    const offset = row % 2 ? 22 : 56;
    for (let k = 0; k < 4; k++) {
      const jx = x + offset + k * 62;
      if (jx < x + width - 3) out += `<path d="M${jx} ${top + 0.8} V${top + rowHeight - 0.8}" style="stroke:${v('wall-shade')};stroke-width:1"/>`;
    }
  }
  return out;
}

const house = (x: number, y: number, w: number, h: number): string =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" style="fill:${v('wall')};${stroke}"/>` +
  `<rect x="${x - 3}" y="${y - 4}" width="${w + 6}" height="6" rx="2" style="fill:${v('roof')};${stroke}"/>` +
  `<rect x="${x + w / 2 - 5}" y="${y + h - 14}" width="10" height="14" rx="1.5" style="fill:${v('tar')}"/>`;

const cypress = (x: number, base: number, height: number): string =>
  `<ellipse cx="${x}" cy="${base - height / 2}" rx="${height / 6}" ry="${height / 2}" style="fill:${v('needle')};${stroke}"/>`;

const tree = (x: number, base: number): string =>
  `<path data-part="trunk" d="M${x - 2} ${base} L${x - 1.5} ${base - 12} H${x + 1.5} L${x + 2} ${base}" style="fill:${v('bark')};${stroke}"/>` +
  `<ellipse cx="${x}" cy="${base - 20}" rx="12" ry="11" style="fill:${v('meadow')};${stroke}"/>`;

const log = (x: number, y: number): string =>
  `<path data-part="log" d="M${x} ${y} H${x + 22} A4 5.5 0 0 1 ${x + 22} ${y + 11} H${x} A4 5.5 0 0 1 ${x} ${y} Z" style="fill:${v('bark')};${stroke}"/>` +
  `<ellipse cx="${x + 22}" cy="${y + 5.5}" rx="4" ry="5.5" style="fill:${v('wood-light')};${stroke}"/>` +
  `<ellipse cx="${x + 22}" cy="${y + 5.5}" rx="1.6" ry="2.3" style="fill:none;stroke:${v('wall-shade')};stroke-width:.9"/>`;

const SCENE =
  `<rect x="0" y="0" width="400" height="150" style="fill:${v('sky-light')}"/>` +
  `<path d="M0 74 C40 58 80 66 120 60 C170 52 210 70 260 62 C310 54 350 66 400 58 V150 H0 Z" style="fill:${v('hill')}"/>` +
  `<path d="M0 90 H400 V150 H0 Z" style="fill:${v('meadow')}"/>` +
  `<path data-part="river" d="M0 137 C80 133 140 141 210 137 C290 133 340 139 400 135 V147 C340 150 290 143 210 147 C140 151 80 143 0 147 Z" style="fill:${v('water')};stroke:${v('water-deep')};stroke-width:1"/>` +
  // The ark: a long box on its ground, a roof of slight slope, courses of planks, the entrance in its side.
  `<path data-part="roof" d="M70 70 L78 64 H322 L330 70 Z" style="fill:${v('wall-light')};${stroke}"/>` +
  // The window of Genesis 6:16: a light gap one cubit high along the top of the walls, under the roof's edge; the roof rests on posts at the two ends.
  `<rect data-part="window-gap" x="70" y="70" width="260" height="3.5" style="fill:${v('sky-light')}"/>` +
  `<rect x="70" y="70" width="4" height="3.5" style="fill:${v('wood')}"/>` +
  `<rect x="326" y="70" width="4" height="3.5" style="fill:${v('wood')}"/>` +
  planksOf(70, 73.5, 260, 5, 8) +
  `<rect x="236" y="92" width="14" height="18" rx="1.5" style="fill:${v('tar')}"/>` +
  `<rect x="60" y="110" width="280" height="6" rx="3" style="fill:${v('clay')};${stroke}"/>` +
  house(30, 98, 28, 22) +
  house(354, 100, 28, 20) +
  cypress(64, 124, 44) +
  cypress(344, 128, 40) +
  tree(14, 122) +
  // The logs lie on the bank, one end of each in view, in a small pile of three.
  log(120, 121) +
  log(144, 121) +
  log(132, 110);

/** The picture, to put at the top of the title screen. */
export function titlePicture(): SVGSVGElement {
  return svg(`<svg viewBox="0 0 400 150" aria-hidden="true" focusable="false" class="title-picture-art" preserveAspectRatio="xMidYMid meet">${SCENE}</svg>`);
}
