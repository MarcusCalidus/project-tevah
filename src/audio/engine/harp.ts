import { harpString, renderPluck } from '../dsp/pluck.ts';
import { frequencyOf } from '../pitch.ts';
import { toBuffer } from './mixer.ts';

/**
 * The harp. Every string is computed once as a plucked string (`dsp/pluck.ts`) and kept; a pluck plays that
 * string through a filter that follows how hard it is plucked: a soft pluck is rounder, a firm one brighter.
 * The strings sit across the stereo picture as on a harp seen from the front, low strings to the left, and all
 * of them pass through the resonance of the instrument's body.
 */
export interface HarpStroke {
  readonly midi: number;
  /** Time of the context, in seconds. */
  readonly time: number;
  /** 0 to 1. */
  readonly velocity: number;
  /** A bass note: it stops the bass note before it, as a harpist damps the low strings. */
  readonly bass: boolean;
}

export interface Harp {
  /** Computes the strings ahead of the first pluck. */
  prepare(midis: Iterable<number>): void;
  pluck(stroke: HarpStroke): void;
  dispose(): void;
}

const LEVEL = 0.9;
const BASS_SHARE = 0.82;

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

  const strings = new Map<number, AudioBuffer>();
  const ringing = new Map<number, GainNode>();
  const sources = new Set<AudioBufferSourceNode>();
  let bass: GainNode | undefined;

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
    pluck({ midi, time, velocity, bass: isBass }) {
      const source = new AudioBufferSourceNode(context, { buffer: stringOf(midi) });
      const tone = new BiquadFilterNode(context, { type: 'lowpass', Q: 0.5, frequency: 800 + 2 * frequencyOf(midi) + 7500 * velocity ** 1.4 });
      // The bass is felt more than heard: it stays a little under the other strings.
      const level = new GainNode(context, { gain: LEVEL * (isBass ? BASS_SHARE : 1) * velocity ** 1.3 });
      const pan = new StereoPannerNode(context, { pan: isBass ? 0 : 0.38 * Math.tanh((midi - 64) / 10) });
      source.connect(tone);
      tone.connect(level);
      level.connect(pan);
      pan.connect(body);

      // A string that is plucked again stops ringing first, and so does the bass note before a new one.
      const same = ringing.get(midi);
      same?.gain.setTargetAtTime(0, time, 0.012);
      ringing.set(midi, level);
      if (isBass) {
        if (bass && bass !== same) bass.gain.setTargetAtTime(0, time, 0.07);
        bass = level;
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
