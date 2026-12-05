import { describe, expect, it } from 'vitest';
import { contentItems } from '../../src/content/items.ts';
import { chapterAddress } from '../../src/content/links.ts';

const EN = 'https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty';
const DE = 'https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty';

describe('chapter address on wol.jw.org', () => {
  it('builds the English and the German chapter address from a verse range', () => {
    expect(chapterAddress('Genesis 6:14-16', 'en')).toBe(`${EN}/1/6`);
    expect(chapterAddress('Genesis 6:14-16', 'de')).toBe(`${DE}/1/6`);
  });

  it('reads verse lists, whole chapters and numbered books', () => {
    expect(chapterAddress('Genesis 6:4, 11-13', 'en')).toBe(`${EN}/1/6`);
    expect(chapterAddress('Genesis 1', 'de')).toBe(`${DE}/1/1`);
    expect(chapterAddress('1 Peter 3:20', 'en')).toBe(`${EN}/60/3`);
    expect(chapterAddress('2 Peter 2:5', 'de')).toBe(`${DE}/61/2`);
    expect(chapterAddress('Matthew 24:38, 39', 'en')).toBe(`${EN}/40/24`);
    expect(chapterAddress('Luke 17:27', 'de')).toBe(`${DE}/42/17`);
    expect(chapterAddress('Hebrews 11:7', 'en')).toBe(`${EN}/58/11`);
  });

  it('treats the numbers after a single-chapter book as verses', () => {
    expect(chapterAddress('Jude 14, 15', 'en')).toBe(`${EN}/65/1`);
    expect(chapterAddress('Jude 14', 'de')).toBe(`${DE}/65/1`);
    expect(chapterAddress('Jude 1:14', 'en')).toBe(`${EN}/65/1`);
  });

  it('gives no address for a reference it cannot read or a book it does not list', () => {
    expect(chapterAddress('Exodus 3:14', 'en')).toBeUndefined();
    expect(chapterAddress('Genesis', 'en')).toBeUndefined();
    expect(chapterAddress('Genesis 0:1', 'en')).toBeUndefined();
    expect(chapterAddress('Genesis 14, 15', 'en')).toBeUndefined();
    expect(chapterAddress('Jude 2:1', 'en')).toBeUndefined();
    expect(chapterAddress('', 'de')).toBeUndefined();
  });

  it('builds an address for every reference in the content index', () => {
    for (const item of contentItems) {
      for (const reference of item.references) {
        expect(chapterAddress(reference, 'en'), `${item.id}: ${reference}`).toBeDefined();
        expect(chapterAddress(reference, 'de'), `${item.id}: ${reference}`).toBeDefined();
      }
    }
  });
});
