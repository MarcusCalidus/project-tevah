import { deviceFacts } from '../../render/device.ts';
import type { SoundHost } from './index.ts';

/**
 * Every kind of tap, click and key press: a touch screen lets sound begin from `touchend` and `click` (iPhone, iPad), a
 * mouse from `pointerdown`, a keyboard from `keydown`. The engine takes any of them again, and does nothing when it is awake.
 */
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;

/** The page's own gestures, visibility and clock. */
export function browserHost(): SoundHost {
  return {
    gestures(listener) {
      for (const name of GESTURES) window.addEventListener(name, listener, { capture: true, passive: true });
      return () => {
        for (const name of GESTURES) window.removeEventListener(name, listener, { capture: true });
      };
    },
    visibility(listener) {
      const change = (): void => listener(document.visibilityState === 'hidden');
      document.addEventListener('visibilitychange', change);
      return () => document.removeEventListener('visibilitychange', change);
    },
    every(run, ms) {
      const id = window.setInterval(run, ms);
      return () => window.clearInterval(id);
    },
  };
}

/**
 * A phone, held in the hand: a touch screen whose shorter side is under 600 CSS pixels (the same reading as the
 * map's quality level, `guessQuality`). An iPad in Slide Over has a narrow window on a wide screen and is no phone.
 */
export function isPhone(): boolean {
  const facts = deviceFacts(null);
  return facts.coarsePointer && facts.shortSide < 600;
}
