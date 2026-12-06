import type { PartId } from '../music/score.ts';
import type { Timeline } from '../music/timeline.ts';
import { createEnsemble } from './ensemble.ts';
import { HORNS, STRINGS } from './ensemble-kinds.ts';
import { createHandDrum } from './hand-drum.ts';
import { createHarp } from './harp.ts';
import type { Mixer } from './mixer.ts';
import { createPipe } from './pipe.ts';
import { fadeConstant, glideConstant, run } from './transport.ts';
import type { PlayOptions, Playback, Stage } from './transport.ts';
import { createVoices } from './voices.ts';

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

/** Sets the instruments of a timeline up on the mixer. */
function createStage(mixer: Mixer, timeline: Timeline): MixerStage {
  const { context } = mixer;
  const track = new GainNode(context, { gain: 1 });
  const trackRoom = new GainNode(context, { gain: 1 });
  track.connect(mixer.music);
  trackRoom.connect(mixer.room);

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

  const input = (part: PartId): GainNode | undefined => parts.get(part);
  const harpIn = input('harp');
  const pipeIn = input('pipe');
  const drumIn = input('drum');
  const voicesIn = input('voices');
  const stringsIn = input('strings');
  const hornsIn = input('horns');
  const harp = harpIn ? createHarp(context, harpIn) : undefined;
  const pipe = pipeIn ? createPipe(context, pipeIn, timeline.piece.seed) : undefined;
  const drum = drumIn ? createHandDrum(context, drumIn) : undefined;
  const voices = voicesIn ? createVoices(context, voicesIn, timeline.piece.seed) : undefined;
  const strings = stringsIn ? createEnsemble(context, stringsIn, STRINGS, timeline.piece.seed + 11) : undefined;
  const horns = hornsIn ? createEnsemble(context, hornsIn, HORNS, timeline.piece.seed + 12) : undefined;
  harp?.prepare(new Set(timeline.events.flatMap((event) => (event.part === 'harp' ? [event.midi] : []))));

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
      // the room has already taken up rings out in it.
      track.gain.setTargetAtTime(0, at, fadeConstant(seconds));
      trackRoom.gain.setTargetAtTime(0, at, fadeConstant(seconds));
    },
    dispose() {
      harp?.dispose();
      pipe?.dispose();
      drum?.dispose();
      voices?.dispose();
      strings?.dispose();
      horns?.dispose();
      track.disconnect();
      trackRoom.disconnect();
    },
  };
}

/**
 * Schedules a whole timeline at once, starting at `at` seconds of the context. For rendering a piece ahead of
 * time (an offline context), where there is no clock to wait for.
 */
export function scheduleAll(mixer: Mixer, timeline: Timeline, at = 0, mute: readonly PartId[] = []): void {
  const stage = createStage(mixer, timeline);
  for (const part of mute) stage.parts.get(part)?.gain.setValueAtTime(0, 0);
  for (const event of timeline.events) stage.dispatch(event, at);
}

/** Starts a timeline now, on a running context. */
export function play(mixer: Mixer, timeline: Timeline, options: PlayOptions = {}): Playback {
  return run(mixer.context, createStage(mixer, timeline), timeline, options);
}
