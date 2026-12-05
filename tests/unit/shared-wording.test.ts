import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentItems } from '../../src/content/items.ts';
import { sharedWordings } from '../../src/content/shared.ts';
import { englishLines, germanLines, loadCatalog } from '../../tools/lib/catalog.ts';

const root = join(import.meta.dirname, '..', '..');

/** German book names, from the book list of the German Study Edition (`docs/glossary.md`). */
const GERMAN_BOOKS: Readonly<Record<string, string>> = {
  Genesis: '1. Mose',
  Matthew: 'Matthäus',
  Hebrews: 'Hebräer',
  '1 Peter': '1. Petrus',
  '2 Peter': '2. Petrus',
  Jude: 'Judas',
};

function germanReference(reference: string): string {
  for (const [english, german] of Object.entries(GERMAN_BOOKS)) {
    if (reference.startsWith(`${english} `)) return german + reference.slice(english.length);
  }
  throw new Error(`No German book name for "${reference}"`);
}

/**
 * The sentence that ends with "(reference)." in a text, from the end of the sentence before it.
 * A sentence ends at ".", "?" or "!" followed by white space; the period after the number of a
 * German book ("1. Mose") only occurs inside a reference, which closes with ")" first.
 */
function sentenceBefore(text: string, reference: string): string | undefined {
  const tail = `(${reference}).`;
  const end = text.indexOf(tail);
  if (end < 0) return undefined;
  const before = text.slice(0, end);
  let start = 0;
  for (const match of before.matchAll(/[.?!]\s+/g)) start = match.index + match[0].length;
  return text.slice(start, end + tail.length);
}

describe('one wording per verse (CONTRIBUTING section 1)', () => {
  const catalog = loadCatalog(root);
  const languages = [
    { name: 'en', lines: englishLines(catalog), reference: (r: string) => r },
    { name: 'de', lines: new Map([...germanLines(catalog)].map(([key, [text]]) => [key, text])), reference: germanReference },
  ];

  it('finds the sentence that ends with a reference', () => {
    const text = 'A first line (1. Mose 6:11). The shared one, told here (1. Mose 6:4). After.';
    expect(sentenceBefore(text, '1. Mose 6:4')).toBe('The shared one, told here (1. Mose 6:4).');
    expect(sentenceBefore(text, '1. Mose 6:11')).toBe('A first line (1. Mose 6:11).');
    expect(sentenceBefore(text, '1. Mose 6:12')).toBeUndefined();
  });

  it('lists only keys that belong to a content item, each group with two keys or more', () => {
    const indexed = new Set(contentItems.flatMap((item) => item.textKeys));
    for (const group of sharedWordings) {
      expect(group.keys.length, group.reference).toBeGreaterThanOrEqual(2);
      for (const key of group.keys) expect(indexed.has(key), `${group.reference}: ${key}`).toBe(true);
    }
  });

  for (const group of sharedWordings) {
    for (const language of languages) {
      it(`tells ${group.reference} in the same words in every text (${language.name})`, () => {
        const reference = language.reference(group.reference);
        const sentences = group.keys.map((key) => {
          const text = language.lines.get(key);
          expect(text, `${key} has no ${language.name} text`).toBeDefined();
          const sentence = sentenceBefore(text ?? '', reference);
          expect(sentence, `${key}: no sentence ends with "(${reference})."`).toBeDefined();
          return { key, sentence };
        });
        const [first] = sentences;
        for (const { key, sentence } of sentences) {
          expect(sentence, `${key} differs from ${first?.key}`).toBe(first?.sentence);
        }
      });

      it(`lists every text that tells ${group.reference} in its group (${language.name})`, () => {
        const tail = `(${language.reference(group.reference)}).`;
        const telling = [...language.lines].filter(([, text]) => text.includes(tail)).map(([key]) => key);
        for (const key of telling) expect(group.keys, `${key} tells ${group.reference}; add it to src/content/shared.ts`).toContain(key);
      });
    }
  }
});
