/**
 * The segments of a recording (step 33, round 2): a piece is shipped as one AAC stream in ADTS framing (`<piece>.aac`), and
 * the game unpacks it a few seconds at a time, so that only the segment that plays and the next two are ever held unpacked.
 * Each segment is a run of whole AAC frames that a browser decodes by itself; the frames just before it are decoded with it
 * and thrown away by exact sample count (the pre-roll), so that the decoded segments are sample for sample what the whole
 * stream decodes to (the spike of round 2 measured this in Chromium, Firefox and WebKit). Every segment but the last also
 * decodes the frame after it, for the samples of the join that it shares with the next (`src/audio/engine/segment.ts`).
 *
 * A browser's decoder drops some samples at the start of what it decodes (Chromium none, Firefox one frame, WebKit 2112);
 * the game reckons that from the decoded length, so every segment needs a lead of at least that many samples, and the join,
 * before its first sample: the pre-roll gives every segment but the first 4096, and the first has the encoder's priming.
 */
import { FRAME_SAMPLES } from '../../src/audio/engine/segment.ts';
import type { Segment } from '../../src/audio/engine/segment.ts';

export type { Segment } from '../../src/audio/engine/segment.ts';
/** Frames in a segment: 704 frames are 15.02 s at 48 kHz. */
export const SEGMENT_FRAMES = 704;
/** Frames decoded before a segment and thrown away. */
export const PREROLL_FRAMES = 4;

/** The byte offset and length of every ADTS frame of a stream. Throws where the stream is not ADTS. */
export function adtsFrames(bytes: Uint8Array): { readonly offset: number; readonly length: number }[] {
  const frames: { offset: number; length: number }[] = [];
  let at = 0;
  while (at < bytes.length) {
    if (at + 7 > bytes.length || bytes[at] !== 0xff || ((bytes[at + 1] as number) & 0xf6) !== 0xf0) throw new Error(`no ADTS frame at byte ${at}`);
    if (((bytes[at + 6] as number) & 0x03) !== 0) throw new Error(`the ADTS frame at byte ${at} holds more than one raw block`);
    const length = (((bytes[at + 3] as number) & 0x03) << 11) | ((bytes[at + 4] as number) << 3) | ((bytes[at + 5] as number) >> 5);
    if (length < 7 || at + length > bytes.length) throw new Error(`the ADTS frame at byte ${at} does not fit in the stream`);
    frames.push({ offset: at, length });
    at += length;
  }
  return frames;
}

/**
 * The segments of a stream: frames as `adtsFrames` gives them, the encoder's priming (samples before the recording's first)
 * and the recording's length in samples. Every segment but the last is `perSegment` frames long on the stream, and decodes
 * one frame more for its join with the next; the first begins after the priming. Throws if the stream is shorter than the
 * recording.
 */
export function segmentTable(
  frames: readonly { readonly offset: number; readonly length: number }[],
  priming: number,
  samples: number,
  perSegment = SEGMENT_FRAMES,
  preroll = PREROLL_FRAMES,
): Segment[] {
  if (!Number.isInteger(priming) || priming < 0 || !Number.isInteger(samples) || samples <= 0) throw new Error('priming and samples must be whole numbers, samples above 0');
  if (frames.length * FRAME_SAMPLES < priming + samples) throw new Error(`the stream holds ${frames.length * FRAME_SAMPLES} samples, fewer than its priming and the recording (${priming + samples})`);
  const end = (frame: number): number => {
    const last = frames[frames.length - 1] as { offset: number; length: number };
    return frame < frames.length ? (frames[frame] as { offset: number }).offset : last.offset + last.length;
  };
  const segments: Segment[] = [];
  let at = 0;
  for (let first = 0; at < samples; first += perSegment) {
    const begin = Math.max(0, first - preroll);
    // The last segment takes the frames that hold the rest of the recording, and no more.
    const own = Math.min(first + perSegment, Math.ceil((priming + samples) / FRAME_SAMPLES));
    const lead = first === 0 ? priming : (first - begin) * FRAME_SAMPLES;
    const length = Math.min(own * FRAME_SAMPLES - priming, samples) - at;
    const stop = at + length < samples ? Math.min(own + 1, frames.length) : own;
    segments.push({ from: end(begin), to: end(stop), frames: stop - begin, lead, length });
    at += length;
  }
  return segments;
}
