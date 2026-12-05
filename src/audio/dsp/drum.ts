import { seededRandom } from '../rng.ts';
import { biquad, fadeEdges, normalize } from './filter.ts';

/**
 * A hand drum: a skin on a round frame, played with the fingers. A struck skin does not ring in a harmonic series
 * like a string; it rings in the modes of a round membrane, whose pitches lie at uneven ratios, and each mode dies
 * at its own speed. The strokes are built from those modes plus the short noise of the hand meeting the skin.
 *
 *  - `boom`: a second, larger drum with a deep skin, struck with the flat hand.
 *  - `dum`: the open low stroke near the middle of the skin.
 *  - `tek`: the short bright stroke of a fingertip at the edge.
 *  - `tap`: a light fingertip between the strokes, hardly more than a touch.
 */
export type Stroke = 'boom' | 'dum' | 'tek' | 'tap';

export interface StrokeOptions {
  readonly stroke: Stroke;
  readonly sampleRate: number;
  /** Changes the grain of the stroke a little; a player never hits twice the same way. */
  readonly seed: number;
  /** Pitch of the skin's lowest mode in Hz. */
  readonly tuning?: number;
}

interface Mode {
  /** Pitch as a multiple of the lowest mode (the ratios of an ideal round membrane). */
  readonly ratio: number;
  readonly level: number;
  /** Seconds in which the mode falls by 60 dB. */
  readonly decay: number;
}

interface Noise {
  readonly kind: 'lowpass' | 'bandpass';
  readonly frequency: number;
  readonly q: number;
  readonly level: number;
  /** Seconds in which the noise falls to about a third. */
  readonly fall: number;
}

interface Recipe {
  readonly modes: readonly Mode[];
  readonly noises: readonly Noise[];
  /** How far the pitch starts above its resting value: a struck skin is tighter for a moment. */
  readonly bend: number;
  readonly seconds: number;
  readonly peak: number;
  /** Pitch of the lowest mode as a part of the hand drum's tuning: the big drum sits well below it. */
  readonly size?: number;
}

const RECIPES: Readonly<Record<Stroke, Recipe>> = {
  boom: {
    modes: [
      { ratio: 1, level: 1, decay: 1.3 },
      { ratio: 1.593, level: 0.7, decay: 1.2 },
      { ratio: 2.135, level: 0.42, decay: 0.8 },
      { ratio: 2.295, level: 0.4, decay: 0.6 },
      { ratio: 2.653, level: 0.22, decay: 0.5 },
      { ratio: 2.917, level: 0.2, decay: 0.4 },
      { ratio: 3.598, level: 0.14, decay: 0.3 },
      { ratio: 4.06, level: 0.08, decay: 0.22 },
    ],
    noises: [
      { kind: 'lowpass', frequency: 320, q: 0.7, level: 0.8, fall: 0.02 },
      { kind: 'bandpass', frequency: 1300, q: 1, level: 0.16, fall: 0.008 },
    ],
    bend: 0.12,
    seconds: 1.6,
    peak: 0.95,
    size: 0.63,
  },
  dum: {
    modes: [
      { ratio: 1, level: 1, decay: 0.6 },
      { ratio: 1.593, level: 0.5, decay: 0.8 },
      { ratio: 2.135, level: 0.3, decay: 0.5 },
      { ratio: 2.295, level: 0.3, decay: 0.36 },
      { ratio: 2.653, level: 0.12, decay: 0.3 },
      { ratio: 2.917, level: 0.1, decay: 0.26 },
      { ratio: 3.598, level: 0.06, decay: 0.18 },
    ],
    noises: [
      { kind: 'lowpass', frequency: 520, q: 0.7, level: 0.6, fall: 0.012 },
      { kind: 'bandpass', frequency: 1900, q: 1.2, level: 0.14, fall: 0.006 },
    ],
    bend: 0.09,
    seconds: 0.9,
    peak: 0.9,
  },
  tek: {
    modes: [
      { ratio: 3.156, level: 0.5, decay: 0.2 },
      { ratio: 3.652, level: 0.7, decay: 0.16 },
      { ratio: 4.06, level: 1, decay: 0.14 },
      { ratio: 4.601, level: 0.7, decay: 0.11 },
      { ratio: 5.131, level: 0.5, decay: 0.09 },
      { ratio: 5.54, level: 0.4, decay: 0.08 },
      { ratio: 6.208, level: 0.28, decay: 0.06 },
      { ratio: 7.33, level: 0.18, decay: 0.05 },
      { ratio: 8.6, level: 0.14, decay: 0.04 },
      { ratio: 10.2, level: 0.1, decay: 0.035 },
    ],
    noises: [
      { kind: 'bandpass', frequency: 3400, q: 0.9, level: 0.9, fall: 0.012 },
      { kind: 'bandpass', frequency: 950, q: 1, level: 0.4, fall: 0.02 },
    ],
    bend: 0.03,
    seconds: 0.4,
    peak: 0.6,
  },
  tap: {
    modes: [
      { ratio: 2.653, level: 0.6, decay: 0.1 },
      { ratio: 3.156, level: 1, decay: 0.09 },
      { ratio: 3.652, level: 0.7, decay: 0.07 },
      { ratio: 4.601, level: 0.35, decay: 0.05 },
    ],
    noises: [{ kind: 'bandpass', frequency: 1800, q: 0.8, level: 0.7, fall: 0.006 }],
    bend: 0.02,
    seconds: 0.25,
    peak: 0.3,
  },
};

/** The skin's lowest mode sits near the G below the bass staff, so the drum agrees with a piece in G. */
const DEFAULT_TUNING = 98;

/** One stroke, mono. Its peak is 0.95 for `boom`, 0.9 for `dum`, 0.6 for `tek` and 0.3 for `tap`. */
export function renderStroke(o: StrokeOptions): Float32Array {
  const recipe = RECIPES[o.stroke];
  const random = seededRandom(o.seed);
  const tuning = (o.tuning ?? DEFAULT_TUNING) * (recipe.size ?? 1) * (1 + 0.006 * (random() * 2 - 1));
  const out = new Float32Array(Math.round(recipe.seconds * o.sampleRate));

  for (const mode of recipe.modes) {
    const level = mode.level * (1 + 0.12 * (random() * 2 - 1));
    const frequency = tuning * mode.ratio * (1 + 0.004 * (random() * 2 - 1));
    const rate = 6.908 / mode.decay;
    let phase = 0;
    for (let n = 0; n < out.length; n++) {
      const t = n / o.sampleRate;
      phase += (2 * Math.PI * frequency * (1 + recipe.bend * Math.exp(-t / 0.03))) / o.sampleRate;
      out[n] = (out[n] as number) + level * Math.sin(phase) * Math.exp(-rate * t);
    }
  }

  for (const noise of recipe.noises) {
    const filter = biquad(noise.kind, noise.frequency, noise.q, o.sampleRate);
    const end = Math.min(out.length, Math.round(noise.fall * 9 * o.sampleRate));
    for (let n = 0; n < end; n++) {
      const t = n / o.sampleRate;
      out[n] = (out[n] as number) + noise.level * filter(random() * 2 - 1) * Math.exp(-t / noise.fall);
    }
  }

  normalize(out, recipe.peak);
  fadeEdges(out, Math.round(0.0008 * o.sampleRate), Math.round(0.03 * o.sampleRate));
  return out;
}
