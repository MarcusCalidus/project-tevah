import { deviceFacts } from '../../render/device.ts';
import { isPhoneFacts } from '../../render/quality.ts';
import { SWITCH_HOOK, keyWakes } from './index.ts';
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
      const heard = (event: Event): void => {
        // A key that only moves the focus or modifies another key is no gesture for the sound (`QUIET_KEYS`).
        if (event instanceof KeyboardEvent && !keyWakes(event.key)) return;
        listener(event.target instanceof Element && event.target.closest(SWITCH_HOOK) !== null);
      };
      for (const name of GESTURES) window.addEventListener(name, heard, { capture: true, passive: true });
      return () => {
        for (const name of GESTURES) window.removeEventListener(name, heard, { capture: true });
      };
    },
    after(run, ms) {
      const id = window.setTimeout(run, ms);
      return () => window.clearTimeout(id);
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
    now: () => performance.now(),
  };
}

/** A phone (decision 113): the same reading as the map's quality level (`isPhoneFacts`). */
export function isPhone(): boolean {
  return isPhoneFacts(deviceFacts(null));
}

/** The gigabytes of memory the browser reports (`navigator.deviceMemory`, rounded by it), or nothing where it reports none. */
export function deviceMemoryGb(): number | undefined {
  const memory = deviceFacts(null).memory;
  return memory > 0 ? memory : undefined;
}
