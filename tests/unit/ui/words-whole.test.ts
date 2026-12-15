import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installFakeDom, removeFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

/*
 * Step 32b: a short line never breaks a word at its hyphen ("turn-based"): `setWordsWhole` (src/ui/text.ts) puts each word with a hyphen
 * inside it into a span that does not wrap (`.word-whole` in style.css) and leaves the line's text as it is. text.ts is type-checked with
 * the DOM's types; it is loaded from a computed address and typed here by hand, on the stand-in document (fake-dom.ts).
 */
const MODULE = '../../../src/ui/text.ts';
let setWordsWhole: (element: FakeElement, text: string) => void;

beforeAll(async () => {
  installFakeDom();
  ({ setWordsWhole } = (await import(/* @vite-ignore */ MODULE)) as { setWordsWhole: typeof setWordsWhole });
});
beforeEach(() => installFakeDom());
afterEach(() => removeFakeDom());

const make = (): FakeElement => (globalThis as unknown as { document: { createElement(tag: string): FakeElement } }).document.createElement('p');
const wholes = (node: FakeElement): string[] => node.childNodes.flatMap((child) => (child.nodeType === 1 && (child as FakeElement).className === 'word-whole' ? [child.textContent] : []));

describe('a word with a hyphen inside it stays whole in a short line', () => {
  it('wraps each such word with what stands round it up to the spaces, and keeps the line as it is', () => {
    const node = make();
    setWordsWhole(node, 'Paused: this game comes from the turn-based version.');
    expect(node.textContent).toBe('Paused: this game comes from the turn-based version.');
    expect(wholes(node)).toEqual(['turn-based']);
    setWordsWhole(node, 'A "well-made" (half-built) ark-yard, then more.');
    expect(node.textContent).toBe('A "well-made" (half-built) ark-yard, then more.');
    expect(wholes(node)).toEqual(['"well-made"', '(half-built)', 'ark-yard,']);
  });

  it('leaves a line with no such word as plain text, a dash between spaces too, and does nothing when the line is unchanged', () => {
    const node = make();
    setWordsWhole(node, 'Angehalten: Dieses Spiel kommt aus der rundenbasierten Version - so ist es.');
    expect(wholes(node)).toEqual([]);
    expect(node.childNodes.length).toBe(1);
    const before = node.childNodes[0];
    setWordsWhole(node, 'Angehalten: Dieses Spiel kommt aus der rundenbasierten Version - so ist es.');
    expect(node.childNodes[0]).toBe(before);
    setWordsWhole(node, '');
    expect(node.childNodes.length).toBe(0);
  });
});
