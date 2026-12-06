import type { VoiceSection } from '../music/score.ts';
import { frequencyOf } from '../pitch.ts';
import { seededRandom } from '../rng.ts';
import { toBuffer } from './mixer.ts';

/**
 * Voices without words: a group of men and a group of women.
 *
 * A sung note is built the way a voice makes it. The vocal folds give a buzz that is rich in partials; the throat
 * and mouth then favour a few bands of it (the formants), and which bands they favour is the vowel. Here each
 * group has one "throat": three resonances and a soft roll-off. It is closed and dark for quiet singing, like "oo",
 * and opens toward "ah" as the singing gets louder.
 *
 * What makes it a group and not one voice: every note is sung by four singers at once. Each is a few cents off
 * the others, stands in another place between left and right, starts a hair apart from the rest, and has a
 * vibrato and a slow drift of their own.
 */
export interface VoiceNote {
  readonly midi: number;
  /** Time of the context, in seconds. */
  readonly time: number;
  readonly duration: number;
  /** 0 to 1. */
  readonly velocity: number;
  readonly section: VoiceSection;
  /** Starts at half its loudness and grows to the end. */
  readonly swell: boolean;
}

export interface Voices {
  sing(note: VoiceNote): void;
  dispose(): void;
}

interface Singer {
  /** Cents off the note. */
  readonly cents: number;
  /** Place from left (-1) to right (1). */
  readonly place: number;
  /** Vibrato in Hz, and its depth in cents. */
  readonly rate: number;
  readonly depth: number;
  /** Seconds this singer tends to come in after the beat. */
  readonly late: number;
}

const SINGERS: readonly Singer[] = [
  { cents: -12, place: -0.7, rate: 4.8, depth: 13, late: 0.03 },
  { cents: -4, place: -0.25, rate: 5.5, depth: 17, late: 0 },
  { cents: 5, place: 0.3, rate: 5.1, depth: 15, late: 0.045 },
  { cents: 11, place: 0.7, rate: 5.9, depth: 12, late: 0.015 },
];

interface Throat {
  /** The first two resonances in Hz, closed ("oo") and open ("ah"). */
  readonly closed: readonly [number, number];
  readonly open: readonly [number, number];
  /** The third resonance, which gives a voice its ring. */
  readonly ring: number;
  /** Where the roll-off begins, closed and open. */
  readonly top: readonly [number, number];
  /** Below this the voice thins out: a sung low note is carried by its partials, not by its fundamental. */
  readonly floor: number;
}

const THROATS: Readonly<Record<VoiceSection, Throat>> = {
  men: { closed: [380, 740], open: [640, 1060], ring: 2450, top: [2400, 3600], floor: 170 },
  women: { closed: [430, 820], open: [780, 1150], ring: 2800, top: [3000, 4400], floor: 210 },
};

/** How strongly the partials of the buzz fall off: partial k has the strength 1 / k^TILT. */
const TILT = 1.4;
const PARTIALS = 40;
const LEVEL = 0.3;

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const between = (pair: readonly [number, number], amount: number): number => pair[0] + (pair[1] - pair[0]) * amount;

interface Group {
  /** One input and one pitch movement per singer. */
  readonly places: readonly StereoPannerNode[];
  readonly bends: readonly GainNode[];
  /** Opens the throat: 0 is "oo", 1 is "ah". */
  open(time: number, amount: number): void;
  stop(): void;
}

function createGroup(context: BaseAudioContext, output: AudioNode, throat: Throat, drift: AudioBuffer, seed: number): Group {
  const random = seededRandom(seed);
  const sum = new GainNode(context, { gain: 1 });
  const floor = new BiquadFilterNode(context, { type: 'highpass', frequency: throat.floor, Q: 0.7 });
  const first = new BiquadFilterNode(context, { type: 'peaking', frequency: throat.closed[0], Q: 4, gain: 13 });
  const second = new BiquadFilterNode(context, { type: 'peaking', frequency: throat.closed[1], Q: 5, gain: 11 });
  const ring = new BiquadFilterNode(context, { type: 'peaking', frequency: throat.ring, Q: 6, gain: 9 });
  const top = new BiquadFilterNode(context, { type: 'lowpass', frequency: throat.top[0], Q: 0.6 });
  sum.connect(floor);
  floor.connect(first);
  first.connect(second);
  second.connect(ring);
  ring.connect(top);
  top.connect(output);

  const running: AudioScheduledSourceNode[] = [];
  const places: StereoPannerNode[] = [];
  const bends: GainNode[] = [];
  for (const singer of SINGERS) {
    const place = new StereoPannerNode(context, { pan: singer.place });
    place.connect(sum);
    places.push(place);

    // This singer's pitch movement: a vibrato, and a slow drift that never repeats in step with the others.
    const bend = new GainNode(context, { gain: 1 });
    const vibrato = new OscillatorNode(context, { type: 'sine', frequency: singer.rate * (0.97 + 0.06 * random()) });
    const depth = new GainNode(context, { gain: singer.depth });
    vibrato.connect(depth);
    depth.connect(bend);
    const wander = new AudioBufferSourceNode(context, { buffer: drift, loop: true });
    const slow = new BiquadFilterNode(context, { type: 'lowpass', frequency: 2.5, Q: 0.5 });
    const amount = new GainNode(context, { gain: 900 });
    wander.connect(slow);
    slow.connect(amount);
    amount.connect(bend);
    vibrato.start();
    wander.start(0, random() * (drift.duration - 0.1));
    running.push(vibrato, wander);
    bends.push(bend);
  }

  return {
    places,
    bends,
    open(time, amount) {
      first.frequency.setTargetAtTime(between([throat.closed[0], throat.open[0]], amount), time, 0.25);
      second.frequency.setTargetAtTime(between([throat.closed[1], throat.open[1]], amount), time, 0.25);
      top.frequency.setTargetAtTime(between(throat.top, amount), time, 0.25);
    },
    stop() {
      for (const node of running) node.stop();
      top.disconnect();
    },
  };
}

export function createVoices(context: BaseAudioContext, output: AudioNode, seed = 4021): Voices {
  const random = seededRandom(seed);

  // The buzz of the vocal folds. Its partials get mixed starting points, which keeps the wave from peaking.
  const real = new Float32Array(PARTIALS + 1);
  const imag = new Float32Array(PARTIALS + 1);
  for (let k = 1; k <= PARTIALS; k++) {
    const phase = 2 * Math.PI * random();
    real[k] = Math.cos(phase) / k ** TILT;
    imag[k] = Math.sin(phase) / k ** TILT;
  }
  const buzz = new PeriodicWave(context, { real, imag });

  const samples = new Float32Array(Math.round(11 * context.sampleRate));
  for (let i = 0; i < samples.length; i++) samples[i] = random() * 2 - 1;
  const drift = toBuffer(context, [samples]);

  const groups: Readonly<Record<VoiceSection, Group>> = {
    men: createGroup(context, output, THROATS.men, drift, seed + 1),
    women: createGroup(context, output, THROATS.women, drift, seed + 2),
  };
  const singing = new Set<OscillatorNode>();

  return {
    sing({ midi, time, duration, velocity, section, swell }) {
      const group = groups[section];
      const frequency = frequencyOf(midi);
      // High notes carry further than low ones; even that out a little.
      const level = LEVEL * velocity ** 1.6 * clamp((330 / frequency) ** 0.25, 0.7, 1.3);
      // A long note is begun and let go gently, a short one sooner.
      const attack = clamp(duration * 0.22, 0.06, 0.45);
      const release = clamp(duration * 0.3, 0.12, 0.6);
      group.open(time, clamp((velocity - 0.35) / 0.45, 0, 1));

      SINGERS.forEach((singer, index) => {
        const place = group.places[index];
        const bend = group.bends[index];
        if (!place || !bend) return;
        const from = time + singer.late * (0.5 + random());
        const fold = new OscillatorNode(context, { frequency, detune: singer.cents + 4 * (random() - 0.5) });
        fold.setPeriodicWave(buzz);
        const breath = new GainNode(context, { gain: 0 });
        bend.connect(fold.detune);
        fold.connect(breath);
        breath.connect(place);
        if (swell) {
          breath.gain.setTargetAtTime(level * 0.45, from, attack / 3);
          breath.gain.setTargetAtTime(level, from + attack, duration * 0.4);
        } else {
          breath.gain.setTargetAtTime(level, from, attack / 3);
        }
        breath.gain.setTargetAtTime(0, time + duration, release / 3);
        singing.add(fold);
        fold.addEventListener('ended', () => {
          bend.disconnect(fold.detune);
          breath.disconnect();
          singing.delete(fold);
        });
        fold.start(Math.max(0, from - 0.01));
        fold.stop(time + duration + release * 2.5);
      });
    },
    dispose() {
      for (const fold of singing) fold.stop();
      singing.clear();
      groups.men.stop();
      groups.women.stop();
    },
  };
}
