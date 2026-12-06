import { frequencyOf } from '../pitch.ts';
import { seededRandom, spread } from '../rng.ts';
import type { Kind } from './ensemble-kinds.ts';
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
 * The two kinds differ in all of this. A bow can start a note within a few hundredths of a second and leave the
 * string again at once, which makes the short, driven notes of the strings, or let a note grow slowly. A horn takes a moment to speak, starts a little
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

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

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
    const filter = new BiquadFilterNode(context, { ...options });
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
    play({ midi, time, duration: written, velocity, swell, accent }) {
      const frequency = frequencyOf(midi);
      const duration = written < kind.detached[0] ? written * kind.detached[1] : written;
      // High notes carry further than low ones; even that out a little. More players are not louder, only fuller.
      const level = (kind.level * velocity ** 1.5 * clamp((330 / frequency) ** kind.even, 0.75, 1.25)) / Math.sqrt(kind.players.length);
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
