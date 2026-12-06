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
   * Asked for the piece that waits behind an interlude, it ends the interlude.
   */
  playMusic(id: string, options?: { readonly loop?: boolean }): void;
  /**
   * Plays a piece once in between. The music that was playing fades and waits; when the piece has rung out, or
   * when `endInterlude()` is called, that music goes on from the bar it had reached. An id that names no piece
   * changes nothing: the music plays on.
   */
  playInterlude(id: string): void;
  endInterlude(): void;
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
  /** Sound has become possible: from now on pieces are started with `start`, beginning with what was asked for before. */
  open(start: Start): void;
}

/** Starts a piece on the instruments. Nothing comes back if there is no piece of that id. */
export type Start = (id: string, options: PlayOptions) => Playback | undefined;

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

const playing = (playback: Playback | undefined): playback is Playback => playback !== undefined && !playback.stopped;

export function createProgram(): Program {
  let start: Start | undefined;
  /** The music that was asked for with `playMusic`, and where it goes on after an interlude. */
  let main: { readonly id: string; loop: boolean; from: number; playback: Playback | undefined } | undefined;
  /** The piece in between. */
  let aside: { readonly id: string; playback: Playback | undefined } | undefined;
  /** Pieces that were told to stop and can still be heard, each with the length of its fade. */
  let leaving: { readonly playback: Playback; readonly length: number }[] = [];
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

  const beginMain = (): void => {
    if (!start || !main) return;
    main.playback = start(main.id, { loop: main.loop, delay: breath(), from: main.from, parts: partsOf(main.id) });
  };

  /** Starts a piece in between. It says whether there is such a piece; if not, nothing has changed. */
  const beginAside = (id: string, delay: number): boolean => {
    if (!start) return false;
    const wanted: { readonly id: string; playback: Playback | undefined } = { id, playback: undefined };
    wanted.playback = start(id, {
      delay,
      parts: partsOf(id),
      onEnded: () => {
        // It has rung out: the music that waited goes on, unless something else was asked for meanwhile.
        if (aside !== wanted) return;
        aside = undefined;
        beginMain();
      },
    });
    if (!wanted.playback) return false;
    aside = wanted;
    return true;
  };

  /** Lets the main piece fade and notes the bar line at which it goes on. */
  const setMainAside = (): void => {
    if (!main) return;
    const playback = main.playback;
    if (playing(playback)) {
      const at = playback.position();
      if (at >= playback.timeline.length) {
        // Its last bar was over and it was ringing out: it has been heard, and is not begun again.
        main = undefined;
      } else {
        main.from = Math.max(0, ...playback.timeline.barTimes.filter((time) => time <= at + 1e-6));
      }
      leave(playback, CHANGE_FADE);
    } else if (playback && !main.loop) {
      // A piece that is not looped and has ended by itself is not played a second time.
      main = undefined;
    }
  };

  const endInterlude = (): void => {
    if (!aside) return;
    leave(aside.playback, CHANGE_FADE);
    aside = undefined;
    beginMain();
  };

  return {
    playMusic(id, options) {
      const loop = options?.loop ?? false;
      if (main?.id === id && aside) {
        main.loop = loop;
        endInterlude();
        return;
      }
      if (main?.id === id && playing(main.playback)) {
        // A piece that rings out cannot go round any more. Asked for as a loop now, it is begun again below.
        const ringsOut = main.playback.position() >= main.playback.timeline.length;
        if (!loop || !ringsOut) {
          main.loop = loop;
          main.playback.setLoop(loop);
          return;
        }
      }
      leave(aside?.playback, CHANGE_FADE);
      aside = undefined;
      leave(main?.playback, CHANGE_FADE);
      main = { id, loop, from: 0, playback: undefined };
      beginMain();
    },
    playInterlude(id) {
      if (!start) {
        // No sound yet: it is remembered, and played first when sound becomes possible.
        aside = { id, playback: undefined };
        return;
      }
      // It is started before anything is told to fade, so that an id that names no piece changes nothing. What
      // plays now will fade for it: it begins a breath later, or later still if a longer fade is running.
      const before = aside;
      const fades = playing(before ? before.playback : main?.playback);
      if (!beginAside(id, Math.max(fades ? BREATH : 0, breath()))) return;
      if (before) leave(before.playback, CHANGE_FADE);
      else setMainAside();
    },
    endInterlude,
    stopMusic(options) {
      const asked = options?.fadeMs;
      const seconds = asked !== undefined && Number.isFinite(asked) ? Math.min(LONGEST_FADE, Math.max(0, asked) / 1000) : QUICK;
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
    open(starter) {
      if (start) return;
      start = starter;
      // What was asked for before: a piece in between first, if there is such a piece, and else the music.
      const waiting = aside;
      aside = undefined;
      if (!waiting || !beginAside(waiting.id, 0)) beginMain();
    },
  };
}
