import type { Piece } from '../music/score.ts';
import type { Mixer } from './mixer.ts';
import { SEGMENT_RATE, cutOf } from './segment.ts';
import type { Segment } from './segment.ts';
import { segmentReel } from './spool.ts';
import type { Group, Hand, Joins, Voice } from './spool.ts';
import { cueing, runTape } from './tape.ts';
import type { Tape } from './tape.ts';
import { fadeConstant, glideConstant } from './transport.ts';
import type { PlayOptions, Playback } from './transport.ts';

/**
 * A recording on the mixer (step 33): `tape.ts` keeps its time, `spool.ts` hands its segments to the audio clock, and this
 * is what sounds. A recording goes on the music's bus, dry: it was mastered with its own hall, so it is sent to no room of
 * ours; the bus's headroom, the limiter and the volume are those of every piece. It is played `gain` decibels louder than
 * it is recorded (one offset for every piece, from the music index), and, as every piece, by the `lift` of its score (none
 * of the pieces has one).
 */

/**
 * The segment `k` of `count` out of a decoded buffer: a buffer of its own, joins included, so that the decode can be let
 * go. Nothing if the decode is not at the recordings' rate or does not hold the segment whole.
 */
export function cutSegment(decoded: AudioBuffer, segment: Segment, k: number, count: number): AudioBuffer | undefined {
  if (decoded.sampleRate !== SEGMENT_RATE) return undefined;
  const cut = cutOf(decoded.length, segment, k, count);
  if (!cut) return undefined;
  const out = new AudioBuffer({ length: cut.length, numberOfChannels: decoded.numberOfChannels, sampleRate: SEGMENT_RATE });
  // Where a decoder dropped more than the first segment's priming, what is missing at its top stays silent.
  const skip = Math.max(0, -cut.start);
  for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
    out.copyToChannel(decoded.getChannelData(channel).subarray(cut.start + skip, cut.start + cut.length), channel, skip);
  }
  return out;
}

/** The segments of a recording on the mixer, behind the piece's fader. */
function hand(mixer: Mixer, gainDb: number): Hand<AudioBuffer> {
  const { context } = mixer;
  const track = new GainNode(context, { gain: 1 });
  const level = new GainNode(context, { gain: 10 ** (gainDb / 20) });
  track.connect(level);
  level.connect(mixer.music);
  const groups = new Set<Group<AudioBuffer>>();
  return {
    group() {
      const fader = new GainNode(context, { gain: 1 });
      fader.connect(track);
      const playing = new Set<{ readonly source: AudioBufferSourceNode; readonly gain: GainNode }>();
      const group: Group<AudioBuffer> = {
        play(sound, at, offset): Voice {
          const source = new AudioBufferSourceNode(context, { buffer: sound });
          const gain = new GainNode(context, { gain: 1 });
          source.connect(gain);
          gain.connect(fader);
          source.start(at, offset);
          const one = { source, gain };
          playing.add(one);
          source.onended = () => {
            playing.delete(one);
            source.disconnect();
            gain.disconnect();
          };
          return {
            rampIn(from, to) {
              gain.gain.setValueAtTime(0, from);
              gain.gain.linearRampToValueAtTime(1, to);
            },
            rampOut(from, to) {
              gain.gain.setValueAtTime(1, from);
              gain.gain.linearRampToValueAtTime(0, to);
            },
            keep(from) {
              gain.gain.cancelScheduledValues(from);
            },
            stop(when) {
              try {
                source.stop(Math.max(when, context.currentTime));
              } catch {
                // It had ended already.
              }
            },
          };
        },
        fade(from, seconds) {
          fader.gain.cancelScheduledValues(from);
          fader.gain.setTargetAtTime(0, from, fadeConstant(seconds));
        },
        keep(from) {
          fader.gain.cancelScheduledValues(from);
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
          fader.disconnect();
          groups.delete(group);
        },
      };
      groups.add(group);
      return group;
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
      for (const group of [...groups]) group.dispose();
      track.disconnect();
      level.disconnect();
    },
  };
}

/**
 * Plays a recording on the mixer. While it plays, the album keeps its top ready (for a loop that begins again); when it is
 * set aside, the segment it is to go on from (`Tape.cue`).
 */
export function playTape(mixer: Mixer, tape: Tape<AudioBuffer>, piece: Piece, options: PlayOptions = {}, joins: Joins = { late: 0 }): Playback {
  const reel = segmentReel(mixer.context, tape, hand(mixer, tape.piece.gain + (piece.lift ?? 0)), joins);
  return cueing(runTape(mixer.context, reel, piece, tape.piece, { ...options, onEnded: () => (tape.cue(0), options.onEnded?.()) }), tape);
}
