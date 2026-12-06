/** Small parts that the pieces of the play screen share. */
import type { MemberId, PlayerView } from '../../sim/index.ts';
import { t } from '../../i18n/index.ts';
import { seasonKey } from '../../i18n/keys.ts';
import { button, h } from '../dom.ts';
import { glyph, turnGlyph } from './glyphs.ts';
import type { GlyphName } from './glyphs.ts';
import { portrait } from './portraits.ts';

/** A round button with a picture; its name is its accessible label and its tooltip. */
export function roundButton(name: GlyphName, label: string, onClick: () => void, focus: string, extra = ''): HTMLButtonElement {
  const node = button('', onClick, { className: `hud-round ${extra}`.trim(), focus, label });
  node.title = label;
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

/**
 * The progress display of a building or a skill (never of unity). THE SEAM for progress: today a bar; the ark's picture that
 * fills with planks (or pebbles for a skill) can replace the body of this function. `fraction` is 0 to 1.
 */
export function progress(name: string, fraction: number): HTMLElement {
  const bar = h('div', 'progress');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', name);
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  const percent = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
  bar.setAttribute('aria-valuenow', String(percent));
  const fill = h('i');
  fill.style.width = `${percent}%`;
  bar.append(fill);
  return bar;
}

export const stageOf = (view: PlayerView): PlayerView['stages'][number] | undefined => view.stages.find((s) => s.current);

/**
 * The year and its turn, as the strip shows them. THE SEAM for the season: today a word with its glyph; a medallion can replace the
 * body of this function and nothing else (the screen's logic reads only the chip's `aria-label`).
 */
export function seasonDisplay(view: PlayerView): HTMLElement {
  const full = t('ui.bar.season', { year: view.year, season: t(seasonKey(view.season)) });
  const chip = h('div', 'hud-season-chip');
  chip.dataset['season'] = view.season;
  // Where the strip is short only the year is shown; the whole line (with the turn) is the name of the group.
  chip.setAttribute('role', 'group');
  chip.setAttribute('aria-label', full);
  chip.append(glyph(turnGlyph(view.season)));
  // The whole line where there is room; the year alone where there is not (the turn's glyph stays).
  chip.append(h('span', 'chip-full', full), h('span', 'chip-short', t('ui.hud.year', { year: view.year })));
  return chip;
}

