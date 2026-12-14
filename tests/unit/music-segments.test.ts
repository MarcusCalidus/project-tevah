import { describe, expect, it } from 'vitest';
import { FRAME_SAMPLES, JOIN, cutOf } from '../../src/audio/engine/segment.ts';
import { primingOf } from '../../tools/music/import.ts';
import { MOST_DROPPED, segmentProblems } from '../../tools/music/music-index.ts';
import { PREROLL_FRAMES, SEGMENT_FRAMES, adtsFrames, segmentTable } from '../../tools/music/segments.ts';

/*
 * The segments of a recording (step 33, round 2): how the import cuts a piece's AAC stream into segments that a browser
 * decodes one at a time (`tools/music/segments.ts`), and how the game finds a segment's samples in what a browser gives
 * back (`src/audio/engine/segment.ts`). That the encoder's own stream is cut as these say is checked on a tiny synthetic
 * WAV by `npm run music:segment-check`, which needs ffmpeg and is run with the import (CI has no ffmpeg).
 */

/** An ADTS stream of `count` frames whose payloads are `size` bytes of the frame's number: a stream of the right framing. */
function adts(count: number, size = 9): Uint8Array {
  const out = new Uint8Array(count * (7 + size));
  for (let i = 0; i < count; i++) {
    const at = i * (7 + size);
    const length = 7 + size;
    // Sync word, MPEG-4, layer 0, no CRC; AAC-LC, 48 kHz, stereo; the frame's length; one raw block.
    out.set([0xff, 0xf1, 0x4c, 0x80 | ((length >> 11) & 0x03), (length >> 3) & 0xff, ((length & 0x07) << 5) | 0x1f, 0xfc], at);
    out.fill(i & 0xff, at + 7, at + length);
  }
  return out;
}

describe('the segments of a stream', () => {
  it('reads the frames of an ADTS stream, and refuses what is not one', () => {
    const stream = adts(5);
    expect(adtsFrames(stream)).toEqual([0, 16, 32, 48, 64].map((offset) => ({ offset, length: 16 })));
    expect(() => adtsFrames(stream.slice(1))).toThrow(/no ADTS frame at byte 0/);
    expect(() => adtsFrames(stream.slice(0, 75))).toThrow(/does not fit/);
  });

  it('cuts a stream into segments of whole frames, with the pre-roll before each and the join after each but the last', () => {
    // A recording of 9000 samples after a priming of 2112: 11 frames, cut every 3 frames with 2 frames of pre-roll.
    const frames = adtsFrames(adts(11));
    const table = segmentTable(frames, 2112, 9000, 3, 2);
    expect(table).toEqual([
      { from: 0, to: 4 * 16, frames: 4, lead: 2112, length: 3 * FRAME_SAMPLES - 2112 },
      { from: 1 * 16, to: 7 * 16, frames: 6, lead: 2 * FRAME_SAMPLES, length: 3 * FRAME_SAMPLES },
      { from: 4 * 16, to: 10 * 16, frames: 6, lead: 2 * FRAME_SAMPLES, length: 3 * FRAME_SAMPLES },
      // The last takes the frames that hold the rest of the recording: no join after it.
      { from: 7 * 16, to: 11 * 16, frames: 4, lead: 2 * FRAME_SAMPLES, length: 9000 - (9 * FRAME_SAMPLES - 2112) },
    ]);
    expect(table.reduce((sum, one) => sum + one.length, 0)).toBe(9000);
    expect(() => segmentTable(frames, 2112, 9500, 3, 2)).toThrow(/fewer than its priming and the recording/);
  });

  it('is cut as the game expects by default: fifteen seconds, four frames of pre-roll, a lead that no decoder reaches', () => {
    expect(SEGMENT_FRAMES * FRAME_SAMPLES / 48_000).toBeCloseTo(15.02, 2);
    expect(PREROLL_FRAMES * FRAME_SAMPLES).toBeGreaterThanOrEqual(MOST_DROPPED + JOIN);
    const samples = 48_000 * 40;
    const frames = adtsFrames(adts(Math.ceil((samples + 2112) / FRAME_SAMPLES)));
    const table = segmentTable(frames, 2112, samples);
    expect(table).toHaveLength(3);
    expect(segmentProblems(table, frames.length * 16, samples / 48_000)).toEqual([]);
  });

  it('reads the encoder\'s priming from the first packet ffprobe lists', () => {
    expect(primingOf('packet,audio,0,-2112,-0.044000,-2112,-0.044000,1024,0.021333,6,27283,KD_,Skip Samples,2112,0,0,0\npacket,audio,0,-1088')).toBe(2112);
    expect(primingOf('packet,audio,0,0,0.000000,0,0.000000,1024,0.021333,6,27283,K__')).toBe(0);
    expect(primingOf('')).toBe(0);
  });
});

describe('a decoded segment', () => {
  const segment = { from: 0, to: 1, frames: 709, lead: 4096, length: 704 * FRAME_SAMPLES };
  it('is found in what each browser gives back, however many samples it dropped at the start', () => {
    // Chromium drops none, Firefox one frame, WebKit 2112: the segment's samples, with the join on both sides, are where
    // the lead says, less the drop.
    for (const dropped of [0, 1024, 2112]) {
      const decoded = segment.frames * FRAME_SAMPLES - dropped;
      expect(cutOf(decoded, segment, 1, 3)).toEqual({ start: 4096 - JOIN - dropped, length: segment.length + 2 * JOIN });
    }
    // The first has no join before it, the last none after it.
    expect(cutOf(segment.frames * FRAME_SAMPLES, segment, 0, 3)).toEqual({ start: 4096, length: segment.length + JOIN });
    expect(cutOf(segment.frames * FRAME_SAMPLES, segment, 2, 3)).toEqual({ start: 4096 - JOIN, length: segment.length + JOIN });
  });

  it('is not there where a decoder gave back more than the frames hold, or too little, or dropped into it', () => {
    expect(cutOf(segment.frames * FRAME_SAMPLES + 1, segment, 1, 3)).toBeUndefined();
    expect(cutOf(segment.length, segment, 1, 3)).toBeUndefined();
    expect(cutOf(segment.frames * FRAME_SAMPLES - 4096, segment, 1, 3)).toBeUndefined();
    // Only the first may begin before what was decoded (a priming taken to be longer than it is): that is silence.
    const first = { from: 0, to: 1, frames: 705, lead: 1024, length: 704 * FRAME_SAMPLES - 1024 };
    expect(cutOf(first.frames * FRAME_SAMPLES - 2112, first, 0, 3)).toEqual({ start: -1088, length: first.length + JOIN });
  });
});
