/**
 * Builds the address of a Bible chapter in the Study Edition on wol.jw.org
 * from a reference such as "Genesis 6:14-16". It only builds the address:
 * nothing in the game or the tools ever fetches it (CONTRIBUTING section 1).
 *
 * Address patterns, from `docs/history-notes.md`, C4:
 * - English: https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/<book>/<chapter>
 * - German:  https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/<book>/<chapter>
 */

export type LinkLanguage = 'en' | 'de';

interface Book {
  /** The book's number in the Bible, as used in the address. */
  readonly number: number;
  /** A book with one chapter is referred to by verse alone, as in "Jude 14, 15". */
  readonly singleChapter: boolean;
}

/** The books the content refers to, by their name in the English Study Edition. */
const BOOKS: Readonly<Record<string, Book>> = {
  Genesis: { number: 1, singleChapter: false },
  Matthew: { number: 40, singleChapter: false },
  Luke: { number: 42, singleChapter: false },
  Hebrews: { number: 58, singleChapter: false },
  '1 Peter': { number: 60, singleChapter: false },
  '2 Peter': { number: 61, singleChapter: false },
  Jude: { number: 65, singleChapter: true },
};

const BASE: Readonly<Record<LinkLanguage, string>> = {
  en: 'https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty',
  de: 'https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty',
};

/** A book name, then the chapter and verses: "Genesis 6:14-16", "Genesis 1", "Jude 14, 15". */
const REFERENCE = /^((?:[1-3] )?[A-Z][a-z]+) (\d+)(:[\d,\- –]+)?$|^((?:[1-3] )?[A-Z][a-z]+) (\d+[\d,\- –]*)$/;

/**
 * The address of the chapter that one reference points to, in the given
 * language, or `undefined` when the reference cannot be read or its book is not listed.
 */
export function chapterAddress(reference: string, language: LinkLanguage): string | undefined {
  const match = REFERENCE.exec(reference.trim());
  if (!match) return undefined;
  const name = match[1] ?? match[4];
  if (name === undefined) return undefined;
  const book = BOOKS[name];
  if (!book) return undefined;

  let chapter: number;
  if (book.singleChapter) {
    // "Jude 14, 15" names verses of the one chapter; "Jude 1:14" names the chapter too.
    chapter = match[3] !== undefined ? Number(match[2]) : 1;
  } else if (match[2] !== undefined) {
    chapter = Number(match[2]);
  } else {
    // A list of numbers without a colon only makes sense for a single-chapter book.
    return undefined;
  }
  if (chapter < 1 || (book.singleChapter && chapter !== 1)) return undefined;
  return `${BASE[language]}/${book.number}/${chapter}`;
}
