import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ASSET_BUDGET_BYTES, AUDIO_BUDGET_BYTES, assetSizes, checkBuild, checkManifest, checkStray, isLicenceFile, looksLikeAudio } from '../../tools/asset-check/check.ts';
import { renderCredits } from '../../tools/assets/credits.ts';
import { makeRepo, removeRepo } from './helpers.ts';

/** Recorded sound (CONTRIBUTING section 4, decisions 72, 98, 100, 110): what the asset check lets through, and what stays refused. */

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeRepo(root);
});
const sha = (content: string): string => createHash('sha256').update(content).digest('hex');

const CC0 = { licence: 'CC0-1.0', licencePage: 'https://creativecommons.org/publicdomain/zero/1.0/' };
const CCBY = { licence: 'CC-BY-4.0', licencePage: 'https://creativecommons.org/licenses/by/4.0/', changed: false };

function entry(path: string, content: string, kind: string, change: Record<string, unknown> = {}): Record<string, unknown> {
  const base: Record<string, unknown> = { path, kind, title: 'Violin A4', source: 'https://example.org/violin', author: 'Someone', ...CC0, date: '2026-12-06', sha256: sha(content) };
  for (const [key, value] of Object.entries(change)) {
    if (value === undefined) delete base[key];
    else base[key] = value;
  }
  return base;
}

function repo(files: Record<string, string>, entries?: unknown[]): string {
  const all: Record<string, string> = { 'docs/decisions.md': '| # | T | D |\n| --- | --- | --- |\n| 36 | Models | yes: assets/audio/samples/v/a.ogg |\n| 100 | x | y |\n', ...files };
  if (entries) all['assets/manifest.json'] = JSON.stringify({ files: entries });
  const root = makeRepo(all);
  roots.push(root);
  return root;
}
const SAMPLE = 'assets/audio/samples/violin/a4.ogg';
const AMBIENT = 'assets/audio/ambience/birds/morning.ogg';
const NARRATION = 'assets/audio/narration/en/intro.ogg';
const NARRATION_ENTRY = { licence: 'own', licencePage: undefined, source: 'tools/narration/make.py', builtOn: [{ name: 'A TTS model', author: 'Someone', page: 'https://example.org/model', licence: 'Apache-2.0', licencePage: 'https://example.org/model/licence' }] };
const one = (path: string, kind: string, change: Record<string, unknown>, files: Record<string, string> = {}): string => {
  const root = repo({ [path]: 'x', 'tools/narration/make.py': '#', ...files }, [entry(path, 'x', kind, change)]);
  return checkManifest(root).join('\n');
};

describe('recorded sound that the asset check lets through', () => {
  it('passes an instrument sample and an ambient recording under CC0 or CC BY 4.0, and a narration clip', () => {
    const root = repo({ [SAMPLE]: 'a', [AMBIENT]: 'b', [NARRATION]: 'c', 'assets/audio/samples/choir/b.ogg': 'd', 'tools/narration/make.py': '#' }, [
      entry(SAMPLE, 'a', 'sample'),
      entry(AMBIENT, 'b', 'ambience', CCBY),
      entry('assets/audio/samples/choir/b.ogg', 'd', 'sample', CCBY),
      entry(NARRATION, 'c', 'narration', NARRATION_ENTRY),
    ]);
    expect(checkManifest(root)).toEqual([]);
    expect(checkStray(root)).toEqual([]);
  });

  it('passes the same files in the build output, unchanged', () => {
    const root = repo({ [SAMPLE]: 'a', 'dist/audio/samples/violin/a4.ogg': 'a' }, [entry(SAMPLE, 'a', 'sample')]);
    expect(checkBuild(join(root, 'dist'), root)).toEqual([]);
  });
});

describe('what stays refused for audio', () => {
  it.each(['src/audio/a.ogg', 'docs/checkpoints/x/a.flac', 'a.mp3', 'tools/a.opus', 'public/a.wav', 'assets-old/a.ogg'])('fails on %s outside assets/', (path) => {
    expect(checkStray(repo({ [path]: 'x' })).join('\n')).toContain('audio file outside assets/');
  });

  it('fails on an audio file under assets/ that is not in the manifest, and on a changed file', () => {
    expect(checkManifest(repo({ [SAMPLE]: 'x' }, [])).join('\n')).toContain(`${SAMPLE}: an audio file with no entry`);
    expect(checkManifest(repo({ [SAMPLE]: 'x' })).join('\n')).toContain('manifest.json is missing');
    expect(checkManifest(repo({ [SAMPLE]: 'changed' }, [entry(SAMPLE, 'x', 'sample')])).join('\n')).toContain('checksum');
  });

  it('fails on an entry that has no file', () => {
    expect(checkManifest(repo({}, [entry(SAMPLE, 'x', 'sample')])).join('\n')).toContain('the file does not exist');
  });

  it.each(['assets/audio/samples/a.mid', 'assets/audio/samples/a.midi'])('fails on the score file %s even when it is on record', (path) => {
    expect(one(path, 'sample', {})).toContain('not a recording');
  });

  it('fails on a kind the rule does not know, and on a kind that does not fit the file', () => {
    expect(one(SAMPLE, 'effect', {})).toContain('kind "effect" is not one of');
    expect(one(SAMPLE, 'music', {})).toContain('kind "music" is not one of');
    expect(one(SAMPLE, 'model', {})).toContain('listed as "model"');
    expect(one(SAMPLE, 'font', { licence: 'OFL-1.1' })).toContain('listed as "font"');
    expect(one('assets/models/a.glb', 'sample', {})).toContain('extension says "model"');
  });

  it('fails on a sample or a recording outside its folder', () => {
    expect(one('assets/audio/ambience/a.ogg', 'sample', {})).toContain('lives under assets/audio/samples/');
    expect(one('assets/audio/samples/a.ogg', 'ambience', {})).toContain('lives under assets/audio/ambience/');
    expect(one('assets/a.ogg', 'sample', {})).toContain('lives under assets/audio/samples/');
    expect(one('assets/audio/samples/a.ogg', 'narration', NARRATION_ENTRY)).toContain('lives under assets/audio/narration/');
  });

  it.each([
    ['CC-BY-3.0', 'https://creativecommons.org/licenses/by/3.0/'],
    ['CC-BY-SA-4.0', 'https://creativecommons.org/licenses/by-sa/4.0/'],
    ['CC-BY-NC-4.0', 'https://creativecommons.org/licenses/by-nc/4.0/'],
    ['CC-BY-ND-4.0', 'https://creativecommons.org/licenses/by-nd/4.0/'],
    ['MIT', 'https://example.org/mit'],
    ['own', undefined],
  ])('fails on a sample or a recording under %s, also with a decision', (licence, licencePage) => {
    for (const [path, kind] of [[SAMPLE, 'sample'], [AMBIENT, 'ambience']] as const) {
      expect(one(path, kind, { licence, licencePage, changed: false }), `${kind} ${licence}`).toContain('is not allowed for');
      expect(one(path, kind, { licence, licencePage, changed: false, decision: 36 }), `${kind} ${licence} with a decision`).toContain('is not allowed for');
    }
  });

  it('fails on a narration clip that is not made by our own script from a model on record', () => {
    expect(one(NARRATION, 'narration', { ...NARRATION_ENTRY, licence: 'CC0-1.0', licencePage: CC0.licencePage })).toContain('licence "own"');
    expect(one(NARRATION, 'narration', { ...NARRATION_ENTRY, builtOn: undefined })).toContain('needs "builtOn"');
    expect(one(NARRATION, 'narration', { ...NARRATION_ENTRY, source: 'tools/narration/missing.py' })).toContain('a path inside the repository that exists');
  });

  it('fails on an audio file in the build output that the manifest does not carry, that changed, or that is listed as something else', () => {
    const built = (dist: Record<string, string>, entries: unknown[], files: Record<string, string> = {}) => {
      const prefixed: Record<string, string> = {};
      for (const [path, content] of Object.entries(dist)) prefixed[`dist/${path}`] = content;
      const root = repo({ ...files, ...prefixed }, entries);
      return checkBuild(join(root, 'dist'), root).join('\n');
    };
    expect(built({ 'audio/samples/violin/a4.ogg': 'a' }, [])).toContain('that assets/manifest.json does not carry');
    expect(built({ 'a.mp3': 'a' }, [])).toContain('audio file in the build output');
    expect(built({ 'audio/samples/violin/a4.ogg': 'changed' }, [entry(SAMPLE, 'a', 'sample')], { [SAMPLE]: 'a' })).toContain('differs');
    expect(built({ 'audio/samples/violin/a4.ogg': 'a' }, [entry(SAMPLE, 'a', 'model')], { [SAMPLE]: 'a' })).toContain('lists as "model"');
    expect(built({ 'audio/a.mid': 'a' }, [entry('assets/audio/a.mid', 'a', 'sample')], { 'assets/audio/a.mid': 'a' })).toContain('does not carry');
  });
});

describe('CC BY files are credited (decision 100, any kind)', () => {
  it('needs "changed", and what changed when it is true', () => {
    expect(one(SAMPLE, 'sample', { ...CCBY, changed: undefined })).toContain('"changed"');
    expect(one(SAMPLE, 'sample', { ...CCBY, changed: 'no' })).toContain('"changed" must be true or false');
    expect(one(SAMPLE, 'sample', { ...CCBY, changed: true })).toContain('say what was changed');
    expect(one(SAMPLE, 'sample', { ...CCBY, changed: true, conversion: 'ffmpeg -i in.wav -c:a libvorbis out.ogg' })).toBe('');
    expect(one(SAMPLE, 'sample', { ...CCBY, changed: true, note: 'Trimmed to the note.' })).toBe('');
  });

  it('needs the title, the author, the source page and the licence page of the licence at creativecommons.org', () => {
    for (const key of ['title', 'author', 'source', 'licencePage']) expect(one(SAMPLE, 'sample', { ...CCBY, [key]: undefined }), key).toContain(key);
    expect(one(SAMPLE, 'sample', { ...CCBY, licencePage: 'https://example.org/by' })).toContain('creativecommons.org/licenses/by/4.0');
    expect(one(SAMPLE, 'sample', { ...CCBY, licencePage: 'https://creativecommons.org/licenses/by/3.0/' })).toContain('creativecommons.org/licenses/by/4.0');
  });

  const model = (change: Record<string, unknown>) => one('assets/models/fox.glb', 'model', { licence: 'CC-BY-3.0', licencePage: 'https://creativecommons.org/licenses/by/3.0/', changed: false, ...change });

  it('lets a model of an animal or of a person be CC BY in any version, and no other model', () => {
    expect(model({ subject: 'animal' })).toBe('');
    expect(model({ subject: 'person' })).toBe('');
    expect(model({ subject: 'animal', licence: 'CC-BY-4.0', licencePage: 'https://creativecommons.org/licenses/by/4.0/' })).toBe('');
    expect(model({})).toContain('not allowed for a model');
    expect(model({ subject: 'building' })).toContain('"subject" must be one of');
    expect(model({ subject: 'animal', changed: undefined })).toContain('"changed"');
    expect(model({ subject: 'animal', licence: 'CC-BY-SA-3.0', licencePage: 'https://creativecommons.org/licenses/by-sa/3.0/' })).toContain('not allowed for a model');
    expect(model({ subject: 'animal', licence: 'CC-BY-NC-3.0', licencePage: 'https://creativecommons.org/licenses/by-nc/3.0/' })).toContain('not allowed for a model');
    expect(one('assets/tex/a.png', 'texture', { licence: 'CC-BY-4.0', licencePage: 'https://creativecommons.org/licenses/by/4.0/', changed: false, subject: 'animal' })).toContain('not allowed for a texture');
  });

  it('lists every CC BY file in a credits section of docs/assets.md, with author, title, links and whether it was changed', () => {
    const root = repo({ [SAMPLE]: 'a', [AMBIENT]: 'b' }, [
      entry(SAMPLE, 'a', 'sample', { ...CCBY, changed: true, conversion: 'ffmpeg: trimmed' }),
      entry(AMBIENT, 'b', 'ambience', CC0),
    ]);
    const page = renderCredits(root);
    const credits = page.slice(page.indexOf('## Credits'), page.indexOf('## Our own'));
    expect(credits).toContain('Someone');
    expect(credits).toContain('Violin A4');
    expect(credits).toContain('(https://example.org/violin)');
    expect(credits).toContain('(https://creativecommons.org/licenses/by/4.0/)');
    expect(credits).toContain('yes: ffmpeg: trimmed');
    expect(credits).not.toContain('morning');
    expect(renderCredits(repo({}, []))).toContain('No file under a licence that asks for credit');
  });
});

describe('the review\'s three tightenings', () => {
  it('skips a licence text only when it is a text by its name: no extension, .txt or .md', () => {
    for (const name of ['OFL.txt', 'LICENSE.md', 'LICENSE', 'COPYING', 'CREDITS.md', 'fonts/Foo.license.txt', 'LICENCE.txt', 'OFL-1.1.txt']) expect(isLicenceFile(name), name).toBe(true);
    for (const name of ['COPYING-theme.mp3', 'LICENSE.ogg', 'LICENSE.png', 'LICENSE.glb', 'COPYING.woff2', 'OFL.wav', 'LICENSE.v2', 'Foo.license.mp3']) expect(isLicenceFile(name), name).toBe(false);
  });

  it('refuses a licence-named audio file under assets/ that has no entry, and a licence-named file that holds audio', () => {
    expect(checkManifest(repo({ 'assets/COPYING-theme.mp3': 'x' }, [])).join('\n')).toContain('an audio file with no entry');
    expect(checkManifest(repo({ 'assets/audio/LICENSE.txt': 'RIFF\0\0\0\0WAVEfmt ' }, [])).join('\n')).toContain('an audio container');
    expect(checkManifest(repo({ 'assets/fonts/OFL.txt': 'SIL OPEN FONT LICENSE', 'assets/fonts/LICENSE.md': '# Licence', 'assets/COPYING': 'text' }, []))).toEqual([]);
  });

  it.each(['caf', 'wv', 'au', 'snd', 'mka', 'ape', 'ac3', 'dsf', 'ra', '3gp', 'spx', 'tta', 'mp2', 'm4b', 'aifc', 'CAF', 'Mka', 'WV'])('refuses .%s outside assets/, in the build and without an entry', (extension) => {
    expect(checkStray(repo({ [`src/a.${extension}`]: 'x' })).join('\n')).toContain('audio file outside assets/');
    const root = repo({ [`dist/a.${extension}`]: 'x' }, []);
    expect(checkBuild(join(root, 'dist'), root).join('\n')).toContain('audio file in the build output');
    expect(checkManifest(repo({ [`assets/audio/samples/a.${extension}`]: 'x' }, [])).join('\n')).toContain('an audio file with no entry');
  });

  const HEADS: Record<string, Buffer> = {
    wave: Buffer.from('RIFF\x24\0\0\0WAVEfmt '),
    ogg: Buffer.from('OggS\0\x02\0\0\0\0\0\0'),
    flac: Buffer.from('fLaC\0\0\0\x22\0\0\0\0'),
    id3: Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, 0, 0]),
    mpeg: Buffer.from([0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0, 0, 0, 0, 0]),
    adts: Buffer.from([0xff, 0xf1, 0x50, 0x80, 0, 0, 0, 0, 0, 0, 0, 0]),
    m4a: Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypM4A ')]),
    aiff: Buffer.from('FORM\0\0\0\0AIFFCOMM'),
  };
  it('knows an MPEG frame and an ADTS frame by their first bytes (a test repository writes text, so these are not written to files)', () => {
    expect(looksLikeAudio(HEADS['mpeg'] as Buffer)).toBe(true);
    expect(looksLikeAudio(HEADS['adts'] as Buffer)).toBe(true);
    expect(looksLikeAudio(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0, 0, 0, 0, 0, 0]))).toBe(false);
  });

  it.each(['wave', 'ogg', 'flac', 'id3', 'm4a', 'aiff'])('refuses a renamed %s file outside assets/, in the build and in assets/ under a model name', (name) => {
    const head = (HEADS[name] as Buffer).toString('latin1');
    expect(checkStray(repo({ 'docs/notes.txt': head })).join('\n')).toContain('audio container');
    const root = repo({ 'dist/data.json': head }, []);
    expect(checkBuild(join(root, 'dist'), root).join('\n')).toContain('audio file in the build output');
    expect(checkManifest(repo({ 'assets/models/a.glb': head }, [entry('assets/models/a.glb', head, 'model')])).join('\n')).toContain('audio container');
  });

  it('does not take other files for audio: images, a webp (RIFF), an mp4 video, text, a glb, a woff2', () => {
    for (const head of [Buffer.from('RIFF\0\0\0\0WEBPVP8 '), Buffer.from([0, 0, 0, 0x20]).toString('latin1') + 'ftypisom', 'glTF\x02\0\0\0', 'wOF2\0\x01\0\0', '\x89PNG\r\n\x1a\n', '\xff\xd8\xff\xe0\0\x10JFIF', '<!doctype html>', 'ID3 is a tag format', 'export const a = 1;', '']) {
      expect(looksLikeAudio(Buffer.from(head as string, 'latin1')), String(head)).toBe(false);
    }
    expect(checkStray(repo({ 'docs/notes.txt': 'ID3 tags are described here', 'src/a.ts': 'export const a = 1;' }))).toEqual([]);
  });

  it('matches the licence page of a CC BY file exactly: slash or none, /legalcode, nothing after the version', () => {
    for (const page of ['https://creativecommons.org/licenses/by/4.0/', 'https://creativecommons.org/licenses/by/4.0', 'https://creativecommons.org/licenses/by/4.0/legalcode', 'https://creativecommons.org/licenses/by/4.0/legalcode/']) {
      expect(one(SAMPLE, 'sample', { ...CCBY, licencePage: page }), page).toBe('');
    }
    for (const page of ['https://creativecommons.org/licenses/by/4.0-anything', 'https://creativecommons.org/licenses/by/4.0/evil', 'https://creativecommons.org/licenses/by/4.0/legalcode.x', 'https://creativecommons.org/licenses/by/4.01', 'https://creativecommons.org/licenses/by/4.0?x=1', 'https://creativecommons.org/licenses/by/4.0#a', 'https://creativecommons.org/licenses/by/4x0/', 'https://creativecommons.org/licenses/by/3.0/', 'http://creativecommons.org/licenses/by/4.0/', 'https://creativecommons.org/licenses/by-sa/4.0/']) {
      expect(one(SAMPLE, 'sample', { ...CCBY, licencePage: page }), page).toContain('licencePage');
    }
  });
});

describe('the two size limits (decisions 133 and 121)', () => {
  const MIB = 1024 * 1024;
  /** A repository with one file of this size per path, each on record. */
  function sized(files: Record<string, { size: number; kind: string; extra?: Record<string, unknown> }>): string {
    const root = repo({}, []);
    const entries: unknown[] = [];
    mkdirSync(join(root, 'assets'), { recursive: true });
    for (const [path, { size, kind, extra }] of Object.entries(files)) {
      const body = Buffer.alloc(size, 1);
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), body);
      entries.push(entry(path, '', kind, { sha256: createHash('sha256').update(body).digest('hex'), ...extra }));
    }
    writeFileSync(join(root, 'assets/manifest.json'), JSON.stringify({ files: entries }));
    return root;
  }
  const text = (root: string): string => checkManifest(root).join('\n');

  it('has 32 MiB for models, textures and fonts and 40 MiB for audio', () => {
    expect(ASSET_BUDGET_BYTES).toBe(32 * MIB);
    expect(AUDIO_BUDGET_BYTES).toBe(40 * MIB);
  });

  it('passes exactly at each limit and fails one byte over it, each on its own', () => {
    expect(text(sized({ 'assets/models/a.glb': { size: ASSET_BUDGET_BYTES, kind: 'model' } }))).toBe('');
    expect(text(sized({ 'assets/audio/samples/v/a.ogg': { size: AUDIO_BUDGET_BYTES, kind: 'sample' } }))).toBe('');
    const over = text(sized({ 'assets/models/a.glb': { size: ASSET_BUDGET_BYTES + 1, kind: 'model' } }));
    expect(over).toContain('over the budget of 32.00 MiB');
    expect(over).toContain('ASSET_BUDGET_BYTES');
    expect(over).toContain('decision 133');
    expect(over).not.toContain('AUDIO_BUDGET_BYTES');
    const overAudio = text(sized({ 'assets/audio/samples/v/a.ogg': { size: AUDIO_BUDGET_BYTES + 1, kind: 'sample' } }));
    expect(overAudio).toContain('over the budget of 40.00 MiB');
    expect(overAudio).toContain('AUDIO_BUDGET_BYTES');
    expect(overAudio).toContain('decision 121');
    expect(overAudio).not.toContain('ASSET_BUDGET_BYTES');
  });

  it('does not count audio against the 32 MiB, nor models against the 40 MiB', () => {
    const both = sized({ 'assets/models/a.glb': { size: ASSET_BUDGET_BYTES, kind: 'model' }, 'assets/audio/samples/v/a.ogg': { size: AUDIO_BUDGET_BYTES, kind: 'sample' } });
    expect(text(both)).toBe('');
    expect(assetSizes(both)).toEqual({ audio: AUDIO_BUDGET_BYTES, other: ASSET_BUDGET_BYTES });
    expect(text(sized({ 'assets/models/a.glb': { size: 33 * MIB, kind: 'model' } }))).toContain('over the budget');
    expect(text(sized({ 'assets/models/a.glb': { size: 31 * MIB, kind: 'model' }, 'assets/audio/samples/v/a.ogg': { size: 39 * MIB, kind: 'sample' } }))).toBe('');
  });

  it('can name both when both are over', () => {
    const found = text(sized({ 'assets/models/a.glb': { size: ASSET_BUDGET_BYTES + 1, kind: 'model' }, 'assets/audio/samples/v/a.ogg': { size: AUDIO_BUDGET_BYTES + 1, kind: 'sample' } }));
    expect(found).toContain('ASSET_BUDGET_BYTES');
    expect(found).toContain('AUDIO_BUDGET_BYTES');
  });

  it('refuses a non-audio file under assets/audio/, and counts it with the models', () => {
    const root = sized({ 'assets/audio/samples/v/cover.png': { size: 100, kind: 'texture' }, 'assets/audio/narration/en/a.glb': { size: 100, kind: 'model' } });
    expect(text(root)).toContain('assets/audio/ holds sound files only');
    expect(text(root)).toContain('cover.png');
    expect(text(root)).toContain('a.glb');
    const big = sized({ 'assets/audio/samples/v/big.glb': { size: ASSET_BUDGET_BYTES + 1, kind: 'model' } });
    expect(text(big)).toContain('holds sound files only');
  });

  it('counts a licence text, the manifest and .gitkeep nowhere, also under assets/audio/', () => {
    const root = sized({ 'assets/models/a.glb': { size: 10, kind: 'model' } });
    mkdirSync(join(root, 'assets/audio/samples/v'), { recursive: true });
    writeFileSync(join(root, 'assets/audio/samples/v/LICENSE.txt'), 'x'.repeat(5000));
    writeFileSync(join(root, 'assets/audio/.gitkeep'), '');
    expect(assetSizes(root)).toEqual({ audio: 0, other: 10 });
    expect(text(root)).toBe('');
  });
});
