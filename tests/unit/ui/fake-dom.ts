/*
 * A small stand-in for the browser's document, for unit tests of interface code that builds and updates DOM nodes (the unit tests run in
 * Node without a DOM library). It keeps what the interface sets and reads: elements with their attributes, classes, data attributes,
 * children, text, listeners, focus and scroll position, and answers the simple selectors the interface uses (a tag, `.class`, `[attr]`,
 * `[attr="value"]`, `:not(...)` of one of those, descendants, and lists with commas). Layout, styles and events beyond plain listeners
 * are for the browser tests.
 */

type Listener = (event: FakeEvent) => void;

export class FakeEvent {
  defaultPrevented = false;
  readonly type: string;
  readonly key: string;
  target: FakeElement | null = null;
  readonly altKey = false;
  readonly ctrlKey = false;
  readonly metaKey = false;
  /** A key held down sends its keydown again with `repeat` set. */
  readonly repeat: boolean;
  constructor(type: string, init: { key?: string; repeat?: boolean } = {}) {
    this.type = type;
    this.key = init.key ?? '';
    this.repeat = init.repeat ?? false;
  }
  preventDefault(): void {
    this.defaultPrevented = true;
  }
}

class FakeClassList {
  private readonly owner: FakeElement;
  constructor(owner: FakeElement) {
    this.owner = owner;
  }
  private get list(): string[] {
    return this.owner.className.split(/\s+/).filter(Boolean);
  }
  add(...names: string[]): void {
    this.owner.className = [...new Set([...this.list, ...names])].join(' ');
  }
  remove(...names: string[]): void {
    this.owner.className = this.list.filter((name) => !names.includes(name)).join(' ');
  }
  toggle(name: string, force?: boolean): boolean {
    const on = force ?? !this.contains(name);
    if (on) this.add(name);
    else this.remove(name);
    return on;
  }
  contains(name: string): boolean {
    return this.list.includes(name);
  }
}

const camelToDash = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const dashToCamel = (name: string): string => name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

export class FakeText {
  parentNode: FakeElement | null = null;
  readonly nodeType = 3;
  textContent: string;
  constructor(text: string) {
    this.textContent = text;
  }
  get nextSibling(): FakeNode | null {
    return siblingAfter(this);
  }
  remove(): void {
    detach(this);
  }
}

export type FakeNode = FakeElement | FakeText;

function siblingAfter(node: FakeNode): FakeNode | null {
  const parent = node.parentNode;
  if (!parent) return null;
  const at = parent.childNodes.indexOf(node);
  return parent.childNodes[at + 1] ?? null;
}

function detach(node: FakeNode): void {
  const parent = node.parentNode;
  if (!parent) return;
  const at = parent.childNodes.indexOf(node);
  if (at >= 0) parent.childNodes.splice(at, 1);
  node.parentNode = null;
}

interface Simple {
  readonly tag?: string;
  readonly classes: readonly string[];
  readonly attrs: readonly { readonly name: string; readonly value?: string }[];
  readonly not: readonly Simple[];
}

function parseSimple(text: string): Simple {
  let rest = text.trim();
  const not: Simple[] = [];
  rest = rest.replace(/:not\(([^)]*)\)/g, (_, inner: string) => {
    not.push(parseSimple(inner));
    return '';
  });
  const attrs: { name: string; value?: string }[] = [];
  rest = rest.replace(/\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/g, (_, name: string, value?: string) => {
    attrs.push(value === undefined ? { name } : { name, value });
    return '';
  });
  const classes = [...rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map((m) => m[1] ?? '');
  const tag = /^[a-zA-Z][a-zA-Z0-9]*/.exec(rest)?.[0];
  return tag ? { tag: tag.toLowerCase(), classes, attrs, not } : { classes, attrs, not };
}

function matchesSimple(node: FakeElement, simple: Simple): boolean {
  if (simple.tag && node.tagName.toLowerCase() !== simple.tag) return false;
  for (const name of simple.classes) if (!node.classList.contains(name)) return false;
  for (const attr of simple.attrs) {
    const value = node.getAttribute(attr.name);
    if (value === null || (attr.value !== undefined && value !== attr.value)) return false;
  }
  for (const inner of simple.not) if (matchesSimple(node, inner)) return false;
  return true;
}

/** Whether a node matches a selector: a comma list of descendant chains of simple selectors. */
function matches(node: FakeElement, selector: string): boolean {
  return selector.split(',').some((part) => {
    const chain = part.trim().split(/\s+/).map(parseSimple);
    const last = chain[chain.length - 1];
    if (!last || !matchesSimple(node, last)) return false;
    let at: FakeElement | null = node.parentElement;
    for (let i = chain.length - 2; i >= 0; i--) {
      const want = chain[i];
      if (!want) return false;
      while (at && !matchesSimple(at, want)) at = at.parentElement;
      if (!at) return false;
      at = at.parentElement;
    }
    return true;
  });
}

export class FakeElement {
  readonly nodeType = 1;
  readonly tagName: string;
  className = '';
  readonly childNodes: FakeNode[] = [];
  parentNode: FakeElement | null = null;
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, Listener[]>();
  readonly style = {
    props: new Map<string, string>(),
    setProperty(name: string, value: string): void {
      this.props.set(name, value);
    },
  };
  scrollTop = 0;
  type = '';
  title = '';
  href = '';
  target = '';
  rel = '';
  id = '';
  alt = '';
  src = '';
  decoding = '';
  draggable = false;
  inert = false;
  tabIndex = -1;
  readonly isContentEditable = false;
  readonly classList = new FakeClassList(this);
  readonly dataset: Record<string, string>;
  /** A `template`'s content: the element made from its markup. */
  readonly content = { firstElementChild: null as FakeElement | null };

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
    const attributes = this.attributes;
    this.dataset = new Proxy({} as Record<string, string>, {
      get: (_, name: string) => attributes.get(`data-${camelToDash(name)}`),
      set: (_, name: string, value: unknown) => (attributes.set(`data-${camelToDash(name)}`, String(value)), true),
      deleteProperty: (_, name: string) => (attributes.delete(`data-${camelToDash(name)}`), true),
      has: (_, name: string) => attributes.has(`data-${camelToDash(name)}`),
      ownKeys: () => [...attributes.keys()].filter((k) => k.startsWith('data-')).map((k) => dashToCamel(k.slice(5))),
      getOwnPropertyDescriptor: (_, name: string) =>
        attributes.has(`data-${camelToDash(name)}`) ? { enumerable: true, configurable: true, value: attributes.get(`data-${camelToDash(name)}`) } : undefined,
    });
  }

  // ---- Attributes
  setAttribute(name: string, value: string): void {
    if (name === 'class') this.className = value;
    else if (name === 'hidden') this.hiddenFlag = true;
    else this.attributes.set(name, String(value));
  }
  getAttribute(name: string): string | null {
    if (name === 'class') return this.className || null;
    if (name === 'hidden') return this.hiddenFlag ? '' : null;
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name: string): void {
    if (name === 'class') this.className = '';
    else if (name === 'hidden') this.hiddenFlag = false;
    else this.attributes.delete(name);
  }
  hasAttribute(name: string): boolean {
    return this.getAttribute(name) !== null;
  }
  private hiddenFlag = false;
  get hidden(): boolean {
    return this.hiddenFlag;
  }
  set hidden(value: boolean) {
    this.hiddenFlag = value;
  }

  // ---- Tree
  get children(): FakeElement[] {
    return this.childNodes.filter((n): n is FakeElement => n instanceof FakeElement);
  }
  get parentElement(): FakeElement | null {
    return this.parentNode;
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null;
  }
  get nextSibling(): FakeNode | null {
    return siblingAfter(this);
  }
  get childElementCount(): number {
    return this.children.length;
  }
  get isConnected(): boolean {
    return fakeDocument.documentElement.contains(this);
  }
  private adopt(node: FakeNode | string): FakeNode {
    const real = typeof node === 'string' ? new FakeText(node) : node;
    detach(real);
    real.parentNode = this;
    return real;
  }
  append(...nodes: (FakeNode | string)[]): void {
    for (const node of nodes) this.childNodes.push(this.adopt(node));
  }
  prepend(...nodes: (FakeNode | string)[]): void {
    this.childNodes.unshift(...nodes.map((node) => this.adopt(node)));
  }
  insertBefore(node: FakeNode, before: FakeNode | null): void {
    const real = this.adopt(node);
    const at = before ? this.childNodes.indexOf(before) : -1;
    // As the DOM does: a node to insert before that is not a child is an error (NotFoundError).
    if (before && at < 0) throw new Error("Failed to execute 'insertBefore' on 'Node': the node before which the new node is to be inserted is not a child of this node.");
    if (at < 0) this.childNodes.push(real);
    else this.childNodes.splice(at, 0, real);
  }
  replaceChildren(...nodes: (FakeNode | string)[]): void {
    for (const child of [...this.childNodes]) detach(child);
    this.append(...nodes);
  }
  replaceWith(node: FakeNode): void {
    const parent = this.parentNode;
    if (!parent) return;
    parent.insertBefore(node, this);
    detach(this);
  }
  remove(): void {
    detach(this);
  }
  contains(node: unknown): boolean {
    for (let at = node as FakeNode | null; at; at = at.parentNode) if (at === this) return true;
    return false;
  }
  get textContent(): string {
    return this.childNodes.map((n) => n.textContent).join('');
  }
  set textContent(text: string) {
    this.replaceChildren(...(text === '' ? [] : [text]));
  }
  set innerHTML(markup: string) {
    // Only a template's SVG markup is parsed: its root element, with its class.
    const tag = /^<([a-zA-Z]+)/.exec(markup)?.[1] ?? 'svg';
    const made = new FakeElement(tag);
    const cls = /^<[^>]*class="([^"]*)"/.exec(markup)?.[1];
    if (cls) made.className = cls;
    this.content.firstElementChild = made;
  }

  // ---- Queries
  matches(selector: string): boolean {
    return matches(this, selector);
  }
  closest(selector: string): FakeElement | null {
    if (matches(this, selector)) return this;
    return this.parentElement?.closest(selector) ?? null;
  }
  querySelectorAll(selector: string): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (node: FakeElement): void => {
      for (const child of node.children) {
        if (matches(child, selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  /** Every element under this one, this one first. */
  all(): FakeElement[] {
    return [this, ...this.children.flatMap((child) => child.all())];
  }

  // ---- Events and focus
  addEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((f) => f !== fn),
    );
  }
  dispatchEvent(event: FakeEvent): void {
    event.target ??= this;
    for (const fn of this.listeners.get(event.type) ?? []) fn(event);
    if (this.parentNode) this.parentNode.dispatchEvent(event);
    else if (this === fakeDocument.documentElement) fakeDocument.dispatchEvent(event);
  }
  click(): void {
    this.dispatchEvent(new FakeEvent('click'));
  }
  focus(): void {
    fakeDocument.activeElement = this;
  }
  blur(): void {
    if (fakeDocument.activeElement === this) fakeDocument.activeElement = fakeDocument.body;
  }
  /** No layout: every box is empty, at the origin. */
  getBoundingClientRect(): { top: number; left: number; bottom: number; right: number; width: number; height: number } {
    return { top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 };
  }
}

class FakeDocument {
  readonly documentElement = new FakeElement('html');
  readonly body = new FakeElement('body');
  readonly head = new FakeElement('head');
  activeElement: FakeElement = this.body;
  title = '';
  readonly listeners = new Map<string, Listener[]>();
  constructor() {
    this.documentElement.append(this.head, this.body);
  }
  createElement(tag: string): FakeElement {
    return new FakeElement(tag);
  }
  /** An SVG element (the compass's picture) as a plain element: its attributes and children are all a test reads. */
  createElementNS(_namespace: string, tag: string): FakeElement {
    return new FakeElement(tag);
  }
  querySelectorAll(selector: string): FakeElement[] {
    return [this.documentElement, ...this.documentElement.querySelectorAll(selector)].filter((n) => n.matches(selector));
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  addEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((f) => f !== fn),
    );
  }
  dispatchEvent(event: FakeEvent): void {
    event.target ??= this.activeElement;
    for (const fn of this.listeners.get(event.type) ?? []) fn(event);
  }
}

export let fakeDocument = new FakeDocument();

/** Puts a fresh stand-in document and window in place of the browser's; returns the document. */
export function installFakeDom(size: { width: number; height: number } = { width: 1440, height: 900 }): FakeDocument {
  fakeDocument = new FakeDocument();
  const g = globalThis as Record<string, unknown>;
  g['document'] = fakeDocument;
  g['HTMLElement'] = FakeElement;
  g['Element'] = FakeElement;
  g['Node'] = FakeElement;
  g['CSS'] = { escape: (text: string) => text.replace(/["\\]/g, '\\$&') };
  g['Image'] = class {
    src = '';
    addEventListener(): void {}
  };
  const windowListeners = new Map<string, Listener[]>();
  g['window'] = {
    innerWidth: size.width,
    innerHeight: size.height,
    listeners: windowListeners,
    addEventListener: (type: string, fn: Listener) => windowListeners.set(type, [...(windowListeners.get(type) ?? []), fn]),
    removeEventListener: (type: string, fn: Listener) =>
      windowListeners.set(
        type,
        (windowListeners.get(type) ?? []).filter((f) => f !== fn),
      ),
    dispatchEvent: (event: FakeEvent) => {
      for (const fn of windowListeners.get(event.type) ?? []) fn(event);
    },
    location: { search: '' },
  };
  return fakeDocument;
}

/** Takes the stand-ins away again. */
export function removeFakeDom(): void {
  const g = globalThis as Record<string, unknown>;
  for (const name of ['document', 'HTMLElement', 'Element', 'Node', 'CSS', 'Image', 'window']) delete g[name];
}

/** A key pressed with the focus where it is. */
export function pressKey(key: string, repeat = false): FakeEvent {
  const event = new FakeEvent('keydown', { key, repeat });
  event.target = fakeDocument.activeElement;
  fakeDocument.dispatchEvent(event);
  return event;
}
