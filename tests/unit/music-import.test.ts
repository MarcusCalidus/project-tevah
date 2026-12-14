import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { albumTracks, parseArgs, parseLoudness } from '../../tools/music/import.ts';
import { barOf, barSeconds, barTicks, readMidi, secondsAt } from '../../tools/music/midi.ts';
import { INDEX_FORMAT, folderProblems, indexProblems, loudnessProblems, sha256, writeIndexText } from '../../tools/music/music-index.ts';
import type { MusicIndex } from '../../tools/music/music-index.ts';
import { segmentTable } from '../../tools/music/segments.ts';
import type { Segment } from '../../tools/music/segments.ts';
import { PIECE_OF_SLUG, TENSION_PIECES, fileOf, matchPieces } from '../../tools/music/pieces.ts';
import { CATALOG } from '../../src/audio/catalog.ts';

/** The masters' names of the whole album, as the mapping table has them. */
const album = Object.keys(PIECE_OF_SLUG).map((slug, i) => `${String(i + 1).padStart(2, '0')}-${slug}.wav`);

describe('the table of tracks and pieces', () => {
  it('names a piece of the catalogue for every track, each once', () => {
    const ids = new Set(CATALOG.map((entry) => entry.id));
    const pieces = Object.values(PIECE_OF_SLUG);
    expect(pieces.filter((id) => !ids.has(id))).toEqual([]);
    expect(new Set(pieces).size).toBe(pieces.length);
    expect(pieces).toHaveLength(18);
  });

  it('matches every master of the album to its piece, and its loop cut', () => {
    const tracks = matchPieces([...album, '05-seasons.loop.wav', 'mastering-report.json']);
    expect(tracks).toHaveLength(18);
    expect(tracks.find((track) => track.piece === 'music.seasons')).toMatchObject({ number: '05', slug: 'seasons', master: '05-seasons.wav', loop: '05-seasons.loop.wav' });
    expect(fileOf('music.title_theme')).toBe('title_theme.aac');
    expect(fileOf('music.seasons', true)).toBe('seasons.loop.aac');
  });

  it('refuses, naming each: a track without a row, a row without a track, a second master, a loop cut alone and a misnamed file', () => {
    const names = [...album.filter((name) => !name.includes('danger')), '19-lullaby.wav', '05-seasons-2.wav', '19-lullaby.loop.wav', '20-hymn.loop.wav', 'Seasons.wav'];
    expect(() => matchPieces(names)).toThrow(
      expect.objectContaining({
        message: expect.stringMatching(
          /Seasons\.wav: not named NN-slug\.wav[\s\S]*20-hymn\.loop\.wav: a loop cut without its master[\s\S]*19-lullaby\.wav: the track "lullaby" has no row[\s\S]*the row "danger" \(music\.danger\) has no track/,
        ),
      }),
    );
    expect(() => matchPieces(['05-seasons.wav', '06-seasons.wav'], ['05', '06'])).toThrow(/06-seasons\.wav: a second master for "seasons"/);
  });

  it('imports some tracks with --only, and refuses a number that has no master', () => {
    expect(matchPieces(album, ['01', '09']).map((track) => track.piece)).toEqual(['music.title_theme', 'music.worship_evening']);
    expect(() => matchPieces(album, ['01', '42'])).toThrow(/--only 42: no master with that number/);
  });

  it('refuses a table in which two rows name the same piece', () => {
    expect(() => matchPieces(['01-a.wav', '02-b.wav'], undefined, { a: 'music.x', b: 'music.x' })).toThrow(/the rows "a" and "b" name the same piece music\.x/);
  });
});

describe('the command line', () => {
  it('takes its sources as arguments, with the defaults of the step', () => {
    expect(parseArgs(['--masters', 'm', '--album', 'a.json'])).toEqual({ masters: 'm', album: 'a.json', out: 'local/music', kbps: 160, check: false });
    expect(parseArgs(['--check', '--out', 'o'])).toEqual({ out: 'o', kbps: 160, check: true });
    expect(parseArgs(['--masters', 'm', '--album', 'a', '--midi', 'd', '--kbps', '128', '--only', '01,09']).only).toEqual(['01', '09']);
  });

  it('refuses what it cannot use, saying what is wrong', () => {
    expect(() => parseArgs(['--masters', 'm'])).toThrow(/--masters and --album are needed/);
    expect(() => parseArgs(['--masters', 'm', '--album', 'a', '--kbps', '20'])).toThrow(/--kbps must be/);
    expect(() => parseArgs(['--masters', 'm', '--album', 'a', '--only', '1'])).toThrow(/--only takes track numbers/);
    expect(() => parseArgs(['--masters', '--album', 'a'])).toThrow(/--masters needs a value/);
    expect(() => parseArgs(['--loud'])).toThrow(/unknown argument --loud/);
  });

  it('reads the album manifest, and refuses a track that lacks what the import needs', () => {
    expect(albumTracks({ tracks: [{ num: '01', slug: 'title-theme', bars: 56, musicLenSec: 162.1, other: 1 }] })).toEqual([{ num: '01', slug: 'title-theme', bars: 56, musicLenSec: 162.1 }]);
    expect(() => albumTracks({ tracks: [{ num: '01', slug: 'title-theme' }] })).toThrow(/track 0 of the album manifest lacks/);
    expect(() => albumTracks({})).toThrow(/no list "tracks"/);
  });

  it('reads the loudness from the summary of ffmpeg ebur128', () => {
    const log = '[Parsed_ebur128_0 @ 0x1] t: 1 M: -20 S: -20 I: -30.0 LUFS\n[Parsed_ebur128_0 @ 0x1] Summary:\n\n  Integrated loudness:\n    I:         -15.8 LUFS\n    Threshold: -26.0 LUFS\n\n  True peak:\n    Peak:       -1.2 dBFS\n';
    expect(parseLoudness(log)).toEqual({ lufs: -15.8, peak: -1.2 });
    expect(() => parseLoudness('nothing')).toThrow(/no summary/);
  });
});

/** A variable-length number as MIDI writes it. */
const vlq = (value: number): number[] => {
  const bytes = [value & 0x7f];
  for (let rest = value >> 7; rest > 0; rest >>= 7) bytes.unshift((rest & 0x7f) | 0x80);
  return bytes;
};
const chunk = (tag: string, body: number[]): number[] => [...[...tag].map((c) => c.charCodeAt(0)), (body.length >>> 24) & 0xff, (body.length >> 16) & 0xff, (body.length >> 8) & 0xff, body.length & 0xff, ...body];
const meta = (delta: number, type: number, data: number[]): number[] => [...vlq(delta), 0xff, type, ...vlq(data.length), ...data];
const utf8 = (text: string): number[] => [...new TextEncoder().encode(text)];

/**
 * A tiny MIDI file, built here: a conductor track (120 beats a minute, then 60 from bar 3; 4/4, then 3/4 from bar 3;
 * two markers) and a track of notes with running status, a note-off as a note-on of velocity 0, and a program change.
 */
function tinyMidi(): Uint8Array {
  const division = 480;
  const conductor = [
    ...meta(0, 0x03, utf8('Conductor')),
    ...meta(0, 0x51, [0x07, 0xa1, 0x20]),
    ...meta(0, 0x58, [4, 2, 24, 8]),
    ...meta(0, 0x06, utf8('I. Dawn — Theme A')),
    ...meta(2 * 4 * division, 0x51, [0x0f, 0x42, 0x40]),
    ...meta(0, 0x58, [3, 2, 24, 8]),
    ...meta(0, 0x06, utf8('II. Later')),
    ...meta(0, 0x2f, []),
  ];
  const notes = [...vlq(0), 0xc0, 5, ...vlq(0), 0x90, 60, 90, ...vlq(division), 60, 0, ...vlq(0), 64, 80, ...vlq(division * 8), 0x80, 64, 0, ...meta(0, 0x2f, [])];
  return Uint8Array.from([...chunk('MThd', [0, 1, 0, 2, (division >> 8) & 0xff, division & 0xff]), ...chunk('MTrk', conductor), ...chunk('MTrk', notes)]);
}

describe('the MIDI reader', () => {
  it('reads tempos, meters, markers, names and notes, with running status', () => {
    const midi = readMidi(tinyMidi());
    expect(midi).toMatchObject({ format: 1, division: 480, names: ['Conductor', ''] });
    expect(midi.tempos.map((tempo) => [tempo.tick, tempo.micros])).toEqual([
      [0, 500_000],
      [3840, 1_000_000],
    ]);
    expect(midi.meters.map((meter) => [meter.tick, meter.numerator, meter.denominator])).toEqual([
      [0, 4, 4],
      [3840, 3, 4],
    ]);
    expect(midi.markers.map((marker) => marker.text)).toEqual(['I. Dawn — Theme A', 'II. Later']);
    expect(midi.notes.map((note) => [note.tick, note.key, note.velocity])).toEqual([
      [0, 60, 90],
      [480, 64, 80],
    ]);
  });

  it('turns ticks into seconds by the tempo map, and finds the bar lines through a change of meter', () => {
    const midi = readMidi(tinyMidi());
    expect(secondsAt(midi, 480)).toBeCloseTo(0.5, 9);
    expect(secondsAt(midi, 3840)).toBeCloseTo(4, 9);
    expect(secondsAt(midi, 3840 + 480)).toBeCloseTo(5, 9);
    expect(barTicks(midi, 4)).toEqual([0, 1920, 3840, 3840 + 1440, 3840 + 2880]);
    expect(barSeconds(midi, 4).map((time) => Number(time.toFixed(6)))).toEqual([0, 2, 4, 7, 10]);
    expect(barOf(barTicks(midi, 4), 3840)).toBe(3);
    expect(barOf(barTicks(midi, 4), 0)).toBe(1);
  });

  it('refuses what is no MIDI file, or one it does not read, saying what it is', () => {
    expect(() => readMidi(new Uint8Array(20))).toThrow(/no MThd header/);
    const smpte = tinyMidi();
    smpte[12] = 0xe7;
    expect(() => readMidi(smpte)).toThrow(/SMPTE/);
    expect(() => readMidi(tinyMidi().subarray(0, 40))).toThrow(/cut short|no MTrk/);
  });
});

/** A stream of 1221 frames of one byte each: a recording of 26 s after a priming of 2112, as the import would list it. */
const FRAMES = Array.from({ length: 1221 }, (_, i) => ({ offset: i, length: 1 }));
const SEGMENTS = segmentTable(FRAMES, 2112, 1_248_000, 400);
const stream = (fill: number): Uint8Array => new Uint8Array(FRAMES.length).fill(fill);
const piece = (file: string, bytes: Uint8Array) => ({ file, bytes: bytes.length, sha256: sha256(bytes), seconds: 26, music: 20, lufs: -15.5, peak: -1.2, gain: 0, segments: SEGMENTS });

describe('the music index', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('is written in a fixed order, so that the same import gives the same text', () => {
    const a = stream(1);
    const index: MusicIndex = { format: INDEX_FORMAT, made: '2026-12-14', encoder: 'x', kbps: 160, pieces: { 'music.window': piece('window.aac', a), 'music.clearing': { ...piece('clearing.aac', a), bars: [0, 2], sections: [{ name: 'I', bar: 1, time: 0 }] } } };
    const text = writeIndexText(index);
    expect(Object.keys(JSON.parse(text).pieces)).toEqual(['music.clearing', 'music.window']);
    expect(text).toBe(writeIndexText({ ...index, pieces: { 'music.clearing': index.pieces['music.clearing']!, 'music.window': index.pieces['music.window']! } }));
    expect(indexProblems(JSON.parse(text))).toEqual([]);
  });

  it('names every way in which a value is not an index of this format', () => {
    const bytes = stream(1);
    expect(indexProblems({ format: 1, made: 'today', encoder: '', kbps: 0, pieces: {}, extra: 1 })).toEqual(['unknown key "extra"', 'format is 1, not 2', 'made is not a day (YYYY-MM-DD)', 'encoder is missing', 'kbps is not a positive number']);
    const [first, second, third, last] = SEGMENTS as [Segment, Segment, Segment, Segment];
    const bad = {
      format: 2,
      made: '2026-12-14',
      encoder: 'x',
      kbps: 160,
      pieces: {
        'music.a': { ...piece('../a.aac', bytes), bars: [0, 30] },
        'sound.b': { ...piece('a.loop.aac', bytes), sections: [{ name: 'x', bar: 1, time: 0 }] },
        'music.c': { ...piece('c.aac', bytes), music: 40, loop: { file: 'c.aac', bytes: 1, sha256: 'x', seconds: 0, segments: [] } },
        'music.d': { ...piece('d.m4a', bytes), segments: undefined },
        // A segment that lists more than its frames hold, one with too short a lead, one beyond the file, one that does
        // not follow the one before, a key it does not know, and samples that are not the recording.
        'music.e': { ...piece('e.aac', bytes), segments: [{ ...first, frames: 2 }, { ...second, lead: 2239 }, third, last] },
        'music.f': { ...piece('f.aac', bytes), segments: [first, second, third, { ...last, to: 1300 }] },
        'music.g': { ...piece('g.aac', bytes), segments: [first, second, { ...third, from: 1, to: 2, extra: 1 }, last] },
        'music.h': { ...piece('h.aac', bytes), seconds: 25 },
      },
    };
    expect(indexProblems(bad)).toEqual([
      'music.a: file is not a plain name ending in .aac',
      'music.a: a bar begins after the music ends',
      'sound.b: not a piece id (music.name)',
      'sound.b: file is not a plain name ending in .aac',
      'sound.b: sections without bars',
      'music.c: music is not within the file',
      'music.c: loop: file is not a plain name ending in .loop.aac',
      'music.c: loop: sha256 is not 64 hexadecimal digits',
      'music.c: loop: seconds is not a positive number',
      'music.c: loop: segments is not a list of segments',
      'music.d: file is not a plain name ending in .aac',
      'music.d: segments is not a list of segments',
      'music.e: segment 0: lead, length and join are more than its frames hold',
      'music.e: segment 1: its lead is under 2240 samples',
      'music.f: segment 3: to is beyond the file',
      'music.g: segment 2: unknown key "extra"',
      'music.g: segment 2: it does not follow the segment before',
      'music.h: the segments hold 1248000 samples, the recording 1200000',
    ]);
  });

  it('refuses a piece of tension that is louder than the median of the others, after their gain, naming both numbers', () => {
    expect(TENSION_PIECES).toEqual(['music.danger']);
    const bytes = stream(1);
    const at = (lufs: number, gain = 0) => ({ ...piece('x.aac', bytes), lufs, gain });
    // The others at -15, -16, -16.5 and -17: their median is -16.25.
    const others = { 'music.seasons': at(-15), 'music.window': at(-16), 'music.mourning': at(-16.5), 'music.not_yet': at(-17) };
    const index = (danger: { lufs: number; gain: number }): MusicIndex => ({ format: 2, made: '2026-12-14', encoder: 'x', kbps: 160, pieces: { ...others, 'music.danger': { ...at(0), ...danger } } });
    expect(loudnessProblems(index({ lufs: -18, gain: 0 }))).toEqual([]);
    expect(loudnessProblems(index({ lufs: -16.25, gain: 0 }))).toEqual([]);
    expect(loudnessProblems(index({ lufs: -16.2, gain: 0 }))).toEqual(['music.danger is -16.2 LUFS after its gain, louder than the median of the other pieces, -16.3 LUFS: tension is no louder than the rest']);
    // Its gain counts: quiet as recorded, raised above the rest.
    expect(loudnessProblems(index({ lufs: -18, gain: 3 }))).toHaveLength(1);
    // An index without the piece of tension has nothing to compare.
    expect(loudnessProblems({ ...index({ lufs: -18, gain: 0 }), pieces: others })).toEqual([]);
  });

  it('agrees with the folder it lies in, or names what differs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tevah-music-test-'));
    dirs.push(dir);
    const bytes = new Uint8Array([1, 2, 3, 4]);
    writeFileSync(join(dir, 'clearing.aac'), bytes);
    const index: MusicIndex = { format: 2, made: '2026-12-14', encoder: 'x', kbps: 160, pieces: { 'music.clearing': piece('clearing.aac', bytes), 'music.window': piece('window.aac', bytes) } };
    writeFileSync(join(dir, 'stray.aac'), bytes);
    // A file of the old format left beside the index is named too.
    writeFileSync(join(dir, 'old.m4a'), bytes);
    expect(folderProblems(dir, index)).toEqual(['window.aac: missing', 'old.m4a: in the folder, not in the index', 'stray.aac: in the folder, not in the index']);
    writeFileSync(join(dir, 'clearing.aac'), new Uint8Array([1, 2, 3, 5]));
    expect(folderProblems(dir, index)).toContain('clearing.aac: the checksum differs from the index');
    writeFileSync(join(dir, 'clearing.aac'), new Uint8Array([1, 2]));
    expect(folderProblems(dir, index)).toContain('clearing.aac: 2 bytes, the index says 4');
  });
});
