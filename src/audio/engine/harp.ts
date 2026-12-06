import { harpString, renderPluck } from '../dsp/pluck.ts';
import { frequencyOf } from '../pitch.ts';
import { toBuffer } from './mixer.ts';

/**
 * The harp. Every string is computed once as a plucked string (`dsp/pluck.ts`) and kept for all the pieces that
 * are played on the same audio context; a pluck plays that string through a filter that follows how hard it is
 * plucked: a soft pluck is rounder, a firm one brighter.
 * The strings sit across the stereo picture as on a harp seen from the front, low strings to the left, and all
 * of them pass through the resonance of the instrument's body.
 */
export interface HarpStroke {
  readonly midi: number;
  /** Time of the context, in seconds. */
  readonly time: number;
  /** 0 to 1. */
  readonly velocity: number;
  /** A bass note: it stops the bass notes before it, as a harpist damps the low strings. */
  readonly bass: boolean;
  /** A further string of a rolled chord: the chord's earlier strings ring on under it. */
  readonly rolled: boolean;
}

export interface Harp {
  /** Computes the strings ahead of the first pluck. */
  prepare(midis: Iterable<number>): void;
  pluck(stroke: HarpStroke): void;
  dispose(): void;
}

const LEVEL = 0.9;
const BASS_SHARE = 0.82;

/**
 * The computed strings of each audio context. A string is the same in every piece, and computing it takes a
 * moment in which the page stands still, so a piece that begins while the game runs finds its strings here.
 */
const computed = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>();

export function createHarp(context: BaseAudioContext, output: AudioNode): Harp {
  // The body: no rumble, a warm resonance of the soundboard, some presence for the pluck, no hiss.
  const body = new BiquadFilterNode(context, { type: 'highpass', frequency: 55, Q: 0.7 });
  const board = new BiquadFilterNode(context, { type: 'peaking', frequency: 210, Q: 1.1, gain: 2.5 });
  const presence = new BiquadFilterNode(context, { type: 'peaking', frequency: 3000, Q: 0.8, gain: 2 });
  const top = new BiquadFilterNode(context, { type: 'lowpass', frequency: 9500, Q: 0.5 });
  body.connect(board);
  board.connect(presence);
  presence.connect(top);
  top.connect(output);

  const strings = computed.get(context) ?? new Map<number, AudioBuffer>();
  computed.set(context, strings);
  const ringing = new Map<number, GainNode>();
  const sources = new Set<AudioBufferSourceNode>();
  /** The bass strings that ring now: one, or the strings of one rolled chord. */
  let bass: GainNode[] = [];

  const stringOf = (midi: number): AudioBuffer => {
    let buffer = strings.get(midi);
    if (!buffer) {
      buffer = toBuffer(context, [renderPluck(harpString(midi, context.sampleRate))]);
      strings.set(midi, buffer);
    }
    return buffer;
  };

  return {
    prepare(midis) {
      for (const midi of midis) stringOf(midi);
    },
    pluck({ midi, time, velocity, bass: isBass, rolled }) {
      const source = new AudioBufferSourceNode(context, { buffer: stringOf(midi) });
      const tone = new BiquadFilterNode(context, { type: 'lowpass', Q: 0.5, frequency: 800 + 2 * frequencyOf(midi) + 7500 * velocity ** 1.4 });
      // The bass is felt more than heard: it stays a little under the other strings.
      const level = new GainNode(context, { gain: LEVEL * (isBass ? BASS_SHARE : 1) * velocity ** 1.3 });
      const pan = new StereoPannerNode(context, { pan: isBass ? 0 : 0.38 * Math.tanh((midi - 64) / 10) });
      source.connect(tone);
      tone.connect(level);
      level.connect(pan);
      pan.connect(body);

      // A string that is plucked again stops ringing first, and so does the bass before a new bass note. The
      // strings of one rolled chord are one bass: they ring together until the next bass note stops them all.
      const same = ringing.get(midi);
      same?.gain.setTargetAtTime(0, time, 0.012);
      ringing.set(midi, level);
      if (isBass) {
        if (!rolled) {
          for (const before of bass) if (before !== same) before.gain.setTargetAtTime(0, time, 0.07);
          bass = [];
        }
        bass.push(level);
      }

      sources.add(source);
      source.addEventListener('ended', () => {
        pan.disconnect();
        sources.delete(source);
        if (ringing.get(midi) === level) ringing.delete(midi);
      });
      source.start(time);
    },
    dispose() {
      for (const source of sources) source.stop();
      sources.clear();
      top.disconnect();
    },
  };
}
