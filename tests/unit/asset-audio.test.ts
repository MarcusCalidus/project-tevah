import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkBuild, checkManifest, checkStray } from '../../tools/asset-check/check.ts';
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
