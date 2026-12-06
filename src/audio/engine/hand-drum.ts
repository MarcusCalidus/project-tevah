import { renderStroke } from '../dsp/drum.ts';
import type { Stroke } from '../dsp/drum.ts';
import { toBuffer } from './mixer.ts';

/**
 * The drums: the hand drum and the big low drum. Each stroke (`dsp/drum.ts`) is computed in three slightly
 * different takes, played in turn, so that a repeated stroke never sounds stamped out. A light stroke is not
 * only quieter but duller. The takes are computed once for an audio context and serve every piece played on it.
 */
export interface DrumHit {
  readonly stroke: Stroke;
  /** Time of the context, in seconds. */
  readonly time: number;
  /** 0 to 1. */
  readonly velocity: number;
}

export interface HandDrum {
  hit(hit: DrumHit): void;
  dispose(): void;
}

const TAKES = 3;
const STROKES: readonly Stroke[] = ['boom', 'dum', 'tek', 'tap'];
/** The big drum's share: its weight is in its depth and its length, not in its peak. */
const BOOM_SHARE = 0.9;

const computed = new WeakMap<BaseAudioContext, Map<Stroke, AudioBuffer[]>>();

function takesOf(context: BaseAudioContext): Map<Stroke, AudioBuffer[]> {
  let takes = computed.get(context);
  if (!takes) {
    takes = new Map<Stroke, AudioBuffer[]>();
    for (const [index, stroke] of STROKES.entries()) {
      const buffers: AudioBuffer[] = [];
      for (let take = 0; take < TAKES; take++) {
        buffers.push(toBuffer(context, [renderStroke({ stroke, sampleRate: context.sampleRate, seed: 300 + 10 * index + take })]));
      }
      takes.set(stroke, buffers);
    }
    computed.set(context, takes);
  }
  return takes;
}

export function createHandDrum(context: BaseAudioContext, output: AudioNode): HandDrum {
  const takes = takesOf(context);
  const turn = new Map<Stroke, number>();
  const sources = new Set<AudioBufferSourceNode>();

  return {
    hit({ stroke, time, velocity }) {
      const count = turn.get(stroke) ?? 0;
      turn.set(stroke, count + 1);
      const buffer = takes.get(stroke)?.[count % TAKES];
      if (!buffer) return;
      const source = new AudioBufferSourceNode(context, { buffer });
      const tone = new BiquadFilterNode(context, { type: 'lowpass', Q: 0.5, frequency: 1400 + 9000 * velocity ** 1.5 });
      const level = new GainNode(context, { gain: (stroke === 'boom' ? BOOM_SHARE : 1) * velocity ** 1.4 });
      source.connect(tone);
      tone.connect(level);
      level.connect(output);
      sources.add(source);
      source.addEventListener('ended', () => {
        level.disconnect();
        sources.delete(source);
      });
      source.start(time);
    },
    dispose() {
      for (const source of sources) source.stop();
      sources.clear();
    },
  };
}
