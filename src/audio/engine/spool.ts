import { segmentTimes } from './segment.ts';
import type { Segment } from './segment.ts';
import type { Reel, Spin, Tape } from './tape.ts';
import type { Clock } from './transport.ts';

/**
 * A recording played in segments (step 33, round 2): the reel that `tape.ts` plays on, made of segments that the album
 * unpacks a few at a time (`album.ts`). Each playing of the recording (a spin) hands its segments to the audio clock
 * back to back, a few seconds ahead, and crossfades over the samples of each join that both segments hold
 * (`segment.ts`): the same samples faded into each other, so that the join is the recording itself. It asks the album for
 * the segment that plays and the next two; the album unpacks them in time and lets go of the rest.
 *
 * Should a segment not be unpacked by the time it is to be heard (it never should be: the next one is asked for some
 * fifteen seconds ahead), the playing before it fades to silence at the join, and the late one comes in from where the
 * recording is by then, fading up: a short silence, never a click, and the recording stays in time. Each such join is
 * counted (`Joins`). A segment that cannot be unpacked at all is passed over the same way.
 *
 * Nothing here touches the Web Audio API: what sounds is handed in as a `Hand` (`deck.ts`), so that this can be tested
 * without a browser.
 */

/** The segments of one cut (the whole recording, or its loop cut), as the album holds them. */
export interface Strip<Sound> {
  /** Seconds at which each segment begins and ends in the cut. */
  readonly starts: readonly number[];
  readonly ends: readonly number[];
  /** Seconds of the join that each segment holds before its first sample and after its last. */
  readonly before: readonly number[];
  readonly after: readonly number[];
  /** The segment, unpacked, joins included; `failed` if it cannot be unpacked; nothing while it is not unpacked. */
  get(k: number): Sound | 'failed' | undefined;
  /** The segments that `owner` needs now, the most urgent first: the album unpacks them and keeps them. */
  want(owner: object, segments: readonly number[]): void;
  /** `owner` needs none any more. */
  release(owner: object): void;
  /** Whether the cut was lost (a loop cut that could not be unpacked): nothing more of it is unpacked. */
  lost?(): boolean;
}

/** One segment that sounds. */
export interface Voice {
  /** Comes in from silence over the stretch from `from` to `to` on the audio clock. */
  rampIn(from: number, to: number): void;
  /** Goes out to silence over the stretch from `from` to `to`. */
  rampOut(from: number, to: number): void;
  /** Takes back what was planned from `from` on: it stays as loud as it is. */
  keep(from: number): void;
  /** Ends at `at`; one that has not begun by then is never heard. */
  stop(at: number): void;
}

/** One playing of the recording: the segments it plays, behind one fader. */
export interface Group<Sound> {
  /** Plays a segment from `at` on the audio clock, `offset` seconds into its buffer, to its end. */
  play(sound: Sound, at: number, offset: number): Voice;
  fade(at: number, seconds: number): void;
  keep(at: number): void;
  /** Frees what sounds; called once nothing of it sounds any more. */
  dispose(): void;
}

/** What sounds: playings behind the fader of the whole piece. */
export interface Hand<Sound> {
  group(): Group<Sound>;
  rise(at: number, seconds: number): void;
  fade(at: number, seconds: number): void;
  dispose(): void;
}

/**
 * The count of joins that were not made as a crossfade (for measuring; none is expected): one where a segment came late,
 * and both joins of a segment that was passed over (the silence on either side of it).
 */
export interface Joins {
  late: number;
}

/** Seconds that are planned ahead: as the tape and the player of a score have it. */
const AHEAD = 3;
/** Seconds between the plan and the first sound of a segment that comes in late. */
const LEAD = 0.12;
/**
 * Seconds before a join at which a segment that is still not unpacked is taken to be late: the playing before it is then
 * set to fade to silence at the join, while the timers can still plan that, also in a page whose timers are slowed.
 */
const LATE_BY = 1.5;
/** Seconds over which a playing fades out at a late join, and a late segment comes in. */
const LATE_FADE = 0.05;
/** Seconds that a planned sound must lie ahead of the clock to be planned as it is: less, and it would begin late. */
const SOON = 0.01;
/** Seconds over which a playing that begins in the middle of a segment comes in, so that it does not click. */
const COME_IN = 0.02;
/**
 * Seconds before the end of a segment within which the segment after it is wanted too when a playing is to begin there:
 * enough to unpack it before it is heard.
 */
const NEAR_END = 5;

/** The segment of a strip that holds `seconds`: the last one for a moment at or past its end. */
export function segmentAt(strip: Pick<Strip<unknown>, 'starts' | 'ends'>, seconds: number): number {
  const count = strip.starts.length;
  for (let k = 0; k < count; k++) if (seconds < (strip.ends[k] as number)) return k;
  return count - 1;
}

/** The segments to keep for a playing that is to begin at `seconds`: the one that holds it, and the next if it is near. */
export function segmentsFor(strip: Pick<Strip<unknown>, 'starts' | 'ends'>, seconds: number): number[] {
  const k = segmentAt(strip, seconds);
  const near = (strip.ends[k] as number) - seconds < NEAR_END && k + 1 < strip.starts.length;
  return near ? [k, k + 1] : [k];
}

/** A playing of a strip: it plans its segments when it is tended, from `at` on the clock, `offset` seconds into the cut. */
interface Spool extends Spin {
  tend(now: number): void;
  /** Lets go of everything; nothing of it sounds after this. */
  dispose(): void;
  /** Whether it has nothing left to plan or to hear. */
  done(now: number): boolean;
}

function spool<Sound>(clock: Clock, strip: Strip<Sound>, group: Group<Sound>, at: number, offset: number, round: boolean, joins: Joins): Spool {
  const count = strip.starts.length;
  const period = strip.ends[count - 1] as number;
  const owner = {};
  /** The clock time of the cut's top for the segment that is planned next (it moves on by a period at each round of a loop cut). */
  let top = at - offset;
  /** The segment that is planned next. */
  let next = segmentAt(strip, offset);
  /** The playing that was planned last, the segment it plays, and whether it is set to fade out at its end for a late join. */
  let last: { voice: Voice; k: number; ends: number; fading: number | undefined } | undefined;
  /** No segment is planned to begin at or after this moment. */
  let stopAt: number | undefined;
  /** The moment at which everything that was planned has been heard. */
  let heardBy = at;
  let first = true;
  /** Every segment of the playing has been planned or passed over: nothing is left to plan. */
  let planned = false;
  /** Where the cut was lost under this playing: the moment the sound that was planned of it ends. */
  let lostAt: number | undefined;
  let disposed = false;
  const voices: Voice[] = [];

  const startOf = (k: number): number => top + (strip.starts[k] as number);
  const endOf = (k: number): number => top + (strip.ends[k] as number);
  /** The segment and the clock's top for the segment after `k`; nothing at the end of the whole recording. */
  const after = (k: number): { k: number; top: number } | undefined => {
    if (k + 1 < count) return { k: k + 1, top };
    return round ? { k: 0, top: top + period } : undefined;
  };

  /** Asks for the segment that plays at `now` and the next two. */
  const ask = (now: number): void => {
    if (stopAt !== undefined && now >= stopAt) {
      strip.release(owner);
      return;
    }
    // The segment that is heard at `now`: the last one planned, unless the next has begun.
    let k = last && now < last.ends ? last.k : next;
    const wanted: number[] = [];
    for (let i = 0; i < 3; i++) {
      wanted.push(k);
      if (k + 1 < count) k++;
      else if (round) k = 0;
      else break;
    }
    strip.want(owner, [...new Set(wanted)]);
  };

  const plan = (k: number, sound: Sound, now: number): void => {
    const starts = startOf(k);
    const before = strip.before[k] as number;
    const ends = endOf(k) + (strip.after[k] as number);
    const joined = !first && last !== undefined && last.fading === undefined && starts - before >= now + SOON;
    let voice: Voice;
    if (first && at >= now + SOON) {
      // The first segment of the playing, from `offset` in.
      const into = Math.max(0, at - starts);
      voice = group.play(sound, at, before + into);
      if (into > 0) voice.rampIn(at, at + COME_IN);
    } else if (joined) {
      // In time: the two playings cross over the samples of the join that both hold.
      voice = group.play(sound, starts - before, 0);
      voice.rampIn(starts - before, starts + before);
      last?.voice.rampOut(starts - before, starts + before);
    } else {
      // Late: it comes in from where the recording is by now, fading up; the playing before has faded out at the join.
      const from = Math.max(now + LEAD, first ? at : starts);
      voice = group.play(sound, from, before + (from - starts));
      voice.rampIn(from, from + LATE_FADE);
      if (last && last.fading === undefined) last.voice.rampOut(Math.max(now, last.ends - LATE_FADE), last.ends);
      joins.late++;
    }
    first = false;
    if (stopAt !== undefined) voice.stop(stopAt);
    voices.push(voice);
    last = { voice, k, ends, fading: undefined };
    heardBy = Math.max(heardBy, ends);
  };

  /**
   * The cut was lost: nothing more is planned or asked for, and no join counts as late, since none will come; what was
   * planned plays to its end, the last of it fading out over its last moment so that it does not click. The tape goes on
   * with the whole piece from there (`tape.ts`).
   */
  const abandon = (now: number): void => {
    planned = true;
    strip.release(owner);
    if (last && last.fading === undefined && last.ends > now) {
      last.fading = Math.max(now, last.ends - LATE_FADE);
      last.voice.rampOut(last.fading, last.ends);
    }
    lostAt = Math.max(now, heardBy);
    stopAt = Math.min(stopAt ?? lostAt, lostAt);
  };

  const tend = (now: number): void => {
    if (disposed) return;
    if (lostAt === undefined && strip.lost?.()) abandon(now);
    if (lostAt !== undefined) return;
    ask(now);
    while (!planned) {
      const starts = first ? at : startOf(next) - (strip.before[next] as number);
      if (stopAt !== undefined && starts >= stopAt) break;
      if (starts > now + AHEAD) break;
      const sound = strip.get(next);
      if (sound === undefined || sound === 'failed') {
        // Not unpacked by now: the playing before fades out at the join, and waits for it no longer than its end.
        const joinAt = first ? at : startOf(next);
        if (last && last.fading === undefined && now >= joinAt - LATE_BY) {
          last.fading = Math.max(now, last.ends - LATE_FADE);
          last.voice.rampOut(last.fading, last.ends);
        }
        if (sound === 'failed' || now >= endOf(next)) {
          // Passed over: the playing before fades out at its end, and the next segment comes in where the recording is then.
          joins.late++;
          if (last && last.fading === undefined) {
            last.fading = Math.max(now, last.ends - LATE_FADE);
            last.voice.rampOut(last.fading, last.ends);
          }
          first = false;
          const then = after(next);
          if (!then) {
            planned = true;
            stopAt ??= Math.max(now, heardBy);
            break;
          }
          next = then.k;
          top = then.top;
          continue;
        }
        break;
      }
      if (last && last.fading !== undefined && now < last.fading - 0.01) {
        // It came after all, before the fade began: the fade is taken back and the join is made as planned.
        last.voice.keep(now);
        last.fading = undefined;
      }
      plan(next, sound, now);
      const then = after(next);
      if (!then) {
        planned = true;
        stopAt ??= heardBy;
        break;
      }
      next = then.k;
      top = then.top;
    }
  };

  tend(clock.currentTime);

  return {
    tend,
    fade: (from, seconds) => group.fade(from, seconds),
    keep: (from) => group.keep(from),
    stop(when) {
      stopAt = Math.min(stopAt ?? when, when);
      for (const voice of voices) voice.stop(when);
      heardBy = Math.min(heardBy, when);
    },
    done: (now) => disposed || (stopAt !== undefined && now >= Math.min(stopAt, heardBy)),
    lostAt: () => lostAt,
    dispose() {
      if (disposed) return;
      disposed = true;
      strip.release(owner);
      group.dispose();
    },
  };
}

/** The reel of a recording in segments: `tape.ts` plays on it. */
export function segmentReel<Sound>(clock: Clock, tape: Tape<Sound>, hand: Hand<Sound>, joins: Joins): Reel {
  const spools = new Set<Spool>();
  const tend = (now: number): void => {
    for (const one of spools) {
      one.tend(now);
      if (one.done(now)) {
        one.dispose();
        spools.delete(one);
      }
    }
  };
  return {
    spin(at, offset, cut) {
      const strip = cut === 'loop' && tape.loop ? tape.loop : tape.whole;
      const one = spool(clock, strip, hand.group(), at, offset, strip === tape.loop, joins);
      spools.add(one);
      return one;
    },
    rise: (at, seconds) => hand.rise(at, seconds),
    fade: (at, seconds) => hand.fade(at, seconds),
    tend,
    dispose() {
      for (const one of spools) one.dispose();
      spools.clear();
      hand.dispose();
    },
  };
}

/** A strip whose segments are all unpacked and stay so: for rendering ahead of time, and the audition page. */
export function heldStrip<Sound>(segments: readonly Segment[], sounds: readonly (Sound | undefined)[]): Strip<Sound> {
  return {
    ...segmentTimes(segments),
    get: (k) => sounds[k] ?? 'failed',
    want: () => undefined,
    release: () => undefined,
  };
}
