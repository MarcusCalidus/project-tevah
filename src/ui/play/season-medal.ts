/**
 * THE SEAM FOR THE SEASON (decision 107): the turn of the year as a small medallion with its picture: a seed for sowing, a
 * sprout for growing, a sheaf for harvest, a bare field for fallow. A flat disc with a rim in two tones of the palette, the picture
 * in paper: no ray, no glow. Nothing stands behind a head here.
 */
import type { SeasonId } from '../../sim/index.ts';
import { svg } from '../dom.ts';
import { glyph, turnGlyph } from './glyphs.ts';

const FILLS: Readonly<Record<SeasonId, readonly [string, string]>> = {
  sowing: ['soil', 'soil-deep'],
  growing: ['forest-floor', 'forest-floor-deep'],
  harvest: ['grain-shade', 'soil-deep'],
  fallow: ['stone', 'soil-light'],
};

export function seasonMedal(season: SeasonId): SVGSVGElement {
  const [fill, rim] = FILLS[season];
  const disc = svg(`<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false" class="medal"><circle cx="20" cy="20" r="18" style="fill:var(--tevah-${fill});stroke:var(--tevah-${rim});stroke-width:2.4"/></svg>`);
  const picture = glyph(turnGlyph(season));
  picture.setAttribute('x', '8');
  picture.setAttribute('y', '8');
  picture.setAttribute('width', '24');
  picture.setAttribute('height', '24');
  picture.classList.add('medal-picture');
  disc.append(picture);
  return disc;
}
