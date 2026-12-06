import { entryOf } from './catalog.ts';
import { createMixer } from './engine/mixer.ts';
import type { Mixer } from './engine/mixer.ts';
import { play } from './engine/player.ts';
import type { Playback } from './engine/player.ts';
import { buildTimeline } from './music/timeline.ts';

/**
 * The game's sound, all of it synthesized with the Web Audio API when the game runs: no audio file is loaded
 * (CONTRIBUTING section 4, decision 30).
 *
 *   dsp/        sound computed sample by sample, with no browser in it: the plucked string, the drum strokes, the room
 *   music/      how a piece is written down, the pieces, and their turning into timed events
 *   engine/     the Web Audio side: mixer with room and limiter, the instruments, and the player, which keeps
 *               time by the audio clock (`transport.ts` and `ensemble-kinds.ts` are free of Web Audio, for the tests)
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
   * for earlier starts now.
   */
  unlock(): Promise<void>;
  /** Plays a piece of music from the catalog and stops the one before. */
  playMusic(id: string, options?: { readonly loop?: boolean }): void;
  stopMusic(): void;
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
  let music: Playback | undefined;
  let wanted: { id: string; loop: boolean } | undefined;
  let volume = 1;

  const start = (): void => {
    if (!mixer || !wanted) return;
    const entry = entryOf(wanted.id);
    music?.stop();
    music = entry ? play(mixer, buildTimeline(entry.piece), { loop: wanted.loop }) : undefined;
  };

  return {
    async unlock() {
      if (!context) {
        context = new AudioContext();
        mixer = createMixer(context);
        mixer.setVolume(volume);
        await context.resume();
        start();
      } else if (asleep(context)) {
        await context.resume();
      }
    },
    playMusic(id, options) {
      wanted = { id, loop: options?.loop ?? false };
      start();
    },
    stopMusic() {
      wanted = undefined;
      music?.stop();
      music = undefined;
    },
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
