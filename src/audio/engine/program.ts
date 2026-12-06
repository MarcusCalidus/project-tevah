import type { PartId } from '../music/score.ts';
import type { PlayOptions, Playback } from './transport.ts';

/**
 * Which piece of music plays, which one waits, and how one gives way to the next. Nothing here touches the Web
 * Audio API: a piece is started through a function that is handed in, so that all of this can be tested without
 * a browser.
 *
 * Two pieces never sound together. The pieces have homes and paces of their own, and one laid over the other
 * would clash; so the piece before fades out, and the next begins after a breath.
 */
export interface Program {
  /**
   * Plays a piece and lets the one before fade. Asked for the piece that is already playing, it changes nothing
   * but the loop. Asked for the piece that waits behind an interlude, it ends the interlude.
   */
  playMusic(id: string, options?: { readonly loop?: boolean }): void;
  /**
   * Plays a piece once in between. The music that was playing fades and waits; when the piece has rung out, or
   * when `endInterlude()` is called, that music goes on from the bar it had reached.
   */
  playInterlude(id: string): void;
  endInterlude(): void;
  /** Stops all music. `fadeMs` is the length of the fade; without it the music is gone within a quarter of a second. */
  stopMusic(options?: { readonly fadeMs?: number }): void;
  /**
   * How loud a part of one piece is: 1 is as mixed, 0 is silent. It holds whenever that piece plays, until it is
   * set again; if the piece is playing now, the part comes in or goes out over a few seconds.
   */
  setPart(id: string, part: PartId, level: number): void;
  /** Sound has become possible: from now on pieces are started with `start`, beginning with what was asked for before. */
  open(start: Start): void;
}

/** Starts a piece on the instruments. Nothing comes back if there is no piece of that id. */
export type Start = (id: string, options: PlayOptions) => Playback | undefined;

/** Seconds in which a piece fades when another takes its place, and the breath before that one begins. */
export const CHANGE_FADE = 1.2;
export const BREATH = 0.9;
/** Seconds in which a part comes in or goes out while its piece plays. */
export const PART_GLIDE = 2.5;
const QUICK = 0.25;

const playing = (playback: Playback | undefined): playback is Playback => playback !== undefined && !playback.stopped;

export function createProgram(): Program {
  let start: Start | undefined;
  /** The music that was asked for with `playMusic`, and where it goes on after an interlude. */
  let main: { readonly id: string; loop: boolean; from: number; playback: Playback | undefined } | undefined;
  /** The piece in between. */
  let aside: { readonly id: string; playback: Playback | undefined } | undefined;
  const levels = new Map<string, Map<PartId, number>>();

  const partsOf = (id: string): Partial<Record<PartId, number>> => Object.fromEntries(levels.get(id) ?? []);

  const beginMain = (delay: number): void => {
    if (!start || !main) return;
    main.playback = start(main.id, { loop: main.loop, delay, from: main.from, parts: partsOf(main.id) });
  };

  const beginAside = (delay: number): void => {
    if (!start || !aside) return;
    const wanted = aside;
    wanted.playback = start(wanted.id, {
      delay,
      parts: partsOf(wanted.id),
      onEnded: () => {
        // It has rung out: the music that waited goes on, unless something else was asked for meanwhile.
        if (aside !== wanted) return;
        aside = undefined;
        beginMain(0);
      },
    });
    if (!wanted.playback) {
      // No such piece: nothing is played in between, and the music goes on.
      aside = undefined;
      beginMain(delay);
    }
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
      playback.stop(CHANGE_FADE);
    } else if (playback && !main.loop) {
      // A piece that is not looped and has ended by itself is not played a second time.
      main = undefined;
    }
  };

  const endInterlude = (): void => {
    if (!aside) return;
    const heard = playing(aside.playback);
    aside.playback?.stop(CHANGE_FADE);
    aside = undefined;
    beginMain(heard ? BREATH : 0);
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
        main.loop = loop;
        main.playback.setLoop(loop);
        return;
      }
      const heard = playing(main?.playback) || playing(aside?.playback);
      aside?.playback?.stop(CHANGE_FADE);
      aside = undefined;
      main?.playback?.stop(CHANGE_FADE);
      main = { id, loop, from: 0, playback: undefined };
      beginMain(heard ? BREATH : 0);
    },
    playInterlude(id) {
      const heard = playing(main?.playback) || playing(aside?.playback);
      if (aside) aside.playback?.stop(CHANGE_FADE);
      else setMainAside();
      aside = { id, playback: undefined };
      beginAside(heard ? BREATH : 0);
    },
    endInterlude,
    stopMusic(options) {
      const seconds = options?.fadeMs === undefined ? QUICK : Math.max(0, options.fadeMs) / 1000;
      aside?.playback?.stop(seconds);
      main?.playback?.stop(seconds);
      aside = undefined;
      main = undefined;
    },
    setPart(id, part, level) {
      const of = levels.get(id) ?? new Map<PartId, number>();
      levels.set(id, of);
      of.set(part, Math.max(0, level));
      for (const current of [main, aside]) {
        if (current?.id === id && playing(current.playback)) current.playback.setPart(part, level, PART_GLIDE);
      }
    },
    open(starter) {
      if (start) return;
      start = starter;
      if (aside) beginAside(0);
      else beginMain(0);
    },
  };
}
