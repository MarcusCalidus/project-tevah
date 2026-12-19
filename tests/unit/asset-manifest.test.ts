import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ASSET_BUDGET_BYTES, checkAssets, checkBuild, checkFontLicences, checkManifest, checkSource, checkStray } from '../../tools/asset-check/check.ts';
import { CREDITS_MODULE_PATH, renderCredits, renderCreditsModule } from '../../tools/assets/credits.ts';
import { makeRepo, removeRepo } from './helpers.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeRepo(root);
});

const sha = (content: string): string => createHash('sha256').update(content).digest('hex');

interface Entry {
  path: string;
  kind: string;
  title: string;
  source: string;
  author: string;
  licence: string;
  date: string;
  sha256: string;
  decision?: unknown;
  note?: unknown;
  [key: string]: unknown;
}

/** A valid entry for a file with this content; `change` overrides fields (undefined removes one). */
function entry(path: string, content: string, change: Record<string, unknown> = {}): Entry {
  const kind = /\.(?:png|jpg)$/.test(path) ? 'texture' : /\.(?:woff2|ttf)$/.test(path) ? 'font' : 'model';
  const base: Record<string, unknown> = { path, kind, title: 'Thing', source: 'https://example.org/thing', author: 'Someone', licence: kind === 'font' ? 'OFL-1.1' : 'CC0-1.0', date: '2026-12-05', sha256: sha(content), licencePage: 'https://example.org/licence' };
  for (const [key, value] of Object.entries(change)) {
    if (value === undefined) delete base[key];
    else base[key] = value;
  }
  // The licence page belongs to third-party files only: an "own" entry has none unless the test gives one.
  if (base.licence === 'own' && !('licencePage' in change)) delete base.licencePage;
  return base as Entry;
}

const DECISIONS = '# Decisions\n\n| # | Topic | Decided |\n| --- | --- | --- |\n| 36 | Models | yes: assets/a.glb |\n| 37 | Textures | yes: https://example.org/thing |\n| 38 | Fonts | general |\n';

/** A repository with the files, and a manifest (an array of entries, or a raw text). */
function repo(files: Record<string, string>, manifest?: unknown, extra: Record<string, string> = {}): string {
  const all: Record<string, string> = { 'docs/decisions.md': DECISIONS, ...files, ...extra };
  if (manifest !== undefined) all['assets/manifest.json'] = typeof manifest === 'string' ? manifest : JSON.stringify(manifest);
  const root = makeRepo(all);
  roots.push(root);
  return root;
}
const withFiles = (entries: Entry[]) => ({ files: entries });
const problems = (root: string) => checkManifest(root).join('\n');

describe('asset manifest check (decisions 36 to 38)', () => {
  it('passes with no assets/ folder at all, and with an empty one', () => {
    expect(checkManifest(repo({}))).toEqual([]);
    expect(checkAssets(repo({ 'src/a.ts': 'export const a = 1;' }))).not.toContain('assets/');
    expect(checkManifest(repo({ 'assets/.gitkeep': '' }))).toEqual([]);
    expect(checkManifest(repo({}, withFiles([])))).toEqual([]);
  });

  it('passes with a model, a texture and a font that are on record', () => {
    const root = repo(
      { 'assets/models/a.glb': 'glb', 'assets/tex/b.png': 'png', 'assets/fonts/c.woff2': 'font' },
      withFiles([entry('assets/models/a.glb', 'glb'), entry('assets/tex/b.png', 'png'), entry('assets/fonts/c.woff2', 'font', { note: 'subset' })]),
    );
    expect(checkManifest(root)).toEqual([]);
    expect(checkStray(root)).toEqual([]);
  });

  it('fails on a file under assets/ that has no entry, and on a missing manifest', () => {
    expect(problems(repo({ 'assets/a.glb': 'x', 'assets/b.glb': 'y' }, withFiles([entry('assets/a.glb', 'x')])))).toContain('assets/b.glb: has no entry');
    expect(problems(repo({ 'assets/a.glb': 'x' }))).toContain('manifest.json is missing');
  });

  it('fails on an entry that has no file', () => {
    expect(problems(repo({}, withFiles([entry('assets/gone.glb', 'x')])))).toContain('assets/gone.glb: is in assets/manifest.json but the file does not exist');
  });

  it('fails on a checksum that does not match', () => {
    expect(problems(repo({ 'assets/a.glb': 'x' }, withFiles([entry('assets/a.glb', 'other')])))).toContain('checksum');
  });

  it.each(['title', 'source', 'author', 'licence', 'date', 'sha256', 'kind', 'path'])('fails on a missing %s', (key) => {
    const root = repo({ 'assets/a.glb': 'x' }, withFiles([entry('assets/a.glb', 'x', { [key]: undefined })]));
    expect(checkManifest(root).length).toBeGreaterThan(0);
    expect(problems(root)).toMatch(/missing field|has no entry/);
  });

  it.each(['title', 'source', 'author', 'licence', 'date', 'sha256', 'kind'])('fails on an empty %s', (key) => {
    expect(problems(repo({ 'assets/a.glb': 'x' }, withFiles([entry('assets/a.glb', 'x', { [key]: '  ' })])))).toContain(`field "${key}" is empty`);
  });

  it('is strict about the shape', () => {
    const file = { 'assets/a.glb': 'x' };
    expect(problems(repo(file, '{ not json'))).toContain('not valid JSON');
    expect(problems(repo(file, []))).toContain('"files" array');
    expect(problems(repo(file, { files: {} }))).toContain('"files" array');
    expect(problems(repo(file, { files: [entry('assets/a.glb', 'x')], extra: 1 }))).toContain('unknown top-level key');
    expect(problems(repo(file, { files: ['a'] }))).toContain('not an object');
    expect(problems(repo(file, withFiles([entry('assets/a.glb', 'x', { colour: 'red' })])))).toContain('unknown key "colour"');
    expect(problems(repo(file, withFiles([entry('assets/a.glb', 'x', { title: 5 })])))).toContain('is not a string');
    expect(problems(repo(file, withFiles([entry('assets/a.glb', 'x', { kind: 'sound' })])))).toContain('kind "sound"');
    expect(problems(repo(file, withFiles([entry('assets/a.glb', 'x', { date: '5 Dec' })])))).toContain('YYYY-MM-DD');
    expect(problems(repo(file, withFiles([entry('assets/a.glb', 'x', { sha256: 'abc' })])))).toContain('64');
    expect(problems(repo(file, withFiles([entry('assets/a.glb', 'x', { note: '' })])))).toContain('"note"');
    expect(problems(repo(file, withFiles([entry('assets/a.glb', 'x', { decision: 'last week' })])))).toContain('"decision"');
    expect(problems(repo(file, withFiles([entry('assets/a.glb', 'x'), entry('assets/a.glb', 'x')])))).toContain('listed twice');
    expect(problems(repo(file, withFiles([entry('assets/a.glb', 'x', { path: '/assets/a.glb' })])))).toContain('path must be');
    expect(problems(repo(file, withFiles([entry('assets/a.glb', 'x', { path: 'assets/../a.glb' })])))).toContain('path must be');
  });

  it.each(['OFL.txt', 'OFL-1.1.txt', 'LICENSE', 'LICENSE.md', 'LICENCE.txt', 'fonts/Foo.license.txt', 'CREDITS.md', 'COPYING'])('lets the licence text %s travel with the assets without an entry', (name) => {
    expect(problems(repo({ [`assets/${name}`]: 'text' }, withFiles([])))).toBe('');
  });

  it.each(['notes.txt', 'README.md', 'a.json', 'CREDITS.txt', 'OFL.md'])('still fails on %s in assets/', (name) => {
    expect(problems(repo({ [`assets/${name}`]: 'text' }, withFiles([])))).toContain('not a model, texture or font');
  });

  it.each(['a.blend', 'a.blend1', 'a.psd', 'a.xcf', 'a.kra', 'a.fbx', 'a.obj', 'sub/A.OBJ'])('fails on the source file %s in assets/, even when it is on record', (name) => {
    const path = `assets/${name}`;
    const root = repo({ [path]: 'x' }, withFiles([entry(path, 'x')]));
    const found = checkManifest(root);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('source file does not ship');
    expect(found[0]).toContain('tools/blender');
  });

  it('fails when the kind does not fit the extension, and on a file that is no model, texture or font', () => {
    expect(problems(repo({ 'assets/a.glb': 'x' }, withFiles([entry('assets/a.glb', 'x', { kind: 'font', licence: 'OFL-1.1' })])))).toContain('extension says "model"');
    expect(problems(repo({ 'assets/readme.txt': 'x' }, withFiles([entry('assets/readme.txt', 'x')])))).toContain('not a model, texture or font');
  });

  describe('licences', () => {
    const file = { 'assets/a.glb': 'x', 'assets/b.png': 'p', 'assets/c.woff2': 'f' };
    const one = (path: string, change: Record<string, unknown>, extra: Record<string, string> = {}) => {
      const content = file[path as keyof typeof file];
      return problems(repo({ [path]: content }, withFiles([entry(path, content, change)]), extra));
    };

    it('allows CC0-1.0 for a model and a texture, OFL-1.1 for a font', () => {
      expect(one('assets/a.glb', {})).toBe('');
      expect(one('assets/b.png', {})).toBe('');
      expect(one('assets/c.woff2', {})).toBe('');
    });

    it('refuses another licence, and swapped ones', () => {
      expect(one('assets/a.glb', { licence: 'CC-BY-4.0' })).toContain('not allowed for a model');
      expect(one('assets/b.png', { licence: 'OFL-1.1' })).toContain('not allowed for a texture');
      expect(one('assets/c.woff2', { licence: 'CC0-1.0' })).toContain('not allowed for a font');
      expect(one('assets/a.glb', { licence: 'cc0-1.0' })).toContain('not allowed');
    });

    // A CC BY file is credited as its licence asks: the fields of that are in these entries.
    const CCBY = { licence: 'CC-BY-4.0', licencePage: 'https://creativecommons.org/licenses/by/4.0/', changed: false };

    it('allows another licence only with a decision number that is in docs/decisions.md', () => {
      expect(one('assets/a.glb', { ...CCBY, decision: 36 })).toBe('');
      expect(one('assets/a.glb', { ...CCBY, decision: '37' })).toBe('');
      expect(one('assets/a.glb', { ...CCBY, decision: 99 })).toContain('not allowed');
      // the row must name this asset by path or by source address
      expect(one('assets/a.glb', { ...CCBY, decision: 38 })).toContain('does not name this asset');
      expect(one('assets/a.glb', { ...CCBY, decision: 36, source: 'https://other.example/x' })).toBe('');
      expect(one('assets/b.png', { ...CCBY, decision: 36 })).toContain('does not name this asset');
      expect(one('assets/b.png', { ...CCBY, decision: 37 })).toBe('');
      expect(one('assets/a.glb', { ...CCBY, decision: 3 })).toContain('not allowed');
    });

    it('needs a licence page, an https address, for a third-party file', () => {
      expect(one('assets/a.glb', { licencePage: undefined })).toContain('missing field "licencePage"');
      expect(one('assets/b.png', { licencePage: undefined })).toContain('missing field "licencePage"');
      expect(one('assets/c.woff2', { licencePage: undefined })).toContain('missing field "licencePage"');
      expect(one('assets/a.glb', { licencePage: '' })).toContain('licencePage');
      expect(one('assets/a.glb', { licencePage: 'http://example.org/licence' })).toContain('not an https address');
      expect(one('assets/a.glb', { licencePage: 'example.org/licence' })).toContain('not an https address');
      expect(one('assets/a.glb', { licencePage: 'https://' })).toContain('not an https address');
      expect(one('assets/a.glb', { licencePage: 'https://example.org/a licence' })).toContain('not an https address');
      expect(one('assets/a.glb', { licencePage: 'file:///etc/hosts' })).toContain('not an https address');
      expect(one('assets/a.glb', { licencePage: 42 })).toContain('not an https address');
      expect(one('assets/a.glb', { licencePage: 'https://creativecommons.org/publicdomain/zero/1.0/' })).toBe('');
    });

    it('needs the licence page for an approved other licence too', () => {
      expect(one('assets/a.glb', { ...CCBY, decision: 36, licencePage: undefined })).toContain('missing field "licencePage"');
      expect(one('assets/a.glb', { ...CCBY, decision: 36 })).toBe('');
    });

    it('forbids a licence page for an "own" file', () => {
      const script = { 'tools/blender/make.py': '# script' };
      const own = { licence: 'own', source: 'tools/blender/make.py' };
      expect(one('assets/a.glb', own, script)).toBe('');
      expect(one('assets/a.glb', { ...own, licencePage: 'https://example.org/licence' }, script)).toContain('"licencePage" is not allowed with licence "own"');
    });

    it('takes conversion as a free string, and refuses it empty or not a string', () => {
      expect(one('assets/b.png', { conversion: 'cwebp -q 80 in.png -o b.png' })).toBe('');
      expect(one('assets/b.png', { conversion: '' })).toContain('"conversion"');
      expect(one('assets/b.png', { conversion: ['cwebp'] })).toContain('"conversion"');
    });

    it('allows "own" only when source is a path inside the repository that exists', () => {
      const script = { 'tools/blender/make.py': '# script' };
      expect(one('assets/a.glb', { licence: 'own', source: 'tools/blender/make.py' }, script)).toBe('');
      expect(one('assets/a.glb', { licence: 'own', source: 'tools/blender/missing.py' }, script)).toContain('"own"');
      expect(one('assets/a.glb', { licence: 'own', source: 'https://example.org/make.py' }, script)).toContain('"own"');
      expect(one('assets/a.glb', { licence: 'own', source: '../outside.py' }, script)).toContain('"own"');
      expect(one('assets/a.glb', { licence: 'own', source: '/etc/hosts' }, script)).toContain('"own"');
      expect(one('assets/a.glb', { licence: 'own', source: '.' }, script)).toContain('"own"');
    });
  });

  it('fails when assets/ is over the size budget', () => {
    expect(ASSET_BUDGET_BYTES).toBe(32 * 1024 * 1024);
    const root = repo({}, withFiles([]));
    const big = Buffer.alloc(ASSET_BUDGET_BYTES + 1, 1);
    mkdirSync(join(root, 'assets'), { recursive: true });
    writeFileSync(join(root, 'assets/big.glb'), big);
    const hash = createHash('sha256').update(big).digest('hex');
    writeFileSync(join(root, 'assets/manifest.json'), JSON.stringify(withFiles([entry('assets/big.glb', '', { sha256: hash })])));
    expect(problems(root)).toContain('over the budget');
  });
});

describe('asset check: where files may be', () => {
  it.each(['src/art/a.png', 'src/a.glb', 'a.woff2', 'tools/x/a.bin', 'docs/a.jpg', 'tests/e2e/a.gltf', 'public/a.png', 'tools/a.mp4'])('fails on %s outside assets/', (path) => {
    expect(checkStray(repo({ [path]: 'x' })).join('\n')).toContain('outside assets/');
  });

  it('allows screenshots under docs/checkpoints, nothing else there', () => {
    // A screenshot must begin as the image its extension names (a real PNG signature), since the rule on renamed audio.
    const root = repo({ 'docs/checkpoints/x/README.md': 'y' });
    mkdirSync(join(root, 'docs/checkpoints/2026-12-05-map'), { recursive: true });
    writeFileSync(join(root, 'docs/checkpoints/2026-12-05-map/desktop.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]));
    expect(checkStray(root)).toEqual([]);
    expect(checkStray(repo({ 'docs/checkpoints/x/a.glb': 'x' })).length).toBe(1);
  });

  it.each(['a.mp3', 'assets/a.ogg', 'src/audio/a.wav', 'docs/checkpoints/x/a.flac', 'assets/sub/a.m4a', 'A.MP3', 'tools/a.opus'])('fails on the audio file %s anywhere', (path) => {
    const root = repo({ [path]: 'x' }, withFiles([entry(path.startsWith('assets/') ? path : 'assets/z.glb', 'x')]));
    expect(`${checkStray(root).join('\n')}\n${problems(root)}`).toContain('audio');
  });

  it('does not look inside node_modules, .git or the build folders at the root', () => {
    expect(checkStray(repo({ 'node_modules/p/a.png': 'x', '.git/a.png': 'x', 'dist/a.png': 'x', 'tools/out/a.png': 'x', 'local/music/a.m4a': 'x' }))).toEqual([]);
  });

  it.each(['src/out/a.mp3', 'src/dist/a.png', 'tools/node_modules/a.png', 'src/.git/a.glb', 'docs/coverage/a.woff2', 'tools/out2/a.png', 'src/local/a.m4a', 'locale/a.mp3'])('does not skip a folder of that name deeper down: %s', (path) => {
    expect(checkStray(repo({ [path]: 'x' })).length).toBe(1);
  });

  it('ignores .DS_Store everywhere', () => {
    const root = repo({ '.DS_Store': 'x', 'src/.DS_Store': 'x', 'assets/.DS_Store': 'x' }, withFiles([]));
    expect(checkStray(root)).toEqual([]);
    expect(checkManifest(root)).toEqual([]);
  });

  it('reports an audio file inside assets/ once', () => {
    const root = repo({ 'assets/a.mp3': 'x' }, withFiles([]));
    expect(checkAssets(root).filter((p) => p.includes('a.mp3'))).toHaveLength(1);
  });
});

describe('asset check: the build output', () => {
  const built = (assetFiles: Record<string, string>, dist: Record<string, string>, entries: Entry[]) => {
    const prefixed: Record<string, string> = {};
    for (const [path, content] of Object.entries(dist)) prefixed[`dist/${path}`] = content;
    const root = repo({ ...assetFiles, ...prefixed }, withFiles(entries));
    return checkBuild(join(root, 'dist'), root);
  };

  it('accepts an asset that is in the manifest and unchanged, and files that are no asset', () => {
    expect(built({ 'assets/models/a.glb': 'x' }, { 'index.html': '', 'models/a.glb': 'x', 'manifest.json': '{}' }, [entry('assets/models/a.glb', 'x')])).toEqual([]);
  });

  it('fails on an asset in dist that is not in the manifest, or was changed, or is audio', () => {
    expect(built({}, { 'models/a.glb': 'x' }, []).join('\n')).toContain('not in assets/manifest.json');
    expect(built({ 'assets/models/a.glb': 'x' }, { 'models/a.glb': 'changed' }, [entry('assets/models/a.glb', 'x')]).join('\n')).toContain('differs');
    expect(built({}, { 'a.mp3': 'x' }, []).join('\n')).toContain('audio');
  });

  it('keeps a screenshot of docs/checkpoints out of the build', () => {
    expect(built({ 'docs/checkpoints/x/a.png': 'x' }, { 'checkpoints/x/a.png': 'x' }, []).join('\n')).toContain('not in assets/manifest.json');
  });

  it('fails when the build is missing', () => {
    expect(checkBuild('/nonexistent/dist')).toHaveLength(1);
  });
});

describe('asset check: remote references', () => {
  const source = (files: Record<string, string>) => checkSource(repo(files));

  it.each([
    ['src/render/a.ts', "const m = 'https://cdn.example.com/tree.glb';"],
    ['src/render/a.ts', "new GLTFLoader().load('//cdn.example.com/tree.gltf');"],
    ['src/render/a.ts', "const u = 'https://cdn.example.com/' + 'tree.glb';"],
    ['src/render/a.ts', "const t = 'https://example.com/wood.jpg?v=1';"],
    ['src/ui/a.css', '@font-face { src: url(https://example.com/f.woff2); }'],
    ['src/ui/a.css', '.a { background: url(//example.com/x); }'],
    ['style.css', '.a { background: url("https://example.com/x.png"); }'],
    ['index.html', '<link rel="stylesheet" href="https://example.com/a.css">'],
    ['src/render/a.ts', "const d = 'data:model/gltf-binary;base64,AAAA';"],
  ])('fails on a remote asset in %s: %s', (path, content) => {
    expect(source({ [path]: content }).length).toBeGreaterThan(0);
  });

  it('reads a work\'s title in the credits module as a name, and everything else there as anywhere else (step 34)', () => {
    // A Freesound recording titled by its file name, beside its page: a name shown as text, never fetched.
    const module = (work: string, page: string) => `export const CREDITS = {\n  "works": [\n    {\n      "kind": "sample",\n      "work": "${work}",\n      "by": "xserra",\n      "page": "${page}"\n    }\n  ]\n};\n`;
    expect(source({ 'src/ui/credits/data.ts': module('ney.wav', 'https://freesound.org/s/115398/') })).toEqual([]);
    // The same text in any other file is still an address built from parts.
    expect(source({ 'src/ui/credits/other.ts': module('ney.wav', 'https://freesound.org/s/115398/') }).join('\n')).toContain('remote asset address built from parts');
    // In the module, an address to an asset is found as before: as a page, and as a part beside another key.
    expect(source({ 'src/ui/credits/data.ts': module('ney', 'https://cdn.example.com/ney.wav') }).length).toBeGreaterThan(0);
    expect(source({ 'src/ui/credits/data.ts': module('ney.wav', 'https://freesound.org/s/115398/').replace('"by": "xserra"', '"by": "a.ogg"') }).join('\n')).toContain('remote asset address built from parts');
  });

  it('accepts a relative address into the game\'s own assets', () => {
    expect(source({ 'src/render/a.ts': "new GLTFLoader().load('./models/tree.glb');\nconst f = './fonts/a.woff2';", 'src/ui/a.css': '@font-face { src: url(./fonts/a.woff2); }' })).toEqual([]);
  });
});

describe('asset check: all parts together', () => {
  it('reports a problem from each part', () => {
    const root = repo(
      { 'assets/a.glb': 'x', 'src/a.png': 'x', 'src/b.ts': "const a = 'https://x.example/b.glb';", 'dist/c.png': 'x' },
      withFiles([entry('assets/a.glb', 'other')]),
    );
    const all = checkAssets(root).join('\n');
    expect(all).toContain('checksum');
    expect(all).toContain('src/a.png');
    expect(all).toContain('src/b.ts');
    expect(all).toContain('dist/c.png');
  });

  it('passes on a clean small repository', () => {
    // Its third-party file has the record of what the credits screen shows of its work (step 29e, tools/assets/credits.ts).
    const manifest = { ...withFiles([entry('assets/a.glb', 'x')]), credits: [{ page: entry('assets/a.glb', 'x').source, work: 'Thing', by: 'A. Maker' }] };
    const root = repo({ 'assets/a.glb': 'x', 'dist/a.glb': 'x', 'dist/index.html': '', 'src/a.ts': 'export const a = 1;' }, manifest);
    // The credits page (decision 63) and the credits screen's module (step 29e) are generated, and both are missing here.
    expect(checkAssets(root)).toEqual([expect.stringContaining('docs/assets.md'), expect.stringContaining(CREDITS_MODULE_PATH)]);
    writeFileSync(join(root, 'docs', 'assets.md'), renderCredits(root));
    expect(checkAssets(root)).toEqual([expect.stringContaining(CREDITS_MODULE_PATH)]);
    mkdirSync(join(root, 'src', 'ui', 'credits'), { recursive: true });
    writeFileSync(join(root, CREDITS_MODULE_PATH), renderCreditsModule(root));
    expect(checkAssets(root)).toEqual([]);
  });
});

describe('fonts (decision 88): on record, SIL OFL, with the licence text beside them', () => {
  const OFL = 'This Font Software is licensed under the SIL Open Font License, Version 1.1.';
  const font = (change: Record<string, unknown> = {}) => entry('assets/fonts/f/F.woff2', 'font', change);

  it('passes a font that is on record with the OFL and its licence text beside it', () => {
    const root = repo({ 'assets/fonts/f/F.woff2': 'font', 'assets/fonts/f/OFL.txt': OFL }, withFiles([font()]));
    expect(checkManifest(root)).toEqual([]);
    expect(checkFontLicences(root)).toEqual([]);
  });

  it('accepts the licence text under another usual name (LICENSE.md)', () => {
    expect(checkFontLicences(repo({ 'assets/fonts/f/F.woff2': 'font', 'assets/fonts/f/LICENSE.md': OFL }, withFiles([font()])))).toEqual([]);
  });

  it('fails a font with no licence text beside it, or a licence file that is not the OFL', () => {
    expect(checkFontLicences(repo({ 'assets/fonts/f/F.woff2': 'font' }, withFiles([font()])))[0]).toContain('SIL Open Font License');
    expect(checkFontLicences(repo({ 'assets/fonts/f/F.woff2': 'font', 'assets/fonts/f/OFL.txt': 'all rights reserved' }, withFiles([font()])))[0]).toContain('SIL Open Font License');
    // the aggregate check carries it
    expect(checkAssets(repo({ 'assets/fonts/f/F.woff2': 'font' }, withFiles([font()]))).join('\n')).toContain('SIL Open Font License');
  });

  it('fails a font that is not on record', () => {
    const root = repo({ 'assets/fonts/f/F.woff2': 'font', 'assets/fonts/f/OFL.txt': OFL }, withFiles([]));
    expect(problems(root)).toContain('assets/fonts/f/F.woff2: has no entry');
  });

  it('fails a font whose licence is not the OFL, and a font that claims to be our own', () => {
    const files = { 'assets/fonts/f/F.woff2': 'font', 'assets/fonts/f/OFL.txt': OFL };
    expect(problems(repo(files, withFiles([font({ licence: 'CC0-1.0' })])))).toContain('not allowed for a font');
    expect(problems(repo(files, withFiles([font({ licence: 'MIT' })])))).toContain('not allowed for a font');
    expect(problems(repo({ ...files, 'tools/f.py': '#' }, withFiles([font({ licence: 'own', source: 'tools/f.py' })])))).toContain('a font is never "own"');
  });

  it('fails a font file in the build output that is not in the manifest, and a font outside assets/', () => {
    const root = repo({ 'assets/fonts/f/F.woff2': 'font', 'assets/fonts/f/OFL.txt': OFL, 'dist/fonts/f/G.woff2': 'other' }, withFiles([font()]));
    expect(checkBuild(join(root, 'dist'), root).join('\n')).toContain('dist/fonts/f/G.woff2: an asset in the build output that is not in');
    expect(checkStray(repo({ 'src/ui/F.woff2': 'font' })).join('\n')).toContain('src/ui/F.woff2');
  });
});
