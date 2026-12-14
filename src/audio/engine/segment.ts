/**
 * The segments of a recording (step 33, round 2). A piece is one AAC stream (ADTS framing) and the music index lists its
 * segments (`tools/music/segments.ts`): runs of whole frames, each of which a browser decodes by itself. A segment's frames
 * begin a few frames before its first sample (the pre-roll) and, for every segment but the last, end one frame after its
 * last, so that it holds `JOIN` samples on both sides of each join that the segment beside it holds too, decoded the same.
 * The deck crossfades over them (`spool.ts`): two equal signals faded into each other are the signal itself, and the join
 * is not heard at any sample rate the context runs at, also where the browser starts a buffer between two samples.
 *
 * Every browser drops some samples at the start of what it decodes, a different number in each (Chromium none, Firefox
 * one frame, WebKit 2112); no browser adds any at the end of ADTS. How many were dropped is the difference between the
 * frames' samples and what came back, so no browser has to be known by name.
 */

/** Samples in one AAC-LC frame. */
export const FRAME_SAMPLES = 1024;
/** The recordings' sample rate. Segments are always unpacked at it, never at the context's own. */
export const SEGMENT_RATE = 48_000;
/** Samples on each side of a join that both segments hold. */
export const JOIN = 128;

/** One segment, as the music index lists it. */
export interface Segment {
  /** The bytes of the file that are decoded for it: from `from` up to, not including, `to`. */
  readonly from: number;
  readonly to: number;
  /** AAC frames in those bytes. */
  readonly frames: number;
  /** Samples of the decoded frames before the segment's first sample, as if the decoder dropped none. */
  readonly lead: number;
  /** Samples in the segment. */
  readonly length: number;
}

/** Where each segment lies in its recording, in seconds, and how much of the joins it holds before and after it. */
export interface SegmentTimes {
  readonly starts: readonly number[];
  readonly ends: readonly number[];
  /** Seconds of the join it holds before its first sample (none for the first) and after its last (none for the last). */
  readonly before: readonly number[];
  readonly after: readonly number[];
}

export function segmentTimes(segments: readonly Segment[]): SegmentTimes {
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  for (const segment of segments) {
    starts.push(at / SEGMENT_RATE);
    at += segment.length;
    ends.push(at / SEGMENT_RATE);
  }
  const last = segments.length - 1;
  return {
    starts,
    ends,
    before: segments.map((_, k) => (k === 0 ? 0 : JOIN / SEGMENT_RATE)),
    after: segments.map((_, k) => (k === last ? 0 : JOIN / SEGMENT_RATE)),
  };
}

/**
 * Which decoded samples are the segment `k` of `count`, joins included, for a decode that gave back `decoded` samples:
 * the first one, and how many. Nothing where they are not all there (a decoder that dropped more than the lead, or gave
 * back too little). Only the first segment may begin before the decoded samples (its lead is the encoder's priming, which
 * a decoder may take to be longer than it is): what is missing there is silence.
 */
export function cutOf(decoded: number, segment: Segment, k: number, count: number): { readonly start: number; readonly length: number } | undefined {
  const dropped = segment.frames * FRAME_SAMPLES - decoded;
  if (dropped < 0) return undefined;
  const before = k === 0 ? 0 : JOIN;
  const after = k === count - 1 ? 0 : JOIN;
  const start = segment.lead - before - dropped;
  const length = segment.length + before + after;
  if ((start < 0 && k > 0) || start + length > decoded) return undefined;
  return { start, length };
}
