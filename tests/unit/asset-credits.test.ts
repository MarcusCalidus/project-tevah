import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkAssets, checkManifest } from '../../tools/asset-check/check.ts';
import { readFileSync } from 'node:fs';
import { checkCreditRecords, checkCredits, checkCreditsModule, CREDITS_MODULE_PATH, CREDITS_PATH, creditLibraries, creditWorks, libraryLicenceText, renderCredits, renderCreditsModule, shortTitle } from '../../tools/assets/credits.ts';
import { makeRepo, removeRepo } from './helpers.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeRepo(root);
});

const third = (name: string, change: Record<string, unknown> = {}) => ({
  path: `assets/textures/${name}`,
  kind: 'texture',
  title: 'Dry rock: color map, 1024 px',
  source: 'https://polyhaven.com/a/rock',
  author: 'A. Maker',
  licence: 'CC0-1.0',
  licencePage: 'https://polyhaven.com/license',
  date: '2026-12-05',
  sha256: createHash('sha256').update('x').digest('hex'),
  ...change,
});
const own = (name: string) => ({ path: `assets/models/${name}`, kind: 'model', title: 'Thing', source: 'tools/blender/m.py', author: 'Project Tevah', licence: 'own', date: '2026-12-05', sha256: 'b'.repeat(64) });

function repo(entries: unknown[], credits?: unknown[]): string {
  const files: Record<string, string> = { 'assets/manifest.json': JSON.stringify(credits ? { files: entries, credits } : { files: entries }), 'tools/blender/m.py': '' };
  for (const e of entries as { path: string }[]) files[e.path] = 'x';
  const root = makeRepo(files);
  roots.push(root);
  mkdirSync(join(root, 'docs'), { recursive: true });
  return root;
}
const write = (root: string) => writeFileSync(join(root, CREDITS_PATH), renderCredits(root));

describe('docs/assets.md (decision 63)', () => {
  it('is deterministic', () => {
    const root = repo([third('r_color.webp'), own('a.glb')]);
    expect(renderCredits(root)).toBe(renderCredits(root));
    expect(renderCredits(root)).not.toMatch(/\d{4}-\d{2}-\d{2}T|generated on/i);
  });

  it('groups files that share a source into one row', () => {
    const root = repo([third('r_color.webp'), third('r_normal.webp', { title: 'Dry rock: normal map, 1024 px' }), third('r_rough.webp', { title: 'Dry rock: rough map' }), third('r_ao.webp', { title: 'Dry rock: ao map' }), third('s.webp', { source: 'https://ambientcg.com/a/S', title: 'Soil: color' })]);
    const page = renderCredits(root);
    const rows = page.split('\n').filter((l) => l.startsWith('| ') && l.includes('polyhaven.com/a/rock'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('<details><summary>4 files</summary>');
    expect(rows[0]).toContain('[CC0-1.0](https://polyhaven.com/license)');
    expect(page).toContain('| Soil |');
    expect(shortTitle('Dry rock: color map, 1024 px')).toBe('Dry rock');
  });

  it('says so when no third-party asset is used', () => {
    const root = repo([own('a.glb')]);
    expect(renderCredits(root)).toContain('No asset from a third party is used.');
    expect(renderCredits(root)).toContain('tools/blender/m.py');
  });

  it('fails when missing or stale, and passes when current', () => {
    const root = repo([third('r_color.webp')]);
    expect(checkCredits(root).join()).toContain('npm run assets:doc');
    write(root);
    expect(checkCredits(root)).toEqual([]);
    writeFileSync(join(root, CREDITS_PATH), `${renderCredits(root)}edited\n`);
    expect(checkCredits(root).join()).toContain('npm run assets:doc');
    expect(checkAssets(root).join()).toContain('npm run assets:doc');
  });

  it('rejects a third-party source that is not a page address, and a missing or non-https licence page', () => {
    for (const source of ['https://polyhaven.com', 'https://polyhaven.com/', 'http://polyhaven.com/a/x', 'polyhaven.com/a/x']) {
      expect(checkManifest(repo([third('r.webp', { source })])).join()).toContain('"source"');
    }
    expect(checkManifest(repo([third('r.webp', { licencePage: undefined })])).join()).toContain('licencePage');
    expect(checkManifest(repo([third('r.webp', { licencePage: 'http://polyhaven.com/license' })])).join()).toContain('licencePage');
    expect(checkManifest(repo([third('r.webp')]))).toEqual([]);
  });
});

describe('the credits screen\'s data (src/ui/credits/data.ts, step 29e)', () => {
  const writeModule = (root: string) => {
    mkdirSync(join(root, 'src', 'ui', 'credits'), { recursive: true });
    writeFileSync(join(root, CREDITS_MODULE_PATH), renderCreditsModule(root));
  };
  const rock = { page: 'https://polyhaven.com/a/rock', work: 'Rock', by: 'A. Maker (All)' };
  const soil = { page: 'https://ambientcg.com/a/S', work: 'Soil001', by: 'B. Maker' };
  const ccby = { licence: 'CC-BY-4.0', licencePage: 'https://creativecommons.org/licenses/by/4.0/' };

  it('holds one work for every source, with only the names its record gives: none of our titles, authors or changes', () => {
    const root = repo(
      [third('r_color.webp', { author: 'A. Maker; cut and packed: Project Tevah' }), third('r_normal.webp', { title: 'Dry rock: normal map' }), third('s.webp', { source: soil.page, title: 'Soil: color', author: 'B. Maker' }), own('a.glb')],
      [rock, soil],
    );
    expect(checkCreditRecords(root)).toEqual([]);
    const works = creditWorks(root);
    expect(works.map((w) => [w.kind, w.work, w.by, w.page])).toEqual([
      ['texture', 'Rock', 'A. Maker (All)', rock.page],
      ['texture', 'Soil001', 'B. Maker', soil.page],
    ]);
    expect(works[0]?.licences).toEqual([{ name: 'CC0-1.0', page: 'https://polyhaven.com/license' }]);
    const text = JSON.stringify(works);
    for (const ours of ['Dry rock', 'color map', 'Project Tevah', 'cut and packed', 'Soil: color']) expect(text).not.toContain(ours);
  });

  it('credits every work a file is built on, ours too, under the kind of the file, and fails when one has no record (N4)', () => {
    const built = { name: 'Body (the body)', author: 'C. Maker (Site)', page: 'https://example.org/a/body', licence: 'CC0-1.0', licencePage: 'https://creativecommons.org/publicdomain/zero/1.0/' };
    const ours = { ...own('f.glb'), builtOn: [built] };
    const root = repo([ours], [{ page: built.page, work: 'Body', by: 'C. Maker' }]);
    expect(checkCreditRecords(root)).toEqual([]);
    expect(creditWorks(root).map((w) => [w.kind, w.work, w.by])).toEqual([['model', 'Body', 'C. Maker']]);
    const bare = repo([ours]);
    expect(checkCreditRecords(bare).join()).toContain(`${built.page} has no record`);
    expect(() => creditWorks(bare)).toThrow(/no record/);
    expect(checkAssets(bare).join()).toContain(`${built.page} has no record`);
  });

  it('fails on a third-party file without a record, a page recorded twice, a record of no file, and a record missing a name', () => {
    expect(checkCreditRecords(repo([third('r.webp')])).join()).toContain(`${rock.page} has no record`);
    expect(checkCreditRecords(repo([third('r.webp')], [rock, { ...rock, by: 'Someone else' }])).join()).toContain('recorded twice');
    expect(checkCreditRecords(repo([third('r.webp')], [rock, soil])).join()).toContain(`${soil.page} is recorded, and no file`);
    expect(checkCreditRecords(repo([third('r.webp')], [{ page: rock.page, work: 'Rock' }])).join()).toContain('missing field "by"');
    expect(checkCreditRecords(repo([third('r.webp')], [{ ...rock, title: 'x' }])).join()).toContain('unknown key "title"');
    expect(checkManifest(repo([third('r.webp')], [rock]))).toEqual([]);
  });

  it('marks a changed work under a licence that asks for credit, and keeps its copyright notice as written (N3)', () => {
    const goat = { page: 'https://example.org/a/goat', work: 'Goat', by: 'D. Maker', notice: '© 2024 D. Maker' };
    const ox = { page: 'https://example.org/a/ox', work: 'Ox', by: 'E. Maker' };
    const root = repo(
      [
        third('m.glb', { kind: 'model', ...ccby, source: goat.page, title: 'Goat', changed: true, conversion: 'scaled and recoloured' }),
        third('n.glb', { kind: 'model', ...ccby, source: ox.page, title: 'Ox', changed: false }),
        third('o.webp', { source: rock.page, changed: true }),
      ],
      [goat, ox, rock],
    );
    const works = creditWorks(root);
    const of = (page: string) => works.find((w) => w.page === page);
    expect([of(goat.page)?.attribution, of(goat.page)?.changed, of(goat.page)?.notice]).toEqual([true, true, '© 2024 D. Maker']);
    expect([of(ox.page)?.attribution, of(ox.page)?.changed, of(ox.page)?.notice]).toEqual([true, false, null]);
    // CC0 asks for nothing: no line about a change.
    expect([of(rock.page)?.attribution, of(rock.page)?.changed]).toEqual([false, false]);
    expect(JSON.stringify(works)).not.toContain('recoloured');
  });

  it('keeps every licence of a work once, with the licence\'s own page before the work\'s page', () => {
    const page = 'https://example.org/a/mesh';
    const root = repo(
      [third('a.glb', { kind: 'model', source: page, licencePage: page, builtOn: [{ name: 'Mesh', author: 'F', page, licence: 'CC0-1.0', licencePage: 'https://creativecommons.org/publicdomain/zero/1.0/' }] }), third('b.webp', { source: page, licence: 'OFL-1.1', licencePage: 'https://example.org/ofl' })],
      [{ page, work: 'Mesh', by: 'F' }],
    );
    expect(creditWorks(root)[0]?.licences).toEqual([
      { name: 'CC0-1.0', page: 'https://creativecommons.org/publicdomain/zero/1.0/' },
      { name: 'OFL-1.1', page: 'https://example.org/ofl' },
    ]);
  });

  it('lists the libraries that reach the build, with the licence and version package-lock.json records and the licence file\'s text', () => {
    const root = repo([own('a.glb')]);
    writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { lib: '^1.0.0' }, devDependencies: { tool: '1.0.0' } }));
    writeFileSync(
      join(root, 'package-lock.json'),
      JSON.stringify({ packages: { 'node_modules/lib': { version: '1.2.3', license: 'MIT', dependencies: { dep: '^2' } }, 'node_modules/dep': { version: '2.0.1', license: 'ISC' }, 'node_modules/tool': { version: '1.0.0', license: 'MIT' } } }),
    );
    mkdirSync(join(root, 'node_modules', 'lib'), { recursive: true });
    mkdirSync(join(root, 'node_modules', 'dep'), { recursive: true });
    writeFileSync(join(root, 'node_modules', 'lib', 'LICENSE'), 'MIT License\r\n\r\nCopyright (c) Lib makers\r\n');
    writeFileSync(join(root, 'node_modules', 'dep', 'LICENSE.md'), 'ISC License\n\nCopyright (c) Dep makers\n');
    expect(creditLibraries(root)).toEqual([
      { name: 'dep', version: '2.0.1', licence: 'ISC', page: 'https://www.npmjs.com/package/dep', licenceText: 'ISC License\n\nCopyright (c) Dep makers' },
      { name: 'lib', version: '1.2.3', licence: 'MIT', page: 'https://www.npmjs.com/package/lib', licenceText: 'MIT License\n\nCopyright (c) Lib makers' },
    ]);
    // A library that ships no licence file fails the generator, and so the check.
    rmSync(join(root, 'node_modules', 'dep', 'LICENSE.md'));
    expect(() => creditLibraries(root)).toThrow(/ships no licence file/);
    mkdirSync(join(root, 'src', 'ui', 'credits'), { recursive: true });
    writeFileSync(join(root, CREDITS_MODULE_PATH), '');
    expect(checkCreditsModule(root).join()).toContain('ships no licence file');
    writeFileSync(join(root, 'package-lock.json'), JSON.stringify({ packages: { 'node_modules/lib': { version: '1.2.3' } } }));
    expect(() => creditLibraries(root)).toThrow(/licence for lib/);
  });

  it('fails the check when missing, edited, or behind a changed manifest, and passes when current', () => {
    const root = repo([third('r_color.webp')], [rock]);
    expect(checkCreditsModule(root).join()).toContain('npm run assets:doc');
    writeModule(root);
    expect(checkCreditsModule(root)).toEqual([]);
    expect(renderCreditsModule(root)).toBe(renderCreditsModule(root));
    writeFileSync(join(root, CREDITS_MODULE_PATH), `${renderCreditsModule(root)}// edited\n`);
    expect(checkCreditsModule(root).join()).toContain('npm run assets:doc');
    writeModule(root);
    // A new third-party file on record, with its record: the module is behind until the tool runs again.
    const manifest = JSON.parse(readFileSync(join(root, 'assets/manifest.json'), 'utf8')) as { files: unknown[]; credits: unknown[] };
    manifest.files.push(third('t.webp', { source: 'https://ambientcg.com/a/T', title: 'Tile' }));
    manifest.credits.push({ page: 'https://ambientcg.com/a/T', work: 'Tiles001', by: 'ambientCG' });
    writeFileSync(join(root, 'assets/manifest.json'), JSON.stringify(manifest));
    writeFileSync(join(root, 'assets/textures/t.webp'), 'x');
    expect(checkCreditsModule(root).join()).toContain('out of date');
    expect(checkAssets(root).join()).toContain(CREDITS_MODULE_PATH);
  });

  it('is current in this repository: every third-party source and every work a file is built on is on the credits screen', () => {
    const here = new URL('../../', import.meta.url).pathname;
    expect(checkCreditRecords(here)).toEqual([]);
    expect(checkCreditsModule(here)).toEqual([]);
    const manifest = JSON.parse(readFileSync(join(here, 'assets/manifest.json'), 'utf8')) as { files: { source: string; licence: string; builtOn?: { page: string }[] }[] };
    const pages = new Set(creditWorks(here).map((w) => w.page));
    for (const entry of manifest.files) {
      if (entry.licence !== 'own') expect(pages.has(entry.source), entry.source).toBe(true);
      else expect(pages.has(entry.source), entry.source).toBe(false);
      for (const b of entry.builtOn ?? []) expect(pages.has(b.page), b.page).toBe(true);
    }
  });

  it('carries the licence text of every library exactly as its installed package ships it (F4)', () => {
    const here = new URL('../../', import.meta.url).pathname;
    const libraries = creditLibraries(here);
    expect(libraries.length).toBeGreaterThan(0);
    for (const library of libraries) {
      const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].map((name) => join(here, 'node_modules', library.name, name)).find((path) => existsSync(path));
      expect(file, library.name).toBeDefined();
      expect(library.licenceText).toBe(readFileSync(file as string, 'utf8').replace(/\r\n?/g, '\n').trim());
      expect(libraryLicenceText(here, library.name)).toBe(library.licenceText);
      expect(library.licenceText.length).toBeGreaterThan(100);
    }
    // Edited in the generated module, the text fails the check.
    const module = readFileSync(join(here, CREDITS_MODULE_PATH), 'utf8');
    const first = libraries[0]?.licenceText.split('\n')[0] ?? '';
    expect(module).toContain(JSON.stringify(first).slice(1, -1));
  });
});
