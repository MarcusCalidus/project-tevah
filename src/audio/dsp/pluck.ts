import { seededRandom } from '../rng.ts';
import { fadeEdges, normalize } from './filter.ts';

/**
 * A plucked string, computed as a string model and not from oscillators: one period of the string's shape
 * travels round a delay line as long as the string's period, and at every pass a little is lost, more of the
 * high partials than of the low ones (the Karplus-Strong method in the extended form of Jaffe and Smith).
 * That is how a real string behaves: a bright pluck that turns round and soft while it rings.
 *
 * Two such loops run side by side, a fraction of a cent apart, as a real string swings in two planes. Their slow
 * beating keeps a ringing note alive.
 */
export interface PluckOptions {
  /** Hz. */
  readonly frequency: number;
  readonly sampleRate: number;
  /** Length of the rendered note in seconds. */
  readonly seconds: number;
  /** Seconds in which the fundamental falls by 60 dB. */
  readonly decay: number;
  /** 0 (a soft fingertip) to 1 (a nail or a plectrum): how strong the high partials are at the start. */
  readonly brightness: number;
  /** Seconds in which a partial at 2 kHz falls by 60 dB, on every string alike. Gut rings duller than wire. */
  readonly ring: number;
  /** Where the finger plucks, as a part of the string's length (above 0, at most 0.5). */
  readonly position: number;
  readonly seed: number;
}

/** Cents between the two planes in which the string swings. */
const PLANE_CENTS = 1.3;

/** The delay, in samples, that a first-order all-pass with coefficient `c` gives a tone at `w` (radians per sample). */
function allpassDelay(c: number, w: number): number {
  return 1 - (2 / w) * Math.atan2(c * Math.sin(w), 1 + c * Math.cos(w));
}

/** The coefficient with which the all-pass delays a tone at `w` by exactly `delay` samples (0.2 to 1.2). */
function allpassCoefficient(delay: number, w: number): number {
  let low = -0.95;
  let high = 0.95;
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    // A larger coefficient gives a shorter delay.
    if (allpassDelay(middle, w) > delay) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

function addString(out: Float32Array, weight: number, frequency: number, decay: number, o: PluckOptions, seed: number): void {
  const random = seededRandom(seed);
  const w = (2 * Math.PI * frequency) / o.sampleRate;
  // The loss filter (y = (1 - a) x + a y') takes more from a partial the higher it lies. It works once per period,
  // so a high string passes it more often in a second than a low one: `a` is chosen for each string so that the
  // same pitch dies in the same time on all of them.
  const reference = (2 * Math.PI * 2000) / o.sampleRate;
  const k = 60 / o.ring / (4.34 * frequency * reference * reference);
  const a = (2 * k + 1 - Math.sqrt(4 * k + 1)) / (2 * k);
  // What the filter does to the fundamental: a small delay and a small loss.
  const filterDelay = Math.atan2(a * Math.sin(w), 1 - a * Math.cos(w)) / w;
  const filterGain = (1 - a) / Math.sqrt(1 - 2 * a * Math.cos(w) + a * a);
  const perPeriod = 10 ** (-3 / (decay * frequency));
  const loopGain = Math.min(0.99996, perPeriod / filterGain);
  // Delay line, all-pass and loss filter together are exactly one period long, so the string is in tune.
  const total = o.sampleRate / frequency - filterDelay;
  const length = Math.max(2, Math.floor(total - 0.2));
  const c = allpassCoefficient(total - length, w);

  // The string at the moment the finger lets go: a triangle with its corner where the finger was, which gives
  // the partials of an ideal pluck. A share of its slope makes a harder, brighter pluck.
  const line = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const x = (i + 0.5) / length;
    const triangle = (x < o.position ? x / o.position : (1 - x) / (1 - o.position)) * 2 - 1;
    const slope = x < o.position ? 1 - o.position : -o.position;
    line[i] = (1 - o.brightness) * triangle + o.brightness * 1.6 * slope + 0.03 * (random() * 2 - 1);
  }
  let mean = 0;
  for (const value of line) mean += value;
  mean /= length;
  for (let i = 0; i < length; i++) line[i] = (line[i] as number) - mean;

  let index = 0;
  let passX = 0;
  let passY = 0;
  let loss = 0;
  for (let n = 0; n < out.length; n++) {
    const x = line[index] as number;
    const pass = c * x + passX - c * passY;
    passX = x;
    passY = pass;
    loss = (1 - a) * pass + a * loss;
    line[index] = loopGain * loss;
    out[n] = (out[n] as number) + weight * x;
    index = index + 1 === length ? 0 : index + 1;
  }
}

/** One plucked note, mono, peak 0.85. */
export function renderPluck(o: PluckOptions): Float32Array {
  const out = new Float32Array(Math.max(1, Math.round(o.seconds * o.sampleRate)));
  addString(out, 0.6, o.frequency, o.decay, o, o.seed);
  addString(out, 0.4, o.frequency * 2 ** (PLANE_CENTS / 1200), o.decay * 0.8, o, o.seed + 1);

  // The finger leaving the string and the soundboard answering: a few milliseconds, well under the note.
  const random = seededRandom(o.seed + 2);
  const thump = Math.min(180, o.frequency * 0.9);
  let noise = 0;
  const end = Math.min(out.length, Math.round(0.12 * o.sampleRate));
  for (let n = 0; n < end; n++) {
    const t = n / o.sampleRate;
    noise += 0.25 * (random() * 2 - 1 - noise);
    out[n] = (out[n] as number) + 0.05 * Math.sin(2 * Math.PI * thump * t) * Math.exp(-t / 0.025) + 0.06 * noise * Math.exp(-t / 0.004);
  }

  fadeEdges(out, Math.round(0.0015 * o.sampleRate), Math.round(0.04 * o.sampleRate));
  normalize(out, 0.85);
  return out;
}

/** MIDI number of the G near the harp's low end, from which the strings' lengths are reckoned. */
const LOW_G = 43;

/**
 * The string of the harp for a pitch. Long low strings ring for seconds and start with more high partials;
 * short high strings are purer and die sooner. The values describe a small harp with gut strings.
 */
export function harpString(midi: number, sampleRate: number): PluckOptions {
  const octaves = (midi - LOW_G) / 12;
  const decay = 5.2 * 2 ** (-octaves / 2.2);
  return {
    frequency: 440 * 2 ** ((midi - 69) / 12),
    sampleRate,
    seconds: Math.min(5, Math.max(1.2, decay * 0.85)),
    decay,
    brightness: Math.max(0.16, 0.42 - 0.06 * octaves),
    ring: Math.max(0.5, 0.7 - 0.05 * octaves),
    position: 0.37,
    seed: 1000 + midi * 3,
  };
}
