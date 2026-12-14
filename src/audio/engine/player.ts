import type { PartId } from '../music/score.ts';
import type { Timeline } from '../music/timeline.ts';
import { createEnsemble } from './ensemble.ts';
import type { Ensemble } from './ensemble.ts';
import { HORNS, STRINGS } from './ensemble-kinds.ts';
import { createHandDrum } from './hand-drum.ts';
import type { HandDrum } from './hand-drum.ts';
import { createHarp } from './harp.ts';
import type { Harp } from './harp.ts';
import type { Mixer } from './mixer.ts';
import { createPipe } from './pipe.ts';
import type { Pipe } from './pipe.ts';
import { fadeConstant, glideConstant, run } from './transport.ts';
import type { PlayOptions, Playback, Stage } from './transport.ts';
import { createVoices } from './voices.ts';
import type { Voices } from './voices.ts';

export type { PlayOptions, Playback } from './transport.ts';

/** How each part sits in the mix: its loudness, its place from left (-1) to right (1), and its share of the room. */
export const PART_MIX: Readonly<Record<PartId, { level: number; pan: number; room: number }>> = {
  // The harp's strings are placed one by one inside the instrument.
  harp: { level: 0.56, pan: 0, room: 0.26 },
  pipe: { level: 0.235, pan: 0.1, room: 0.34 },
  // The strings are seated inside the section, high to the left and low to the right. The horns sit behind them.
  strings: { level: 0.5, pan: 0, room: 0.42 },
  horns: { level: 0.7, pan: -0.2, room: 0.5 },
  // The singers are placed one by one inside the group, and stand furthest back in the room.
  voices: { level: 0.2, pan: 0, room: 0.5 },
  drum: { level: 1.25, pan: -0.14, room: 0.16 },
};

/** The instruments of one piece, set up on the mixer. */
interface MixerStage extends Stage {
  readonly parts: ReadonlyMap<PartId, GainNode>;
}

/** How a timeline is set up on the mixer. */
export interface Setup {
  /**
   * Where it sounds: with the music, or with the single sounds. Something that is played like a piece but is
   * no music (a short sound of the interface would be) goes with the single sounds, so that nothing done to the
   * music as a whole touches it. Without it, with the music.
   */
  readonly bus?: 'music' | 'sound';
}

/** Sets the game's own instruments, computed as they play, up on the mixer for a timeline. */
function createStage(mixer: Mixer, timeline: Timeline, setup: Setup = {}): MixerStage {
  const { context } = mixer;
  const track = new GainNode(context, { gain: 1 });
  const trackRoom = new GainNode(context, { gain: 1 });
  const single = setup.bus === 'sound';
  // A piece that is played louder than it is written is so as a whole, behind its own fades, and in its room too.
  const lift = timeline.piece.lift ?? 0;
  const lifts: GainNode[] = [];
  const lifted = (to: AudioNode): AudioNode => {
    if (lift === 0) return to;
    const louder = new GainNode(context, { gain: 10 ** (lift / 20) });
    louder.connect(to);
    lifts.push(louder);
    return louder;
  };
  track.connect(lifted(single ? mixer.sound : mixer.music));
  trackRoom.connect(lifted(single ? mixer.room : mixer.musicRoom));

  const parts = new Map<PartId, GainNode>();
  for (const part of timeline.parts) {
    const mix = PART_MIX[part];
    const level = new GainNode(context, { gain: 1 });
    const fader = new GainNode(context, { gain: mix.level });
    const place = new StereoPannerNode(context, { pan: mix.pan });
    const send = new GainNode(context, { gain: mix.room });
    level.connect(fader);
    fader.connect(place);
    place.connect(track);
    place.connect(send);
    send.connect(trackRoom);
    parts.set(part, level);
  }

  // One instrument on the input of each part the piece has.
  const seed = timeline.piece.seed;
  const harpIn = parts.get('harp');
  const pipeIn = parts.get('pipe');
  const drumIn = parts.get('drum');
  const voicesIn = parts.get('voices');
  const stringsIn = parts.get('strings');
  const hornsIn = parts.get('horns');
  const harp: Harp | undefined = harpIn ? createHarp(context, harpIn) : undefined;
  const pipe: Pipe | undefined = pipeIn ? createPipe(context, pipeIn, seed) : undefined;
  const drum: HandDrum | undefined = drumIn ? createHandDrum(context, drumIn) : undefined;
  const voices: Voices | undefined = voicesIn ? createVoices(context, voicesIn, seed) : undefined;
  const strings: Ensemble | undefined = stringsIn ? createEnsemble(context, stringsIn, STRINGS, seed + 11) : undefined;
  const horns: Ensemble | undefined = hornsIn ? createEnsemble(context, hornsIn, HORNS, seed + 12) : undefined;
  harp?.prepare(new Set(timeline.events.flatMap((event) => (event.part === 'harp' ? [event.midi] : []))));
  /** Frees the instruments. */
  const free = (): void => {
    for (const instrument of [harp, pipe, drum, voices, strings, horns]) instrument?.dispose();
  };

  return {
    parts,
    dispatch(event, offset) {
      const time = offset + event.time;
      if (event.part === 'harp') harp?.pluck({ midi: event.midi, time, velocity: event.velocity, bass: event.voice === 0, rolled: event.string > 0 });
      else if (event.part === 'pipe') pipe?.play({ midi: event.midi, time, duration: event.duration, velocity: event.velocity, slurred: event.slurred, release: event.release });
      else if (event.part === 'voices') voices?.sing({ midi: event.midi, time, duration: event.duration, velocity: event.velocity, section: event.section, swell: event.swell });
      else if (event.part === 'drum') drum?.hit({ stroke: event.stroke, time, velocity: event.velocity });
      else (event.part === 'strings' ? strings : horns)?.play({ midi: event.midi, time, duration: event.duration, velocity: event.velocity, swell: event.swell, accent: event.accent });
    },
    setPart(part, level, at, seconds) {
      const gain = parts.get(part)?.gain;
      if (seconds <= 0) gain?.setValueAtTime(level, at);
      else gain?.setTargetAtTime(level, at, glideConstant(seconds));
    },
    fade(at, seconds) {
      // Even to the ear: the loudness falls by the same number of decibels in every moment, by 60 in all. What
      // the room has already taken up rings out in it. A rise that was still to come is taken back first: it
      // would begin after the fade and bring the piece up again.
      for (const gain of [track.gain, trackRoom.gain]) {
        gain.cancelScheduledValues(at);
        gain.setTargetAtTime(0, at, fadeConstant(seconds));
      }
    },
    rise(at, seconds) {
      // From nothing towards its loudness, ever more slowly. Not a ramp to a moment: a fade that is asked for
      // while the piece still comes up must be able to take over from wherever the rise has got to.
      for (const gain of [track.gain, trackRoom.gain]) {
        gain.setValueAtTime(0, 0);
        gain.setTargetAtTime(1, at, glideConstant(seconds));
      }
    },
    dispose() {
      free();
      track.disconnect();
      trackRoom.disconnect();
      for (const louder of lifts) louder.disconnect();
    },
  };
}

/**
 * Schedules a whole timeline at once, starting at `at` seconds of the context. For rendering a piece ahead of
 * time (an offline context), where there is no clock to wait for.
 */
export function scheduleAll(mixer: Mixer, timeline: Timeline, at = 0, mute: readonly PartId[] = [], setup: Setup = {}): void {
  const stage = createStage(mixer, timeline, setup);
  for (const part of mute) stage.parts.get(part)?.gain.setValueAtTime(0, 0);
  for (const event of timeline.events) stage.dispatch(event, at);
}

/** Starts a timeline now, on a running context. */
export function play(mixer: Mixer, timeline: Timeline, options: PlayOptions = {}, setup: Setup = {}): Playback {
  return run(mixer.context, createStage(mixer, timeline, setup), timeline, options);
}
