import { PARTS } from '../music/score.ts';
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

/**
 * What sets the instruments of a piece up, each on the input of its part. The timeline says what is asked of
 * them: the piece's seed, and whether it wants the weight of a full orchestra.
 */
export interface Instruments {
  harp(context: BaseAudioContext, output: AudioNode, timeline: Timeline): Harp;
  pipe(context: BaseAudioContext, output: AudioNode, timeline: Timeline): Pipe;
  drum(context: BaseAudioContext, output: AudioNode, timeline: Timeline): HandDrum;
  voices(context: BaseAudioContext, output: AudioNode, timeline: Timeline): Voices;
  strings(context: BaseAudioContext, output: AudioNode, timeline: Timeline): Ensemble;
  horns(context: BaseAudioContext, output: AudioNode, timeline: Timeline): Ensemble;
}

/** The game's own instruments, computed as they play. They are always there. */
export const SYNTHESIZED: Instruments = {
  harp: (context, output) => createHarp(context, output),
  pipe: (context, output, timeline) => createPipe(context, output, timeline.piece.seed),
  drum: (context, output) => createHandDrum(context, output),
  voices: (context, output, timeline) => createVoices(context, output, timeline.piece.seed),
  strings: (context, output, timeline) => createEnsemble(context, output, STRINGS, timeline.piece.seed + 11),
  horns: (context, output, timeline) => createEnsemble(context, output, HORNS, timeline.piece.seed + 12),
};

/**
 * A piece as recorded instruments play it: the notes, which are those of its fuller arrangement if it has one,
 * and the instruments that have these notes ready.
 */
export interface Recorded {
  readonly timeline: Timeline;
  readonly instruments: Instruments;
}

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
  /**
   * Which instruments play, for a piece that recorded ones may play. It is asked before the first note is
   * handed out, and again until it answers; with `now` it must answer, and no answer then means the synthesized
   * ones (`Turn.settle` in recorded.ts). Without it the synthesized instruments play, and they stand at once.
   */
  readonly settle?: (now: boolean) => Recorded | 'synthesized' | undefined;
  /**
   * Called when the instruments that `settle` answered with could not be set up. The piece is not lost: the
   * synthesized instruments play it as it is written.
   */
  readonly failed?: () => void;
}

/** Sets the instruments of a timeline up on the mixer. */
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

  // A stage that settles later may be given another arrangement, with parts that the piece as written has not.
  const settles = setup.settle;
  const parts = new Map<PartId, GainNode>();
  for (const part of settles ? PARTS : timeline.parts) {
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

  let harp: Harp | undefined;
  let pipe: Pipe | undefined;
  let drum: HandDrum | undefined;
  let voices: Voices | undefined;
  let strings: Ensemble | undefined;
  let horns: Ensemble | undefined;
  /** Frees the instruments that stand. */
  const free = (): void => {
    for (const instrument of [harp, pipe, drum, voices, strings, horns]) instrument?.dispose();
  };
  /** Sets the instruments up for the notes of `of`, each on the input of its part, and says which notes these are. */
  const build = (of: Timeline, make: Instruments): Timeline => {
    const input = (part: PartId): GainNode | undefined => (of.parts.includes(part) ? parts.get(part) : undefined);
    const harpIn = input('harp');
    const pipeIn = input('pipe');
    const drumIn = input('drum');
    const voicesIn = input('voices');
    const stringsIn = input('strings');
    const hornsIn = input('horns');
    harp = harpIn ? make.harp(context, harpIn, of) : undefined;
    pipe = pipeIn ? make.pipe(context, pipeIn, of) : undefined;
    drum = drumIn ? make.drum(context, drumIn, of) : undefined;
    voices = voicesIn ? make.voices(context, voicesIn, of) : undefined;
    strings = stringsIn ? make.strings(context, stringsIn, of) : undefined;
    horns = hornsIn ? make.horns(context, hornsIn, of) : undefined;
    harp?.prepare(new Set(of.events.flatMap((event) => (event.part === 'harp' ? [event.midi] : []))));
    return of;
  };
  /**
   * Sets up the instruments that were answered with. If they cannot be set up, what stands of them is freed and
   * the synthesized ones play the piece as it is written: a piece is never lost to instruments that fail.
   */
  const buildRecorded = (choice: Recorded): Timeline => {
    try {
      return build(choice.timeline, choice.instruments);
    } catch {
      free();
      setup.failed?.();
      return build(timeline, SYNTHESIZED);
    }
  };
  /** The notes that are played, once the instruments stand. */
  let played: Timeline | undefined = settles ? undefined : build(timeline, SYNTHESIZED);

  return {
    parts,
    ...(settles
      ? {
          settle(now: boolean) {
            if (played) return played.events;
            // Asked to answer now, it answers: a piece is never left waiting for instruments that do not come.
            const choice = settles(now) ?? (now ? 'synthesized' : undefined);
            if (choice === undefined) return undefined;
            played = choice === 'synthesized' ? build(timeline, SYNTHESIZED) : buildRecorded(choice);
            return played.events;
          },
        }
      : {}),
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
  // There is nothing to wait for here: the instruments that are ready now play.
  const events = stage.settle ? (stage.settle(true) ?? []) : timeline.events;
  for (const event of events) stage.dispatch(event, at);
}

/** Starts a timeline now, on a running context. */
export function play(mixer: Mixer, timeline: Timeline, options: PlayOptions = {}, setup: Setup = {}): Playback {
  return run(mixer.context, createStage(mixer, timeline, setup), timeline, options);
}
