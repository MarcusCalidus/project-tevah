/** Small parts that the pieces of the play screen share. */
import type { MemberId } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { glyph } from './glyphs.ts';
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

/** The tile of a member: a soft-cornered square with the portrait. No ring, no circle round the head. */
export function tileFace(member: MemberId): HTMLElement {
  const face = h('span', 'tile-face');
  face.append(portrait(member));
  return face;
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
