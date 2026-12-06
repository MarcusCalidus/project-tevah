/** Small parts that the pieces of the play screen share. */
import type { MemberId, PlayerView } from '../../sim/index.ts';
import { t } from '../../i18n/index.ts';
import { seasonKey } from '../../i18n/keys.ts';
import { button, h } from '../dom.ts';
import { glyph } from './glyphs.ts';
import { seasonMedal } from './season-medal.ts';
import type { GlyphName } from './glyphs.ts';
import { portrait } from './portraits.ts';

/** A round button with a picture; its name is its accessible label and its tooltip. */
export function roundButton(name: GlyphName, label: string, onClick: () => void, focus: string, extra = ''): HTMLButtonElement {
  const node = button('', onClick, { className: `hud-round ${extra}`.trim(), focus, label });
  node.title = label;
  // The kind of button, for its colour (one family of coloured discs: play.css).
  node.dataset['k'] = focus;
  node.append(glyph(name));
  return node;
}

/** A framed card with a reed band as its header (the band holds the heading and nothing else). */
export function card(className: string, heading: string, headingGlyph?: GlyphName): { root: HTMLElement; body: HTMLElement } {
  const root = h('section', `frame ${className}`);
  const band = h('div', 'frame-head');
  const title = h('h2', 'hud-h');
  if (headingGlyph) title.append(glyph(headingGlyph));
  title.append(h('span', undefined, heading));
  band.append(title);
  const body = h('div', 'frame-body');
  root.append(band, body);
  return { root, body };
}

/** The tile of a member: a soft-cornered square with the portrait. No ring, no circle round the head. */
export function tileFace(member: MemberId): HTMLElement {
  const face = h('span', 'tile-face');
  face.append(portrait(member));
  return face;
}

export const stageOf = (view: PlayerView): PlayerView['stages'][number] | undefined => view.stages.find((s) => s.current);

/**
 * The year and its turn, as the strip shows them (the seam for the season: `season-medal.ts` draws the medallion). The year stands
 * large, the turn's name under it where there is room; the whole line is the name of the group.
 */
export function seasonDisplay(view: PlayerView): HTMLElement {
  const full = t('ui.bar.season', { year: view.year, season: t(seasonKey(view.season)) });
  const chip = h('div', 'hud-season-chip');
  chip.dataset['season'] = view.season;
  chip.setAttribute('role', 'group');
  chip.setAttribute('aria-label', full);
  const words = h('span', 'chip-text');
  words.append(h('b', undefined, t('ui.hud.year', { year: view.year })), h('i', undefined, t(seasonKey(view.season))));
  chip.append(seasonMedal(view.season), words);
  return chip;
}
