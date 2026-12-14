import type { PartId } from '../music/score.ts';
import type { PlayOptions, Playback } from './transport.ts';

/**
 * Which piece of music plays, which one waits, and how one gives way to the next. Nothing here touches the Web
 * Audio API: a piece is started through a function that is handed in, so that all of this can be tested without
 * a browser.
 *
 * Two pieces are never heard side by side. The pieces have homes and paces of their own, and one laid over the
 * other would clash; so the piece before fades out, and the next begins when three quarters of that fade are
 * over. By then the piece before is more than 45 dB down, and all that is left of it is its ring in the room.
 * This holds for every fade, also for the one of `stopMusic()`, however soon the next piece is asked for.
 */
export interface Program {
  /**
   * Plays a piece and lets the one before fade. Asked for the piece that is already playing, it changes nothing
   * but the loop; only a piece that is already ringing out, and is now asked for as a loop, is begun again.
   * Asked for the piece that waits behind an interlude, it ends the interlude. Asked for a piece of a rotation
   * that still waits out its pause, it begins it now: the pause belongs to the rotation, and the rotation is over.
   */
  playMusic(id: string, options?: { readonly loop?: boolean }): void;
  /**
   * Plays pieces in rotation: one at a time, each once, in the order given and round again, with a pause between
   * them. The same piece is never heard twice running unless it is the only one. An id that names no piece is
   * passed over.
   *
   * Asked for the list that is already playing, it changes nothing. Asked for another list, it lets the piece
   * that plays finish if the new list has it too, and goes on from there in the new order; otherwise that piece
   * fades and another of the new list begins, after the pause if the last bar of the piece that fades was
   * already over. A piece in between is never cut short by it: the rotation waits behind it, and a pause that
   * had begun is kept: the next piece comes when what is left of it is over.
   *
   * The rotation remembers what was heard, also across `stopMusic` and other music: asked for again, it goes on
   * with the piece after the one of its pieces that sounded last, and it does not begin with the piece that
   * sounded last of all if the list has another. After a stop it begins at once: a stop ends the rotation and
   * its pause with it, and what is asked for afterwards is not kept waiting.
   *
   * `pauseMs` is the silence between two pieces: half a minute if nothing is said or if it is no finite number,
   * and ten minutes at most.
   */
  playRotation(ids: readonly string[], options?: { readonly pauseMs?: number }): void;
  /**
   * Plays a piece in between: once, or with `loop` round and round until `endInterlude()`. The music that was
   * playing fades and waits; when the piece has rung out, or when `endInterlude()` is called, that music goes on
   * from the bar it had reached. A piece that is played once and was set aside while it rang out, or with less
   * than eight seconds of its bars left, counted from the beginning of the bar it was in, is over instead: it is
   * not brought back for its last bar alone, and in a rotation the next piece has its turn after the pause, which
   * is counted from the end of the piece in between (the maintainer's choice, 2026-12-07). An id that names no
   * piece changes nothing: the music plays on.
   *
   * Asked with `loop` for the piece in between that already plays or waits, it changes nothing but the loop, so
   * it can be called on every change of a screen; only a piece that is already ringing out is begun again.
   * Asked without `loop`, the piece is begun at its top each time.
   */
  playInterlude(id: string, options?: { readonly loop?: boolean }): void;
  endInterlude(): void;
  /**
   * Seconds from the top to the end of the piece in between `id` as it was last begun, its tail rung out: the length of
   * what plays it, its recording or its score (step 33). Nothing if it was never begun, or while it is not yet known what
   * plays it.
   */
  interludeLength(id: string): number | undefined;
  /**
   * Stops all music. `fadeMs` is the length of the fade, ten seconds at most; without it, or with something that
   * is no number, the music is gone within a quarter of a second.
   */
  stopMusic(options?: { readonly fadeMs?: number }): void;
  /**
   * How loud a part of one piece is, from 0, silent, to 1, as mixed; what lies outside is taken as the nearer of
   * the two, and a level that is no number is ignored. It holds whenever that piece plays, until it is set
   * again; if the piece is playing now, the part comes in or goes out over a few seconds.
   */
  setPart(id: string, part: PartId, level: number): void;
  /**
   * Holds the music for a silence in which something is read. What plays fades to nothing within a second and
   * a half, a fade that was running and would have taken longer too, and nothing begins until `release()`. What
   * is asked for meanwhile is remembered as it is before sound is possible: the music, a rotation, a piece in
   * between, a stop. Asked for the piece that is held, `playMusic` and `playRotation` leave it at its bar. A
   * second hold changes nothing.
   */
  hold(): void;
  /**
   * Ends a hold. A moment later the piece that was held goes on from the bar it had reached, coming up from
   * silence over two seconds; a piece that had not begun begins as it is written. This holds for a piece in
   * between as for the music.
   *
   * A piece that was held while it rang out, or with less than eight seconds of its bars left, counted from the
   * beginning of the bar it was in, is over: it does not come back for a last chord. In a rotation the next
   * piece follows after the pause. A looped piece always goes on, in between as well. The pause of a rotation
   * does not run during a hold: what was left of it is waited out afterwards.
   */
  release(): void;
  /**
   * Sound has become possible: from now on pieces are started with `start`, beginning with what was asked for
   * before, or at the `release()` if the music is held.
   */
  open(start: Start): void;
}

/** Starts a piece on the instruments. Nothing comes back if there is no piece of that id. */
export type Start = (id: string, options: PlayOptions) => Playback | undefined;

export interface ProgramOptions {
  /**
   * Told which pieces are in use or may begin soon, whenever that changes, in the order in which they are
   * needed: the piece in between, the music (playing, waiting or held), and the next piece of a rotation whose
   * pause is too short to get a piece ready in, unless the rotation waits behind a piece in between. A piece
   * that has rung out and is not played again is not named. Whoever makes instruments ready ahead goes by this
   * list; an id in it may name no piece.
   */
  readonly expect?: (ids: readonly string[]) => void;
}

/** Seconds in which a piece fades when another takes its place. */
export const CHANGE_FADE = 1.2;
/** The share of a fade that is over when the next piece begins. */
export const FADE_OVER = 0.75;
/** Seconds from the beginning of a fade of that length to the beginning of the next piece: the breath between them. */
const breathOf = (seconds: number): number => seconds * FADE_OVER;
export const BREATH = breathOf(CHANGE_FADE);
/** Seconds in which a part comes in or goes out while its piece plays. */
export const PART_GLIDE = 2.5;
const QUICK = 0.25;
/** The longest fade of a stop, in seconds. The next piece waits for a fade, so a fade must not be endless. */
export const LONGEST_FADE = 10;
/** Seconds of silence between two pieces of a rotation when none are named, and the most there can be. */
export const PAUSE = 30;
export const LONGEST_PAUSE = 600;
/** Seconds in which everything fades for a hold. */
export const HOLD_FADE = 1.5;
/** Seconds of silence after a hold before the music is heard again: two holds in a row are one silence. */
export const RETURN = 0.6;
/** Seconds over which a piece that goes on in its middle after a hold comes up from silence. */
export const RISE = 2;
/**
 * A piece that is held, or set aside for a piece in between, with fewer seconds of its bars left than this is
 * over: it is not brought back for its last bar alone. The seconds are counted from the beginning of the bar it
 * is in, which is where it would go on.
 */
export const LAST = 8;
/**
 * A rotation whose pause is shorter than this many seconds names its next piece while one still plays. With a
 * longer pause the next piece is named when the pause begins: that is time enough to get it ready, and two
 * pieces are not kept ready side by side for minutes.
 */
export const SHORT_PAUSE = 10;

/** Pieces that are played in turn, and the seconds of silence between two of them. */
interface Rotation {
  readonly ids: readonly string[];
  readonly pause: number;
}

interface Main {
  readonly id: string;
  loop: boolean;
  /** Seconds into the piece at which it goes on after an interlude. */
  from: number;
  /** Seconds of silence still owed before it begins: the pause of a rotation, or what is left of it. */
  wait: number;
  /** Whether it has sounded in this turn and was set aside, for a piece in between or a hold: it goes on, it does not begin. */
  begun: boolean;
  playback: Playback | undefined;
  /** The rotation this piece is part of, and its place in the list; a piece by itself has none. */
  rotation: Rotation | undefined;
  at: number;
}

const playing = (playback: Playback | undefined): playback is Playback => playback !== undefined && !playback.stopped;
/** Begun and not over: its first bar has been heard. One that still waits out a breath or a pause is not sounding. */
const sounding = (playback: Playback | undefined): boolean => playing(playback) && playback.startsIn() <= 0;
/**
 * The bar line at which a piece that is set aside now goes on: the one of the bar it is in, or where the piece itself
 * says it goes on (a recording whose bars are not known goes on from where it is).
 */
const lineOf = (playback: Playback): number => playback.goesOnAt?.() ?? Math.max(0, ...playback.timeline.barTimes.filter((time) => time <= playback.position() + 1e-6));

/** A piece in between: where it goes on if it was held, and the sound of it while it plays. */
interface Aside {
  readonly id: string;
  readonly from: number;
  /** Whether it goes round and round until it is ended from outside. */
  loop: boolean;
  playback: Playback | undefined;
}

export function createProgram(options: ProgramOptions = {}): Program {
  let start: Start | undefined;
  /**
   * The music that was asked for with `playMusic` or `playRotation`, and where it goes on after an interlude. In
   * a rotation it is the piece whose turn it is.
   */
  let main: Main | undefined;
  /** The music that sounded last, of a rotation or not: a rotation does not follow it with the same piece. */
  let heard: string | undefined;
  /** The piece of a rotation that sounded last: a rotation that is asked for goes on after it. */
  let turned: string | undefined;
  /** Ids that were asked for and name no piece. A rotation passes them by. */
  const missing = new Set<string>();
  /** The piece in between. */
  let aside: Aside | undefined;
  /** The last playing of each piece in between, also once it is over: what it is long. */
  const lastAside = new Map<string, Playback>();
  /** Whether the music is held: nothing plays and nothing begins. */
  let held = false;
  /** The main piece, once it has rung out by itself and is not played again. */
  let over: Main | undefined;
  /** What was told last of the pieces that may begin soon. */
  let told = '';
  /** Pieces that were told to stop and can still be heard, each with the length of its fade. */
  let leaving: { readonly playback: Playback; length: number }[] = [];
  const levels = new Map<string, Map<PartId, number>>();

  const partsOf = (id: string): Partial<Record<PartId, number>> => Object.fromEntries(levels.get(id) ?? []);

  /** Tells a piece to fade. One that had not sounded yet is silent at once and is not waited for. */
  const leave = (playback: Playback | undefined, seconds: number): void => {
    if (!playing(playback)) return;
    playback.stop(seconds);
    const length = playback.fadeLeft();
    if (length > 0) leaving.push({ playback, length });
  };

  /** Seconds until every piece that is leaving has faded far enough for the next to begin. */
  const breath = (): number => {
    leaving = leaving.filter(({ playback }) => playback.fadeLeft() > 0);
    return Math.max(0, ...leaving.map(({ playback, length }) => breathOf(length) - (length - playback.fadeLeft())));
  };

  /**
   * The piece whose turn it is in a rotation after the place `at`: the next in the list that is there to be
   * played and is not `last`, the piece that sounded last. If that piece is the only one, it is the one again;
   * if the list has no piece at all, nothing. It begins after `wait` seconds of silence.
   */
  const turn = (rotation: Rotation, at: number, last: string | undefined, wait: number): Main | undefined => {
    let same: number | undefined;
    let other: number | undefined;
    for (let step = 1; step <= rotation.ids.length && other === undefined; step++) {
      const index = (at + step) % rotation.ids.length;
      const id = rotation.ids[index] as string;
      if (missing.has(id)) continue;
      if (id === last) same ??= index;
      else other = index;
    }
    const index = other ?? same;
    return index === undefined ? undefined : { id: rotation.ids[index] as string, loop: false, from: 0, wait, begun: false, playback: undefined, rotation, at: index };
  };

  /** Tells which pieces are in use or may begin soon, if that has changed. */
  const tell = (): void => {
    if (!options.expect) return;
    const music = main === over ? undefined : main;
    // Behind a piece in between the rotation stands still: its next piece is not near, however short its pause.
    const next = !aside && music?.rotation && music.rotation.pause < SHORT_PAUSE ? turn(music.rotation, music.at, music.id, 0)?.id : undefined;
    const ids = [...new Set([aside?.id, music?.id, next].filter((id): id is string => id !== undefined))];
    const key = ids.join('\n');
    if (key === told) return;
    told = key;
    options.expect(ids);
  };
  /** A call from outside, after which it is told what may begin soon. */
  const telling =
    <Args extends unknown[]>(act: (...args: Args) => void) =>
    (...args: Args): void => {
      act(...args);
      tell();
    };

  /** Whether anything of the main piece has sounded in its turn. */
  const begun = (of: Main): boolean => of.begun || sounding(of.playback);

  /** Writes down that the main piece has been heard: when it gives way to another, is stopped, or has rung out. */
  const note = (of: Main | undefined): void => {
    if (!of || !begun(of)) return;
    heard = of.id;
    if (of.rotation) turned = of.id;
  };

  /**
   * The piece with which a rotation begins when it is asked for: the one after its piece that sounded last, if
   * the list has that piece, and else the first.
   */
  const enter = (rotation: Rotation, wait: number): Main | undefined => turn(rotation, turned === undefined ? -1 : rotation.ids.indexOf(turned), heard, wait);

  /**
   * Begins the main piece, when the silence it still owes is over and every fade has gone far enough, and not
   * before `least` seconds. If it goes on in its middle it comes up over `rise` seconds. Nothing begins while
   * the music is held.
   */
  const beginMain = (least = 0, rise = 0): void => {
    if (!start || held) return;
    while (main) {
      const mine = main;
      mine.playback = start(mine.id, {
        loop: mine.loop,
        delay: Math.max(mine.wait, breath(), least),
        from: mine.from,
        rise: mine.from > 0 ? rise : 0,
        parts: partsOf(mine.id),
        onEnded: () => {
          // It has rung out. In a rotation the next piece follows after the pause, unless something else was asked for.
          if (main !== mine) return;
          heard = mine.id;
          if (mine.rotation) {
            turned = mine.id;
            main = turn(mine.rotation, mine.at, heard, mine.rotation.pause);
            beginMain();
          } else {
            over = mine;
          }
          tell();
        },
      });
      if (mine.playback || !mine.rotation) return;
      // No such piece: the rotation passes it by, now and from now on.
      missing.add(mine.id);
      main = turn(mine.rotation, mine.at, heard, mine.wait);
    }
  };

  /**
   * Starts a piece in between, at its top or where it was held. It says whether there is such a piece; if not,
   * nothing has changed.
   */
  const beginAside = (id: string, delay: number, loop: boolean, from = 0, rise = 0): boolean => {
    if (!start) return false;
    const wanted: Aside = { id, from, loop, playback: undefined };
    wanted.playback = start(id, {
      loop,
      delay,
      from,
      rise: from > 0 ? rise : 0,
      parts: partsOf(id),
      onEnded: () => {
        // It has rung out: what waits behind it begins, if anything does, unless something else was asked for
        // meanwhile.
        if (aside !== wanted) return;
        aside = undefined;
        beginMain();
        tell();
      },
    });
    if (!wanted.playback) return false;
    aside = wanted;
    lastAside.set(id, wanted.playback);
    return true;
  };

  /**
   * Lets the main piece fade within `seconds` and notes the bar line at which it goes on. With `last`, a piece
   * that is not looped and has fewer seconds of its bars left than that, from the bar line on, is over, as one
   * that rings out is.
   */
  const setMainAside = (seconds = CHANGE_FADE, last = 0): void => {
    if (!main) return;
    const playback = main.playback;
    if (!playing(playback)) {
      // A piece that is not looped and has ended by itself is not played a second time.
      if (playback && !main.loop && !main.rotation) main = undefined;
      return;
    }
    const line = lineOf(playback);
    if (playback.startsIn() > 0) {
      // Nothing of it is heard now. A piece of a rotation that had not begun keeps what is left of the pause
      // before it; one that only waited to go on owes nothing.
      main.wait = main.rotation && !main.begun ? playback.owes() : 0;
    } else if (playback.position() >= playback.timeline.length || (!main.loop && playback.timeline.length - line < last)) {
      // Its last bar was over and it was ringing out, or it was held or set aside in its last bars: it has been
      // heard, and is not begun again. In a rotation the next piece has its turn, after the pause.
      note(main);
      main = main.rotation ? turn(main.rotation, main.at, main.id, main.rotation.pause) : undefined;
    } else {
      main.from = line;
      main.wait = 0;
      main.begun = true;
    }
    leave(playback, seconds);
  };

  /** Lets the piece in between fade for a hold and notes the bar line at which it goes on. One that has only a few seconds of its bars left is over. */
  const holdAside = (): void => {
    const playback = aside?.playback;
    if (!aside || !playing(playback)) return;
    // One that still waited for a breath has not been heard: it keeps the place it was to begin at.
    const from = playback.startsIn() > 0 ? aside.from : lineOf(playback);
    const over = !aside.loop && playback.startsIn() <= 0 && playback.timeline.length - from < LAST;
    leave(playback, HOLD_FADE);
    aside = over ? undefined : { id: aside.id, from, loop: aside.loop, playback: undefined };
  };

  /** Begins what waits: a piece in between first, if there is such a piece, and else the music. */
  const resume = (least: number, rise: number): void => {
    const waiting = aside;
    aside = undefined;
    if (!waiting || !beginAside(waiting.id, Math.max(least, breath()), waiting.loop, waiting.from, rise)) beginMain(least, rise);
  };

  const endInterlude = (): void => {
    if (!aside) return;
    leave(aside.playback, CHANGE_FADE);
    aside = undefined;
    beginMain();
  };

  const program: Program = {
    playMusic(id, options) {
      const loop = options?.loop ?? false;
      if (main?.id === id && (aside || held)) {
        // It waits, behind a piece in between or for the end of a hold, and goes on where it was.
        main.loop = loop;
        main.rotation = undefined;
        main.wait = 0;
        endInterlude();
        return;
      }
      if (main?.id === id && playing(main.playback)) {
        const playback = main.playback;
        // A piece of a rotation that still waits out its pause is not playing yet. Asked for by name, it is begun
        // now, below: the pause belonged to the rotation. One that has sounded and only waits to go on, after a
        // piece in between or a hold, is in the middle of its turn: it stays at its bar.
        const pauses = main.rotation !== undefined && !main.begun && playback.startsIn() > 0;
        // A piece that rings out cannot go round any more. Asked for as a loop now, it is begun again below.
        const ringsOut = playback.position() >= playback.timeline.length;
        if (!pauses && (!loop || !ringsOut)) {
          main.loop = loop;
          main.rotation = undefined;
          playback.setLoop(loop);
          return;
        }
      }
      leave(aside?.playback, CHANGE_FADE);
      aside = undefined;
      note(main);
      leave(main?.playback, CHANGE_FADE);
      main = { id, loop, from: 0, wait: 0, begun: false, playback: undefined, rotation: undefined, at: -1 };
      beginMain();
    },
    playRotation(ids, options) {
      const first = ids[0];
      if (first === undefined) return;
      const asked = options?.pauseMs;
      const rotation: Rotation = { ids: [...ids], pause: asked !== undefined && Number.isFinite(asked) ? Math.min(LONGEST_PAUSE, Math.max(0, asked) / 1000) : PAUSE };
      // The piece whose turn it is stays if the new list has it: playing, waiting behind a piece in between,
      // held, or waiting for sound to become possible. Only a piece that sounded last and waits to come round
      // again, because it was alone, gives way when the new list has another: it is not heard twice running.
      const mine = main;
      const again = mine !== undefined && mine.id === heard && !begun(mine) && rotation.ids.some((id) => id !== mine.id && !missing.has(id));
      if (main && !again && rotation.ids.includes(main.id) && (aside || held || !start || playing(main.playback))) {
        main.rotation = rotation;
        main.at = rotation.ids.indexOf(main.id);
        if (main.loop) {
          main.loop = false;
          main.playback?.setLoop(false);
        }
        return;
      }
      // Another piece takes its place. It waits out the silence the rotation still owes: what is left of a pause,
      // if the piece before had not begun (it waited out the pause, or waits behind a piece in between or for
      // the end of a hold), and the whole pause if the piece before was ringing out, its last bar over.
      const before = main?.playback;
      let owed = 0;
      if (main && (aside || held)) owed = main.wait;
      else if (main?.rotation && playing(before)) {
        if (before.startsIn() > 0) owed = before.owes();
        else if (before.position() >= before.timeline.length) owed = rotation.pause;
      }
      note(main);
      const next = enter(rotation, owed);
      if (aside) {
        // A piece in between plays on; the rotation takes the place of the music that waits behind it.
        main = next;
        return;
      }
      leave(main?.playback, CHANGE_FADE);
      main = next;
      beginMain();
    },
    playInterlude(id, options) {
      const loop = options?.loop ?? false;
      if (loop && aside?.id === id) {
        // It is the piece in between already. One that waits, for sound or for the end of a hold, stays at its
        // bar; one that plays goes round from now on. Only one that rings out cannot, and is begun again below.
        const playback = aside.playback;
        if (!playing(playback)) {
          if (!start || held) {
            aside.loop = true;
            return;
          }
        } else if (playback.position() < playback.timeline.length) {
          aside.loop = true;
          playback.setLoop(true);
          return;
        }
      }
      if (!start || held) {
        // No sound yet, or the music is held: it is remembered, and played first when there may be sound.
        aside = { id, from: 0, loop, playback: undefined };
        return;
      }
      // It is started before anything is told to fade, so that an id that names no piece changes nothing. What
      // plays now will fade for it: it begins a breath later, or later still if a longer fade is running.
      const before = aside;
      // Only what is heard has to fade first; a piece that still waits out a pause is silent at once.
      const fades = sounding(before ? before.playback : main?.playback);
      if (!beginAside(id, Math.max(fades ? BREATH : 0, breath()), loop)) return;
      if (before) leave(before.playback, CHANGE_FADE);
      else setMainAside(CHANGE_FADE, LAST);
    },
    endInterlude,
    stopMusic(options) {
      const asked = options?.fadeMs;
      const seconds = asked !== undefined && Number.isFinite(asked) ? Math.min(LONGEST_FADE, Math.max(0, asked) / 1000) : QUICK;
      // What was heard is remembered: a rotation that is asked for after the stop goes on with another piece.
      note(main);
      leave(aside?.playback, seconds);
      leave(main?.playback, seconds);
      aside = undefined;
      main = undefined;
    },
    setPart(id, part, level) {
      if (!Number.isFinite(level)) return;
      const set = Math.min(1, Math.max(0, level));
      const of = levels.get(id) ?? new Map<PartId, number>();
      levels.set(id, of);
      of.set(part, set);
      for (const current of [main, aside]) {
        if (current?.id === id && playing(current.playback)) current.playback.setPart(part, set, PART_GLIDE);
      }
    },
    hold() {
      if (held) return;
      held = true;
      // A fade that is running is not left to run into the silence.
      for (const fading of leaving) {
        if (fading.playback.fadeLeft() <= HOLD_FADE) continue;
        fading.playback.stop(HOLD_FADE);
        fading.length = fading.playback.fadeLeft();
      }
      if (aside) holdAside();
      else setMainAside(HOLD_FADE, LAST);
    },
    release() {
      if (!held) return;
      held = false;
      if (start) resume(RETURN, RISE);
    },
    interludeLength: (id) => lastAside.get(id)?.length?.(),
    open(starter) {
      if (start) return;
      start = starter;
      // What was asked for before. If the music is held, it waits for the release.
      if (!held) resume(0, 0);
    },
  };
  return {
    ...program,
    playMusic: telling(program.playMusic),
    playRotation: telling(program.playRotation),
    playInterlude: telling(program.playInterlude),
    endInterlude: telling(program.endInterlude),
    stopMusic: telling(program.stopMusic),
    hold: telling(program.hold),
    release: telling(program.release),
    open: telling(program.open),
  };
}
