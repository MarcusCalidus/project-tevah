import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The music index (step 33): what `npm run music:import` writes beside the encoded pieces, and what the game reads to know
 * which recordings there are (`src/app/sound/recorded.ts`). One object, versioned:
 *
 *   {
 *     "format": 1,
 *     "made": "2026-12-14",                  the day the import ran (the only thing a second run changes)
 *     "encoder": "...",                      which encoder made the files, and how
 *     "kbps": 160,                           the bit rate asked for
 *     "pieces": {
 *       "music.title_theme": {
 *         "file": "title_theme.m4a",         beside the index
 *         "bytes": 3400000,
 *         "sha256": "...",
 *         "seconds": 171.641,                the whole file, its tail included
 *         "music": 162.1,                    seconds until the last bar ends (the album's own figure)
 *         "lufs": -15.8,                     integrated loudness of the master, measured with ffmpeg's ebur128
 *         "peak": -1.2,                      its true peak, dBTP
 *         "gain": 0,                         decibels the game applies (one offset for every piece)
 *         "bars": [0, 3.24, ...],            optional: when each bar begins, in seconds, from the MIDI's tempo map
 *         "sections": [{ "name", "bar", "time" }],   optional, with the bars: the album's section marks
 *         "loop": { "file", "bytes", "sha256", "seconds" }   optional: a cut made to loop without a seam
 *       }
 *     }
 *   }
 *
 * No path of the machine it was made on is in it: only file names, which are beside it.
 */
export const INDEX_FORMAT = 1;
export const INDEX_FILE = 'index.json';

export interface Section {
  readonly name: string;
  /** The bar it begins with, counted from 1. */
  readonly bar: number;
  readonly time: number;
}

export interface LoopCut {
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly seconds: number;
}

export interface IndexPiece {
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly seconds: number;
  readonly music: number;
  readonly lufs: number;
  readonly peak: number;
  readonly gain: number;
  readonly bars?: readonly number[];
  readonly sections?: readonly Section[];
  readonly loop?: LoopCut;
}

export interface MusicIndex {
  readonly format: number;
  readonly made: string;
  readonly encoder: string;
  readonly kbps: number;
  readonly pieces: Readonly<Record<string, IndexPiece>>;
}

/** A file beside the index: a plain name of lowercase letters, digits and `_`, `.m4a` or `.loop.m4a`. */
export const PIECE_FILE = /^[a-z0-9_]+(?:\.loop)?\.m4a$/;
const PIECE_ID = /^music\.[a-z0-9_]+$/;
const SHA = /^[0-9a-f]{64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Every way in which a value is not a music index of this format, each named; none if it is one. */
export function indexProblems(value: unknown): string[] {
  const problems: string[] = [];
  if (!isObject(value)) return ['the index is not an object'];
  const known = new Set(['format', 'made', 'encoder', 'kbps', 'pieces']);
  for (const key of Object.keys(value)) if (!known.has(key)) problems.push(`unknown key "${key}"`);
  if (value['format'] !== INDEX_FORMAT) problems.push(`format is ${JSON.stringify(value['format'])}, not ${INDEX_FORMAT}`);
  if (typeof value['made'] !== 'string' || !DAY.test(value['made'])) problems.push('made is not a day (YYYY-MM-DD)');
  if (typeof value['encoder'] !== 'string' || value['encoder'] === '') problems.push('encoder is missing');
  if (!finite(value['kbps']) || value['kbps'] <= 0) problems.push('kbps is not a positive number');
  const pieces = value['pieces'];
  if (!isObject(pieces)) return [...problems, 'pieces is not an object'];
  const files = new Set<string>();
  for (const [id, piece] of Object.entries(pieces)) {
    const at = (what: string): string => `${id}: ${what}`;
    if (!PIECE_ID.test(id)) problems.push(at('not a piece id (music.name)'));
    if (!isObject(piece)) {
      problems.push(at('not an object'));
      continue;
    }
    const allowed = new Set(['file', 'bytes', 'sha256', 'seconds', 'music', 'lufs', 'peak', 'gain', 'bars', 'sections', 'loop']);
    for (const key of Object.keys(piece)) if (!allowed.has(key)) problems.push(at(`unknown key "${key}"`));
    const file = piece['file'];
    if (typeof file !== 'string' || !PIECE_FILE.test(file) || file.endsWith('.loop.m4a')) problems.push(at('file is not a plain name ending in .m4a'));
    else if (files.has(file)) problems.push(at(`file ${file} is named twice`));
    else files.add(file);
    if (!Number.isInteger(piece['bytes']) || (piece['bytes'] as number) <= 0) problems.push(at('bytes is not a positive whole number'));
    if (typeof piece['sha256'] !== 'string' || !SHA.test(piece['sha256'])) problems.push(at('sha256 is not 64 hexadecimal digits'));
    for (const key of ['seconds', 'music', 'lufs', 'peak', 'gain']) if (!finite(piece[key])) problems.push(at(`${key} is not a number`));
    if (finite(piece['seconds']) && finite(piece['music']) && (piece['music'] <= 0 || piece['music'] > piece['seconds'])) problems.push(at('music is not within the file'));
    const bars = piece['bars'];
    if (bars !== undefined) {
      const list = Array.isArray(bars) ? bars : [];
      const rising = list.every((time, i) => finite(time) && (i === 0 ? time >= 0 : time > (list[i - 1] as number)));
      if (!Array.isArray(bars) || list.length === 0 || !rising) problems.push(at('bars is not a rising list of seconds'));
      else if (finite(piece['music']) && (list.at(-1) as number) >= piece['music']) problems.push(at('a bar begins after the music ends'));
    }
    const sections = piece['sections'];
    if (sections !== undefined) {
      if (bars === undefined) problems.push(at('sections without bars'));
      const list = Array.isArray(sections) ? sections : [];
      if (!Array.isArray(sections) || !list.every((one) => isObject(one) && typeof one['name'] === 'string' && Number.isInteger(one['bar']) && (one['bar'] as number) >= 1 && finite(one['time']))) problems.push(at('sections is not a list of { name, bar, time }'));
    }
    const loop = piece['loop'];
    if (loop !== undefined) {
      if (!isObject(loop)) problems.push(at('loop is not an object'));
      else {
        for (const key of Object.keys(loop)) if (!['file', 'bytes', 'sha256', 'seconds'].includes(key)) problems.push(at(`loop: unknown key "${key}"`));
        const name = loop['file'];
        if (typeof name !== 'string' || !PIECE_FILE.test(name) || !name.endsWith('.loop.m4a')) problems.push(at('loop: file is not a plain name ending in .loop.m4a'));
        else if (files.has(name)) problems.push(at(`loop: file ${name} is named twice`));
        else files.add(name);
        if (!Number.isInteger(loop['bytes']) || (loop['bytes'] as number) <= 0) problems.push(at('loop: bytes is not a positive whole number'));
        if (typeof loop['sha256'] !== 'string' || !SHA.test(loop['sha256'])) problems.push(at('loop: sha256 is not 64 hexadecimal digits'));
        if (!finite(loop['seconds']) || loop['seconds'] <= 0) problems.push(at('loop: seconds is not a positive number'));
      }
    }
  }
  return problems;
}

/** Reads and checks an index file. Throws with every problem named. */
export function readIndex(path: string): MusicIndex {
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  const problems = indexProblems(value);
  if (problems.length > 0) throw new Error(`${path} is no music index of format ${INDEX_FORMAT}:\n  ${problems.join('\n  ')}`);
  return value as MusicIndex;
}

/** The index as it is written: two spaces, keys in a fixed order, the pieces by id, and a line end at the end. */
export function writeIndexText(index: MusicIndex): string {
  const pieces = Object.fromEntries(
    Object.keys(index.pieces)
      .sort()
      .map((id) => {
        const piece = index.pieces[id] as IndexPiece;
        return [
          id,
          {
            file: piece.file,
            bytes: piece.bytes,
            sha256: piece.sha256,
            seconds: piece.seconds,
            music: piece.music,
            lufs: piece.lufs,
            peak: piece.peak,
            gain: piece.gain,
            ...(piece.bars ? { bars: piece.bars } : {}),
            ...(piece.sections ? { sections: piece.sections.map(({ name, bar, time }) => ({ name, bar, time })) } : {}),
            ...(piece.loop ? { loop: { file: piece.loop.file, bytes: piece.loop.bytes, sha256: piece.loop.sha256, seconds: piece.loop.seconds } } : {}),
          },
        ];
      }),
  );
  return `${JSON.stringify({ format: index.format, made: index.made, encoder: index.encoder, kbps: index.kbps, pieces }, null, 2)}\n`;
}

export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/**
 * Every way in which a folder differs from its index: a file that is missing, of another size or another checksum, and a
 * piece file in the folder that the index does not name. None if they agree.
 */
export function folderProblems(dir: string, index: MusicIndex): string[] {
  const problems: string[] = [];
  const named = new Set<string>();
  const hold = (file: string, bytes: number, sum: string): void => {
    named.add(file);
    const path = join(dir, file);
    if (!existsSync(path)) {
      problems.push(`${file}: missing`);
      return;
    }
    const size = statSync(path).size;
    if (size !== bytes) problems.push(`${file}: ${size} bytes, the index says ${bytes}`);
    else if (sha256(readFileSync(path)) !== sum) problems.push(`${file}: the checksum differs from the index`);
  };
  for (const piece of Object.values(index.pieces)) {
    hold(piece.file, piece.bytes, piece.sha256);
    if (piece.loop) hold(piece.loop.file, piece.loop.bytes, piece.loop.sha256);
  }
  for (const name of existsSync(dir) ? readdirSync(dir) : []) {
    if (name.endsWith('.m4a') && !named.has(name)) problems.push(`${name}: in the folder, not in the index`);
  }
  return problems;
}
