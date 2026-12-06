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
  /** Fades a part in or out: 1 is as mixed, 0 is silent. */
  setPart(part: PartId, level: number): void;
  setLoop(loop: boolean): void;
  /** Fades out quickly and frees everything. */
  stop(): void;
  readonly stopped: boolean;
}

export interface PlayOptions {
  readonly loop?: boolean;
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

/** Seconds after `stop()` in which the fade has been heard and the instruments can be freed. */
const FADED = 0.25;

/**
 * The instruments of one piece, as the player sees them. Nothing in this file touches the Web Audio API: the
 * player only keeps time, and that can be tested without a browser.
 */
export interface Stage {
  /** Has the instrument of the event's part play it; the event's time counts from `offset` on the audio clock. */
  dispatch(event: TimedEvent, offset: number): void;
  /** Fades a part in or out from `at` on: 1 is as mixed, 0 is silent. */
  setPart(part: PartId, level: number, at: number): void;
  /** Lets the piece fade within a few hundredths of a second. */
  fade(at: number): void;
  dispose(): void;
}

/** Seconds that are scheduled ahead, and how often more is scheduled. */
const AHEAD = 3;
const TICK_MS = 250;
/** Seconds between the call and the first note, so that the first note is not late. */
const LEAD = 0.12;

/** The player itself, apart from the instruments it plays on. */
export function run(clock: Clock, stage: Stage, timeline: Timeline, options: PlayOptions = {}): Playback {
  const start = clock.currentTime + LEAD;
  const { events, length } = timeline;
  let loop = options.loop ?? false;
  let round = 0;
  let next = 0;
  let finished = events.length === 0;
  let stopped = false;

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
      if (offset + event.time > until) break;
      // A pluck, a stroke or a sung note whose moment has passed (the page was asleep) is dropped, not played late
      // in a heap. The pipe is one voice that follows its notes in order, so it gets every one of them.
      if (event.part === 'pipe' || offset + event.time >= clock.currentTime) stage.dispatch(event, offset);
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
      const elapsed = Math.max(0, clock.currentTime - start);
      // After the last bar line of the last round the piece rings out: the position runs on past its length.
      if (finished && elapsed >= (round + 1) * length) return elapsed - round * length;
      return elapsed % length;
    },
    setPart(part, level) {
      if (stopped) return;
      stage.setPart(part, Math.max(0, level), clock.currentTime);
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
    stop() {
      if (stopped) return;
      stopped = true;
      globalThis.clearInterval(timer);
      const faded = clock.currentTime + FADED;
      stage.fade(clock.currentTime);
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
