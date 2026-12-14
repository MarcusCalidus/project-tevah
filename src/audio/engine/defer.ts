import type { PartId } from '../music/score.ts';
import type { Timeline } from '../music/timeline.ts';
import type { Clock, PlayOptions, Playback } from './transport.ts';

/**
 * A piece that waits a moment to know what plays it (step 33): its recording, if that is unpacked in time, or else its
 * synthesized score. The choice is made once, before anything of the piece is heard, and never changes within one
 * playing. While it waits the piece is silent and answers the program as a piece that has not begun: it owes its delay,
 * it begins at the latest after the wait, and stopping it is silent. Then it is the piece that was chosen, begun with
 * what is left of its delay and with everything the program has asked of it meanwhile. Nothing here touches the Web
 * Audio API.
 */

/** What begins the piece once it is known what plays it. */
export type Begin = (options: PlayOptions) => Playback;

/** How often the choice is looked for while the piece waits, in milliseconds. */
const LOOK_MS = 100;
/** Seconds between the call and the first sound, as the players have it. */
const LEAD = 0.12;
/**
 * Seconds before the end of the wait at which the choice is made for good: time to set the piece up and begin it, also
 * when the answer is only looked for with the next look.
 */
export const CHOOSE_BY = 0.4;

/**
 * Waits up to `patience` seconds beyond the delay in `options` for `choose` to answer (`now`: it must answer), and then
 * begins what it answered with. `timeline` is what the piece is known by while it waits.
 */
export function waitFor(clock: Clock, patience: number, choose: (now: boolean) => Begin | undefined, timeline: Timeline, options: PlayOptions = {}): Playback {
  const delay = Math.max(0, options.delay !== undefined && Number.isFinite(options.delay) ? options.delay : 0);
  const asked = clock.currentTime;
  /** The earliest moment its first sound may come, and the latest, after the wait. */
  const earliest = asked + LEAD + delay;
  const latest = earliest + Math.max(0, patience);
  let loop = options.loop ?? false;
  const parts: Partial<Record<PartId, number>> = { ...options.parts };
  let chosen: Playback | undefined;
  let stopped = false;

  const look = (): void => {
    if (chosen || stopped) return;
    if (clock.state === 'closed') {
      stopped = true;
      globalThis.clearInterval(timer);
      return;
    }
    const begin = choose(clock.currentTime >= latest - CHOOSE_BY);
    if (!begin) return;
    globalThis.clearInterval(timer);
    // What is left of the silence it owes; the wait itself is not added.
    chosen = begin({ ...options, loop, parts, delay: Math.max(0, earliest - LEAD - clock.currentTime) });
  };
  const timer = globalThis.setInterval(look, LOOK_MS);
  look();

  return {
    get timeline() {
      return chosen?.timeline ?? timeline;
    },
    position: () => chosen?.position() ?? options.from ?? 0,
    length: () => chosen?.length?.(),
    goesOnAt() {
      if (!chosen) return options.from ?? 0;
      const inner = chosen;
      return inner.goesOnAt?.() ?? Math.max(0, ...inner.timeline.barTimes.filter((time) => time <= inner.position() + 1e-6));
    },
    setPart(part, level, seconds) {
      if (chosen) chosen.setPart(part, level, seconds);
      else if (Number.isFinite(level)) parts[part] = Math.max(0, level);
    },
    setLoop(value) {
      loop = value;
      chosen?.setLoop(value);
    },
    stop(seconds) {
      if (chosen) {
        chosen.stop(seconds);
        return;
      }
      // Nothing of it has been heard: it is silent at once.
      stopped = true;
      globalThis.clearInterval(timer);
    },
    get stopped() {
      return chosen ? chosen.stopped : stopped;
    },
    fadeLeft: () => chosen?.fadeLeft() ?? 0,
    startsIn: () => (chosen ? chosen.startsIn() : stopped ? 0 : Math.max(0, latest - clock.currentTime)),
    owes: () => (chosen ? chosen.owes() : stopped ? 0 : Math.max(0, earliest - clock.currentTime)),
  };
}
