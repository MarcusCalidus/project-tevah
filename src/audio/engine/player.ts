import type { PartId } from '../music/score.ts';
import type { TimedEvent, Timeline } from '../music/timeline.ts';
import { HORNS, STRINGS, createEnsemble } from './ensemble.ts';
import { createHandDrum } from './hand-drum.ts';
import { createHarp } from './harp.ts';
import type { Mixer } from './mixer.ts';
import { createPipe } from './pipe.ts';
import { createVoices } from './voices.ts';

/**
 * Plays a timeline through the instruments. Notes are handed to the audio clock a few seconds ahead, so the
 * rhythm is exact even when the page is busy or its timers are slowed down in a background tab.
 */
export interface Playback {
  readonly timeline: Timeline;
  /** Seconds into the piece; starts again from 0 with every round of a looped piece. */
  position(): number;
  /** Fades a part in or out: 1 is as mixed, 0 is silent. */
  setPart(part: PartId, level: number): void;
  setLoop(loop: boolean): void;
  /** Fades out quickly and frees everything. */
  stop(): void;
  readonly stopped: boolean;
}

export interface PlayOptions {
  readonly loop?: boolean;
  /** Called once when a piece that is not looped has rung out. Not called after `stop()`. */
  readonly onEnded?: () => void;
}

/** How each part sits in the mix: its loudness, its place from left (-1) to right (1), and its share of the room. */
export const PART_MIX: Readonly<Record<PartId, { level: number; pan: number; room: number }>> = {
  // The harp's strings are placed one by one inside the instrument.
  harp: { level: 0.56, pan: 0, room: 0.26 },
  pipe: { level: 0.235, pan: 0.1, room: 0.34 },
  // The strings are seated inside the section, high to the left and low to the right. The horns sit behind them.
  strings: { level: 0.5, pan: 0, room: 0.42 },
  horns: { level: 0.5, pan: -0.2, room: 0.5 },
  // The singers are placed one by one inside the group, and stand furthest back in the room.
  voices: { level: 0.2, pan: 0, room: 0.5 },
  drum: { level: 1.25, pan: -0.14, room: 0.16 },
};

/** Seconds that are scheduled ahead, and how often more is scheduled. */
const AHEAD = 3;
const TICK_MS = 250;
/** Seconds between the call and the first note, so that the first note is not late. */
const LEAD = 0.12;

interface Stage {
  readonly parts: ReadonlyMap<PartId, GainNode>;
  dispatch(event: TimedEvent, offset: number): void;
  /** Lets the piece fade within a few hundredths of a second. */
  fade(at: number): void;
  dispose(): void;
}

/** Sets the instruments of a timeline up on the mixer. */
function createStage(mixer: Mixer, timeline: Timeline): Stage {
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
      if (event.part === 'harp') harp?.pluck({ midi: event.midi, time, velocity: event.velocity, bass: event.voice === 0 });
      else if (event.part === 'pipe') pipe?.play({ midi: event.midi, time, duration: event.duration, velocity: event.velocity, slurred: event.slurred, release: event.release });
      else if (event.part === 'strings' || event.part === 'horns') {
        (event.part === 'strings' ? strings : horns)?.play({ midi: event.midi, time, duration: event.duration, velocity: event.velocity, swell: event.swell, accent: event.accent });
      } else if (event.part === 'voices') voices?.sing({ midi: event.midi, time, duration: event.duration, velocity: event.velocity, section: event.section, swell: event.swell });
      else drum?.hit({ stroke: event.stroke, time, velocity: event.velocity });
    },
    fade(at) {
      track.gain.setTargetAtTime(0, at, 0.025);
      trackRoom.gain.setTargetAtTime(0, at, 0.025);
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
  const { context } = mixer;
  const stage = createStage(mixer, timeline);
  const start = context.currentTime + LEAD;
  const { events, length } = timeline;
  let loop = options.loop ?? false;
  let round = 0;
  let next = 0;
  let finished = events.length === 0;
  let stopped = false;
  let endTimer: number | undefined;

  const free = (): void => {
    globalThis.clearInterval(timer);
    if (endTimer !== undefined) globalThis.clearTimeout(endTimer);
    stage.dispose();
  };

  const pump = (): void => {
    if (stopped) return;
    const until = context.currentTime + AHEAD;
    while (!finished) {
      const event = events[next];
      if (!event) break;
      const offset = start + round * length;
      if (offset + event.time > until) break;
      // A pluck, a stroke or a sung note whose moment has passed (the page was asleep) is dropped, not played late
      // in a heap. The pipe is one voice that follows its notes in order, so it gets every one of them.
      if (event.part === 'pipe' || offset + event.time >= context.currentTime) stage.dispatch(event, offset);
      next++;
      if (next === events.length) {
        // The decision to go round again is taken when the last note of a round is scheduled.
        if (loop) {
          next = 0;
          round++;
        } else {
          finished = true;
        }
      }
    }
    if (finished && endTimer === undefined) {
      const end = start + round * length + length + timeline.piece.tail;
      endTimer = globalThis.setTimeout(
        () => {
          if (stopped) return;
          stopped = true;
          free();
          options.onEnded?.();
        },
        Math.max(0, (end - context.currentTime) * 1000),
      );
    }
  };

  const timer = globalThis.setInterval(pump, TICK_MS);
  pump();

  return {
    timeline,
    position() {
      const elapsed = Math.max(0, context.currentTime - start);
      // After the last bar line of the last round the piece rings out: the position runs on past its length.
      if (finished && elapsed >= (round + 1) * length) return elapsed - round * length;
      return elapsed % length;
    },
    setPart(part, level) {
      stage.parts.get(part)?.gain.setTargetAtTime(Math.max(0, level), context.currentTime, 0.04);
    },
    setLoop(value) {
      loop = value;
      // Switched on while the last round is still playing: go round again after all.
      if (value && finished && !stopped && context.currentTime < start + (round + 1) * length) {
        finished = false;
        next = 0;
        round++;
        if (endTimer !== undefined) globalThis.clearTimeout(endTimer);
        endTimer = undefined;
        pump();
      }
    },
    stop() {
      if (stopped) return;
      stopped = true;
      stage.fade(context.currentTime);
      globalThis.clearInterval(timer);
      if (endTimer !== undefined) globalThis.clearTimeout(endTimer);
      globalThis.setTimeout(() => stage.dispose(), 250);
    },
    get stopped() {
      return stopped;
    },
  };
}
