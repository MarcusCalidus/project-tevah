import { seededRandom } from '../rng.ts';
import { biquad, fadeEdges, normalize } from './filter.ts';

/**
 * The sounds of the work, computed sample by sample: the blow of each tool, and a bubble of tar.
 *
 * A blow is two things at once: the short noise of the tool meeting the wood or the iron, and the ringing of
 * what was struck. Wood rings briefly and low, in a few modes that are not in tune with each other; iron on an
 * anvil rings high and longer. No saw is among the tools: beams are hewn (CONTRIBUTING section 4).
 *
 *  - `axe`: an axe into a standing trunk, to fell it. A hard crack and the deep thump of the trunk.
 *  - `adze`: an adze along a lying beam, to hew it. Lighter and brighter, with the short scrape of the chip.
 *  - `mallet`: a wooden mallet on a wooden peg, to join. A dry knock, almost a pitch.
 *  - `hammer`: the smith's hammer on iron that lies on the anvil. A bright ring, deadened by the hot iron.
 */
export type Blow = 'axe' | 'adze' | 'mallet' | 'hammer';

export const BLOWS: readonly Blow[] = ['axe', 'adze', 'mallet', 'hammer'];

interface Mode {
  /** Hz. */
  readonly frequency: number;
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
  /** How far the modes may lie from their pitch from one blow to the next: no two blows land on the same spot. */
  readonly wander: number;
  readonly seconds: number;
  readonly peak: number;
}

const RECIPES: Readonly<Record<Blow, Recipe>> = {
  axe: {
    modes: [
      { frequency: 96, level: 1, decay: 0.24 },
      { frequency: 171, level: 0.7, decay: 0.2 },
      { frequency: 288, level: 0.4, decay: 0.12 },
      { frequency: 455, level: 0.34, decay: 0.08 },
      { frequency: 790, level: 0.22, decay: 0.05 },
    ],
    noises: [
      { kind: 'bandpass', frequency: 2300, q: 0.8, level: 1, fall: 0.006 },
      { kind: 'lowpass', frequency: 700, q: 0.7, level: 0.7, fall: 0.014 },
    ],
    wander: 0.06,
    seconds: 0.5,
    peak: 0.9,
  },
  adze: {
    modes: [
      { frequency: 262, level: 0.7, decay: 0.12 },
      { frequency: 588, level: 1, decay: 0.09 },
      { frequency: 1130, level: 0.5, decay: 0.06 },
      { frequency: 1720, level: 0.3, decay: 0.04 },
    ],
    noises: [
      { kind: 'bandpass', frequency: 3600, q: 0.8, level: 1, fall: 0.016 },
      { kind: 'bandpass', frequency: 1500, q: 1, level: 0.5, fall: 0.008 },
    ],
    wander: 0.08,
    seconds: 0.32,
    peak: 0.6,
  },
  mallet: {
    modes: [
      { frequency: 188, level: 0.5, decay: 0.1 },
      { frequency: 524, level: 1, decay: 0.09 },
      { frequency: 902, level: 0.6, decay: 0.07 },
      { frequency: 1460, level: 0.3, decay: 0.045 },
    ],
    noises: [{ kind: 'lowpass', frequency: 1600, q: 0.7, level: 0.5, fall: 0.004 }],
    wander: 0.04,
    seconds: 0.3,
    peak: 0.7,
  },
  hammer: {
    modes: [
      { frequency: 236, level: 0.3, decay: 0.06 },
      { frequency: 1870, level: 0.8, decay: 0.3 },
      { frequency: 2740, level: 1, decay: 0.26 },
      { frequency: 4130, level: 0.6, decay: 0.2 },
      { frequency: 5360, level: 0.4, decay: 0.14 },
      { frequency: 6900, level: 0.22, decay: 0.09 },
    ],
    noises: [
      { kind: 'bandpass', frequency: 5200, q: 0.7, level: 0.8, fall: 0.003 },
      { kind: 'lowpass', frequency: 500, q: 0.7, level: 0.4, fall: 0.008 },
    ],
    wander: 0.015,
    seconds: 0.55,
    peak: 0.5,
  },
};

export interface BlowOptions {
  readonly blow: Blow;
  readonly sampleRate: number;
  /** Changes the blow a little: where it lands, how hard, the grain of its noise. */
  readonly seed: number;
}

/** One blow, mono. Its peak is 0.9 for the axe, 0.7 for the mallet, 0.6 for the adze and 0.5 for the hammer. */
export function renderBlow(o: BlowOptions): Float32Array {
  const recipe = RECIPES[o.blow];
  const random = seededRandom(o.seed);
  const out = new Float32Array(Math.round(recipe.seconds * o.sampleRate));

  for (const mode of recipe.modes) {
    const level = mode.level * (1 + 0.2 * (random() * 2 - 1));
    const frequency = mode.frequency * (1 + recipe.wander * (random() * 2 - 1));
    const step = (2 * Math.PI * frequency) / o.sampleRate;
    const rate = 6.908 / mode.decay;
    const phase = random() * 0.5;
    for (let n = 0; n < out.length; n++) out[n] = (out[n] as number) + level * Math.sin(phase + step * n) * Math.exp((-rate * n) / o.sampleRate);
  }

  for (const noise of recipe.noises) {
    const filter = biquad(noise.kind, noise.frequency, noise.q, o.sampleRate);
    const end = Math.min(out.length, Math.round(noise.fall * 9 * o.sampleRate));
    for (let n = 0; n < end; n++) out[n] = (out[n] as number) + noise.level * filter(random() * 2 - 1) * Math.exp(-n / o.sampleRate / noise.fall);
  }

  normalize(out, recipe.peak);
  fadeEdges(out, Math.round(0.0006 * o.sampleRate), Math.round(0.03 * o.sampleRate));
  return out;
}

export interface BubbleOptions {
  readonly sampleRate: number;
  readonly seed: number;
  /** 0 is a small bubble, 1 a big one: a big one is lower and slower. */
  readonly size: number;
}

/**
 * A bubble of tar that rises and bursts: thick stuff, so it is slow and low, but not so low that a small
 * loudspeaker loses it. Its pitch climbs as the bubble opens, and it ends in a soft pop. Mono, with a peak of 0.6.
 */
export function renderBubble(o: BubbleOptions): Float32Array {
  const random = seededRandom(o.seed);
  const size = Math.min(1, Math.max(0, o.size));
  const from = (330 - 150 * size) * (1 + 0.08 * (random() * 2 - 1));
  const climb = 1.5 + 0.4 * random();
  const length = 0.07 + 0.07 * size;
  const out = new Float32Array(Math.round((length + 0.16) * o.sampleRate));
  const pop = biquad('lowpass', 700 + 600 * (1 - size), 0.8, o.sampleRate);
  let phase = 0;
  for (let n = 0; n < out.length; n++) {
    const t = n / o.sampleRate;
    const opened = Math.min(1, t / length);
    phase += (2 * Math.PI * from * (1 + (climb - 1) * opened ** 2)) / o.sampleRate;
    // It swells while it opens and is gone soon after it has burst.
    const body = t < length ? Math.sin((Math.PI * opened) / 2) ** 2 : Math.exp(-(t - length) / 0.022);
    const burst = t < length ? 0 : 0.35 * Math.exp(-(t - length) / 0.012);
    out[n] = body * Math.sin(phase) + burst * pop(random() * 2 - 1);
  }
  normalize(out, 0.6);
  fadeEdges(out, Math.round(0.004 * o.sampleRate), Math.round(0.03 * o.sampleRate));
  return out;
}
