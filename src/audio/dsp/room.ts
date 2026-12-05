import { seededRandom } from '../rng.ts';

/**
 * The room that every instrument and sound stands in: the impulse response for a convolution reverb, generated
 * here and never recorded (decision 30).
 *
 * It has the three parts of a real room's answer: a short silence while the sound travels to the first wall, a
 * handful of single early reflections, and then a dense tail that dies evenly. In the tail the high frequencies
 * die faster than the low ones, as they do in air and on soft walls, so the tail grows darker while it fades.
 * The two channels are built from different draws, which makes the room wide.
 */
export interface RoomOptions {
  readonly sampleRate: number;
  /** Length of the impulse response in seconds. */
  readonly seconds: number;
  /** Seconds in which the low and middle frequencies of the tail fall by 60 dB. */
  readonly decay: number;
  /** Seconds of silence before the first reflection. */
  readonly predelay: number;
  readonly seed: number;
}

export interface Impulse {
  readonly left: Float32Array;
  readonly right: Float32Array;
}

/** The game's room: a large hall, close to three seconds, with the first reflection after 26 ms. */
export const HALL = { seconds: 3.8, decay: 2.8, predelay: 0.026, seed: 6016 } as const;

/** Where the tail's high end starts, and where it ends up (Hz). */
const BRIGHT = 7800;
const DARK = 1100;
/** Below this the room is kept thin, so that bass notes do not pile up in it (Hz). */
const LOW_CUT = 170;
const EARLY_REFLECTIONS = 9;

function channel(o: RoomOptions, seed: number): Float32Array {
  const random = seededRandom(seed);
  const n = Math.round(o.seconds * o.sampleRate);
  const data = new Float32Array(n);
  const start = Math.round(o.predelay * o.sampleRate);

  // The tail: noise that dies evenly, through a low-pass that closes while it dies and a fixed high-pass.
  const cutLow = Math.exp((-2 * Math.PI * LOW_CUT) / o.sampleRate);
  let low1 = 0;
  let low2 = 0;
  let high = 0;
  let highIn = 0;
  for (let i = start; i < n; i++) {
    const t = (i - start) / o.sampleRate;
    const cutoff = DARK + (BRIGHT - DARK) * Math.exp(-t / (0.3 * o.decay));
    const a = Math.exp((-2 * Math.PI * cutoff) / o.sampleRate);
    low1 = (1 - a) * (random() * 2 - 1) + a * low1;
    low2 = (1 - a) * low1 + a * low2;
    high = cutLow * (high + low2 - highIn);
    highIn = low2;
    // The tail does not start at full strength: the reflections need a moment to become dense.
    const dense = 1 - Math.exp(-t / 0.02);
    data[i] = high * dense * Math.exp((-6.908 * t) / o.decay);
  }
  let tail = 0;
  for (const sample of data) tail += sample * sample;

  // The early reflections: single echoes in the first tenth of a second, each a little weaker and softer.
  let early = 0;
  const taps: { at: number; gain: number }[] = [];
  for (let k = 0; k < EARLY_REFLECTIONS; k++) {
    const time = o.predelay + 0.004 + 0.085 * ((k + random()) / EARLY_REFLECTIONS) ** 1.4;
    const gain = (1 - 0.55 * (k / EARLY_REFLECTIONS)) * (random() < 0.5 ? -1 : 1);
    taps.push({ at: Math.round(time * o.sampleRate), gain });
    early += gain * gain * (0.25 * 0.25 + 0.5 * 0.5 + 0.25 * 0.25);
  }
  // The reflections carry about a quarter of the energy of the tail.
  const earlyLevel = Math.sqrt((0.25 * tail) / early);
  for (const tap of taps) {
    for (const [offset, weight] of [[-1, 0.25], [0, 0.5], [1, 0.25]] as const) {
      const at = tap.at + offset;
      if (at >= 0 && at < n) data[at] = (data[at] as number) + earlyLevel * tap.gain * weight;
    }
  }

  const fade = Math.round(0.08 * o.sampleRate);
  for (let i = 0; i < Math.min(fade, n); i++) {
    const at = n - 1 - i;
    data[at] = (data[at] as number) * (i / fade);
  }
  return data;
}

/**
 * The impulse response in stereo. Its energy is 1 per channel on average, so a sound sent through it comes back
 * about as loud as it went in, and the share of the room is set by the send level alone.
 */
export function renderImpulse(o: RoomOptions): Impulse {
  const left = channel(o, o.seed);
  const right = channel(o, o.seed + 7919);
  let energy = 0;
  for (const sample of left) energy += sample * sample;
  for (const sample of right) energy += sample * sample;
  const scale = energy === 0 ? 0 : 1 / Math.sqrt(energy / 2);
  for (let i = 0; i < left.length; i++) left[i] = (left[i] as number) * scale;
  for (let i = 0; i < right.length; i++) right[i] = (right[i] as number) * scale;
  return { left, right };
}
