import type { Piece } from '../music/score.ts';
import type { Mixer } from './mixer.ts';
import { runTape } from './tape.ts';
import type { Reel, Spin, Tape } from './tape.ts';
import { fadeConstant, glideConstant } from './transport.ts';
import type { PlayOptions, Playback } from './transport.ts';

/**
 * A recording on the mixer (step 33): `tape.ts` keeps its time, and this is what sounds. A recording goes on the music's
 * bus, dry: it was mastered with its own hall, so it is sent to no room of ours; the bus's headroom, the limiter and the
 * volume are those of every piece. It is played `gain` decibels louder than it is recorded (one offset for every
 * piece, from the music index), and, as every piece, by the `lift` of its score (none of the pieces has one).
 */

/** Seconds over which a playing that begins in its middle comes in, so that it does not click. */
const COME_IN = 0.02;

export function playTape(mixer: Mixer, tape: Tape<AudioBuffer>, piece: Piece, options: PlayOptions = {}): Playback {
  const { context } = mixer;
  const track = new GainNode(context, { gain: 1 });
  const level = new GainNode(context, { gain: 10 ** ((tape.piece.gain + (piece.lift ?? 0)) / 20) });
  track.connect(level);
  level.connect(mixer.music);
  const playing = new Set<{ readonly source: AudioBufferSourceNode; readonly gain: GainNode }>();

  const reel: Reel = {
    spin(at, offset, cut): Spin {
      const looped = cut === 'loop' && tape.loop !== undefined;
      const source = new AudioBufferSourceNode(context, { buffer: looped ? (tape.loop as AudioBuffer) : tape.whole, loop: looped });
      const gain = new GainNode(context, { gain: offset > 0 ? 0 : 1 });
      if (offset > 0) {
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(1, at + COME_IN);
      }
      source.connect(gain);
      gain.connect(track);
      source.start(at, offset);
      const one = { source, gain };
      playing.add(one);
      source.onended = () => {
        playing.delete(one);
        source.disconnect();
        gain.disconnect();
      };
      return {
        fade(from, seconds) {
          gain.gain.cancelScheduledValues(from);
          gain.gain.setTargetAtTime(0, from, fadeConstant(seconds));
        },
        keep(from) {
          gain.gain.cancelScheduledValues(from);
        },
        stop(when) {
          source.stop(Math.max(when, context.currentTime));
        },
      };
    },
    rise(at, seconds) {
      track.gain.setValueAtTime(0, 0);
      track.gain.setTargetAtTime(1, at, glideConstant(seconds));
    },
    fade(at, seconds) {
      track.gain.cancelScheduledValues(at);
      track.gain.setTargetAtTime(0, at, fadeConstant(seconds));
    },
    dispose() {
      for (const { source, gain } of playing) {
        source.onended = null;
        try {
          source.stop();
        } catch {
          // It had ended already.
        }
        source.disconnect();
        gain.disconnect();
      }
      playing.clear();
      track.disconnect();
      level.disconnect();
    },
  };
  return runTape(context, reel, piece, tape.piece, options);
}
