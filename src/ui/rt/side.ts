/**
 * The side of the screen: one card that holds either a member's panel or the drawer (`member.ts`, `drawer.ts`). Its content is built
 * from the controller when what it shows changed (an action, a pause, the player opening a list), never on a tick: on a tick only the
 * lines that time drives change in place (each part registers them as `live` updaters). A rebuild keeps the focus and the scroll place
 * (`redraw`), and the card scrolls inside itself.
 */
import type { RtView } from '../../sim/index.ts';
import { h, redraw } from '../dom.ts';
import type { RtCtx } from './ctx.ts';

/** What a part of the side card hands back: its nodes, and the updaters of the lines that time drives. */
export interface SideContent {
  readonly nodes: readonly Node[];
  readonly live: readonly ((view: RtView) => void)[];
  /** The name of the card for a screen reader. */
  readonly label: string;
}

export interface SideCard {
  readonly node: HTMLElement;
  /** `full`: anything but time changed (the content is rebuilt if its inputs changed); otherwise only the live lines are updated. */
  update(view: RtView, full: boolean): void;
}

export function buildSide(ctx: RtCtx, parts: { readonly key: (view: RtView) => string; readonly build: (view: RtView) => SideContent | null }): SideCard {
  const card = h('section', 'frame rt-side');
  card.hidden = true;
  let shown = '';
  let live: readonly ((view: RtView) => void)[] = [];

  function update(view: RtView, full: boolean): void {
    if (full) {
      const key = parts.key(view);
      if (key !== shown) {
        shown = key;
        let label = '';
        redraw(card, () => {
          const content = parts.build(view);
          live = content?.live ?? [];
          label = content?.label ?? '';
          return content?.nodes ?? [];
        });
        card.hidden = live.length === 0 && card.childNodes.length === 0;
        card.dataset['kind'] = ctx.ui.side?.kind ?? '';
        if (label) card.setAttribute('aria-label', label);
        else card.removeAttribute('aria-label');
      }
    }
    for (const run of live) run(view);
  }

  return { node: card, update };
}
