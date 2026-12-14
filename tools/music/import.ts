/**
 * Imports the album's mastered recordings as the game's music (step 33). Development only: it needs the masters, which
 * stay in the maintainer's studio, so it is never part of the gate.
 *
 *   npm run music:import -- --masters <dir of NN-slug.wav> --album <album-manifest.json> [--midi <dir of NN-slug.mid>]
 *                           [--out <dir>] [--kbps 160] [--only 01,09]
 *   npm run music:import -- --check [--out <dir>]
 *
 * For each master it writes `<piece>.aac` (AAC-LC, stereo, 48 kHz, in ADTS framing) into the output folder, named by the
 * game's piece id (`tools/music/pieces.ts`), and then `index.json` (`tools/music/music-index.ts`) with each piece's
 * segments, by which the game unpacks it fifteen seconds at a time (`tools/music/segments.ts`). The output folder is `local/music/` by
 * default, which git ignores: no recording is committed in this step. `--only` encodes some tracks and keeps the others
 * that the index already has. `--check` changes nothing and fails if a file differs from the index. Either refuses an
 * index in which a piece of tension is louder than the rest (`loudnessProblems`).
 *
 * The encoder: on a Mac, Apple's AAC encoder through `afconvert` (constrained VBR, best quality, from the 24-bit master
 * as it is), whose file is then copied by ffmpeg without its metadata so that the same master gives the same bytes; where
 * there is no `afconvert` (Linux), ffmpeg's own AAC encoder. The index names the one that was used. The encoder's MP4
 * file is then copied, frame for frame, into ADTS framing; the encoder's priming, which the MP4 file names and ADTS does
 * not, goes into the first segment's lead.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { align } from './align.ts';
import type { Alignment } from './align.ts';
import { barOf, barSeconds, barTicks, readMidi, secondsAt } from './midi.ts';
import { INDEX_FILE, INDEX_FORMAT, folderProblems, loudnessProblems, readIndex, sha256, writeIndexText } from './music-index.ts';
import type { IndexPiece, LoopCut, MusicIndex, Section } from './music-index.ts';
import { GAIN_DB, fileOf, matchPieces } from './pieces.ts';
import { SEGMENT_FRAMES, adtsFrames, segmentTable } from './segments.ts';
import type { Segment } from './segments.ts';
import type { Track } from './pieces.ts';

export interface ImportOptions {
  readonly masters?: string;
  readonly album?: string;
  readonly midi?: string;
  readonly out: string;
  readonly kbps: number;
  readonly only?: readonly string[];
  readonly check: boolean;
}

/** Reads the command line. Throws with what is wrong. */
export function parseArgs(argv: readonly string[]): ImportOptions {
  const values = new Map<string, string>();
  let check = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === '--check') {
      check = true;
      continue;
    }
    if (!['--masters', '--album', '--midi', '--out', '--kbps', '--only'].includes(arg)) throw new Error(`unknown argument ${arg}`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${arg} needs a value`);
    values.set(arg.slice(2), value);
    i++;
  }
  const kbps = Number(values.get('kbps') ?? 160);
  if (!Number.isInteger(kbps) || kbps < 64 || kbps > 320) throw new Error(`--kbps must be a whole number from 64 to 320, not ${values.get('kbps')}`);
  const only = values.get('only')?.split(',').map((one) => one.trim());
  if (only && !only.every((one) => /^\d{2}$/.test(one))) throw new Error('--only takes track numbers of two digits, joined by commas: --only 01,09');
  if (!check && (!values.has('masters') || !values.has('album'))) throw new Error('--masters and --album are needed (or --check alone)');
  return {
    ...(values.has('masters') ? { masters: values.get('masters') as string } : {}),
    ...(values.has('album') ? { album: values.get('album') as string } : {}),
    ...(values.has('midi') ? { midi: values.get('midi') as string } : {}),
    out: values.get('out') ?? 'local/music',
    kbps,
    ...(only ? { only } : {}),
    check,
  };
}

/** What the album's manifest says of a track. */
export interface AlbumTrack {
  readonly num: string;
  readonly slug: string;
  readonly bars: number;
  readonly musicLenSec: number;
}

/** The tracks of the album's manifest, with only what the import reads; throws if one is not as expected. */
export function albumTracks(value: unknown): AlbumTrack[] {
  const tracks = (value as { tracks?: unknown }).tracks;
  if (!Array.isArray(tracks)) throw new Error('the album manifest has no list "tracks"');
  return tracks.map((track: Record<string, unknown>, i) => {
    const { num, slug, bars, musicLenSec } = track;
    if (typeof num !== 'string' || typeof slug !== 'string' || !Number.isInteger(bars) || typeof musicLenSec !== 'number') throw new Error(`track ${i} of the album manifest lacks num, slug, bars or musicLenSec`);
    return { num, slug, bars: bars as number, musicLenSec };
  });
}

const run = (command: string, args: readonly string[], binary = false): { status: number; stdout: Buffer; stderr: string } => {
  const result = spawnSync(command, args, { maxBuffer: 1 << 30 });
  if (result.error) throw new Error(`${command} could not be run: ${result.error.message}`);
  return { status: result.status ?? 1, stdout: binary ? result.stdout : result.stdout, stderr: result.stderr.toString() };
};
const has = (command: string): boolean => spawnSync('which', [command]).status === 0;

interface Probe {
  readonly codec: string;
  readonly rate: number;
  readonly channels: number;
  readonly bits: number;
  readonly frames: number;
}

function probe(file: string): Probe {
  const result = run('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name,sample_rate,channels,bits_per_sample,duration_ts', '-of', 'json', file]);
  if (result.status !== 0) throw new Error(`ffprobe could not read ${file}: ${result.stderr}`);
  const stream = (JSON.parse(result.stdout.toString()) as { streams: Record<string, unknown>[] }).streams[0];
  if (!stream) throw new Error(`${file} has no audio`);
  return { codec: String(stream['codec_name']), rate: Number(stream['sample_rate']), channels: Number(stream['channels']), bits: Number(stream['bits_per_sample']), frames: Number(stream['duration_ts']) };
}

/** Integrated loudness and true peak of a file, by ffmpeg's ebur128, to a tenth of a decibel. */
export function parseLoudness(log: string): { lufs: number; peak: number } {
  const summary = log.slice(log.lastIndexOf('Summary:'));
  const lufs = /I:\s+(-?[\d.]+|-inf) LUFS/.exec(summary)?.[1];
  const peak = /True peak:\s+Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(summary)?.[1];
  if (lufs === undefined || peak === undefined) throw new Error('ffmpeg ebur128 gave no summary');
  return { lufs: Number(lufs), peak: Number(peak) };
}

function loudness(file: string): { lufs: number; peak: number } {
  const result = run('ffmpeg', ['-hide_banner', '-nostats', '-nostdin', '-i', file, '-filter_complex', 'ebur128=peak=true', '-f', 'null', '-']);
  if (result.status !== 0) throw new Error(`ffmpeg could not measure ${file}: ${result.stderr.slice(-400)}`);
  return parseLoudness(result.stderr);
}

/** One master's first channel mixed to mono, as floats, for the alignment. */
function monoOf(file: string): Float32Array {
  const result = run('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-ac', '1', '-f', 'f32le', '-'], true);
  if (result.status !== 0) throw new Error(`ffmpeg could not read ${file}: ${result.stderr}`);
  const bytes = result.stdout;
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
}

/** The encoder there is on this machine, and how it is named in the index. */
export function encoderName(apple: boolean, kbps: number, ffmpegVersion: string): string {
  return apple
    ? `Apple AAC-LC by afconvert (constrained VBR, quality 127, ${kbps} kbit/s, from the 24-bit master), copied by ffmpeg ${ffmpegVersion} into ADTS without metadata; stereo, 48 kHz`
    : `ffmpeg ${ffmpegVersion} native AAC-LC (${kbps} kbit/s, from the master as float); stereo, 48 kHz`;
}

/** The samples of encoder priming that an MP4 file names on its first packet (ffprobe's "Skip Samples"); 0 if none. */
export function primingOf(packetsCsv: string): number {
  const first = packetsCsv.split('\n').find((line) => line.startsWith('packet'));
  const named = first ? /Skip Samples,(\d+)/.exec(first) : null;
  return named ? Number(named[1]) : 0;
}

/**
 * Encodes a master into `out` as ADTS, by way of an MP4 file in `work`, and says the stream's segments for a recording of
 * `samples` samples (`perSegment` frames each: for a test, fewer than the game's).
 */
export function encodeStream(master: string, out: string, kbps: number, apple: boolean, work: string, samples: number, perSegment = SEGMENT_FRAMES): Segment[] {
  const mp4 = join(work, 'piece.m4a');
  encode(master, mp4, kbps, apple, work);
  const packets = run('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_packets', '-read_intervals', '%+#1', '-of', 'csv', mp4]);
  if (packets.status !== 0) throw new Error(`ffprobe could not read the packets of ${master}'s encoding: ${packets.stderr}`);
  const priming = primingOf(packets.stdout.toString());
  const copied = run('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-i', mp4, '-map', '0:a:0', '-c', 'copy', '-map_metadata', '-1', '-fflags', '+bitexact', '-f', 'adts', out]);
  if (copied.status !== 0) throw new Error(`the copy of ${master}'s encoding into ADTS failed: ${copied.stderr.slice(-400)}`);
  rmSync(mp4, { force: true });
  return segmentTable(adtsFrames(new Uint8Array(readFileSync(out))), priming, samples, perSegment);
}

function encode(master: string, out: string, kbps: number, apple: boolean, work: string): void {
  const done = (status: number, stderr: string): void => {
    if (status !== 0) throw new Error(`encoding ${master} failed: ${stderr.slice(-400)}`);
  };
  if (apple) {
    // `-s 2`: constrained variable bit rate (what Apple's own music uses); `-q 127`: the encoder's best quality.
    const apple = join(work, 'apple.m4a');
    const encoded = run('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', String(kbps * 1000), '-s', '2', '-q', '127', master, apple]);
    done(encoded.status, encoded.stderr);
    // A copy without metadata (afconvert writes the moment it ran), so that the same master gives the same bytes.
    const copied = run('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-i', apple, '-map', '0:a:0', '-c', 'copy', '-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact', '-movflags', '+faststart', '-f', 'mp4', out]);
    done(copied.status, copied.stderr);
    return;
  }
  const encoded = run('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-i', master, '-map', '0:a:0', '-map_metadata', '-1', '-map_chapters', '-1', '-c:a', 'aac', '-b:a', `${kbps}k`, '-ar', '48000', '-ac', '2', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-movflags', '+faststart', '-f', 'mp4', out]);
  done(encoded.status, encoded.stderr);
}

const round = (value: number, places: number): number => Number(value.toFixed(places));

/** The bars and sections of a piece from its MIDI file, and how well the audio keeps that time. */
function timing(midiFile: string, masterFile: string, bars: number): { alignment: Alignment; bars: number[]; sections: Section[] } {
  const midi = readMidi(readFileSync(midiFile));
  const alignment = align(monoOf(masterFile), 48_000, midi);
  const lines = barTicks(midi, bars);
  const seconds = barSeconds(midi, bars).slice(0, bars).map((time) => round(time, 4));
  const sections = midi.markers.map((marker) => ({ name: marker.text, bar: barOf(lines, marker.tick), time: round(secondsAt(midi, marker.tick), 4) }));
  return { alignment, bars: seconds, sections };
}

/** The day, as the index writes it. */
const today = (): string => new Date().toISOString().slice(0, 10);

export function runImport(options: ImportOptions, log: (line: string) => void = console.log): void {
  const out = resolve(options.out);
  if (options.check) {
    const index = readIndex(join(out, INDEX_FILE));
    const problems = folderProblems(out, index);
    if (problems.length > 0) throw new Error(`${options.out} differs from its index:\n  ${problems.join('\n  ')}`);
    const louder = loudnessProblems(index);
    if (louder.length > 0) throw new Error(`${options.out}: ${louder.join('; ')}`);
    log(`${options.out}: ${Object.keys(index.pieces).length} pieces, every file as the index says.`);
    return;
  }
  const masters = options.masters as string;
  const album = albumTracks(JSON.parse(readFileSync(options.album as string, 'utf8')));
  const tracks = matchPieces(readdirSync(masters), options.only);
  for (const command of ['ffmpeg', 'ffprobe']) if (!has(command)) throw new Error(`${command} is needed and was not found`);
  const apple = process.platform === 'darwin' && has('afconvert');
  const version = /ffmpeg version (\S+)/.exec(run('ffmpeg', ['-version']).stdout.toString())?.[1] ?? 'unknown';
  const encoder = encoderName(apple, options.kbps, version);
  log(`Encoder: ${encoder}${apple ? '' : ' (afconvert is not here: ffmpeg\'s own encoder, a little less clean at the same rate)'}`);
  mkdirSync(out, { recursive: true });
  const before = options.only && existsSync(join(out, INDEX_FILE)) ? readIndex(join(out, INDEX_FILE)) : undefined;
  if (before && before.kbps !== options.kbps) throw new Error(`--only keeps the other pieces of the index, which were made at ${before.kbps} kbit/s: run without --only to change the rate`);
  const pieces: Record<string, IndexPiece> = { ...(before?.pieces ?? {}) };
  const work = mkdtempSync(join(tmpdir(), 'tevah-music-'));
  try {
    for (const track of tracks) pieces[track.piece] = importTrack(track, album, options, out, apple, work, log);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const index: MusicIndex = { format: INDEX_FORMAT, made: today(), encoder, kbps: options.kbps, pieces };
  // Refused before it is written: the files stay, the index that would name them is not made.
  const louder = loudnessProblems(index);
  if (louder.length > 0) throw new Error(`the index is refused: ${louder.join('; ')}`);
  writeFileSync(join(out, INDEX_FILE), writeIndexText(index));
  const problems = folderProblems(out, readIndex(join(out, INDEX_FILE)));
  if (problems.length > 0) throw new Error(`the folder does not match the index it was given:\n  ${problems.join('\n  ')}`);
  log(`Wrote ${Object.keys(pieces).length} pieces and ${INDEX_FILE} to ${options.out}.`);
}

function importTrack(track: Track, album: readonly AlbumTrack[], options: ImportOptions, out: string, apple: boolean, work: string, log: (line: string) => void): IndexPiece {
  const master = join(options.masters as string, track.master);
  const facts = probe(master);
  log(`${track.number} ${track.slug}: ${facts.codec}, ${facts.rate} Hz, ${facts.channels} channels, ${facts.bits} bits, ${facts.frames} frames`);
  if (facts.rate !== 48_000 || facts.channels !== 2) throw new Error(`${track.master}: ${facts.rate} Hz and ${facts.channels} channels; the import takes 48 kHz stereo masters only`);
  if (!Number.isInteger(facts.frames) || facts.frames <= 0) throw new Error(`${track.master}: its length could not be read`);
  const listed = album.find((one) => one.slug === track.slug && one.num === track.number);
  if (!listed) throw new Error(`${track.master}: the album manifest has no track ${track.number} "${track.slug}"`);
  const seconds = round(facts.frames / facts.rate, 6);
  if (listed.musicLenSec <= 0 || listed.musicLenSec > seconds) throw new Error(`${track.master}: the album's musicLenSec ${listed.musicLenSec} does not lie within the file's ${seconds} s`);
  const file = fileOf(track.piece);
  const temporary = join(out, `.${file}.part`);
  const segments = encodeStream(master, temporary, options.kbps, apple, work, facts.frames);
  renameSync(temporary, join(out, file));
  const bytes = readFileSync(join(out, file));
  const level = loudness(master);
  let timed: { bars: number[]; sections: Section[] } | undefined;
  if (options.midi) {
    const midiFile = join(options.midi, track.master.replace(/\.wav$/, '.mid'));
    if (!existsSync(midiFile)) throw new Error(`${track.master}: no MIDI file ${track.master.replace(/\.wav$/, '.mid')} in --midi`);
    const found = timing(midiFile, master, listed.bars);
    const { lag, clarity, firstOnset, firstOffset, aligned } = found.alignment;
    log(`   timing: the onsets follow the MIDI at ${(lag * 1000).toFixed(1)} ms (clear by ${clarity.toFixed(2)}); first strong onset ${firstOnset.toFixed(3)} s, ${(firstOffset * 1000).toFixed(1)} ms from its note: ${aligned ? 'bars written' : 'not shown within 30 ms, bars left out'}`);
    if (aligned) timed = found;
  }
  let loop: LoopCut | undefined;
  if (track.loop) {
    const loopFile = fileOf(track.piece, true);
    const cut = join(options.masters as string, track.loop);
    const cutFacts = probe(cut);
    if (cutFacts.rate !== 48_000 || cutFacts.channels !== 2) throw new Error(`${track.loop}: 48 kHz stereo only`);
    const cutSegments = encodeStream(cut, join(out, `.${loopFile}.part`), options.kbps, apple, work, cutFacts.frames);
    renameSync(join(out, `.${loopFile}.part`), join(out, loopFile));
    const cutBytes = readFileSync(join(out, loopFile));
    loop = { file: loopFile, bytes: cutBytes.length, sha256: sha256(cutBytes), seconds: round(cutFacts.frames / cutFacts.rate, 6), segments: cutSegments };
  }
  log(`   ${file}: ${bytes.length} bytes in ${segments.length} segments; master ${level.lufs} LUFS, ${level.peak} dBTP`);
  return {
    file,
    bytes: bytes.length,
    sha256: sha256(bytes),
    seconds,
    music: listed.musicLenSec,
    lufs: level.lufs,
    peak: level.peak,
    gain: GAIN_DB,
    ...(timed ? { bars: timed.bars, sections: timed.sections } : {}),
    segments,
    ...(loop ? { loop } : {}),
  };
}

if (import.meta.filename === process.argv[1]) {
  try {
    runImport(parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
