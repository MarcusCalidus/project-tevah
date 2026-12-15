/**
 * The side of the screen: one card that holds either a member's panel or the drawer (`member.ts`, `drawer.ts`). Its content is built
 * from the controller when what it shows changed (an action, a pause, the player opening a list), never on a tick: on a tick only the
 * lines that time drives change in place (each part registers them as `live` updaters). A rebuild keeps the focus and the scroll place
 * (`redraw`), and the card scrolls inside itself.
 */
import type { RtView } from '../../sim/index.ts';
import { h, redraw } from '../dom.ts';
import type { RtCtx } from './ctx.ts';

/** An updater of a line of the side card: on every change (`full`) and on every tick. */
export type Live = (view: RtView, full: boolean) => void;

/** What a part of the side card hands back: its nodes, and the updaters of the lines that time drives. */
export interface SideContent {
  readonly nodes: readonly Node[];
  readonly live: readonly Live[];
  /** The name of the card for a screen reader. */
  readonly label: string;
  /** Called once when the card comes to show this content for another member or panel than before (not when it is rebuilt in place), after its lines are set. */
  readonly opened?: () => void;
}

export interface SideCard {
  readonly node: HTMLElement;
  /** `full`: anything but time changed (the content is rebuilt if its inputs changed); otherwise only the live lines are updated. */
  update(view: RtView, full: boolean): void;
}

export function buildSide(
  ctx: RtCtx,
  parts: { readonly key: (view: RtView) => string; readonly build: (view: RtView) => SideContent | null; readonly alerts?: HTMLElement },
): SideCard {
  const card = h('section', 'frame rt-side');
  card.hidden = true;
  // The content is built into a box of its own; under it, the alerts that name members (seen in the card on the layouts where the card
  // hides the notices: mid, narrow, phone).
  const content = h('div', 'rt-side-content');
  card.append(content);
  if (parts.alerts) card.append(parts.alerts);
  let shown = '';
  let live: readonly Live[] = [];
  /** What the card showed last: the side's kind, its member and its list (a rebuild for the same is not an opening). */
  let showing = '';

  function update(view: RtView, full: boolean): void {
    let opened: (() => void) | undefined;
    if (full) {
      const key = parts.key(view);
      if (key !== shown) {
        shown = key;
        let label = '';
        const side = ctx.ui.side;
        const now = side === null ? '' : side.kind === 'drawer' ? 'drawer' : `${side.member}:${side.list ? JSON.stringify(side.list) : ''}`;
        const fresh = now !== showing;
        showing = now;
        redraw(content, () => {
          const built = parts.build(view);
          live = built?.live ?? [];
          label = built?.label ?? '';
          if (fresh) opened = built?.opened;
          return built?.nodes ?? [];
        });
        card.hidden = live.length === 0 && content.childNodes.length === 0;
        card.dataset['kind'] = ctx.ui.side?.kind ?? '';
        if (label) card.setAttribute('aria-label', label);
        else card.removeAttribute('aria-label');
      }
    }
    for (const run of live) run(view, full);
    opened?.();
  }

  return { node: card, update };
}
