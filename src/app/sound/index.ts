import { VOLUME_SETTLED_S } from './engine.ts';
import type { AmbientFiles, Engine, RecordedState } from './engine.ts';
import { CLOSING_PANEL, PIECES, cueOf } from './situation.ts';
import type { SoundSituation } from './situation.ts';
import { createSeam } from './recorded.ts';
import type { SceneSource } from './scene.ts';

export type { SoundSituation } from './situation.ts';

/** What the page lets the sound listen to; the browser's own (`browser.ts`), or a stand-in in a test. */
export interface SoundHost {
  /**
   * Every tap, click and key press of the player; returns the way to stop listening. The listener is told whether the
   * gesture lands on the sound switch (`SWITCH_HOOK`): the switch's own handler decides what that gesture does.
   */
  gestures(listener: (onSwitch: boolean) => void): () => void;
  /** Calls the function once after `ms` milliseconds; returns the way to cancel it. */
  after(run: () => void, ms: number): () => void;
  /** The page is hidden, or shown again. */
  visibility(listener: (hidden: boolean) => void): () => void;
  /** Calls the function every `ms` milliseconds; returns the way to stop. */
  every(run: () => void, ms: number): () => void;
}

export interface SoundOptions {
  /** The one audio object of the game (made by `createAudio()` in `src/audio`). */
  readonly audio: Engine;
  readonly host: SoundHost;
  /** The sound is on (the stored option, on by default for a new player: decision 94). */
  readonly enabled: boolean;
  /** Stores the choice with the options. */
  readonly store: (on: boolean) => void;
  /** A phone (decision 113): it gets no recorded layers for now. */
  readonly phone: boolean;
  /** Makes the ambient recordings and starts their fetch; called once, at once, and never on a phone. */
  readonly ambience: () => AmbientFiles;
  /** What the map has in view, read a few times a second while it is. */
  readonly scene: SceneSource;
}

/** The sound the game controls: what the interface reports, and the player's switch. */
export interface Sound {
  /** What is on the screen now; called on every change of it. */
  situation(situation: SoundSituation): void;
  enabled(): boolean;
  /** The player's switch: turns the sound on or off, and stores the choice. */
  setEnabled(on: boolean): void;
  /** Whether recorded instruments are in use (for a switch for them, when there is one). */
  recorded(): RecordedState;
  dispose(): void;
}

/** How often the map's view is read while the map is in view. */
export const SCENE_EVERY_MS = 250;
/**
 * Keys that only move the focus or modify another key. They do not wake the sound: a keyboard player reaches the switch
 * with Tab (it is several stops in), and the title theme must not sound the whole way there, nor a context be made for a
 * player who means to turn the sound off.
 */
export const QUIET_KEYS: readonly string[] = ['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock'];
/** Whether a key press wakes the sound: every key but the quiet ones. */
export const keyWakes = (key: string): boolean => !QUIET_KEYS.includes(key);

/** The one stable hook on the interface's sound switch (set by the title screen): a gesture on it is left to the switch. */
export const SWITCH_HOOK = '[data-role="sound"]';
/** The fade when the music stops for a failed season. */
export const FADE_OUT_MS = 1500;

/**
 * The controller's side of the sound (docs/development.md, "Sound engine"). It decides, from what the interface says is
 * on the screen, which piece plays (decision 92), when the sound is held under an instruction panel (decision 93)
 * and what the ambience hears; it unlocks the engine at the player's taps, and does nothing before the first one.
 */
export function createSound(options: SoundOptions): Sound {
  const { audio, host } = options;
  let on = options.enabled;
  audio.setVolume(on ? 1 : 0);

  if (!options.phone) audio.useAmbience(options.ambience());
  const seam = createSeam(audio);
  seam.start();

  // ------------------------------------------------------------ The gesture, the page's visibility

  /** The page is hidden: nothing is told to the engine then. */
  let hidden = false;
  /** The clock's stop that waits for the volume to have fallen. */
  let resting: (() => void) | undefined;
  const cancelRest = (): void => {
    resting?.();
    resting = undefined;
  };
  // A gesture on the switch is the switch's own to handle (`setEnabled` unlocks only if the result is on): a player whose
  // first act is to turn the sound off gets no audio context at all.
  const wake = (onSwitch: boolean): void => {
    if (on && !onSwitch) audio.unlock().catch(() => undefined);
  };
  const stopGestures = host.gestures(wake);
  const stopVisibility = host.visibility((now) => {
    hidden = now;
    if (hidden) {
      cancelRest();
      audio.pause().catch(() => undefined);
    }
    else {
      if (on) audio.resume().catch(() => undefined);
      if (mapIn) tellScene();
    }
  });

  // ------------------------------------------------------------ What plays

  type Base = NonNullable<ReturnType<typeof cueOf>['base']>;
  let base: Base | null | undefined;
  let interlude: string | null = null;
  /** The opening was asked for in this opening of a game; it is never begun again (it is let go of when a title comes). */
  let openingAsked = false;
  /** The closing's last panel (`instruction.did_so`) has been shown: from when it is gone the finished ark may begin. */
  let closingPanelSeen = false;
  /** The finished ark was begun in this closing; it is never begun twice. */
  let finishedAsked = false;
  /** The instruction panel that holds the sound now. */
  let holding: string | null = null;
  let prepared: boolean | undefined;

  const playBase = (next: Base): void => {
    base = next;
    // The opening, the not yet and the finished ark are played once; the title and the building music go round.
    if (next === PIECES.title || next === PIECES.building) audio.playMusic(next, { loop: true });
    else audio.playMusic(next);
  };

  // ------------------------------------------------------------ The scene

  let mapIn: boolean | undefined;
  let stopScene: (() => void) | undefined;
  /** What the engine was last told ('' for no scene); it starts with none. */
  let told = '';
  const tellScene = (): void => {
    if (hidden) return;
    const scene = options.scene();
    const key = scene === undefined ? '' : JSON.stringify(scene);
    if (key === told) return;
    told = key;
    audio.setScene(scene);
  };
  const mapView = (inView: boolean): void => {
    if (inView === mapIn) return;
    mapIn = inView;
    stopScene?.();
    stopScene = undefined;
    if (inView) {
      tellScene();
      stopScene = host.every(tellScene, SCENE_EVERY_MS);
    } else {
      told = '';
      audio.setScene(undefined);
    }
  };

  return {
    situation(situation) {
      const cue = cueOf(situation);

      // The silence under an instruction panel. Where one panel follows another, hold for the second before the
      // first is released, so that it is one silence.
      if (cue.instruction !== holding) {
        const before = holding;
        holding = cue.instruction;
        if (holding !== null) audio.hold();
        if (before !== null) audio.release();
      }

      // The music. The title lets a new game have its opening again, and a closing its finished ark.
      // A new game is a new opening wherever it is begun: the title lets go of the opening, and so does the map once it is free of
      // the start's texts (nothing of the start up). Within one start (the first text, then the panels, which only go forward)
      // it is never begun twice.
      if (cue.base === PIECES.title || (situation.map && situation.texts.length === 0 && situation.lines.length === 0 && situation.notes !== true)) openingAsked = false;
      if (cue.base === PIECES.title || situation.phase !== 'complete') {
        closingPanelSeen = false;
        finishedAsked = false;
      }
      if (cue.instruction === CLOSING_PANEL) closingPanelSeen = true;
      let wanted: Base | null = cue.base;
      // Under the opening text the opening is asked for once; if it has rung out, silence follows, and nothing is asked again.
      if (wanted === PIECES.opening && base !== PIECES.opening) {
        if (openingAsked) wanted = PIECES.building;
        else openingAsked = true;
      }
      if (wanted === PIECES.finishedArk) {
        // Silence until the closing's last panel has been read; then the piece, once, and it goes on through the screens after it
        // (the engine holds it under a panel and gives it back from its bar).
        if (finishedAsked || (closingPanelSeen && cue.instruction !== CLOSING_PANEL)) finishedAsked = true;
        else wanted = null;
      }
      if (interlude !== null && cue.interlude === null) {
        interlude = null;
        audio.endInterlude();
      }
      if (wanted === null) {
        // The closing before its last panel has been read: the music fades out, and nothing is placed.
        if (base !== null) {
          base = null;
          audio.stopMusic({ fadeMs: FADE_OUT_MS });
        }
      } else if (wanted !== base) playBase(wanted);
      if (cue.interlude !== null && cue.interlude !== interlude) {
        interlude = cue.interlude;
        audio.playInterlude(cue.interlude, { loop: true });
      }

      // What the buttons of this screen lead to: the title's "New game" leads to the opening (it does nothing until
      // recorded instruments exist; the long intro plays nowhere and is prepared nowhere).
      const title = cue.base === PIECES.title;
      if (title !== prepared) {
        prepared = title;
        seam.prepare(title ? [PIECES.opening] : []);
      }

      mapView(cue.map);
    },
    enabled: () => on,
    setEnabled(next) {
      if (next === on) return;
      on = next;
      options.store(next);
      audio.setVolume(next ? 1 : 0);
      // A tap turned it on: this is the gesture that lets the engine begin. Off, the clock rests.
      cancelRest();
      if (next) audio.unlock().catch(() => undefined);
      // Off: the clock rests only when the volume has fallen, so that no wave is cut at an audible level.
      else resting = host.after(() => ((resting = undefined), void audio.pause().catch(() => undefined)), Math.ceil(VOLUME_SETTLED_S * 1000));
    },
    recorded: seam.state,
    dispose() {
      cancelRest();
      stopGestures();
      stopVisibility();
      stopScene?.();
    },
  };
}
