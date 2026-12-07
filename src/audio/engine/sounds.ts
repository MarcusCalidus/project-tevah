import type { Start } from './program.ts';
import type { Playback } from './transport.ts';

/**
 * The short sounds of the game: each is played at once, over whatever music is playing, and is over by itself.
 * Nothing here touches the Web Audio API: a sound is started through a function that is handed in.
 */
export interface Sounds {
  /**
   * Plays a short sound. Asked for the same sound twice in the same moment (two events for one tap), it plays it
   * once. Before sound is possible it does nothing, and nothing is kept for later: a tick for a tap that is long
   * past would mean nothing.
   */
  play(id: string): void;
  /**
   * A silence in which something is read: the sounds that are heard fade within `seconds`, and none is played
   * until `release()`. Nothing is kept for later.
   */
  hold(seconds: number): void;
  release(): void;
  /** Sound has become possible: from now on sounds are started with `start`. */
  open(start: Start): void;
}

/** Seconds into a sound before which the same sound is not begun again. */
export const SAME_AGAIN = 0.05;
/** How many sounds may sound at once. When one more is asked for, the oldest gives way. */
export const AT_ONCE = 6;
const GIVE_WAY = 0.06;

export function createSounds(): Sounds {
  let start: Start | undefined;
  let sounding: { readonly id: string; readonly playback: Playback }[] = [];
  let held = false;

  return {
    play(id) {
      if (!start || held) return;
      sounding = sounding.filter(({ playback }) => !playback.stopped);
      if (sounding.some((other) => other.id === id && other.playback.position() < SAME_AGAIN)) return;
      const playback = start(id, {});
      if (!playback) return;
      sounding.push({ id, playback });
      while (sounding.length > AT_ONCE) sounding.shift()?.playback.stop(GIVE_WAY);
    },
    hold(seconds) {
      held = true;
      for (const { playback } of sounding) playback.stop(seconds);
      sounding = [];
    },
    release() {
      held = false;
    },
    open(starter) {
      start ??= starter;
    },
  };
}
