import type { Piece } from '../music/score.ts';
import type { Timeline } from '../music/timeline.ts';
import type { Segment } from './segment.ts';
import type { Strip } from './spool.ts';
import type { Clock, PlayOptions, Playback } from './transport.ts';

/**
 * A recording of a whole piece (step 33): the album's rendering of a piece of the catalogue, played in the place of its
 * synthesized score. It keeps time the way the player of a score does (`transport.ts`): the same delay, the same lead
 * before the first sound, the same fades and rises, the same answers to the program (`program.ts`), so that everything
 * the program does with a piece means the same for a recording. Nothing here touches the Web Audio API: what sounds is
 * handed in as a `Reel` (`spool.ts`, which plays the recording in segments, on `deck.ts`), so that this can be tested
 * without a browser.
 *
 * A recording plays whole: its music and then its own tail, the ring of the hall it was recorded in. Asked to loop, it
 * plays a cut made to loop without a seam if it has one; otherwise it begins again `REST` seconds after its last bar
 * has ended, while its tail still rings, so that two playings meet only in that ring.
 */

/** What is known of a recording: from the music index (`tools/music/music-index.ts`). */
export interface TapePiece {
  /** The id of the piece in the catalogue. */
  readonly id: string;
  /** Seconds of the whole recording, its tail included. */
  readonly seconds: number;
  /** Seconds until its last bar ends. */
  readonly music: number;
  /** Decibels by which the game plays it louder than it is recorded (one offset for every piece). */
  readonly gain: number;
  /** When each bar begins, in seconds, where that is known. */
  readonly bars?: readonly number[];
  /** How it is unpacked a segment at a time (`segment.ts`). */
  readonly segments: readonly Segment[];
  /** A cut made to loop without a seam: seconds of one round, and its segments. */
  readonly loop?: { readonly seconds: number; readonly segments: readonly Segment[] };
}

/** A recording as the album holds it: what is known of it, and its segments, a few of them unpacked at a time. */
export interface Tape<Sound> {
  readonly piece: TapePiece;
  readonly whole: Strip<Sound>;
  readonly loop?: Strip<Sound>;
  /**
   * Seconds into the recording at which it is to begin when it is next begun: where it was set aside, or its top. The
   * album keeps the segment that holds it unpacked while the piece is expected.
   */
  cue(seconds: number): void;
}

/** One playing of the recording, or of its loop cut, on the reel. */
export interface Spin {
  /** Lets this playing fade to nothing within `seconds` from `at` on. */
  fade(at: number, seconds: number): void;
  /** Takes back a fade that was planned from `at` on: the playing stays as loud as it is. */
  keep(at: number): void;
  /** Ends this playing at `at`; one that has not begun by then is never heard. */
  stop(at: number): void;
  /**
   * Where its cut was lost while it played (a loop cut that could not be unpacked, `album.ts`): the moment its sound
   * ends, for the whole piece to go on from there. Nothing while its cut is there.
   */
  lostAt?(): number | undefined;
}

/** What sounds: the recording on the mixer, behind the fades of the whole piece. */
export interface Reel {
  /**
   * Begins a playing at `at` on the audio clock, `offset` seconds into the recording (`whole`), or round and round at
   * the top of the loop cut (`loop`). One that begins in its middle comes in over a moment, so that it does not click.
   */
  spin(at: number, offset: number, cut: 'whole' | 'loop'): Spin;
  /** Keeps everything silent until `at` and lets it come up within `seconds` from then on. */
  rise(at: number, seconds: number): void;
  /** Lets everything fade to nothing within `seconds` from `at` on; a rise still to come does not happen. */
  fade(at: number, seconds: number): void;
  /** Plans what is to sound in the next seconds: called with the audio clock's time at every look, also while it fades. */
  tend?(now: number): void;
  dispose(): void;
}

/**
 * Seconds from the end of a recording's last bar to the beginning of its next playing, when it loops without a loop
 * cut: a breath, while its tail still rings. Two playings overlap only in that tail.
 */
export const REST = 2.5;
/**
 * Seconds over which the tail of the playing before fades once the next has begun, when a recording goes round. The
 * tail rings on into the next beginning; this takes it down there, so that the two together are no louder than either.
 */
export const JOIN_FADE = 4;

/** Seconds that are planned ahead, and how often the plan is looked at: as the player of a score has it. */
const AHEAD = 3;
const TICK_MS = 250;
/** Seconds between the call and the first sound. */
const LEAD = 0.12;
/** Seconds by which a piece that begins as written may sound before its first moment (as the player of a score). */
const EARLY = 0.02;
const FADED = 0.25;
const SHORTEST = 0.02;
/** Seconds before the end of a round of the loop cut over which it fades when it is not to go round again. */
const LAST_ROUND_FADE = 2;

/** A number that can be reckoned with, or the value to take in its place. */
const finite = (value: number | undefined, otherwise: number): number => (value !== undefined && Number.isFinite(value) ? value : otherwise);

/**
 * The timeline a recording is known by to the program: its bars where they are known (and the end of the last), else
 * the music as one stretch; its length is its music, and it has no notes and no parts.
 */
export function tapeTimeline(piece: Piece, tape: TapePiece, cut: 'whole' | 'loop' = 'whole'): Timeline {
  if (cut === 'loop' && tape.loop) return { piece, events: [], barTimes: [0, tape.loop.seconds], length: tape.loop.seconds, parts: [] };
  const bars = tape.bars && tape.bars.length > 0 ? tape.bars.filter((time) => time < tape.music) : [0];
  return { piece, events: [], barTimes: [...bars, tape.music], length: tape.music, parts: [] };
}

/** Plays a recording on a reel, by the audio clock. */
export function runTape(clock: Clock, reel: Reel, piece: Piece, tape: TapePiece, options: PlayOptions = {}): Playback {
  const asked = Math.max(0, finite(options.from, 0));
  // It begins exactly where it is asked to (a bar line, or where it was set aside), and at its top if that is past its music.
  const from = asked < tape.music ? asked : 0;
  // A playing on the loop cut goes on with the whole piece if the cut is lost under it (`switchToWhole`).
  let cut: 'whole' | 'loop' = (options.loop ?? false) && tape.loop !== undefined && from === 0 ? 'loop' : 'whole';
  let timeline = tapeTimeline(piece, tape, cut);
  let period = cut === 'loop' ? (tape.loop as { seconds: number }).seconds : tape.music + REST;
  const sounds = clock.currentTime + LEAD + Math.max(0, finite(options.delay, 0));
  /** The moment of the audio clock at which the first playing's top lies, or would lie: it begins `from` seconds in. */
  let start = sounds - from;
  const rise = Math.max(0, finite(options.rise, 0));
  let loop = options.loop ?? false;
  /** The playings, one for each round; the first at `sounds`, every other at its top. */
  let spins: Spin[] = [reel.spin(sounds, from, cut)];
  if (rise > 0) reel.rise(sounds, rise);
  /** The round that is heard now, counted from 0. */
  let round = 0;
  /** The music of the round was over while it was not to loop: no further round comes (the program begins it anew if asked). */
  let ending = false;
  let stopped = false;
  let gone: number | undefined;
  /** For the loop cut: the moment its last round ends, once it is not to go round any more. */
  let lastRoundEnds: number | undefined;

  const topOf = (k: number): number => start + k * period;
  const waits = (): boolean => !stopped && clock.currentTime < sounds - (rise > 0 ? 0 : EARLY);
  /** Moves the round on to the playing that has begun, and notes that no further round comes once the music is over. */
  const observe = (): void => {
    const now = clock.currentTime;
    while (round + 1 < spins.length && now >= topOf(round + 1)) round++;
    if (cut === 'whole' && !loop && round + 1 === spins.length && now >= topOf(round) + tape.music) ending = true;
  };

  /**
   * The loop cut was lost under this playing: where its sound ends, the whole piece begins from its top, as a piece
   * without a loop cut, and loops by beginning again; a playing that was to end with its round ends there.
   */
  const switchToWhole = (lost: number): void => {
    const now = clock.currentTime;
    if (lastRoundEnds !== undefined) {
      lastRoundEnds = Math.min(lastRoundEnds, Math.max(now, lost));
      return;
    }
    const at = Math.max(now + LEAD, lost);
    cut = 'whole';
    timeline = tapeTimeline(piece, tape, 'whole');
    period = tape.music + REST;
    start = at;
    round = 0;
    spins = [reel.spin(at, 0, 'whole')];
  };

  const pump = (): void => {
    if (stopped) return;
    if (clock.state === 'closed') {
      stopped = true;
      globalThis.clearInterval(timer);
      reel.dispose();
      return;
    }
    observe();
    const now = clock.currentTime;
    reel.tend?.(now);
    const lost = cut === 'loop' ? spins[0]?.lostAt?.() : undefined;
    if (lost !== undefined) {
      switchToWhole(lost);
      reel.tend?.(now);
    }
    if (cut === 'whole') {
      // The next round is planned a few seconds ahead, while it is to loop, and only once.
      if (loop && !ending && round + 1 === spins.length && now >= topOf(round + 1) - AHEAD) {
        const next = topOf(round + 1);
        spins.push(reel.spin(next, 0, 'whole'));
        // The tail of the round before rings into the beginning of this one and is taken down there.
        spins[round]?.fade(next, JOIN_FADE);
        reel.tend?.(now);
      }
      // Over when the last round has rung out: the recording's end.
      if (round + 1 === spins.length && !loop && now >= topOf(round) + tape.seconds) finish();
    } else if (lastRoundEnds !== undefined && now >= lastRoundEnds) {
      finish();
    }
  };
  const finish = (): void => {
    stopped = true;
    globalThis.clearInterval(timer);
    reel.dispose();
    options.onEnded?.();
  };

  const timer = globalThis.setInterval(pump, TICK_MS);
  pump();

  /** Seconds into the round that is heard. */
  const elapsed = (): number => {
    observe();
    return Math.max(round === 0 ? from : 0, clock.currentTime - topOf(round));
  };

  const position = (): number => {
    const into = elapsed();
    if (cut === 'loop') return lastRoundEnds === undefined ? into % period : Math.min(into, period);
    // Between its last bar and the next round of a loop it counts as at the top of the next: it goes on from there.
    if (loop && !ending && into >= tape.music) return 0;
    return into;
  };

  return {
    get timeline() {
      return timeline;
    },
    position,
    length: () => (cut === 'loop' ? period : tape.seconds),
    goesOnAt() {
      const at = position();
      // From the beginning of the bar it is in where the bars are known; else from where it is.
      if (cut === 'loop' || !tape.bars) return at;
      return Math.max(0, ...timeline.barTimes.filter((time) => time <= at + 1e-6));
    },
    setPart() {
      // A recording has no parts: it is one sound.
    },
    setLoop(value) {
      if (stopped) {
        loop = value;
        return;
      }
      observe();
      const now = clock.currentTime;
      if (cut === 'loop') {
        if (!value && lastRoundEnds === undefined) {
          // The round that plays is the last: it fades over its last seconds and ends with it.
          const into = Math.max(0, now - start);
          const end = start + Math.ceil((into + 1e-6) / period) * period;
          lastRoundEnds = end;
          spins[0]?.fade(Math.max(now, end - LAST_ROUND_FADE), Math.min(LAST_ROUND_FADE, end - now));
          spins[0]?.stop(end);
        }
        loop = value;
        return;
      }
      loop = value;
      if (!value && round + 1 < spins.length) {
        // The next round was planned and has not begun: it is never heard, and the tail before it rings out whole.
        spins.pop()?.stop(now);
        spins[round]?.keep(now);
      }
      pump();
    },
    stop(seconds = FADED) {
      const length = Math.max(SHORTEST, finite(seconds, FADED));
      if (stopped) {
        if (gone === undefined || clock.state === 'closed' || clock.currentTime + length >= gone) return;
        gone = clock.currentTime + length;
        reel.fade(clock.currentTime, length);
        return;
      }
      globalThis.clearInterval(timer);
      if (waits()) {
        // Nothing of it has been heard, and nothing is.
        stopped = true;
        reel.dispose();
        return;
      }
      stopped = true;
      gone = clock.currentTime + length;
      reel.fade(clock.currentTime, length);
      // What is heard while it fades goes on being planned.
      const wait = globalThis.setInterval(() => {
        if (clock.currentTime < (gone ?? 0) && clock.state !== 'closed') {
          reel.tend?.(clock.currentTime);
          return;
        }
        globalThis.clearInterval(wait);
        reel.dispose();
      }, 50);
    },
    fadeLeft() {
      return gone === undefined || clock.state === 'closed' ? 0 : Math.max(0, gone - clock.currentTime);
    },
    startsIn() {
      return waits() ? sounds - clock.currentTime : 0;
    },
    owes() {
      return waits() ? Math.max(0, sounds - clock.currentTime) : 0;
    },
    get stopped() {
      return stopped;
    },
  };
}

/** A playing of a recording that tells the album where it is to go on once it is set aside. */
export function cueing(playback: Playback, tape: Pick<Tape<unknown>, 'cue'>): Playback {
  tape.cue(0);
  return {
    get timeline() {
      return playback.timeline;
    },
    position: () => playback.position(),
    goesOnAt: () => playback.goesOnAt?.() ?? playback.position(),
    length: () => playback.length?.(),
    setPart: (part, level, seconds) => playback.setPart(part, level, seconds),
    setLoop: (loop) => playback.setLoop(loop),
    stop(seconds) {
      if (!playback.stopped) tape.cue(playback.goesOnAt?.() ?? playback.position());
      playback.stop(seconds);
    },
    get stopped() {
      return playback.stopped;
    },
    fadeLeft: () => playback.fadeLeft(),
    startsIn: () => playback.startsIn(),
    owes: () => playback.owes(),
  };
}
