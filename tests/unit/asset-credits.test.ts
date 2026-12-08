import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkAssets, checkManifest } from '../../tools/asset-check/check.ts';
import { readFileSync } from 'node:fs';
import { checkCredits, checkCreditsModule, CREDITS_MODULE_PATH, CREDITS_PATH, creditGroups, creditLibraries, renderCredits, renderCreditsModule, shortTitle } from '../../tools/assets/credits.ts';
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

function repo(entries: unknown[]): string {
  const files: Record<string, string> = { 'assets/manifest.json': JSON.stringify({ files: entries }), 'tools/blender/m.py': '' };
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

  it('holds every third-party asset, grouped by source as docs/assets.md is, and none of the project\'s own', () => {
    const root = repo([third('r_color.webp'), third('r_normal.webp', { title: 'Dry rock: normal map' }), third('s.webp', { source: 'https://ambientcg.com/a/S', title: 'Soil: color', author: 'B. Maker' }), own('a.glb')]);
    const groups = creditGroups(root);
    expect(groups.map((g) => [g.title, g.author, g.source, g.files])).toEqual([
      ['Dry rock', 'A. Maker', 'https://polyhaven.com/a/rock', 2],
      ['Soil', 'B. Maker', 'https://ambientcg.com/a/S', 1],
    ]);
    expect(groups[0]?.licences).toEqual([{ name: 'CC0-1.0', page: 'https://polyhaven.com/license' }]);
    expect(groups.every((g) => g.kind === 'texture')).toBe(true);
    expect(JSON.stringify(groups)).not.toContain('Project Tevah');
    // The same order as the page's rows.
    const page = renderCredits(root);
    expect(page.indexOf('| Dry rock |')).toBeLessThan(page.indexOf('| Soil |'));
  });

  it('credits a CC BY asset as its licence asks: its maker, its licence, and whether and how it was changed', () => {
    const root = repo([
      third('m.glb', { kind: 'model', licence: 'CC-BY-4.0', licencePage: 'https://creativecommons.org/licenses/by/4.0/', source: 'https://example.org/a/m', title: 'Goat', changed: true, conversion: 'scaled and recoloured' }),
      third('n.glb', { kind: 'model', licence: 'CC-BY-4.0', licencePage: 'https://creativecommons.org/licenses/by/4.0/', source: 'https://example.org/a/n', title: 'Ox', changed: false }),
    ]);
    const [goat, ox] = creditGroups(root);
    expect([goat?.attribution, goat?.changed]).toEqual([true, 'scaled and recoloured']);
    expect([ox?.attribution, ox?.changed]).toEqual([true, null]);
  });

  it('lists the libraries that reach the build, with the licence and version package-lock.json records', () => {
    const root = repo([own('a.glb')]);
    writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { lib: '^1.0.0' }, devDependencies: { tool: '1.0.0' } }));
    writeFileSync(
      join(root, 'package-lock.json'),
      JSON.stringify({ packages: { 'node_modules/lib': { version: '1.2.3', license: 'MIT', dependencies: { dep: '^2' } }, 'node_modules/dep': { version: '2.0.1', license: 'ISC' }, 'node_modules/tool': { version: '1.0.0', license: 'MIT' } } }),
    );
    expect(creditLibraries(root)).toEqual([
      { name: 'dep', version: '2.0.1', licence: 'ISC', page: 'https://www.npmjs.com/package/dep' },
      { name: 'lib', version: '1.2.3', licence: 'MIT', page: 'https://www.npmjs.com/package/lib' },
    ]);
    writeFileSync(join(root, 'package-lock.json'), JSON.stringify({ packages: { 'node_modules/lib': { version: '1.2.3' } } }));
    expect(() => creditLibraries(root)).toThrow(/licence for lib/);
  });

  it('fails the check when missing, edited, or behind a changed manifest, and passes when current', () => {
    const root = repo([third('r_color.webp')]);
    expect(checkCreditsModule(root).join()).toContain('npm run assets:doc');
    writeModule(root);
    expect(checkCreditsModule(root)).toEqual([]);
    expect(renderCreditsModule(root)).toBe(renderCreditsModule(root));
    writeFileSync(join(root, CREDITS_MODULE_PATH), `${renderCreditsModule(root)}// edited\n`);
    expect(checkCreditsModule(root).join()).toContain('npm run assets:doc');
    writeModule(root);
    // A new third-party file on record: the module is behind until the tool runs again.
    const manifest = JSON.parse(readFileSync(join(root, 'assets/manifest.json'), 'utf8')) as { files: unknown[] };
    manifest.files.push(third('t.webp', { source: 'https://ambientcg.com/a/T', title: 'Tile' }));
    writeFileSync(join(root, 'assets/manifest.json'), JSON.stringify(manifest));
    writeFileSync(join(root, 'assets/textures/t.webp'), 'x');
    expect(checkCreditsModule(root).join()).toContain('out of date');
    expect(checkAssets(root).join()).toContain(CREDITS_MODULE_PATH);
  });

  it('is current in this repository: every third-party file of the manifest is on the credits screen', () => {
    const here = new URL('../../', import.meta.url).pathname;
    expect(checkCreditsModule(here)).toEqual([]);
    const manifest = JSON.parse(readFileSync(join(here, 'assets/manifest.json'), 'utf8')) as { files: { source: string; licence: string }[] };
    const sources = new Set(creditGroups(here).map((g) => g.source));
    for (const entry of manifest.files) expect(sources.has(entry.source)).toBe(entry.licence !== 'own');
    expect(creditGroups(here).reduce((n, g) => n + g.files, 0)).toBe(manifest.files.filter((e) => e.licence !== 'own').length);
  });
});
