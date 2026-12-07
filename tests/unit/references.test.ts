import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { splitReferences } from '../../src/ui/reference-split.ts';

const texts = (lang: 'en' | 'de'): string[] => {
  const entries = JSON.parse(readFileSync(`src/lang/${lang}/content.json`, 'utf8')) as Record<string, string | [string, string]>;
  return Object.values(entries).map((entry) => (typeof entry === 'string' ? entry : entry[0]));
};

describe('scripture references are cut out whole, in both languages', () => {
  it('keeps the forms that occur: a numbered book, a range, verses after commas', () => {
    expect(splitReferences('Siehe (1. Mose 6:16).').filter((p) => p.reference).map((p) => p.text)).toEqual(['1. Mose 6:16']);
    expect(splitReferences('(1 Peter 3:20)').filter((p) => p.reference).map((p) => p.text)).toEqual(['1 Peter 3:20']);
    expect(splitReferences('Hebräer 11:7 und 2. Petrus 2:5').filter((p) => p.reference).map((p) => p.text)).toEqual(['Hebräer 11:7', '2. Petrus 2:5']);
    expect(splitReferences('(Genesis 7:1, 4, 10)').filter((p) => p.reference).map((p) => p.text)).toEqual(['Genesis 7:1, 4, 10']);
    expect(splitReferences('(1. Mose 6:14-16, 22)').filter((p) => p.reference).map((p) => p.text)).toEqual(['1. Mose 6:14-16, 22']);
  });

  it('leaves a text without a reference as one plain piece', () => {
    expect(splitReferences('Nothing to see here: 3 of 4.')).toEqual([{ text: 'Nothing to see here: 3 of 4.', reference: false }]);
  });

  for (const lang of ['en', 'de'] as const) {
    it(`finds every chapter-and-verse in the ${lang} content, each inside one piece that starts with its book, and loses no character`, () => {
      let references = 0;
      for (const text of texts(lang)) {
        const pieces = splitReferences(text);
        expect(pieces.map((p) => p.text).join('')).toBe(text);
        for (const verse of text.matchAll(/\d+:\d+/g)) {
          const at = verse.index ?? 0;
          let start = 0;
          const piece = pieces.find((p) => {
            const found = at >= start && at < start + p.text.length;
            start += p.text.length;
            return found;
          });
          expect(piece?.reference, `"${verse[0]}" in "${text.slice(Math.max(0, at - 20), at + 12)}"`).toBe(true);
          expect(piece?.text).toMatch(/^(?:\d\.? )?[A-ZÄÖÜ][A-Za-zÄÖÜäöüß]+ \d+:/);
          references++;
        }
      }
      expect(references).toBeGreaterThan(20);
    });
  }
});
