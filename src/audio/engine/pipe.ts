import { frequencyOf } from '../pitch.ts';
import { seededRandom, spread } from '../rng.ts';
import { toBuffer } from './mixer.ts';

/**
 * The pipe: one voice that is blown, not struck, so it is built as one instrument that stays alive between its
 * notes and is played by moving its pitch and its breath.
 *
 * What makes a blown pipe sound blown, and what this voice therefore has:
 *  - the breath is heard through the pipe: noise that rings at the note and at its second and third partial, as
 *    air does in a tube, and that pulses with the tone; above it a little open air;
 *  - a tongued note starts with the air: the breath comes a moment before the tone, the tone comes up to its
 *    pitch in a few hundredths of a second, and its upper partials speak first;
 *  - blowing harder makes the tone brighter, not only louder (a second, brighter layer of partials);
 *  - a held note opens up and then begins to waver, and the wavering is mostly in the breath: loudness,
 *    brightness and air move together, the pitch only a little, and never at quite the same speed;
 *  - the breath is never quite steady: pitch and loudness drift slightly all the time;
 *  - slurred notes change with the fingers: no new attack, but the tone gives way for an instant;
 *  - a long note is let go as the breath runs out: softer and duller first, and sinking a little in pitch;
 *  - no two notes are played quite alike.
 */
export interface PipeNote {
  readonly midi: number;
  /** Time of the context, in seconds. */
  readonly time: number;
  /** Seconds until the note is released or the next one takes over. */
  readonly duration: number;
  /** 0 to 1. */
  readonly velocity: number;
  /** Joined to the note before: no new attack. */
  readonly slurred: boolean;
  /** Ends with a release. False when the next note is slurred onto this one. */
  readonly release: boolean;
}

export interface Pipe {
  play(note: PipeNote): void;
  dispose(): void;
}

/** Strength of the partials 1, 2, 3 ... of the pipe's basic tone: a strong fundamental, little above it. */
const BODY = [1, 0.34, 0.2, 0.07, 0.05, 0.02, 0.012, 0.006];
/** The layer that comes with harder blowing: the partials above the fundamental. */
const EDGE = [0, 0.7, 1, 0.55, 0.4, 0.22, 0.13, 0.08, 0.05, 0.03];

/** Where the air rings in the pipe, as multiples of the note, how sharply, and how strongly. */
const BORE = [
  { partial: 1, q: 7, share: 1 },
  { partial: 2, q: 9, share: 0.8 },
  { partial: 3, q: 9, share: 0.5 },
] as const;
/** Makes up for how little of the noise a narrow resonance lets through. */
const RING = 4.5;
/** The air that does not ring: a soft hiss well above the note. */
const OPEN_AIR = 0.12;

const VIBRATO_HZ = 5;
/** Cents to either side on a held note. Most of the wavering is in loudness, brightness and air. */
const VIBRATO_CENTS = 7;
/** Cents below the note at which a tongued note starts, give or take. */
const SCOOP_CENTS = 24;
/** Cents by which a note sinks while it is let go. */
const DROOP_CENTS = 14;

function wave(context: BaseAudioContext, partials: readonly number[]): PeriodicWave {
  return new PeriodicWave(context, { real: new Float32Array(partials.length + 1), imag: Float32Array.from([0, ...partials]) });
}

function noise(context: BaseAudioContext, seconds: number, seed: number): AudioBuffer {
  const random = seededRandom(seed);
  const samples = new Float32Array(Math.round(seconds * context.sampleRate));
  for (let i = 0; i < samples.length; i++) samples[i] = random() * 2 - 1;
  return toBuffer(context, [samples]);
}

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

export function createPipe(context: BaseAudioContext, output: AudioNode, seed = 4021): Pipe {
  const random = seededRandom(seed + 2);

  // One source holds the pitch in Hz; the two tone layers and the resonances of the breath all follow it.
  const pitch = new ConstantSourceNode(context, { offset: 440 });
  const body = new OscillatorNode(context, { frequency: 0 });
  const edge = new OscillatorNode(context, { frequency: 0 });
  body.setPeriodicWave(wave(context, BODY));
  edge.setPeriodicWave(wave(context, EDGE));
  pitch.connect(body.frequency);
  pitch.connect(edge.frequency);
  const bodyLevel = new GainNode(context, { gain: 0 });
  const edgeLevel = new GainNode(context, { gain: 0 });
  const edgeWaver = new GainNode(context, { gain: 1 });
  body.connect(bodyLevel);
  edge.connect(edgeLevel);
  edgeLevel.connect(edgeWaver);

  // The breath. The air is not a steady hiss beside the tone: it comes in pulses with the tone, and it rings in
  // the pipe at the note and its next partials.
  const air = new AudioBufferSourceNode(context, { buffer: noise(context, 3.7, seed), loop: true });
  const pulse = new GainNode(context, { gain: 0.6 });
  const pulseDepth = new GainNode(context, { gain: 0.4 });
  body.connect(pulseDepth);
  pulseDepth.connect(pulse.gain);
  air.connect(pulse);
  const ring = new GainNode(context, { gain: RING });
  for (const { partial, q, share } of BORE) {
    const band = new BiquadFilterNode(context, { type: 'bandpass', frequency: 0, Q: q });
    const follow = new GainNode(context, { gain: partial });
    const part = new GainNode(context, { gain: share });
    pitch.connect(follow);
    follow.connect(band.frequency);
    pulse.connect(band);
    band.connect(part);
    part.connect(ring);
  }
  const high = new BiquadFilterNode(context, { type: 'highpass', frequency: 2600, Q: 0.6 });
  const top = new BiquadFilterNode(context, { type: 'lowpass', frequency: 8500, Q: 0.6 });
  const openAir = new GainNode(context, { gain: OPEN_AIR });
  air.connect(high);
  high.connect(top);
  top.connect(openAir);
  const breath = new GainNode(context, { gain: 0 });
  const breathWaver = new GainNode(context, { gain: 1 });
  ring.connect(breath);
  openAir.connect(breath);
  breath.connect(breathWaver);

  // The tone passes the bore of the pipe, which rounds off its top; then tone and air pass the player's
  // unsteady breath together.
  const bore = new BiquadFilterNode(context, { type: 'lowpass', frequency: 4600, Q: 0.5 });
  const steady = new GainNode(context, { gain: 1 });
  bodyLevel.connect(bore);
  edgeWaver.connect(bore);
  bore.connect(steady);
  breathWaver.connect(steady);
  steady.connect(output);

  // Vibrato: one slow wave, played per note in cents. It moves the pitch a little, and loudness, brightness
  // and air much more.
  const waver = new OscillatorNode(context, { type: 'sine', frequency: VIBRATO_HZ });
  const vibrato = new GainNode(context, { gain: 0 });
  waver.connect(vibrato);
  vibrato.connect(body.detune);
  vibrato.connect(edge.detune);
  const moves = (target: AudioParam, perCent: number): void => {
    const share = new GainNode(context, { gain: perCent });
    vibrato.connect(share);
    share.connect(target);
  };
  moves(steady.gain, 0.008);
  moves(edgeWaver.gain, 0.035);
  moves(breathWaver.gain, 0.028);

  // The breath is never quite steady: slow noise moves loudness and pitch a little, all the time, and slower
  // noise still makes the vibrato hurry and linger.
  const drift = new AudioBufferSourceNode(context, { buffer: noise(context, 7, seed + 1), loop: true });
  const slow = new BiquadFilterNode(context, { type: 'lowpass', frequency: 14, Q: 0.5 });
  const flutter = new GainNode(context, { gain: 2 });
  const wander = new GainNode(context, { gain: 150 });
  drift.connect(slow);
  slow.connect(flutter);
  flutter.connect(steady.gain);
  slow.connect(wander);
  wander.connect(body.detune);
  wander.connect(edge.detune);
  const slower = new BiquadFilterNode(context, { type: 'lowpass', frequency: 1.2, Q: 0.5 });
  const hurry = new GainNode(context, { gain: 70 });
  slow.connect(slower);
  slower.connect(hurry);
  hurry.connect(waver.frequency);

  const running: AudioScheduledSourceNode[] = [pitch, body, edge, air, waver, drift];
  for (const node of running) node.start();

  let before: number | undefined;

  return {
    play({ midi, time, duration, velocity, slurred, release }) {
      const frequency = frequencyOf(midi);
      // No two notes are blown quite alike.
      const touch = 1 + 0.05 * spread(random);
      // A pipe is louder and thinner the higher it plays; even that out, and let harder blowing brighten the tone.
      const level = touch * (0.25 + 0.75 * velocity ** 1.2) * clamp((520 / frequency) ** 0.3, 0.75, 1.2);
      const bright = level * 0.5 * velocity * clamp((500 / frequency) ** 0.5, 0.5, 1.3);
      // Soft notes are the airiest, and the low notes more than the high ones.
      const wind = level * (0.22 + 0.16 * (1 - velocity)) * clamp((520 / frequency) ** 0.5, 0.65, 1.3);
      const held = duration > 0.5;
      const depth = VIBRATO_CENTS * (0.55 + 0.45 * velocity) * (1 + 0.15 * spread(random));

      if (slurred && before === midi) {
        // A tie: the same note carries on, and only its loudness changes, slowly.
        bodyLevel.gain.setTargetAtTime(level, time, 0.45);
        edgeLevel.gain.setTargetAtTime(bright, time, 0.3);
        breath.gain.setTargetAtTime(wind, time, 0.45);
      } else if (slurred) {
        // The fingers move: the pitch changes at once, the tone gives way for an instant and the air is heard.
        pitch.offset.setTargetAtTime(frequency, time, 0.011);
        bodyLevel.gain.setTargetAtTime(level * 0.8, time, 0.006);
        bodyLevel.gain.setTargetAtTime(level, time + 0.016, 0.04);
        edgeLevel.gain.setTargetAtTime(bright, time, 0.05);
        breath.gain.setTargetAtTime(wind * 1.5, time, 0.006);
        breath.gain.setTargetAtTime(wind, time + 0.02, 0.05);
        if (!held) vibrato.gain.setTargetAtTime(depth * 0.3, time, 0.06);
      } else {
        // The air comes a moment before the tone. The tone starts under its pitch and with a brighter edge, and a
        // low note takes longer to speak than a high one.
        const early = Math.max(0, time - 0.02 - 0.02 * random());
        const speak = clamp(0.012 + 3.5 / frequency, 0.014, 0.03);
        pitch.offset.setValueAtTime(frequency * 2 ** ((-SCOOP_CENTS * (0.6 + 0.8 * random())) / 1200), time);
        pitch.offset.setTargetAtTime(frequency, time, 0.016);
        breath.gain.setTargetAtTime(wind * (2.2 + random()), early, 0.008);
        breath.gain.setTargetAtTime(wind, time + 0.025, 0.05);
        bodyLevel.gain.setTargetAtTime(held ? level * 0.8 : level, time, speak);
        edgeLevel.gain.setTargetAtTime(bright * 1.8, time, 0.006);
        edgeLevel.gain.setTargetAtTime(bright, time + 0.025, 0.05);
        vibrato.gain.setTargetAtTime(0, time, 0.02);
      }
      if (held) {
        // A held note opens up, begins to waver after a moment, and wavers more as it goes on.
        if (!slurred) bodyLevel.gain.setTargetAtTime(level, time + 0.12, 0.3);
        vibrato.gain.setTargetAtTime(depth, time + Math.min(0.24, duration * 0.4), 0.25);
        if (duration > 1.6) vibrato.gain.setTargetAtTime(depth * 1.3, time + duration * 0.55, 0.4);
      }
      if (release) {
        const end = time + duration;
        const soft = held ? 1.6 : 1;
        if (held) {
          // The breath runs out a little before the note ends.
          const taper = end - Math.min(0.3, duration * 0.3);
          bodyLevel.gain.setTargetAtTime(level * 0.78, taper, 0.14);
          edgeLevel.gain.setTargetAtTime(bright * 0.55, taper, 0.12);
        }
        edgeLevel.gain.setTargetAtTime(0, end, 0.02 * soft);
        bodyLevel.gain.setTargetAtTime(0, end, 0.035 * soft);
        breath.gain.setTargetAtTime(0, end, 0.05 * soft);
        pitch.offset.setTargetAtTime(frequency * 2 ** (-DROOP_CENTS / 1200), end, 0.07);
      }
      before = midi;
    },
    dispose() {
      for (const node of running) node.stop();
      steady.disconnect();
    },
  };
}
