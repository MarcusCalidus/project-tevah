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
export function seasonDisplay(view: PlayerView, onTap: () => void, open: boolean): HTMLElement {
  const full = t('ui.bar.season', { year: view.year, season: t(seasonKey(view.season)) });
  const chip = h('button', 'hud-season-chip');
  chip.type = 'button';
  chip.dataset['season'] = view.season;
  chip.dataset['focus'] = 'turn';
  chip.setAttribute('aria-expanded', String(open));
  chip.setAttribute('aria-label', full);
  chip.addEventListener('click', onTap);
  const words = h('span', 'chip-text');
  words.append(h('b', undefined, t('ui.hud.year', { year: view.year })), h('i', undefined, t(seasonKey(view.season))));
  chip.append(seasonMedal(view.season), words);
  return chip;
}

/** A round button with its name under it: seen in the widest layout, and on focus (a tooltip) elsewhere; the button's own label is its accessible name. */
export function labelled(button: HTMLButtonElement, name: string): HTMLElement {
  const box = h('div', 'hud-btn');
  box.dataset['k'] = button.dataset['k'] ?? '';
  const text = h('span', 'btn-name', name);
  text.setAttribute('aria-hidden', 'true');
  box.append(button, text);
  // Where the name does not stand under the button (the landscape phone), a finger that rests on it for half a second shows it.
  let timer = 0;
  let named = false;
  const stop = (): void => window.clearTimeout(timer);
  box.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse') return;
    named = false;
    timer = window.setTimeout(() => {
      named = true;
      box.classList.add('is-named');
      window.setTimeout(() => box.classList.remove('is-named'), 2500);
    }, 500);
  });
  for (const end of ['pointerup', 'pointercancel', 'pointerleave'] as const) box.addEventListener(end, stop);
  // The press that showed the name is not a tap on the button.
  box.addEventListener('click', (event) => {
    if (!named) return;
    named = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  box.addEventListener('contextmenu', (event) => event.preventDefault());
  return box;
}
