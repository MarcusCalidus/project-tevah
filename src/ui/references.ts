import { isMarked } from '../i18n/index.ts';
import { splitReferences } from './reference-split.ts';

/** The DOM side of src/ui/reference-split.ts: each reference of a drawn text is put in a span that does not break (`.ref`, play.css). */

/** Wraps the references of every text node under `root` (the ones already wrapped are left alone). */
export function wrapReferences(root: Node): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const found: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || parent.closest('.ref, script, style, textarea')) continue;
    // (The pseudo-language marks every text with brackets that must stay in one piece; it is not played, so it is left as it is.)
    const own = node.textContent ?? '';
    if (/\d:\d/.test(own) && !isMarked(own)) found.push(node as Text);
  }
  for (const node of found) {
    const pieces = splitReferences(node.textContent ?? '');
    if (!pieces.some((piece) => piece.reference)) continue;
    const parts = pieces.map((piece) => {
      if (!piece.reference) return document.createTextNode(piece.text);
      const span = document.createElement('span');
      span.className = 'ref';
      span.textContent = piece.text;
      return span;
    });
    node.replaceWith(...parts);
  }
}

/** Keeps the references of everything that is drawn under `root`, now and later, whole. */
export function keepReferencesWhole(root: HTMLElement): void {
  wrapReferences(root);
  new MutationObserver((records) => {
    for (const record of records) {
      for (const added of record.addedNodes) if (added.nodeType === Node.ELEMENT_NODE || added.nodeType === Node.TEXT_NODE) wrapReferences(added.nodeType === Node.TEXT_NODE ? (added.parentNode ?? root) : added);
      if (record.type === 'characterData' && record.target.parentNode) wrapReferences(record.target.parentNode);
    }
  }).observe(root, { childList: true, subtree: true, characterData: true });
}
