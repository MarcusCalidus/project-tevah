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
  /**
   * Seconds into the piece at which it goes on if it is set aside now. Without it, the bar line of the bar it is in. A
   * recording whose bars are not known has it, and answers where it is (`tape.ts`).
   */
  goesOnAt?(): number;
  /**
   * Seconds from the top of what plays to its last sound having rung out, as it is played: the score's music and its
   * tail, or the recording's whole length (step 33). Nothing while it is not yet known what plays it (`defer.ts`).
   */
  length?(): number | undefined;
  /**
   * Fades a part in or out: 1 is as mixed, 0 is silent. `seconds` is how long the change takes; without it, a
   * moment (0.15 s). A level that is no number is ignored.
   */
  setPart(part: PartId, level: number, seconds?: number): void;
  setLoop(loop: boolean): void;
  /**
   * Fades out over `seconds` and frees everything. Without it the piece is gone within a quarter of a second. A
   * piece that is stopped before the first bar it plays has begun is silent at once: nothing of it has been
   * heard, and nothing is. Called again while the piece fades, it hurries the fade if this one would be over
   * sooner, and changes nothing otherwise.
   */
  stop(seconds?: number): void;
  readonly stopped: boolean;
  /** Seconds until the fade of `stop()` is over: 0 while the piece plays, and once it is gone. */
  fadeLeft(): number;
  /**
   * Seconds until the first bar it plays begins: more than 0 while it still waits (a breath after the piece
   * before, the pause of a rotation), and 0 from that bar on and once it is stopped. As long as it is more than
   * 0, nothing of the piece has been heard, and `stop()` is silent at once. While the stage still waits for its
   * instruments, it is the longest the wait can be.
   */
  startsIn(): number;
  /**
   * Seconds that are left of the silence it was started with (`delay`), as long as nothing of it has been heard:
   * the wait for instruments is not in it. This is what a piece that takes its place has to wait out in its turn.
   */
  owes(): number;
}

export interface PlayOptions {
  readonly loop?: boolean;
  /** Seconds of silence before the first note: a breath after the piece before. */
  readonly delay?: number;
  /**
   * Seconds into the piece at which it begins. A piece begins at a bar line: the first one at or after this
   * moment, or the top of the piece if there is none.
   */
  readonly from?: number;
  /** How loud each part is from the first note on: 1 is as mixed, 0 is silent. A part that is not named is as mixed. */
  readonly parts?: Readonly<Partial<Record<PartId, number>>>;
  /**
   * Seconds over which the piece comes up from silence, counted from the first bar it plays: for a piece that
   * goes on in its middle after a silence. Without it, and with 0, the piece begins as it is written.
   */
  readonly rise?: number;
  /**
   * Seconds by which the first bar may be put off beyond `delay` while the stage waits for its instruments
   * (`Stage.settle`). The piece begins as soon as they stand and the delay is over; the stage is made to answer
   * in time for the piece to begin by then. On a stage that does not wait it means nothing.
   */
  readonly patience?: number;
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
/** The shortest fade there is: shorter, and a sounding piece would end with a click. */
const SHORTEST = 0.02;

/**
 * How a fade and the glide of a part run: each nears its end ever more slowly, and these are the time constants
 * of that. After its `seconds` a fade is 60 dB down, which is when the instruments are freed, and a part is
 * within a fiftieth of its level.
 */
export const fadeConstant = (seconds: number): number => seconds / 7;
export const glideConstant = (seconds: number): number => seconds / 4;

/** A number that can be reckoned with, or the value to take in its place. */
const finite = (value: number | undefined, otherwise: number): number => (value !== undefined && Number.isFinite(value) ? value : otherwise);

/**
 * The instruments of one piece, as the player sees them. Nothing in this file touches the Web Audio API: the
 * player only keeps time, and that can be tested without a browser.
 */
export interface Stage {
  /** Has the instrument of the event's part play it; the event's time counts from `offset` on the audio clock. */
  dispatch(event: TimedEvent, offset: number): void;
  /** Brings a part to a loudness within `seconds` from `at` on, or at once if `seconds` is 0: 1 is as mixed, 0 is silent. */
  setPart(part: PartId, level: number, at: number, seconds: number): void;
  /** Lets the piece fade to nothing within `seconds` from `at` on. A rise that was still to come does not happen. */
  fade(at: number, seconds: number): void;
  /** Keeps the piece silent until `at` and lets it come up to its loudness within `seconds` from then on. */
  rise(at: number, seconds: number): void;
  /**
   * For a stage whose instruments may not stand yet (recorded notes that are still being unpacked). It is asked
   * before the first note is handed out, and again until it answers: the notes to play, once the instruments
   * stand, and nothing while it waits. With `now` it must answer: the wait is over. The notes may be another
   * arrangement of the piece; its bars are the same. A stage without this plays the timeline it was given.
   */
  settle?(now: boolean): readonly TimedEvent[] | undefined;
  dispose(): void;
}

/** Seconds that are scheduled ahead, and how often more is scheduled. */
const AHEAD = 3;
const TICK_MS = 250;
/** Seconds between the call and the first note, so that the first note is not late. */
const LEAD = 0.12;
/** Seconds by which a note may come before its bar line: a hand does not play on the beat exactly. */
const EARLY = 0.02;
/**
 * Seconds before the latest moment its first bar should begin at which a stage must have said which instruments
 * play: time enough to set them up and to hand out the first notes, also when the answer is only looked for
 * with the next tick.
 */
export const SETTLE = 0.4;

/** The player itself, apart from the instruments it plays on. */
export function run(clock: Clock, stage: Stage, timeline: Timeline, options: PlayOptions = {}): Playback {
  const { length, barTimes } = timeline;
  /** The notes to play: not known while a stage that settles has not said which instruments play. */
  let events: readonly TimedEvent[] | undefined = stage.settle ? undefined : timeline.events;
  // Where the piece begins: at its first bar, or at the bar line that `from` names (the next one, if it names none).
  const firstBar = Math.max(1, barTimes.findIndex((time) => time >= finite(options.from, 0) - 1e-6) + 1);
  const from = firstBar > timeline.piece.bars.length ? 0 : (barTimes[firstBar - 1] ?? 0);
  // The earliest moment of the audio clock at which the first bar that is played may begin.
  const earliest = clock.currentTime + LEAD + Math.max(0, finite(options.delay, 0));
  // The moment at which it begins. While the stage waits for its instruments, it is the latest it can be.
  let sounds = earliest + (stage.settle ? Math.max(0, finite(options.patience, 0)) : 0);
  // The moment at which the piece's first bar line lies, or would lie if it begins later.
  let start = sounds - from;
  let loop = options.loop ?? false;
  let round = 0;
  let next = 0;
  let finished = events?.length === 0;
  let stopped = false;
  // A piece that begins in its middle begins its tune there too: the pipe's first note is not slurred onto one
  // that was never played.
  let midway = from > 0;
  /** The moment of the audio clock at which the fade of `stop()` is over. */
  let gone: number | undefined;
  /** Seconds over which it comes up from silence, from its first bar on; 0 if it begins as written. */
  const rise = Math.max(0, finite(options.rise, 0));
  /**
   * Whether the first bar it plays is still to come: nothing of it has been heard. A piece that begins as written
   * may sound a note a moment before its bar line. One that comes up from silence is silent until the bar line
   * itself, and counts as waiting until then: a fade must never begin before the rise does, or the rise would
   * bring the piece up again after it.
   */
  const waits = (): boolean => !stopped && clock.currentTime < sounds - (rise > 0 ? 0 : EARLY);

  for (const [part, level] of Object.entries(options.parts ?? {}) as [PartId, number][]) {
    if (Number.isFinite(level)) stage.setPart(part, Math.max(0, level), clock.currentTime, 0);
  }
  if (rise > 0 && events) stage.rise(sounds, rise);

  const pump = (): void => {
    if (stopped) return;
    // A closed context never plays on. The piece is freed; it has not rung out, so nobody is told that it ended.
    if (clock.state === 'closed') {
      stopped = true;
      globalThis.clearInterval(timer);
      stage.dispose();
      return;
    }
    if (!events) {
      // No note is handed out before the stage has said which instruments play. It may wait until shortly
      // before the latest moment of the first bar; then it has to make do with what it has.
      events = stage.settle?.(clock.currentTime >= sounds - SETTLE);
      if (!events) return;
      // The instruments stand: the first bar begins as soon as it may, and never before the silence it owes is
      // over. If the answer was looked for late (a busy page), the piece begins later: it loses no note.
      sounds = Math.max(earliest, clock.currentTime + LEAD);
      start = sounds - from;
      if (rise > 0) stage.rise(sounds, rise);
      finished = events.length === 0;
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
    length: () => length + timeline.piece.tail,
    position() {
      const elapsed = Math.max(from, clock.currentTime - start);
      // After the last bar line of the last round the piece rings out: the position runs on past its length.
      if (finished && elapsed >= (round + 1) * length) return elapsed - round * length;
      return elapsed % length;
    },
    setPart(part, level, seconds = PART_FADE) {
      if (stopped || !Number.isFinite(level)) return;
      stage.setPart(part, Math.max(0, level), clock.currentTime, Math.max(0, finite(seconds, PART_FADE)));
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
      const length = Math.max(SHORTEST, finite(seconds, FADED));
      if (stopped) {
        // It fades already. A fade that would be over sooner takes the place of the one that runs.
        if (gone === undefined || clock.state === 'closed' || clock.currentTime + length >= gone) return;
        gone = clock.currentTime + length;
        stage.fade(clock.currentTime, length);
        return;
      }
      globalThis.clearInterval(timer);
      if (waits()) {
        // Its first bar has not begun, so nothing has been heard. The notes that were handed out already must
        // not sound into a fade.
        stopped = true;
        stage.dispose();
        return;
      }
      stopped = true;
      gone = clock.currentTime + length;
      stage.fade(clock.currentTime, length);
      // The instruments are freed when the fade has been heard, also one that was hurried: by the audio clock,
      // or at once if it is closed.
      const wait = globalThis.setInterval(() => {
        if (clock.currentTime < (gone ?? 0) && clock.state !== 'closed') return;
        globalThis.clearInterval(wait);
        stage.dispose();
      }, 50);
    },
    fadeLeft() {
      return gone === undefined || clock.state === 'closed' ? 0 : Math.max(0, gone - clock.currentTime);
    },
    startsIn() {
      return waits() ? sounds - clock.currentTime : 0;
    },
    owes() {
      return waits() ? Math.max(0, Math.min(sounds, earliest) - clock.currentTime) : 0;
    },
    get stopped() {
      return stopped;
    },
  };
}
