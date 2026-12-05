/** Small helpers shared by the side screens (title, notes, skills and the three panels). */
import { chapterAddress, contentItems, isChecked } from '../../content/index.ts';
import { getLanguage, t } from '../../i18n/index.ts';
import type { Params, TextKey } from '../../i18n/index.ts';
import { createCheckMark } from '../mark.ts';
import './screens.css';

export interface Mounted {
  dispose(): void;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, key?: TextKey, params?: Params): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (key) node.textContent = t(key, params);
  return node;
}

export function button(className: string, key: TextKey, onClick: () => void, params?: Params): HTMLButtonElement {
  const node = el('button', className, key, params);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/**
 * The root of a side screen inside `host`: a full-window region that scrolls inside itself, with Escape
 * wired to `onEscape`. `dispose` takes it out again.
 */
export function mountRoot(host: HTMLElement, name: string, onEscape?: () => void): { readonly root: HTMLElement; dispose(): void } {
  const root = el('section', `aside-screen aside-${name}`);
  root.dataset['screen'] = name;
  const keydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && onEscape) {
      event.preventDefault();
      onEscape();
    }
  };
  root.addEventListener('keydown', keydown);
  host.append(root);
  return { root, dispose: () => root.remove() };
}

/** Moves the focus within a row or list of buttons with the arrow keys; it does not choose. */
export function arrowKeys(group: HTMLElement, selector = 'button'): void {
  group.addEventListener('keydown', (event) => {
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const items = [...group.querySelectorAll<HTMLElement>(selector)];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const last = items.length - 1;
    const next =
      event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? Math.max(0, at - 1) : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? Math.min(last, at + 1) : event.key === 'Home' ? 0 : last;
    event.preventDefault();
    items[next]?.focus();
  });
}

/** The content item with this id. */
export function itemOf(id: string) {
  return contentItems.find((item) => item.id === id);
}

/** The "not yet checked" mark if any of the items is still unchecked, else null. */
export function markFor(ids: readonly string[]): HTMLElement | null {
  const open = ids.find((id) => !isChecked(id));
  return open === undefined ? null : createCheckMark(open);
}

export function externalLink(className: string, href: string, key: TextKey, params?: Params): HTMLAnchorElement {
  const link = el('a', className, key, params);
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

/** The links to wol.jw.org for an item's references: one per chapter, in the order of the references. */
export function passageLinks(references: readonly string[]): HTMLElement | null {
  const language = getLanguage() === 'de' ? 'de' : 'en';
  const addresses = [...new Set(references.map((reference) => chapterAddress(reference, language)).filter((a): a is string => a !== undefined))];
  if (addresses.length === 0) return null;
  const row = el('p', 'aside-links');
  addresses.forEach((address, index) => {
    if (addresses.length === 1) row.append(externalLink('aside-link', address, 'ui.notes.read_link'));
    else row.append(externalLink('aside-link', address, 'ui.notes.read_link_numbered', { number: index + 1 }));
  });
  return row;
}
