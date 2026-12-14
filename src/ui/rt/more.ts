/**
 * A column that scrolls inside itself says so (the notices and the family on a phone held sideways, and wherever they are cut): `data-more`
 * stands while there is more below, and the style sheet fades the column's lower edge then (rt.css). No arrow and nothing that moves: a
 * quiet sign, as the turn-based screen's cards have (`play.css`, `.popover[data-more]`).
 *
 * It is measured when the column is scrolled, when it or one of its rows changes size, and when its owner says rows came or went (`check`),
 * never on a tick by itself.
 */
import { schedule } from './budget.ts';

export interface More {
  /** Rows came or went: measure once more in the next frame (and watch the new rows' sizes). */
  check(): void;
}

export function watchMore(column: HTMLElement): More {
  let waiting = false;
  let watch: ResizeObserver | null = null;
  const mark = (): void => {
    waiting = false;
    if (!column.isConnected) {
      watch?.disconnect();
      return;
    }
    const more = String(column.scrollHeight - column.scrollTop - column.clientHeight > 2);
    if (column.dataset['more'] !== more) column.dataset['more'] = more;
  };
  const soon = (): void => {
    if (waiting) return;
    waiting = true;
    schedule.later(mark);
  };
  watch = typeof ResizeObserver === 'function' ? new ResizeObserver(soon) : null;
  const observe = (): void => {
    if (!watch) return;
    watch.observe(column);
    for (const row of column.children) watch.observe(row);
  };
  column.addEventListener('scroll', soon, { passive: true });
  observe();
  return {
    check() {
      observe();
      soon();
    },
  };
}
