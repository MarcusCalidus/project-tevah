import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { FRAME_SAMPLES, JOIN, SEGMENT_RATE } from '../../src/audio/engine/segment.ts';
import type { Segment } from '../../src/audio/engine/segment.ts';
import { TENSION_PIECES } from './pieces.ts';

/**
 * The music index (step 33): what `npm run music:import` writes beside the encoded pieces, and what the game reads to know
 * which recordings there are and how to unpack them a segment at a time (`src/app/sound/recorded.ts`). One object,
 * versioned (format 2 since round 2: one ADTS stream per piece, and its segments):
 *
 *   {
 *     "format": 2,
 *     "made": "2026-12-14",                  the day the import ran (the only thing a second run changes)
 *     "encoder": "...",                      which encoder made the files, and how
 *     "kbps": 160,                           the bit rate asked for
 *     "pieces": {
 *       "music.title_theme": {
 *         "file": "title_theme.aac",         beside the index: AAC-LC in ADTS framing
 *         "bytes": 3400000,
 *         "sha256": "...",
 *         "seconds": 171.641,                the whole file, its tail included
 *         "music": 162.1,                    seconds until the last bar ends (the album's own figure)
 *         "lufs": -15.8,                     integrated loudness of the master, measured with ffmpeg's ebur128
 *         "peak": -1.2,                      its true peak, dBTP
 *         "gain": 0,                         decibels the game applies (one offset for every piece)
 *         "bars": [0, 3.24, ...],            optional: when each bar begins, in seconds, from the MIDI's tempo map
 *         "sections": [{ "name", "bar", "time" }],   optional, with the bars: the album's section marks
 *         "segments": [{ "from", "to", "frames", "lead", "length" }, ...]   how to unpack it a piece at a time
 *                                            (`tools/music/segments.ts`): bytes, frames, samples before it, samples
 *         "loop": { "file", "bytes", "sha256", "seconds", "segments" }   optional: a cut made to loop without a seam
 *       }
 *     }
 *   }
 *
 * No path of the machine it was made on is in it: only file names, which are beside it.
 */
export const INDEX_FORMAT = 2;
/**
 * The most samples a browser's decoder drops at the start of what it decodes (WebKit: the 2112 of Apple's encoder); every
 * segment after the first has at least this lead and the join, so that the drop never reaches the samples it plays.
 */
export const MOST_DROPPED = 2112;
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
  readonly segments: readonly Segment[];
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
  readonly segments: readonly Segment[];
  readonly loop?: LoopCut;
}

export interface MusicIndex {
  readonly format: number;
  readonly made: string;
  readonly encoder: string;
  readonly kbps: number;
  readonly pieces: Readonly<Record<string, IndexPiece>>;
}

/** A file beside the index: a plain name of lowercase letters, digits and `_`, `.aac` or `.loop.aac`. */
export const PIECE_FILE = /^[a-z0-9_]+(?:\.loop)?\.aac$/;
const PIECE_ID = /^music\.[a-z0-9_]+$/;
const SHA = /^[0-9a-f]{64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * Every way in which a list of segments is not one for a file of `bytes` bytes and a recording of `seconds`, each named.
 * The segments follow each other on the file, each decodes whole frames with its lead before it and, but the last, the
 * join after it; the first begins at the top of the file, after the encoder's priming; every other has a lead that no
 * decoder's drop reaches with the join before it; and together they are the recording.
 */
export function segmentProblems(value: unknown, bytes: unknown, seconds: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0) return ['segments is not a list of segments'];
  const problems: string[] = [];
  let total = 0;
  value.forEach((one: unknown, k) => {
    const at = (what: string): string => `segment ${k}: ${what}`;
    if (!isObject(one)) {
      problems.push(at('not an object'));
      return;
    }
    for (const key of Object.keys(one)) if (!['from', 'to', 'frames', 'lead', 'length'].includes(key)) problems.push(at(`unknown key "${key}"`));
    const { from, to, frames, lead, length } = one;
    if (![from, to, frames, lead, length].every((n) => Number.isInteger(n) && (n as number) >= 0)) {
      problems.push(at('from, to, frames, lead and length are not whole numbers'));
      return;
    }
    const [f, t, n, l, s] = [from, to, frames, lead, length] as [number, number, number, number, number];
    if (t <= f) problems.push(at('to is not after from'));
    if (Number.isInteger(bytes) && t > (bytes as number)) problems.push(at('to is beyond the file'));
    if (n < 1 || s < 1) problems.push(at('it has no frames or no samples'));
    if (l + s + (k < value.length - 1 ? JOIN : 0) > n * FRAME_SAMPLES) problems.push(at('lead, length and join are more than its frames hold'));
    if (k > 0 && l < MOST_DROPPED + JOIN) problems.push(at(`its lead is under ${MOST_DROPPED + JOIN} samples`));
    const before = value[k - 1] as Record<string, unknown> | undefined;
    if (k === 0 && f !== 0) problems.push(at('the first segment does not begin at the top of the file'));
    if (before && isObject(before) && Number.isInteger(before['from']) && Number.isInteger(before['to']) && (f < (before['from'] as number) || t <= (before['to'] as number))) problems.push(at('it does not follow the segment before'));
    total += s;
  });
  if (typeof seconds === 'number' && Number.isFinite(seconds) && total !== Math.round(seconds * SEGMENT_RATE)) problems.push(`the segments hold ${total} samples, the recording ${Math.round(seconds * SEGMENT_RATE)}`);
  return problems;
}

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
    const allowed = new Set(['file', 'bytes', 'sha256', 'seconds', 'music', 'lufs', 'peak', 'gain', 'bars', 'sections', 'segments', 'loop']);
    for (const key of Object.keys(piece)) if (!allowed.has(key)) problems.push(at(`unknown key "${key}"`));
    const file = piece['file'];
    if (typeof file !== 'string' || !PIECE_FILE.test(file) || file.endsWith('.loop.aac')) problems.push(at('file is not a plain name ending in .aac'));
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
    for (const problem of segmentProblems(piece['segments'], piece['bytes'], piece['seconds'])) problems.push(at(problem));
    const loop = piece['loop'];
    if (loop !== undefined) {
      if (!isObject(loop)) problems.push(at('loop is not an object'));
      else {
        for (const key of Object.keys(loop)) if (!['file', 'bytes', 'sha256', 'seconds', 'segments'].includes(key)) problems.push(at(`loop: unknown key "${key}"`));
        const name = loop['file'];
        if (typeof name !== 'string' || !PIECE_FILE.test(name) || !name.endsWith('.loop.aac')) problems.push(at('loop: file is not a plain name ending in .loop.aac'));
        else if (files.has(name)) problems.push(at(`loop: file ${name} is named twice`));
        else files.add(name);
        if (!Number.isInteger(loop['bytes']) || (loop['bytes'] as number) <= 0) problems.push(at('loop: bytes is not a positive whole number'));
        if (typeof loop['sha256'] !== 'string' || !SHA.test(loop['sha256'])) problems.push(at('loop: sha256 is not 64 hexadecimal digits'));
        if (!finite(loop['seconds']) || loop['seconds'] <= 0) problems.push(at('loop: seconds is not a positive number'));
        for (const problem of segmentProblems(loop['segments'], loop['bytes'], loop['seconds'])) problems.push(at(`loop: ${problem}`));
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
            segments: segmentsText(piece.segments),
            ...(piece.loop ? { loop: { file: piece.loop.file, bytes: piece.loop.bytes, sha256: piece.loop.sha256, seconds: piece.loop.seconds, segments: segmentsText(piece.loop.segments) } } : {}),
          },
        ];
      }),
  );
  return `${JSON.stringify({ format: index.format, made: index.made, encoder: index.encoder, kbps: index.kbps, pieces }, null, 2)}\n`;
}

const segmentsText = (segments: readonly Segment[]): Segment[] => segments.map(({ from, to, frames, lead, length }) => ({ from, to, frames, lead, length }));

/**
 * Every piece of tension (`TENSION_PIECES`) that is louder than the rest, named with both numbers: its integrated
 * loudness after its gain (`lufs` + `gain`) above the median of the other pieces' (CONTRIBUTING section 4: tension is no
 * louder than the rest). The import refuses such an index, and `--check` fails on it.
 */
export function loudnessProblems(index: MusicIndex, tension: readonly string[] = TENSION_PIECES): string[] {
  const heard = (piece: IndexPiece): number => piece.lufs + piece.gain;
  const problems: string[] = [];
  for (const id of tension) {
    const piece = index.pieces[id];
    if (!piece) continue;
    const others = Object.entries(index.pieces)
      .filter(([other]) => other !== id && !tension.includes(other))
      .map(([, one]) => heard(one))
      .sort((a, b) => a - b);
    if (others.length === 0) continue;
    const middle = others.length / 2;
    const median = others.length % 2 === 1 ? (others[Math.floor(middle)] as number) : ((others[middle - 1] as number) + (others[middle] as number)) / 2;
    if (heard(piece) > median) problems.push(`${id} is ${heard(piece).toFixed(1)} LUFS after its gain, louder than the median of the other pieces, ${median.toFixed(1)} LUFS: tension is no louder than the rest`);
  }
  return problems;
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
    if ((name.endsWith('.aac') || name.endsWith('.m4a')) && !named.has(name)) problems.push(`${name}: in the folder, not in the index`);
  }
  return problems;
}
