import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getLanguage, setLanguage, t } from '../../../src/i18n/index.ts';
import { CREDITS } from '../../../src/ui/credits/data.ts';
import { CREDIT_KINDS } from '../../../src/ui/credits/types.ts';
import type { CreditsData } from '../../../src/ui/credits/types.ts';
import { fakeDocument, installFakeDom, removeFakeDom } from './fake-dom.ts';
import type { FakeElement, FakeNode } from './fake-dom.ts';

/*
 * The credits screen (src/ui/credits/screen.ts) rendered from the real generated data (`CREDITS`) and from data of the tests' own, on a
 * stand-in document: one row for every work and every library, each with exactly the names, links and licences of its data, the
 * sections in the order of kinds and none for a kind with no work, the line for a changed work under a licence that asks for credit,
 * a copyright notice, a second licence, and a library's licence text behind a closed disclosure. The module is type-checked with the
 * DOM's types (tsconfig.app.json); the unit tests' project has none, so it is loaded from a computed address and typed here by hand.
 */
interface CreditsModule {
  mountCredits(host: unknown, deps: { onBack(): void; data?: CreditsData }): { root: FakeElement; dispose(): void };
}
const MODULE = '../../../src/ui/credits/screen.ts';
let mountCredits: CreditsModule['mountCredits'];
beforeAll(async () => {
  installFakeDom();
  ({ mountCredits } = (await import(/* @vite-ignore */ MODULE)) as CreditsModule);
});
afterAll(() => removeFakeDom());
beforeEach(() => {
  installFakeDom();
  setLanguage('en');
});

function render(data?: CreditsData): FakeElement {
  const host = fakeDocument.createElement('div');
  fakeDocument.body.append(host);
  return mountCredits(host, { onBack: () => undefined, ...(data ? { data } : {}) }).root;
}

const texts = (row: FakeElement, selector: string): string[] => row.querySelectorAll(selector).map((n) => n.textContent);
const hrefs = (row: FakeElement): string[] => row.querySelectorAll('a').map((a) => a.href);

/** Data of the tests' own, cast once here (the lint rule allows a cast to the credits' types in tests only). */
const own = (data: unknown): CreditsData => data as CreditsData;
const CC0 = { name: 'CC0-1.0', page: 'https://creativecommons.org/publicdomain/zero/1.0/' };
const CCBY = { name: 'CC-BY-4.0', page: 'https://creativecommons.org/licenses/by/4.0/' };
const work = (change: Record<string, unknown>) => ({ kind: 'model', work: 'Goat', by: 'D. Maker', page: 'https://example.org/goat', licences: [CC0], attribution: false, changed: false, notice: null, ...change });

describe('the credits from the real data', () => {
  for (const lang of ['en', 'de'] as const) {
    it(`show one row for every work and every library, each with its data and nothing else, in ${lang} (F2)`, () => {
      setLanguage(lang);
      const root = render();
      const rows = root.querySelectorAll('.credits-row:not(.is-own)');
      expect(rows).toHaveLength(CREDITS.works.length + CREDITS.libraries.length);
      CREDITS.works.forEach((w, i) => {
        const row = rows[i] as FakeElement;
        expect(row.dataset['kind']).toBe(w.kind);
        expect(texts(row, '.credits-what')).toEqual([w.work]);
        expect(texts(row, '.credits-by')).toEqual([t('ui.credits.by', { author: w.by })]);
        // The source's page first, then each licence linked to its page.
        expect(hrefs(row)).toEqual([w.page, ...w.licences.map((l) => l.page)]);
        expect(texts(row, 'a')).toEqual([t('ui.credits.source_link'), ...w.licences.map((l) => t('ui.credits.licence_link', { licence: l.name }))]);
        expect(row.querySelectorAll('p')).toHaveLength(3 + (w.attribution && w.changed ? 1 : 0) + (w.notice ? 1 : 0));
      });
      CREDITS.libraries.forEach((library, i) => {
        const row = rows[CREDITS.works.length + i] as FakeElement;
        expect(row.dataset['kind']).toBe('library');
        expect(texts(row, '.credits-what')).toEqual([library.name]);
        expect(texts(row, '.credits-by')).toEqual([t('ui.credits.version', { version: library.version })]);
        expect(hrefs(row)).toEqual([library.page]);
        expect(texts(row, '.credits-licence')).toEqual([t('ui.credits.licence', { licence: library.licence })]);
        const details = row.querySelector('details.credits-licence-text') as FakeElement;
        expect(details.hasAttribute('open')).toBe(false);
        expect(texts(details, 'summary')).toEqual([t('ui.credits.licence_text')]);
        expect(texts(details, 'pre')).toEqual([library.licenceText]);
      });
      expect(getLanguage()).toBe(lang);
    });
  }

  it('name each maker by name alone: no role or other English description in brackets beside it', () => {
    for (const w of CREDITS.works) expect(w.by, w.work).not.toMatch(/[()[\]]/);
    expect(CREDITS.works.find((w) => w.page.endsWith('/rock_boulder_dry'))?.by).toBe('Dimitrios Savva, Rico Cilliers');
  });

  it('set the sections in the order of kinds, the libraries last, with a heading each', () => {
    const root = render();
    const kinds = root.querySelectorAll('.credits-section').map((s) => s.dataset['kind'] ?? 'own');
    const used = CREDIT_KINDS.filter((kind) => CREDITS.works.some((w) => w.kind === kind));
    expect(kinds).toEqual(['own', ...used, ...(CREDITS.libraries.length > 0 ? ['library'] : [])]);
    // Today: models, surfaces, typefaces, the instrument recordings in the music (step 34) and sound recordings, and three.js.
    expect(kinds).toEqual(['own', 'model', 'texture', 'font', 'sample', 'ambience', 'library']);
    const headings = root.querySelectorAll('.credits-section h2').map((h) => h.textContent);
    expect(headings).toEqual([t('ui.credits.own_heading'), t('ui.credits.kind_model'), t('ui.credits.kind_texture'), t('ui.credits.kind_font'), t('ui.credits.kind_sample'), t('ui.credits.kind_ambience'), t('ui.credits.libraries_heading')]);
  });

  it('end with the line on the full list and its link to docs/assets.md, and the project page', () => {
    const root = render();
    const foot = root.querySelector('.credits-foot') as FakeElement;
    expect(texts(foot, 'p').slice(0, 1)).toEqual([t('ui.credits.full_list')]);
    expect(hrefs(foot)).toEqual(['https://github.com/MarcusCalidus/project-tevah/blob/main/docs/assets.md', 'https://github.com/MarcusCalidus/project-tevah']);
    expect(texts(foot, 'a')).toEqual([t('ui.credits.full_list_link'), t('ui.title.project_link')]);
  });
});

describe('the credits from data of the tests\' own', () => {
  it('show nothing for a kind with no work, and no libraries\' section without a library', () => {
    const root = render(own({ works: [work({ kind: 'sample', work: 'Harp C4' })], libraries: [] }));
    expect(root.querySelectorAll('.credits-section').map((s) => s.dataset['kind'] ?? 'own')).toEqual(['own', 'sample']);
    expect(texts(root, '.credits-section[data-kind="sample"] h2')).toEqual([t('ui.credits.kind_sample')]);
  });

  it('say that a changed work under a licence that asks for credit was changed, and keep its copyright notice as written (S1, N3)', () => {
    const root = render(own({ works: [work({ licences: [CCBY], attribution: true, changed: true, notice: '© 2024 D. Maker' }), work({ work: 'Ox', page: 'https://example.org/ox', licences: [CCBY], attribution: true })], libraries: [] }));
    const [goat, ox] = root.querySelectorAll('.credits-row:not(.is-own)') as [FakeElement, FakeElement];
    expect(texts(goat, '.credits-changed')).toEqual([t('ui.credits.changed')]);
    expect(texts(goat, '.credits-legal')).toEqual(['© 2024 D. Maker']);
    expect(texts(ox, '.credits-changed, .credits-legal')).toEqual([]);
    // CC0 asks for nothing: a changed CC0 work has no such line.
    const cc0 = render(own({ works: [work({ changed: true })], libraries: [] }));
    expect(texts(cc0, '.credits-changed')).toEqual([]);
  });

  it('link every licence of a work, a second one too, and name a licence without a page unlinked (S2, S5)', () => {
    const root = render(own({ works: [work({ licences: [CC0, { name: 'OFL-1.1', page: 'https://example.org/ofl' }, { name: 'Own terms', page: '' }] })], libraries: [] }));
    const row = root.querySelector('.credits-row:not(.is-own)') as FakeElement;
    expect(hrefs(row)).toEqual(['https://example.org/goat', CC0.page, 'https://example.org/ofl']);
    expect(texts(row, '.credits-licence')).toEqual([t('ui.credits.licence', { licence: 'Own terms' })]);
  });

  it('show a typeface under its own heading, and every library with its licence text (S3, S4, S6)', () => {
    const root = render(
      own({
        works: [work({ kind: 'font', work: 'Face', by: 'Type Maker', licences: [{ name: 'OFL-1.1', page: 'https://example.org/ofl' }] })],
        libraries: [
          { name: 'liba', version: '1.0.0', licence: 'MIT', page: 'https://example.org/liba', licenceText: 'MIT License\n\nCopyright A' },
          { name: 'libb', version: '2.0.0', licence: 'ISC', page: 'https://example.org/libb', licenceText: 'ISC License\n\nCopyright B' },
        ],
      }),
    );
    expect(texts(root, '.credits-section[data-kind="font"] .credits-what')).toEqual(['Face']);
    expect(texts(root, '.credits-section[data-kind="library"] .credits-what')).toEqual(['liba', 'libb']);
    expect(texts(root, '.credits-section[data-kind="library"] pre')).toEqual(['MIT License\n\nCopyright A', 'ISC License\n\nCopyright B']);
  });

  it('let a title that is a file name break after its underscores and nowhere else; the title stays as written (step 34)', () => {
    const root = render(own({ works: [work({ work: 'zurna_0001_[turkish]_4_shots_mono.flac' }), work({ work: 'Scale of Huzzam Makam' })], libraries: [] }));
    const [long, plain] = root.querySelectorAll('.credits-what') as [FakeElement, FakeElement];
    expect(long.textContent).toBe('zurna_0001_[turkish]_4_shots_mono.flac');
    // Text, a break place, text, and so on: every break place stands right after a piece that ends in an underscore.
    expect(long.childNodes.map((n) => (n.nodeType === 3 ? n.textContent : (n as FakeElement).tagName))).toEqual(['zurna_', 'WBR', '0001_', 'WBR', '[turkish]_', 'WBR', '4_', 'WBR', 'shots_', 'WBR', 'mono.flac']);
    expect(plain.childNodes.map((n) => (n.nodeType === 3 ? n.textContent : (n as FakeElement).tagName))).toEqual(['Scale of Huzzam Makam']);
  });
});

describe('the credits in the pseudo-language', () => {
  /** Every text node under a node, with the text set on an element as a whole (`textContent`) counted as one. */
  function textsOf(node: FakeNode, out: string[] = []): string[] {
    if (node.nodeType === 3) {
      if (node.textContent.trim()) out.push(node.textContent);
      return out;
    }
    for (const child of node.childNodes) textsOf(child, out);
    return out;
  }

  it('mark every text, the changed line and the notice of a work too: nothing of ours stands unmarked (B2)', () => {
    setLanguage('xx');
    const root = render(
      own({
        works: [work({ licences: [CCBY], attribution: true, changed: true, notice: '© 2024 D. Maker' }), ...CREDITS.works],
        libraries: CREDITS.libraries,
      }),
    );
    // The work made up here, and every real one that was changed under a licence that asks for credit (the music's four, step 34).
    expect(texts(root, '.credits-changed')).toHaveLength(1 + CREDITS.works.filter((w) => w.attribution && w.changed).length);
    expect(texts(root, '.credits-legal')).toHaveLength(1);
    const all = textsOf(root);
    expect(all.length).toBeGreaterThan(50);
    // A text is marked as a whole (a name shown as written, a line without a value), or its literal parts are (a template with a name).
    for (const text of all) expect(text.trim().startsWith('⟦') && text.trim().endsWith('⟧'), text).toBe(true);
  });
});

describe('the lines on what the project made itself', () => {
  it('say the music is all scores in code only while no recorded instrument is on record (F1)', async () => {
    const { readFileSync } = await import('node:fs');
    const manifest = JSON.parse(readFileSync(new URL('../../../assets/manifest.json', import.meta.url), 'utf8')) as { files: { kind: string }[] };
    const english = JSON.parse(readFileSync(new URL('../../../src/lang/en/ui.json', import.meta.url), 'utf8')) as Record<string, string>;
    const scoresOnly = "The music is Project Tevah's own, written as scores in code.";
    // A recorded instrument note (kind "sample") makes the line untrue: it must be rewritten (its German follows) before one is added.
    // A recording of the music (kind "music", step 34) makes it untrue as well.
    if (manifest.files.some((file) => file.kind === 'sample' || file.kind === 'music')) expect(english['ui.credits.own_music'], 'ui.credits.own_music still says the music is all scores in code').not.toBe(scoresOnly);
    else expect(english['ui.credits.own_music']).toBe(scoresOnly);
  });

  it('credit the album\'s recordings as the maintainer asked, while they are on record (step 34)', async () => {
    const { readFileSync } = await import('node:fs');
    const manifest = JSON.parse(readFileSync(new URL('../../../assets/manifest.json', import.meta.url), 'utf8')) as { files: { kind: string }[] };
    const english = JSON.parse(readFileSync(new URL('../../../src/lang/en/ui.json', import.meta.url), 'utf8')) as Record<string, string>;
    const german = JSON.parse(readFileSync(new URL('../../../src/lang/de/ui.json', import.meta.url), 'utf8')) as Record<string, [string, string]>;
    expect(manifest.files.some((file) => file.kind === 'music')).toBe(true);
    expect(english['ui.credits.own_music']).toMatch(/^Music: "Noah's Ark: Cubit by Cubit — Symphonic Album" by Marco Warm\. /);
    expect(german['ui.credits.own_music']?.[0]).toMatch(/^Musik: „Noah's Ark: Cubit by Cubit — Symphonic Album“ von Marco Warm\. /);
  });
});
