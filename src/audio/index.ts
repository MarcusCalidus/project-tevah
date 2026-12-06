import { entryOf } from './catalog.ts';
import { createMixer } from './engine/mixer.ts';
import type { Mixer } from './engine/mixer.ts';
import { play } from './engine/player.ts';
import { createProgram } from './engine/program.ts';
import type { Start } from './engine/program.ts';
import type { PartId } from './music/score.ts';
import { buildTimeline } from './music/timeline.ts';
import type { Timeline } from './music/timeline.ts';

/**
 * The game's sound, all of it synthesized with the Web Audio API when the game runs: no audio file is loaded
 * (CONTRIBUTING section 4, decision 30).
 *
 *   dsp/        sound computed sample by sample, with no browser in it: the plucked string, the drum strokes, the room
 *   music/      how a piece is written down, the pieces, and their turning into timed events
 *   engine/     the Web Audio side: mixer with room and limiter, the instruments, and the player, which keeps
 *               time by the audio clock; `program.ts` decides which piece plays and how one gives way to the next
 *               (`transport.ts`, `program.ts` and `ensemble-kinds.ts` are free of Web Audio, for the tests)
 *   catalog.ts  everything the game can play, by id
 *   audition/   a page for development only, to listen to every track and sound; it is not part of the build
 *
 * This file is what the controller uses.
 */
export { CATALOG } from './catalog.ts';
export type { CatalogEntry } from './catalog.ts';

export interface Audio {
  /**
   * Call this from the player's first tap, click or key press. Nothing sounds before it: a browser lets a page
   * make sound only after such a gesture, and the game stays silent until then on purpose. Music that was asked
   * for earlier starts now. It may be called again on any later gesture: it wakes the sound if it was put to
   * sleep (a call on a phone) or if the browser did not let it wake the first time, and otherwise does nothing.
   */
  unlock(): Promise<void>;
  /**
   * Plays a piece of music from the catalog. The piece before fades out, and this one begins when that fade is
   * nearly over: two pieces are never heard side by side, also not after `stopMusic()`. Asked for the piece that
   * is already playing, it changes nothing but the loop.
   */
  playMusic(id: string, options?: { readonly loop?: boolean }): void;
  /**
   * Plays a piece once in between. The music that was playing fades and waits; when the piece has rung out, or
   * when `endInterlude()` is called, or when `playMusic` asks for the waiting piece, that music goes on from the
   * bar it had reached. An id that is not in the catalog changes nothing.
   */
  playInterlude(id: string): void;
  endInterlude(): void;
  /**
   * Stops all music. `fadeMs` is the length of the fade, ten seconds at most; without it the music is gone
   * within a quarter of a second.
   */
  stopMusic(options?: { readonly fadeMs?: number }): void;
  /**
   * How loud one part of one piece is, from 0, silent, to 1, as mixed. It holds whenever that piece plays, until
   * it is set again; in the piece that is playing, the part comes in or goes out over a few seconds.
   */
  setPart(id: string, part: PartId, level: number): void;
  /** 0 to 1. */
  setVolume(volume: number): void;
  /** For a hidden page: stops the audio clock, and starts it again. */
  pause(): Promise<void>;
  resume(): Promise<void>;
}

/**
 * The sound of the game. It plays through an AudioContext only: no audio element and no audio session setting,
 * so an iPhone or iPad in Silent Mode stays silent (CONTRIBUTING section 4).
 */
export function createAudio(): Audio {
  // Not only 'suspended': Safari on iPhone and iPad calls it 'interrupted' after a call or an alarm.
  const asleep = (context: AudioContext): boolean => context.state !== 'running' && context.state !== 'closed';

  let context: AudioContext | undefined;
  let mixer: Mixer | undefined;
  let volume = 1;
  const program = createProgram();
  const timelines = new Map<string, Timeline>();

  const start: Start = (id, options) => {
    const entry = entryOf(id);
    if (!mixer || !entry) return undefined;
    const timeline = timelines.get(id) ?? buildTimeline(entry.piece);
    timelines.set(id, timeline);
    return play(mixer, timeline, options);
  };

  return {
    async unlock() {
      if (!context) {
        context = new AudioContext();
        mixer = createMixer(context);
        mixer.setVolume(volume);
        // The music is begun before the context is awake: it goes by the context's clock and waits with it. If
        // the browser does not wake the context now, the next gesture does, and the music is there.
        program.open(start);
      }
      if (asleep(context)) await context.resume();
    },
    playMusic: program.playMusic,
    playInterlude: program.playInterlude,
    endInterlude: program.endInterlude,
    stopMusic: program.stopMusic,
    setPart: program.setPart,
    setVolume(value) {
      volume = value;
      mixer?.setVolume(value);
    },
    async pause() {
      if (context?.state === 'running') await context.suspend();
    },
    async resume() {
      if (context && asleep(context)) await context.resume();
    },
  };
}
