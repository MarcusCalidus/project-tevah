import { secondsAt } from './midi.ts';
import type { Midi } from './midi.ts';

/**
 * Whether a recording keeps the time of its MIDI file (step 33): the bar times in the music index come from the MIDI's
 * tempo map, and are only written where the audio is shown to follow it. Two measures, both from the audio's onsets (where
 * the sound rises sharply): the lag at which the onsets of the whole recording best match the MIDI's notes, and the first
 * strong onset of the audio against the MIDI's first note.
 */

/** Seconds between two frames of the onset curve. */
export const HOP = 0.005;
/** The furthest lag that is looked for, in seconds, either way. */
export const SEARCH = 0.3;
/** The largest offset at which the bars are written. */
export const TOLERANCE = 0.03;

export interface Alignment {
  /** Seconds by which the audio's onsets come after the MIDI's notes, at the best match (negative: before). */
  readonly lag: number;
  /** How clearly that lag stands out: the match there over the best match more than 50 ms away from it. */
  readonly clarity: number;
  /** The MIDI's first note, in seconds. */
  readonly firstNote: number;
  /** The audio's first strong onset, in seconds. */
  readonly firstOnset: number;
  /** Seconds from the MIDI's note nearest to the first strong onset to that onset. */
  readonly firstOffset: number;
  /** Whether the bars may be written: the lag is within the tolerance and stands out, and the first strong onset falls on a note within it too. */
  readonly aligned: boolean;
}

/**
 * The onset curve of mono samples: how sharply the sound of its high part rises in each frame of `HOP` seconds, in
 * decibels, half-wave (only rises count).
 */
export function onsets(samples: Float32Array, rate: number): Float32Array {
  const hop = Math.round(HOP * rate);
  const frames = Math.floor(samples.length / hop);
  const level = new Float32Array(frames);
  let before = 0;
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0;
    for (let i = frame * hop; i < (frame + 1) * hop; i++) {
      // The difference of neighbouring samples lifts the high part of the sound, where attacks are.
      const high = (samples[i] as number) - before;
      before = samples[i] as number;
      sum += high * high;
    }
    level[frame] = 10 * Math.log10(sum / hop + 1e-12);
  }
  const rise = new Float32Array(frames);
  for (let frame = 4; frame < frames; frame++) {
    const was = Math.max(level[frame - 1] as number, level[frame - 2] as number, level[frame - 3] as number, level[frame - 4] as number);
    // Only rises out of something audible count: below -70 dBFS a rise is noise.
    rise[frame] = (level[frame] as number) > -70 ? Math.max(0, (level[frame] as number) - was) : 0;
  }
  return rise;
}

/** The MIDI's notes as a curve on the same frames: each note's velocity at its frame. */
export function noteCurve(midi: Midi, frames: number): Float32Array {
  const curve = new Float32Array(frames);
  for (const note of midi.notes) {
    const frame = Math.round(secondsAt(midi, note.tick) / HOP);
    if (frame >= 0 && frame < frames) curve[frame] = (curve[frame] as number) + note.velocity / 127;
  }
  return curve;
}

/** Spreads a curve over a few frames either way, so that a match need not fall on the very frame. */
function smooth(curve: Float32Array, width = 2): Float32Array {
  const out = new Float32Array(curve.length);
  for (let i = 0; i < curve.length; i++) {
    let sum = 0;
    for (let k = -width; k <= width; k++) sum += (curve[i + k] ?? 0) * (width + 1 - Math.abs(k));
    out[i] = sum;
  }
  return out;
}

export function align(samples: Float32Array, rate: number, midi: Midi): Alignment {
  const audio = smooth(onsets(samples, rate));
  const notes = smooth(noteCurve(midi, audio.length));
  const reach = Math.round(SEARCH / HOP);
  const scores: number[] = [];
  for (let lag = -reach; lag <= reach; lag++) {
    let sum = 0;
    for (let i = Math.max(0, -lag); i < notes.length && i + lag < audio.length; i++) sum += (notes[i] as number) * (audio[i + lag] as number);
    scores.push(sum);
  }
  let best = 0;
  for (let i = 1; i < scores.length; i++) if ((scores[i] as number) > (scores[best] as number)) best = i;
  // Between frames, by the parabola through the best score and its neighbours.
  const [a, b, c] = [scores[best - 1] ?? 0, scores[best] as number, scores[best + 1] ?? 0];
  const shift = a - 2 * b + c === 0 ? 0 : (0.5 * (a - c)) / (a - 2 * b + c);
  const lag = (best - reach + (Number.isFinite(shift) ? shift : 0)) * HOP;
  const away = Math.round(0.05 / HOP);
  const rival = Math.max(0, ...scores.filter((_, i) => Math.abs(i - best) > away));
  const clarity = rival === 0 ? Number.POSITIVE_INFINITY : b / rival;

  const firstNote = midi.notes.length === 0 ? Number.NaN : secondsAt(midi, (midi.notes[0] as { tick: number }).tick);
  // The first strong onset: the first frame whose rise is at least half the strongest rise of the first ten seconds.
  const early = audio.subarray(0, Math.round(10 / HOP));
  const strongest = Math.max(0, ...early);
  const firstFrame = early.findIndex((value) => value >= strongest / 2);
  const firstOnset = firstFrame < 0 ? Number.NaN : firstFrame * HOP;
  let firstOffset = Number.NaN;
  for (const note of midi.notes) {
    const offset = firstOnset - secondsAt(midi, note.tick);
    if (Number.isNaN(firstOffset) || Math.abs(offset) < Math.abs(firstOffset)) firstOffset = offset;
    if (offset < -SEARCH) break;
  }
  const aligned = Math.abs(lag) <= TOLERANCE && clarity > 1.05 && Math.abs(firstOffset) <= TOLERANCE;
  return { lag, clarity, firstNote, firstOnset, firstOffset, aligned };
}
