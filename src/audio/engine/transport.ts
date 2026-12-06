import type { PartId } from '../music/score.ts';
import type { TimedEvent, Timeline } from '../music/timeline.ts';

/**
 * Plays a timeline through the instruments. Notes are handed to the audio clock a few seconds ahead, so the
 * rhythm is exact even when the page is busy or its timers are slowed down in a background tab.
 */
export interface Playback {
  readonly timeline: Timeline;
  /** Seconds into the piece; starts again from 0 with every round of a looped piece. */
  position(): number;
  /** Fades a part in or out: 1 is as mixed, 0 is silent. `seconds` is how long the change takes; without it, an instant. */
  setPart(part: PartId, level: number, seconds?: number): void;
  setLoop(loop: boolean): void;
  /** Fades out over `seconds` and frees everything. Without it the piece is gone within a quarter of a second. */
  stop(seconds?: number): void;
  readonly stopped: boolean;
}

export interface PlayOptions {
  readonly loop?: boolean;
  /** Seconds of silence before the first note: a breath after the piece before. */
  readonly delay?: number;
  /** Seconds into the piece at which it begins. It begins with the bar that starts there: a piece that was left goes on at a bar line. */
  readonly from?: number;
  /** How loud each part is from the first note on: 1 is as mixed, 0 is silent. A part that is not named is as mixed. */
  readonly parts?: Readonly<Partial<Record<PartId, number>>>;
  /** Called once when a piece that is not looped has rung out. Not called after `stop()` or when the context is closed. */
  readonly onEnded?: () => void;
}

/**
 * The clock the player goes by: the audio context's own time. It stands still while the context is suspended (a
 * hidden page, a call on a phone), and so does everything here that waits: a browser timer would run on, and
 * would end or free a piece that has not been heard to its end.
 */
export interface Clock {
  readonly currentTime: number;
  readonly state?: string;
}

/** Seconds in which a piece fades when `stop()` names no length, and a part when `setPart()` names none. */
const FADED = 0.25;
const PART_FADE = 0.15;

/**
 * The instruments of one piece, as the player sees them. Nothing in this file touches the Web Audio API: the
 * player only keeps time, and that can be tested without a browser.
 */
export interface Stage {
  /** Has the instrument of the event's part play it; the event's time counts from `offset` on the audio clock. */
  dispatch(event: TimedEvent, offset: number): void;
  /** Brings a part to a loudness within `seconds` from `at` on, or at once if `seconds` is 0: 1 is as mixed, 0 is silent. */
  setPart(part: PartId, level: number, at: number, seconds: number): void;
  /** Lets the piece fade to nothing within `seconds` from `at` on. */
  fade(at: number, seconds: number): void;
  dispose(): void;
}

/** Seconds that are scheduled ahead, and how often more is scheduled. */
const AHEAD = 3;
const TICK_MS = 250;
/** Seconds between the call and the first note, so that the first note is not late. */
const LEAD = 0.12;

/** The player itself, apart from the instruments it plays on. */
export function run(clock: Clock, stage: Stage, timeline: Timeline, options: PlayOptions = {}): Playback {
  const { events, length, barTimes } = timeline;
  // Where the piece begins: at its first bar, or at the bar line that `from` names (the next one, if it names none).
  const firstBar = Math.max(1, barTimes.findIndex((time) => time >= (options.from ?? 0) - 1e-6) + 1);
  const from = firstBar > timeline.piece.bars.length ? 0 : (barTimes[firstBar - 1] ?? 0);
  // The moment of the audio clock at which the piece's first bar line lies, or would lie if it begins later.
  const start = clock.currentTime + LEAD + Math.max(0, options.delay ?? 0) - from;
  let loop = options.loop ?? false;
  let round = 0;
  let next = 0;
  let finished = events.length === 0;
  let stopped = false;
  // A piece that begins in its middle begins its tune there too: the pipe's first note is not slurred onto one
  // that was never played.
  let midway = from > 0;

  for (const [part, level] of Object.entries(options.parts ?? {}) as [PartId, number][]) stage.setPart(part, Math.max(0, level), clock.currentTime, 0);

  const pump = (): void => {
    if (stopped) return;
    // A closed context never plays on. The piece is freed; it has not rung out, so nobody is told that it ended.
    if (clock.state === 'closed') {
      stopped = true;
      globalThis.clearInterval(timer);
      stage.dispose();
      return;
    }
    const until = clock.currentTime + AHEAD;
    while (!finished) {
      const event = events[next];
      if (!event) break;
      const offset = start + round * length;
      // The bars before the one the piece begins with are left out, in its first round only.
      if (round > 0 || from === 0 || event.bar >= firstBar) {
        if (offset + event.time > until) break;
        // A pluck, a stroke or a sung note whose moment has passed (the page was asleep) is dropped, not played
        // late in a heap. The pipe is one voice that follows its notes in order, so it gets every one of them.
        if (event.part === 'pipe') {
          stage.dispatch(midway && event.slurred ? { ...event, slurred: false } : event, offset);
          midway = false;
        } else if (offset + event.time >= clock.currentTime) {
          stage.dispatch(event, offset);
        }
      }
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
    // The piece is over when the audio clock says that it has rung out.
    if (finished && clock.currentTime >= start + (round + 1) * length + timeline.piece.tail) {
      stopped = true;
      globalThis.clearInterval(timer);
      stage.dispose();
      options.onEnded?.();
    }
  };

  const timer = globalThis.setInterval(pump, TICK_MS);
  pump();

  return {
    timeline,
    position() {
      const elapsed = Math.max(from, clock.currentTime - start);
      // After the last bar line of the last round the piece rings out: the position runs on past its length.
      if (finished && elapsed >= (round + 1) * length) return elapsed - round * length;
      return elapsed % length;
    },
    setPart(part, level, seconds = PART_FADE) {
      if (stopped) return;
      stage.setPart(part, Math.max(0, level), clock.currentTime, Math.max(0, seconds));
    },
    setLoop(value) {
      loop = value;
      // Switched on while the last round is still playing: go round again after all.
      if (value && finished && !stopped && clock.currentTime < start + (round + 1) * length) {
        finished = false;
        next = 0;
        round++;
        pump();
      }
    },
    stop(seconds = FADED) {
      if (stopped) return;
      stopped = true;
      globalThis.clearInterval(timer);
      const length = Math.max(0.02, seconds);
      const faded = clock.currentTime + length;
      stage.fade(clock.currentTime, length);
      // The instruments are freed when the fade has been heard: by the audio clock, or at once if it is closed.
      const wait = globalThis.setInterval(() => {
        if (clock.currentTime < faded && clock.state !== 'closed') return;
        globalThis.clearInterval(wait);
        stage.dispose();
      }, 50);
    },
    get stopped() {
      return stopped;
    },
  };
}
