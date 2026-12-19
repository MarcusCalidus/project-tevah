import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AUDIO_BUDGET_BYTES, MUSIC_INDEX_PATH, MUSIC_SCRIPT, assetSizes, checkBuild, checkManifest, checkStray } from '../../tools/asset-check/check.ts';
import { MUSIC_SCRIPT_PATH, creditWorks, renderCredits } from '../../tools/assets/credits.ts';
import { updateManifest } from '../../tools/assets/manifest.ts';
import type { Manifest } from '../../tools/assets/manifest.ts';
import { PIECE_OF_SLUG } from '../../tools/music/pieces.ts';
import { makeRepo, removeRepo } from './helpers.ts';

/**
 * The album's recordings as the game's music (step 34; decisions 228 to 231): the asset kind `music`, the one music index under
 * `assets/audio/`, the audio limit, and the record of the real files.
 */

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeRepo(root);
});
const sha = (content: string | Buffer): string => createHash('sha256').update(content).digest('hex');

/** Two ADTS frames of 20 bytes each (AAC-LC, 48 kHz, stereo) and a tag: enough for the check to read the file as AAC. */
function adts(tag: string): string {
  const frame = Buffer.from([0xff, 0xf1, 0x4c, 0x80, 20 >> 3, ((20 & 7) << 5) | 0x1f, 0xfc, ...Buffer.alloc(13)]);
  return Buffer.concat([frame, frame, Buffer.from(tag, 'latin1')]).toString('latin1');
}

const TITLE = 'assets/audio/music/title_theme.aac';
const MARKET = 'assets/audio/music/market.aac';
const CCBY = { name: 'zurna', author: 'cdrk', page: 'https://freesound.org/s/18661/', licence: 'CC-BY-4.0', licencePage: 'https://creativecommons.org/licenses/by/4.0/' };

function musicEntry(path: string, body: string, change: Record<string, unknown> = {}): Record<string, unknown> {
  const base: Record<string, unknown> = {
    path,
    kind: 'music',
    title: 'Title theme, from the album',
    source: MUSIC_SCRIPT,
    author: 'Marco Warm',
    licence: 'own',
    master: '01-title-theme.wav',
    date: '2026-12-19',
    sha256: sha(Buffer.from(body, 'latin1')),
  };
  for (const [key, value] of Object.entries(change)) {
    if (value === undefined) delete base[key];
    else base[key] = value;
  }
  return base;
}

/** The index of the music files `files` (path to body), as `tools/music/music-index.ts` writes it, in short. */
function index(files: Record<string, string>, change: (pieces: Record<string, Record<string, unknown>>) => void = () => undefined): string {
  const pieces: Record<string, Record<string, unknown>> = {};
  for (const [path, body] of Object.entries(files)) {
    const file = path.slice(path.lastIndexOf('/') + 1);
    pieces[`music.${file.replace(/\.aac$/, '')}`] = { file, sha256: sha(Buffer.from(body, 'latin1')) };
  }
  change(pieces);
  return JSON.stringify({ format: 2, pieces });
}

/** A repository with music files, their entries and (unless `withIndex` is false) their index. */
function repo(files: Record<string, string>, entries: unknown[], extra: Record<string, string> = {}, withIndex = true): string {
  const all: Record<string, string> = { [MUSIC_SCRIPT]: '//', 'docs/decisions.md': '| # | T | D |\n| --- | --- | --- |\n', ...files, ...extra };
  if (withIndex && !(MUSIC_INDEX_PATH in extra)) all[MUSIC_INDEX_PATH] = index(files);
  all['assets/manifest.json'] = JSON.stringify({ files: entries });
  const root = makeRepo(all);
  // makeRepo writes text as UTF-8: write the audio's bytes as they are.
  for (const [path, body] of Object.entries(files)) writeFileSync(join(root, path), Buffer.from(body, 'latin1'));
  roots.push(root);
  return root;
}
const text = (root: string): string => checkManifest(root).join('\n');

describe('the asset kind music (decisions 229 to 231)', () => {
  it('passes the maintainer\'s own recording, made by the import script from a named master, with the index that names it', () => {
    const title = adts('a');
    const market = adts('b');
    const root = repo({ [TITLE]: title, [MARKET]: market }, [musicEntry(TITLE, title), musicEntry(MARKET, market, { master: '07-market.wav', builtOn: [CCBY] })]);
    expect(checkManifest(root)).toEqual([]);
    expect(checkStray(root)).toEqual([]);
  });

  it('passes the files and the index in the build output, unchanged', () => {
    const title = adts('a');
    const root = repo({ [TITLE]: title }, [musicEntry(TITLE, title)], { 'dist/audio/music/index.json': '{}' });
    writeFileSync(join(root, 'dist/audio/music/title_theme.aac'), Buffer.from(title, 'latin1'));
    expect(checkBuild(join(root, 'dist'), root)).toEqual([]);
    writeFileSync(join(root, 'dist/audio/music/title_theme.aac'), Buffer.from(adts('changed'), 'latin1'));
    expect(checkBuild(join(root, 'dist'), root).join('\n')).toContain('differs from the checksum');
  });

  it('accepts no licence but the project\'s own, and nothing third-party as music', () => {
    const title = adts('a');
    for (const licence of [{ licence: 'CC0-1.0', licencePage: 'https://creativecommons.org/publicdomain/zero/1.0/' }, { licence: 'CC-BY-4.0', licencePage: 'https://creativecommons.org/licenses/by/4.0/', changed: false }]) {
      const found = text(repo({ [TITLE]: title }, [musicEntry(TITLE, title, { ...licence, source: 'https://example.org/a-piece' })]));
      expect(found, licence.licence).toContain('licence "own", the project\'s LICENSE');
      expect(found, licence.licence).toContain(`"source" is the script that made it, ${MUSIC_SCRIPT}`);
    }
  });

  it('names the import script as the source, and nothing else', () => {
    const title = adts('a');
    expect(text(repo({ [TITLE]: title }, [musicEntry(TITLE, title, { source: 'tools/music/playtest.ts' })], { 'tools/music/playtest.ts': '//' }))).toContain(`the script that made it, ${MUSIC_SCRIPT}`);
  });

  it('needs the master by its file name alone: never a path, never another name', () => {
    const title = adts('a');
    expect(text(repo({ [TITLE]: title }, [musicEntry(TITLE, title, { master: undefined })]))).toContain('needs "master"');
    for (const master of ['studio/01-title-theme.wav', '/Volumes/x/01-title-theme.wav', 'C:\\x\\01-title-theme.wav', 'Title Theme.wav', '01-title-theme.flac', 42]) {
      expect(text(repo({ [TITLE]: title }, [musicEntry(TITLE, title, { master })])), String(master)).toContain('"master" must be a master\'s file name alone');
    }
    expect(text(repo({ [TITLE]: title }, [musicEntry(TITLE, title, { master: '01-title-theme.loop.wav' })]))).toBe('');
  });

  it('gives "master" to music only', () => {
    const body = 'OggS\0x';
    const root = makeRepo({
      'assets/audio/ambience/a/b.ogg': body,
      'assets/manifest.json': JSON.stringify({ files: [{ path: 'assets/audio/ambience/a/b.ogg', kind: 'ambience', title: 'b', source: 'https://example.org/b', author: 'x', licence: 'CC0-1.0', licencePage: 'https://creativecommons.org/publicdomain/zero/1.0/', date: '2026-12-19', master: '01-b.wav', sha256: sha(body) }] }),
    });
    roots.push(root);
    expect(text(root)).toContain('field "master" belongs to a music file only');
  });

  it('allows the recordings a piece is built on only under CC0 or CC BY 4.0, a CC BY one with the licence\'s own page', () => {
    const title = adts('a');
    expect(text(repo({ [TITLE]: title }, [musicEntry(TITLE, title, { builtOn: [{ ...CCBY, licence: 'CC-BY-NC-4.0', licencePage: 'https://creativecommons.org/licenses/by-nc/4.0/' }] })]))).toContain('licence "CC-BY-NC-4.0" is not allowed for a recording in the music');
    expect(text(repo({ [TITLE]: title }, [musicEntry(TITLE, title, { builtOn: [{ ...CCBY, licence: 'CC-BY-3.0', licencePage: 'https://creativecommons.org/licenses/by/3.0/' }] })]))).toContain('licence "CC-BY-3.0" is not allowed');
    expect(text(repo({ [TITLE]: title }, [musicEntry(TITLE, title, { builtOn: [{ ...CCBY, licencePage: 'https://freesound.org/help/faq/' }] })]))).toContain('must be the licence\'s page');
    expect(text(repo({ [TITLE]: title }, [musicEntry(TITLE, title, { builtOn: [{ ...CCBY, licence: 'CC0-1.0', licencePage: 'https://creativecommons.org/publicdomain/zero/1.0/' }] })]))).toBe('');
  });

  it('keeps music under assets/audio/music/', () => {
    const body = adts('a');
    const path = 'assets/audio/samples/x/title_theme.aac';
    const root = repo({ [path]: body }, [musicEntry(path, body)], {}, false);
    expect(text(root)).toContain('a music file lives under assets/audio/music/');
  });
});

describe('the music index: the one file under assets/audio/ that is no sound file', () => {
  const title = adts('a');

  it('is allowed at exactly assets/audio/music/index.json, and counts in the audio sum', () => {
    const root = repo({ [TITLE]: title }, [musicEntry(TITLE, title)]);
    expect(text(root)).toBe('');
    const size = readFileSync(join(root, MUSIC_INDEX_PATH)).length;
    expect(assetSizes(root)).toEqual({ audio: title.length + size, other: 0 });
  });

  it.each(['assets/audio/ambience/index.json', 'assets/audio/music/index2.json', 'assets/audio/music/x/index.json', 'assets/audio/index.json', 'assets/audio/music/INDEX.json'])('is refused at %s', (path) => {
    const root = repo({ [TITLE]: title }, [musicEntry(TITLE, title)], { [path]: index({ [TITLE]: title }) });
    expect(text(root)).toContain(`${path}: assets/audio/ holds sound files only`);
  });

  it('is refused outside assets/audio/: it is no model, texture or font', () => {
    const root = repo({ [TITLE]: title }, [musicEntry(TITLE, title)], { 'assets/music/index.json': '{}' });
    expect(text(root)).toContain('assets/music/index.json: not a model, texture or font file');
  });

  it('must name every music file with the checksum of the manifest, and nothing the manifest does not list as music', () => {
    const market = adts('b');
    const files = { [TITLE]: title, [MARKET]: market };
    const entries = [musicEntry(TITLE, title), musicEntry(MARKET, market, { master: '07-market.wav' })];
    const missing = text(repo(files, entries, { [MUSIC_INDEX_PATH]: index({ [TITLE]: title }) }));
    expect(missing).toContain(`${MARKET}: a music file that ${MUSIC_INDEX_PATH} does not name`);
    const wrong = text(repo(files, entries, { [MUSIC_INDEX_PATH]: index(files, (p) => ((p['music.market'] as Record<string, unknown>)['sha256'] = sha('other'))) }));
    expect(wrong).toContain('music.market: the checksum of market.aac differs');
    const unlisted = text(repo({ [TITLE]: title }, [musicEntry(TITLE, title)], { [MUSIC_INDEX_PATH]: index(files) }));
    expect(unlisted).toContain(`names ${MARKET}, which assets/manifest.json does not list`);
    const path = text(repo({ [TITLE]: title }, [musicEntry(TITLE, title)], { [MUSIC_INDEX_PATH]: index({ [TITLE]: title }, (p) => ((p['music.title_theme'] as Record<string, unknown>)['file'] = '../samples/a.aac')) }));
    expect(path).toContain('not a plain file name beside the index');
  });

  it('must be there when music is, and be an index of format 2', () => {
    expect(text(repo({ [TITLE]: title }, [musicEntry(TITLE, title)], {}, false))).toContain(`${MUSIC_INDEX_PATH}: missing`);
    expect(text(repo({ [TITLE]: title }, [musicEntry(TITLE, title)], { [MUSIC_INDEX_PATH]: '{"format":' }))).toContain('not valid JSON');
    expect(text(repo({ [TITLE]: title }, [musicEntry(TITLE, title)], { [MUSIC_INDEX_PATH]: JSON.stringify({ format: 1, pieces: {} }) }))).toContain('not a music index of format 2');
  });

  it('needs no entry of its own in the manifest, and the manifest\'s tool does not ask for one', () => {
    const root = repo({ [TITLE]: title }, [musicEntry(TITLE, title)]);
    const manifest = JSON.parse(readFileSync(join(root, 'assets/manifest.json'), 'utf8')) as Manifest;
    expect(updateManifest(root, manifest, '2026-12-19', true).problems).toEqual([]);
  });
});

describe('the audio limit (decision 121, raised by decision 228)', () => {
  it('is 64 MiB, and the music on record fits under it with the ambience', () => {
    expect(AUDIO_BUDGET_BYTES).toBe(64 * 1024 * 1024);
    const { audio } = assetSizes(process.cwd());
    expect(audio).toBeLessThanOrEqual(AUDIO_BUDGET_BYTES);
    // The album's recordings are in: the sum is above the 40 MiB it was before.
    expect(audio).toBeGreaterThan(40 * 1024 * 1024);
  });
});

describe('the album\'s recordings on record (step 34)', () => {
  type Entry = { path: string; kind: string; author: string; licence: string; source: string; master?: string; builtOn?: { name: string; author: string; page: string; licence: string }[]; sha256: string };
  const manifest = JSON.parse(readFileSync('assets/manifest.json', 'utf8')) as { files: Entry[]; credits: { page: string; work: string; by: string }[] };
  const music = manifest.files.filter((entry) => entry.kind === 'music');
  const musicIndex = JSON.parse(readFileSync(MUSIC_INDEX_PATH, 'utf8')) as { pieces: Record<string, { file: string; sha256: string }> };

  it('has every piece of the album, each file on record as the maintainer\'s own, made by the import script from its master', () => {
    expect(music).toHaveLength(Object.keys(PIECE_OF_SLUG).length);
    const onDisk = readdirSync('assets/audio/music').filter((name) => name.endsWith('.aac')).sort();
    expect(music.map((entry) => entry.path.replace('assets/audio/music/', '')).sort()).toEqual(onDisk);
    const masters = Object.entries(PIECE_OF_SLUG).map(([slug, piece], i) => [piece, `${String(i + 1).padStart(2, '0')}-${slug}.wav`]);
    for (const [piece, master] of masters) {
      const file = musicIndex.pieces[piece as string]?.file;
      const entry = music.find((e) => e.path === `assets/audio/music/${file}`);
      expect(entry, piece).toMatchObject({ author: 'Marco Warm', licence: 'own', source: MUSIC_SCRIPT, master });
      expect(entry?.sha256, piece).toBe(musicIndex.pieces[piece as string]?.sha256);
    }
  });

  it('credits the four CC BY recordings in the pieces they are in, and nothing else', () => {
    const builtOn = Object.fromEntries(music.filter((e) => e.builtOn).map((e) => [e.path.replace('assets/audio/music/', ''), (e.builtOn ?? []).map((b) => `${b.author} ${b.page} ${b.licence}`).sort()]));
    const ajaysm = 'ajaysm https://freesound.org/s/194637/ CC-BY-4.0';
    const xserra = 'xserra https://freesound.org/s/115398/ CC-BY-4.0';
    const redafs = 'redafs https://freesound.org/s/348175/ CC-BY-4.0';
    const cdrk = 'cdrk https://freesound.org/s/18661/ CC-BY-4.0';
    expect(builtOn).toEqual({ 'intro.aac': [ajaysm, redafs, xserra], 'market.aac': [cdrk], 'danger.aac': [ajaysm, xserra] });
    const credits = renderCredits(process.cwd());
    for (const work of ['Scale of Huzzam Makam', 'ney.wav', 'Rebab', 'zurna_0001_[turkish]_4_shots_mono.flac']) expect(credits).toContain(`| ${work} |`);
    expect(credits).toContain('Music: "Noah\'s Ark: Cubit by Cubit — Symphonic Album" by Marco Warm.');
    // On the credits screen they stand with the instrument recordings, each marked as changed.
    const works = creditWorks(process.cwd()).filter((w) => w.page.startsWith('https://freesound.org/s/'));
    expect(works.map((w) => [w.kind, w.by, w.attribution, w.changed]).sort()).toEqual([
      ['sample', 'ajaysm', true, true],
      ['sample', 'cdrk', true, true],
      ['sample', 'redafs', true, true],
      ['sample', 'xserra', true, true],
    ]);
  });

  it('keeps the same script on both sides: the asset check and the credits page', () => {
    expect(MUSIC_SCRIPT_PATH).toBe(MUSIC_SCRIPT);
  });

  it('carries nothing private: no path of a machine, a studio or a cloud drive in the records of the music', () => {
    const texts = [readFileSync('assets/manifest.json', 'utf8'), readFileSync(MUSIC_INDEX_PATH, 'utf8'), readFileSync('docs/assets.md', 'utf8')];
    for (const text of texts) {
      expect(text).not.toMatch(/\/Users\/|\/Volumes\/|[A-Z]:\\|CloudStorage|My Drive|GoogleDrive|\/home\//);
    }
    for (const entry of music) expect(entry.master).toMatch(/^\d{2}-[a-z0-9-]+\.wav$/);
  });
});
