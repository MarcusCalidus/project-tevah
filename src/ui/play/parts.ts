/** Small parts that the pieces of the play screen share. */
import type { MemberId, PlayerView } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { glyph } from './glyphs.ts';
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

/** A progress bar for a building or a skill. Never used for unity. */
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
