import { frequencyOf } from '../pitch.ts';
import { seededRandom, spread } from '../rng.ts';
import { toBuffer } from './mixer.ts';

/**
 * A group of players on one kind of instrument whose notes are held: the strings, the horns.
 *
 * Every note is played by several players at once. Each is a few cents off the others, sits in another place,
 * starts a hair apart from the rest and has a vibrato and a slow drift of their own: that is what makes it a
 * section and not one instrument made louder. A player's tone is a wave rich in partials that passes a filter
 * of its own, and how far that filter is open is the loudness of the playing: soft is dark, loud is bright. Then
 * all the players pass the body of the instrument, a few fixed resonances.
 *
 * The two kinds differ in all of this. A bow can start a note within a few hundredths of a second, which makes
 * the short, driven notes of the strings, or let it grow slowly. A horn takes a moment to speak, starts a little
 * under its pitch, and opens up for an instant as it starts.
 */
export interface EnsembleNote {
  readonly midi: number;
  /** Time of the context, in seconds. */
  readonly time: number;
  readonly duration: number;
  /** 0 to 1. */
  readonly velocity: number;
  /** Starts at half its loudness and grows to the end. */
  readonly swell: boolean;
  /** Begun firmly: faster, and for a moment louder. */
  readonly accent: boolean;
}

export interface Ensemble {
  play(note: EnsembleNote): void;
  dispose(): void;
}

interface Player {
  /** Cents off the note. */
  readonly cents: number;
  /** Place to the left (-) or right (+) of where the note sits. */
  readonly place: number;
  /** Vibrato in Hz, and its depth in cents. */
  readonly rate: number;
  readonly depth: number;
  /** Seconds this player tends to come in after the beat. */
  readonly late: number;
}

export interface Kind {
  /** Partial k of a player's wave has the strength 1 / k^tilt. */
  readonly tilt: number;
  readonly partials: number;
  readonly players: readonly Player[];
  /** How much the players' pitch drifts. */
  readonly drift: number;
  /** Where a note sits between left (-1) and right (1), by its pitch. */
  seat(midi: number): number;
  /** Hz up to which a note's partials come through, by its pitch and its loudness. */
  bright(frequency: number, velocity: number): number;
  readonly resonance: number;
  /** How far past that a note opens for an instant as it starts; 1 is not at all. */
  readonly bite: number;
  /** Seconds a note takes to speak: the shortest, the longest, and the share of the note's length. */
  readonly attack: readonly [number, number, number];
  readonly release: readonly [number, number, number];
  /** Cents below the note at which it starts. */
  readonly scoop: number;
  /** The body of the instrument: fixed filters that every note passes, in this order. */
  readonly body: readonly BiquadFilterOptions[];
  readonly level: number;
}

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** A string section. High strings sit to the left and low strings to the right, as in an orchestra. */
export const STRINGS: Kind = {
  tilt: 1,
  partials: 36,
  players: [
    { cents: -8, place: -0.22, rate: 5.4, depth: 12, late: 0.012 },
    { cents: 1, place: 0.02, rate: 6, depth: 14, late: 0 },
    { cents: 9, place: 0.24, rate: 5.7, depth: 11, late: 0.022 },
  ],
  drift: 600,
  seat: (midi) => clamp((60 - midi) / 40, -0.35, 0.3),
  bright: (frequency, velocity) => Math.min(8000, 700 + 3 * frequency + 5000 * velocity ** 1.5),
  resonance: 0.6,
  bite: 1,
  attack: [0.03, 0.26, 0.3],
  release: [0.07, 0.4, 0.3],
  scoop: 0,
  body: [
    { type: 'highpass', frequency: 55, Q: 0.7 },
    { type: 'peaking', frequency: 250, Q: 1.4, gain: 2.5 },
    { type: 'peaking', frequency: 520, Q: 2, gain: 2 },
    { type: 'peaking', frequency: 1100, Q: 1.2, gain: -3 },
    { type: 'peaking', frequency: 2700, Q: 1.2, gain: 4 },
    { type: 'lowpass', frequency: 9000, Q: 0.5 },
  ],
  level: 0.2,
};

/** Horns: round and dark when soft, brassy when loud. Two to a note, with almost no vibrato. */
export const HORNS: Kind = {
  tilt: 1.15,
  partials: 28,
  players: [
    { cents: -4, place: -0.1, rate: 4.6, depth: 3.5, late: 0 },
    { cents: 4, place: 0.1, rate: 5.1, depth: 4, late: 0.018 },
  ],
  drift: 300,
  seat: () => 0,
  bright: (frequency, velocity) => Math.min(4200, 250 + frequency * (1.6 + 6.5 * velocity ** 2)),
  resonance: 1.1,
  bite: 1.35,
  attack: [0.04, 0.09, 0.2],
  release: [0.08, 0.3, 0.25],
  scoop: 14,
  body: [
    { type: 'highpass', frequency: 70, Q: 0.7 },
    { type: 'peaking', frequency: 460, Q: 1.1, gain: 4 },
    { type: 'peaking', frequency: 1400, Q: 1, gain: -2 },
    { type: 'lowpass', frequency: 5000, Q: 0.5 },
  ],
  level: 0.3,
};

export function createEnsemble(context: BaseAudioContext, output: AudioNode, kind: Kind, seed = 4021): Ensemble {
  const random = seededRandom(seed);

  // The players' wave. Its partials get mixed starting points, which keeps the wave from peaking.
  const real = new Float32Array(kind.partials + 1);
  const imag = new Float32Array(kind.partials + 1);
  for (let k = 1; k <= kind.partials; k++) {
    const phase = 2 * Math.PI * random();
    real[k] = Math.cos(phase) / k ** kind.tilt;
    imag[k] = Math.sin(phase) / k ** kind.tilt;
  }
  const wave = new PeriodicWave(context, { real, imag });

  const samples = new Float32Array(Math.round(11 * context.sampleRate));
  for (let i = 0; i < samples.length; i++) samples[i] = random() * 2 - 1;
  const noise = toBuffer(context, [samples]);

  const sum = new GainNode(context, { gain: 1 });
  let last: AudioNode = sum;
  for (const options of kind.body) {
    const filter = new BiquadFilterNode(context, options);
    last.connect(filter);
    last = filter;
  }
  last.connect(output);

  // Each player's pitch movement: a vibrato, and a slow drift that never repeats in step with the others.
  const running: AudioScheduledSourceNode[] = [];
  const bends = kind.players.map((player) => {
    const bend = new GainNode(context, { gain: 1 });
    const vibrato = new OscillatorNode(context, { type: 'sine', frequency: player.rate * (0.97 + 0.06 * random()) });
    const depth = new GainNode(context, { gain: player.depth });
    vibrato.connect(depth);
    depth.connect(bend);
    const wander = new AudioBufferSourceNode(context, { buffer: noise, loop: true });
    const slow = new BiquadFilterNode(context, { type: 'lowpass', frequency: 2.5, Q: 0.5 });
    const amount = new GainNode(context, { gain: kind.drift });
    wander.connect(slow);
    slow.connect(amount);
    amount.connect(bend);
    vibrato.start();
    wander.start(0, random() * (noise.duration - 0.1));
    running.push(vibrato, wander);
    return bend;
  });
  const playing = new Set<OscillatorNode>();

  return {
    play({ midi, time, duration, velocity, swell, accent }) {
      const frequency = frequencyOf(midi);
      // High notes carry further than low ones; even that out a little. More players are not louder, only fuller.
      const level = (kind.level * velocity ** 1.5 * clamp((330 / frequency) ** 0.2, 0.75, 1.25)) / Math.sqrt(kind.players.length);
      const attack = clamp(duration * kind.attack[2], kind.attack[0], kind.attack[1]) * (accent ? 0.5 : 1);
      const release = clamp(duration * kind.release[2], kind.release[0], kind.release[1]);
      const open = kind.bright(frequency, velocity);
      const seat = kind.seat(midi);

      kind.players.forEach((player, index) => {
        const bend = bends[index];
        if (!bend) return;
        const from = time + player.late * (0.5 + random());
        const cents = player.cents + 3 * spread(random);
        const source = new OscillatorNode(context, { frequency, detune: cents });
        source.setPeriodicWave(wave);
        const tone = new BiquadFilterNode(context, { type: 'lowpass', frequency: open, Q: kind.resonance });
        const amp = new GainNode(context, { gain: 0 });
        const place = new StereoPannerNode(context, { pan: clamp(seat + player.place, -1, 1) });
        bend.connect(source.detune);
        source.connect(tone);
        tone.connect(amp);
        amp.connect(place);
        place.connect(sum);

        if (kind.scoop > 0) {
          source.detune.setValueAtTime(cents - kind.scoop, from);
          source.detune.setTargetAtTime(cents, from, 0.02);
        }
        if (swell) {
          // Growing louder is growing brighter too.
          amp.gain.setTargetAtTime(level * 0.45, from, attack / 3);
          amp.gain.setTargetAtTime(level, from + attack, duration * 0.4);
          tone.frequency.setValueAtTime(open * 0.6, from);
          tone.frequency.setTargetAtTime(open, from + attack, duration * 0.4);
        } else {
          if (accent) {
            amp.gain.setTargetAtTime(level * 1.25, from, attack / 3);
            amp.gain.setTargetAtTime(level, from + attack * 1.5, 0.08);
          } else {
            amp.gain.setTargetAtTime(level, from, attack / 3);
          }
          if (kind.bite > 1) {
            tone.frequency.setValueAtTime(open * 0.5, from);
            tone.frequency.setTargetAtTime(open * kind.bite, from, attack / 3);
            tone.frequency.setTargetAtTime(open, from + attack * 1.2, 0.1);
          }
        }
        amp.gain.setTargetAtTime(0, time + duration, release / 3);

        playing.add(source);
        source.addEventListener('ended', () => {
          bend.disconnect(source.detune);
          place.disconnect();
          playing.delete(source);
        });
        source.start(Math.max(0, from - 0.01));
        source.stop(time + duration + release * 2.5);
      });
    },
    dispose() {
      for (const source of playing) source.stop();
      playing.clear();
      for (const node of running) node.stop();
      last.disconnect();
    },
  };
}
