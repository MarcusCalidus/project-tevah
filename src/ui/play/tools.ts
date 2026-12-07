/**
 * The skill in focus as the tool that goes with it, held at a slant (CONTRIBUTING section 3: no tool with its head across a handle
 * that hangs or lies by itself; a head at the end of a slanted handle, as in a hand). Colours are palette variables.
 */
import type { SkillId } from '../../sim/index.ts';
import { svg } from '../dom.ts';
import { stockDrawing } from './stock-icons.ts';

const v = (name: string): string => `var(--tevah-${name})`;
const OUT = v('soil-shade');
const head = (d: string, fill: string): string => `<path d="${d}" style="fill:${fill};stroke:${OUT};stroke-width:1.2;stroke-linejoin:round"/>`;
const handle = (d: string): string => `<path d="${d}" style="stroke:${v('soil')};stroke-width:2.8;stroke-linecap:round;fill:none"/>`;
const wrap = (inner: string): string => `<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false" class="tool-pic">${inner}</svg>`;

const TOOLS: Readonly<Record<SkillId, string>> = {
  carpentry: wrap(handle('M6 27 L20 13') + head('M17 6 L26 15 L22.5 18.5 L13.5 9.5 Z', v('stone'))),
  joinery: wrap(handle('M5 27 L19 13') + head('M15 10 Q22 3 28 8 L26 12 Q22 9.5 19 13 Z', v('stone'))),
  scaffolding: stockDrawing('beams', 'tool-pic'),
  felling_craft: wrap(handle('M6 27 L21 12') + head('M17 5 Q28 7 27 17 L23 15 Q22 11 19 9 Z', v('stone'))),
  log_sledges: wrap(
    `<rect x="5" y="9" width="21" height="9" rx="4.5" transform="rotate(-8 15 13)" style="fill:${v('bark')};stroke:${OUT};stroke-width:1.2"/>` +
      `<path d="M3 25 H25 Q29 25 29 20.5" style="fill:none;stroke:${v('soil')};stroke-width:2.6;stroke-linecap:round"/>`,
  ),
  tar_boiling: stockDrawing('pitch', 'tool-pic'),
  hull_coating: wrap(handle('M5 27 L17 15') + head('M15 8 L25 4 L28 14 L18 18 Z', v('tar'))),
  field_care: wrap(
    `<path d="M16 28 C16 22 16 18 16 14" style="stroke:${v('crop-shade')};stroke-width:2.2;stroke-linecap:round;fill:none"/>` +
      head('M16 19 C10 19 6.5 15 6.5 9.5 C12 9.5 16 13 16 19 Z', v('crop')) +
      head('M16 14 C17 9 21 6 26 6 C26 11 22 15 16 14 Z', v('crop')),
  ),
  food_drying: stockDrawing('larder', 'tool-pic'),
  store_keeping: stockDrawing('stores', 'tool-pic'),
};

export function toolPicture(skill: SkillId): SVGSVGElement {
  return svg(TOOLS[skill]);
}
