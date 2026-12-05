import type { Page } from '@playwright/test';
import { pseudoUrl } from './ports.ts';
import { judge } from './text-rules.ts';

/**
 * Text that appears later in the same state: a toast that comes and goes, text that is filled in after a
 * delay, an attribute that changes. The check of a state (`expectOnlyTranslatedText`) looks at the page
 * as it is at that moment and misses these.
 *
 * The recorder is an init script with a MutationObserver. It sees every text node and every presenting
 * attribute that is added or changed in the document and in shadow roots opened later, in every
 * navigation of the page, and hands each to the test process. At the end of every test (the shared
 * fixture in tests/e2e/fixtures.ts does it, so no spec can forget it) everything recorded while the
 * page ran in `lang=xx` is judged with the same rule as the page walk. Text in an element that is hidden when
 * it is recorded is left out; text in an element that has already left the page is kept.
 */

export interface Seen {
  readonly origin: string;
  readonly lang: string | null;
  readonly where: string;
  readonly value: string;
}

export interface Recorder {
  /** Everything recorded while the page ran in `lang=xx` that is not translated text. */
  problems(): Promise<string[]>;
  /** Forgets what was recorded; for a test that adds untranslated text on purpose. */
  discard(): void;
}

const BINDING = '__tevahRecord';
const FLUSH = '__tevahFlush';

export async function installRecorder(page: Page): Promise<Recorder> {
  const records: Seen[] = [];
  await page.exposeFunction(BINDING, (batch: Seen[]) => {
    records.push(...batch);
  });
  await page.addInitScript(
    ([binding, flush]) => {
      const send = (window as unknown as { [key: string]: (batch: unknown[]) => void })[binding as string] as (batch: unknown[]) => void;
      const attributes = ['aria-label', 'title', 'alt', 'placeholder', 'aria-description', 'aria-placeholder', 'aria-valuetext', 'aria-roledescription', 'label', 'value'];
      const out: { origin: string; lang: string | null; where: string; value: string }[] = [];
      const push = (where: string, value: string | null | undefined) => {
        if (value && value.trim()) out.push({ origin: location.origin, lang: new URL(location.href).searchParams.get('lang'), where, value });
      };
      /** An element that is on the page and hidden is not text the player sees (yet). */
      const hidden = (el: Element | null): boolean => {
        if (!el) return false;
        if (el.isConnected) return typeof el.checkVisibility === 'function' && !el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
        // Already gone from the page when looked at (the callback runs after the change): only what it says itself can tell.
        for (let node: Element | null = el; node; node = node.parentElement) {
          if (node.hasAttribute('hidden') || (node as HTMLElement).style?.display === 'none') return true;
        }
        return false;
      };

      /**
       * Text written into an element that is hidden is kept with its element and judged once the element is
       * visible, which is checked after every change and once more when the test ends: a panel that is built
       * hidden and then shown is the normal way to write an interface. An element that left the page while
       * hidden is dropped; one that left while visible keeps its text (a toast).
       */
      const pending: { el: Element; item: { origin: string; lang: string | null; where: string; value: string } }[] = [];
      const consider = (el: Element, where: string, value: string | null | undefined) => {
        if (!value || !value.trim()) return;
        const item = { origin: location.origin, lang: new URL(location.href).searchParams.get('lang'), where, value };
        if (hidden(el)) pending.push({ el, item });
        else out.push(item);
      };
      const release = () => {
        for (let i = pending.length - 1; i >= 0; i--) {
          const { el, item } = pending[i] as (typeof pending)[number];
          if (!el.isConnected) pending.splice(i, 1);
          else if (!hidden(el)) {
            out.push(item);
            pending.splice(i, 1);
          }
        }
      };

      const text = (node: Text) => {
        const parent = node.parentElement;
        if (!parent || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(parent.tagName)) return;
        if (['TITLE', 'OPTION', 'OPTGROUP'].includes(parent.tagName) || parent.closest('svg')) {
          push(`${parent.localName} text`, node.data);
          return;
        }
        consider(parent, 'text', node.data);
        // The direct text nodes of one element read as one line.
        const direct = [...parent.childNodes].filter((child): child is Text => child.nodeType === Node.TEXT_NODE);
        if (direct.length > 1) consider(parent, 'text (direct text nodes together)', direct.map((child) => child.data).join(''));
      };
      const element = (el: Element) => {
        for (const name of attributes) consider(el, `${name} (${el.localName})`, el.getAttribute(name));
        if (el.shadowRoot) watch(el.shadowRoot);
      };
      const walk = (node: Node) => {
        if (node.nodeType === Node.TEXT_NODE) text(node as Text);
        else if (node.nodeType === Node.ELEMENT_NODE) element(node as Element);
        for (const child of node.childNodes) walk(child);
      };
      const handle = (records: MutationRecord[]) => {
        for (const record of records) {
          if (record.type === 'childList') record.addedNodes.forEach(walk);
          else if (record.type === 'characterData') text(record.target as Text);
          else if (record.attributeName && attributes.includes(record.attributeName)) {
            const target = record.target as Element;
            consider(target, `${record.attributeName} (${target.localName})`, target.getAttribute(record.attributeName));
          }
        }
        release();
        if (out.length > 0) send(out.splice(0));
      };
      const observer = new MutationObserver(handle);
      // style, class and hidden decide whether text is shown; they are watched but never judged as text.
      const options = { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...attributes, 'style', 'class', 'hidden', 'open'] };
      function watch(root: Node) {
        observer.observe(root, options);
      }
      watch(document);
      const attach = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
        const shadow = attach.call(this, init);
        watch(shadow);
        return shadow;
      };
      (window as unknown as { [key: string]: () => void })[flush as string] = () => handle(observer.takeRecords());
    },
    [BINDING, FLUSH],
  );

  return {
    async problems() {
      try {
        await page.evaluate((flush) => (window as unknown as { [key: string]: (() => void) | undefined })[flush]?.(), FLUSH);
      } catch {
        // The page is closed or has crashed; what was recorded before that still counts.
      }
      return records
        .filter((record) => record.lang === 'xx' && record.origin === new URL(pseudoUrl).origin)
        .flatMap((record) => {
          const verdict = judge(record.value);
          return verdict.problem ? [`${record.where}: ${JSON.stringify(record.value)}  (${verdict.problem})`] : [];
        });
    },
    discard() {
      records.length = 0;
    },
  };
}
