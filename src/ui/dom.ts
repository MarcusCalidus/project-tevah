/** Small helpers for building the interface's DOM. Text always comes from `t()` or the key helpers, never from here. */

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export interface ButtonOptions {
  readonly className?: string;
  /** Names the button for focus restoration after a redraw. */
  readonly focus?: string;
  readonly pressed?: boolean;
  readonly disabled?: boolean;
  readonly label?: string;
}

/** A button of `type="button"` with its text already looked up. */
export function button(text: string, onClick: () => void, options: ButtonOptions = {}): HTMLButtonElement {
  const node = h('button', options.className ?? 'btn', text);
  node.type = 'button';
  if (options.focus) node.dataset['focus'] = options.focus;
  if (options.pressed !== undefined) node.setAttribute('aria-pressed', String(options.pressed));
  if (options.disabled) node.setAttribute('aria-disabled', 'true');
  if (options.label) node.setAttribute('aria-label', options.label);
  node.addEventListener('click', () => {
    if (node.getAttribute('aria-disabled') === 'true') return;
    onClick();
  });
  return node;
}

/**
 * Replaces the children of `root` with what `build` makes, and puts back the focus (by `data-focus`) and
 * the scroll position of every element that has a `data-scroll` name.
 */
export function redraw(root: HTMLElement, build: () => readonly Node[]): void {
  const active = document.activeElement;
  const focus = active instanceof HTMLElement && root.contains(active) ? active.dataset['focus'] : undefined;
  const scrolls = new Map<string, number>();
  for (const node of root.querySelectorAll<HTMLElement>('[data-scroll]')) scrolls.set(node.dataset['scroll'] ?? '', node.scrollTop);
  root.replaceChildren(...build());
  for (const node of root.querySelectorAll<HTMLElement>('[data-scroll]')) node.scrollTop = scrolls.get(node.dataset['scroll'] ?? '') ?? 0;
  if (focus) root.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}

/** A native select whose option texts are already looked up. `value` is the one chosen. */
export function select<T extends string>(
  id: string,
  options: readonly { readonly value: T; readonly text: string }[],
  value: T,
  onChange: (value: T) => void,
): HTMLSelectElement {
  const node = h('select', 'select');
  node.id = id;
  node.dataset['focus'] = id;
  // The value of an option is its position, so that no id is ever on the page as text.
  options.forEach((option, index) => {
    const item = h('option', undefined, option.text);
    item.value = String(index);
    item.selected = option.value === value;
    node.append(item);
  });
  node.addEventListener('change', () => {
    const chosen = options[Number(node.value)];
    if (chosen) onChange(chosen.value);
  });
  return node;
}

/** An element made from SVG markup that the interface itself wrote (glyphs, icons, busts): never text a player reads. */
export function svg(markup: string, className?: string): SVGSVGElement {
  const template = document.createElement('template');
  template.innerHTML = markup.trim();
  const node = template.content.firstElementChild as SVGSVGElement;
  if (className) node.setAttribute('class', `${node.getAttribute('class') ?? ''} ${className}`.trim());
  return node;
}
