/**
 * The closing panels of tier 1: first the event "The ark stands", then the panel on Genesis 6:22, then a way back
 * to the title. No fanfare, no score and no count.
 */
import { button, el, itemOf, markFor, mountRoot, passageLinks } from './base.ts';
import type { Mounted } from './base.ts';

export interface CompleteDeps {
  /** Back to the title screen. */
  onTitle(): void;
  /** After the second panel: look at the finished ark on the map. Without it the panel has only the way back. */
  onLook?(): void;
  /** The panel to show first (default: the event). */
  readonly start?: 'event' | 'did_so';
  /** The page that is shown, every time it changes (and when the panel opens). */
  onPage?(page: 'event' | 'did_so'): void;
  /** The content id of the text that the panel shows, every time it changes (the instruction on Genesis 6:22 holds the sound), and null when it goes. */
  onText?(content: string | null): void;
}

export function mountComplete(host: HTMLElement, deps: CompleteDeps): Mounted {
  const mounted = mountRoot(host, 'complete');
  const { root } = mounted;
  const wrap = el('div', 'panel-wrap');
  root.append(wrap);

  function show(page: 'event' | 'did_so'): void {
    const panel = el('div', 'aside-panel');
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-labelledby', 'complete-title');
    const id = page === 'event' ? 'event.complete' : 'instruction.did_so';
    const title = el('h1', undefined, page === 'event' ? 'event.complete.title' : 'instruction.did_so.title');
    title.id = 'complete-title';
    panel.append(title);
    const mark = markFor([id]);
    if (mark) panel.append(mark);
    panel.append(el('p', undefined, page === 'event' ? 'event.complete.body' : 'instruction.did_so.body'));
    const links = passageLinks(itemOf(id)?.references ?? []);
    if (links) panel.append(links);
    const actions = el('div', 'aside-actions');
    const next =
      page === 'event'
        ? button('aside-button is-main', 'ui.complete.next', () => show('did_so'))
        : button('aside-button is-main', 'ui.complete.to_title', deps.onTitle);
    next.dataset['role'] = page === 'event' ? 'next' : 'title';
    actions.append(next);
    if (page === 'did_so' && deps.onLook) {
      const look = button('aside-button is-main', 'ui.complete.look', deps.onLook);
      look.dataset['role'] = 'look';
      // "Look at the ark" is the first way on, the way back to the title the second.
      actions.prepend(look);
      next.className = 'aside-button';
    }
    panel.append(actions);
    wrap.replaceChildren(panel);
    root.dataset['page'] = page;
    deps.onPage?.(page);
    deps.onText?.(id);
    panel.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }

  show(deps.start ?? 'event');
  return {
    dispose: () => {
      deps.onText?.(null);
      mounted.dispose();
    },
  };
}
