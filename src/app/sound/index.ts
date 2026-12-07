import { VOLUME_SETTLED_S } from './engine.ts';
import type { AmbientFiles, Engine, RecordedState } from './engine.ts';
import { phaseOf, pieceOfPhase } from './stages.ts';
import type { BuildState } from './stages.ts';
import { CLOSING_PANEL, PIECES, STAGE_LINE, cueOf } from './situation.ts';
import type { ShortSound } from './situation.ts';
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
  /** A short sound for something that happened (an id per happening, never text). Nothing while the sound is off. */
  sound(id: ShortSound): void;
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
/** The engine's pause between the stage piece and the building music, counted from after a piece has rung out: what the pieces were written with (the engine's own default); heard as about 35 seconds without music (the lead's reading 1, docs/development.md). */
export const ROTATION_PAUSE_MS = 30_000;
/** How long a stage's piece waits for its season's report before it is asked for without it. */
export const PENDING_MS = 2_000;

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

  /** The stage piece that the rotation of the building music was last asked for with; null while no rotation is asked for. */
  let rotation: string | null = null;
  /** The stage piece before the last change of it, and the season of that change (see `askRotation`). */
  let rotationFrom: string | null = null;
  /**
   * The stage's piece changed with a season's end and has not been asked for yet: it is asked for at that season's report, so that the new
   * piece's first note cannot sound in the moments before the report (the cue or an event's piece would fade it, and it would begin again).
   * A timer lets go of it if the report does not come (`PENDING_MS`).
   */
  let pending: { readonly piece: string; readonly season: number } | null = null;
  let cancelPending: (() => void) | undefined;
  /** The season of the situation before, to know that a season has ended. */
  let lastSeason: number | undefined;
  let changedIn: number | undefined;
  /** The report that tells a stage is finished is up: the cue owns the slot for pieces in between until it is gone. */
  let cueActive = false;
  /** The season whose report told a stage finished has been dealt with (once for each report). */
  let handledSeason: number | undefined;

  const stagePiece = (build: BuildState | undefined): string | undefined => {
    const phase = build ? phaseOf(build) : undefined;
    return phase ? pieceOfPhase(phase) : undefined;
  };
  /** The building music: the stage's piece and the building music in turn (decision 146), the stage's first and with the engine's pause of 30 seconds between (the lead's readings 1 and 2, docs/development.md "Readings"). */
  const askRotation = (piece: string, season?: number): void => {
    // Where the stage's piece changes, note from which piece and in which season's turn: the report that tells the stage is finished comes
    // after the view has changed (the same `season`), and it must still know that the piece is a different one.
    if (rotation !== null && rotation !== piece) {
      rotationFrom = rotation;
      changedIn = season;
    }
    audio.playRotation([piece, PIECES.building], { pauseMs: ROTATION_PAUSE_MS });
    rotation = piece;
  };

  const clearPending = (): void => {
    cancelPending?.();
    cancelPending = undefined;
    pending = null;
  };
  /** Asks for the piece that was waiting for its report. */
  const releasePending = (): void => {
    const waiting = pending;
    clearPending();
    if (waiting && base === PIECES.building && rotation !== waiting.piece) askRotation(waiting.piece, waiting.season);
  };

  const playBase = (next: Base, piece: string | undefined): void => {
    base = next;
    rotation = null;
    if (next === PIECES.building && piece !== undefined) {
      askRotation(piece, undefined);
      return;
    }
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
      const piece = stagePiece(situation.build);
      // A stage finished and checked (the report line `stage_finished`; once for the report of a season, however often it is left and entered
      // again: `situation.season` says which). Where the next stage's piece is a different one, it is asked for twice in the same
      // moment, in this order (the first drops the waiting music, the second puts the building music back behind the new piece); where it
      // is the same piece (the frame to the entrance, deck to deck) nothing is asked for but the cue, because the two calls would drop the
      // building music and begin the stage's piece again from its first note (the music session's probe). Then, if the report has no piece
      // in between of its own, the cue plays. Never `playMusic` or `stopMusic` while the cue sounds. READING (the lead's, docs/development.md "Readings"): a
      // text with a piece in between in the same report (any of them: Lamech's death, danger, the warning, a worship evening, the market) keeps its piece and the cue is not played for that report (so for the compartments, whose report always holds Lamech's death, the mourning is always heard and the cue never); the
      // two rotation calls (where the piece changes) are still made, because what waits behind a piece in between is the old stage's piece or the building music just as
      // it is behind the cue, and a rotation does not cut a piece in between short.
      const reportUp = situation.lines.length > 0 || situation.texts.length > 0;
      if (pending) {
        // Changed again meanwhile: the general path below asks for the piece now. Or the season, or the phase of the game, moved on without the report.
        if (wanted !== PIECES.building || piece !== pending.piece) clearPending();
        else if (situation.season !== pending.season || situation.phase !== undefined) releasePending();
      }
      const stageEnds = situation.phase === undefined && situation.map && situation.lines.includes(STAGE_LINE);
      if (situation.season !== undefined && handledSeason !== undefined && situation.season < handledSeason) handledSeason = undefined;
      if (!stageEnds) cueActive = false;
      if (stageEnds && situation.season !== handledSeason && base === PIECES.building && piece !== undefined && wanted === PIECES.building) {
        handledSeason = situation.season;
        clearPending();
        // The piece is a different one if it changes now, or if it changed a moment ago in this same season's turn (the view changes before the
        // report comes, and the single call made for that change did not drop the waiting music).
        const changed = piece !== rotation || (rotationFrom !== null && rotationFrom !== piece && changedIn !== undefined && changedIn === situation.season);
        if (changed) {
          // Both calls name the pause (the first one's counts where a piece is ringing out), from the one constant.
          audio.playRotation([piece], { pauseMs: ROTATION_PAUSE_MS });
          askRotation(piece, situation.season);
        }
        if (cue.interlude === null) {
          cueActive = true;
          audio.playInterlude(PIECES.stageChecked);
          interlude = PIECES.stageChecked;
        }
      }
      // The season's report with no finished stage in it (the first stage begun, or an event's piece): the waiting piece is asked for now, with the
      // two calls where the report has a piece of its own that the waiting music must give way behind.
      if (pending && reportUp && situation.map && base === PIECES.building && wanted === PIECES.building) {
        const waiting = pending;
        clearPending();
        if (cue.interlude !== null) audio.playRotation([waiting.piece], { pauseMs: ROTATION_PAUSE_MS });
        askRotation(waiting.piece, waiting.season);
      }
      if (interlude === PIECES.stageChecked && !cueActive) {
        // The cue rings out by itself, and the music returns with it: `endInterlude` would cut it short.
        interlude = null;
      }
      if (!cueActive) {
        if (interlude !== null && cue.interlude === null) {
          interlude = null;
          audio.endInterlude();
        }
      }
      if (wanted === null) {
        // The closing before its last panel has been read: the music fades out, and nothing is placed.
        if (base !== null) {
          base = null;
          rotation = null;
          audio.stopMusic({ fadeMs: FADE_OUT_MS });
        }
      } else if (wanted !== base) playBase(wanted, piece);
      else if (wanted === PIECES.building && piece !== undefined && piece !== rotation && !pending) {
        const seasonEnded = rotation !== null && situation.season !== undefined && lastSeason !== undefined && situation.season === lastSeason + 1;
        if (seasonEnded && !reportUp) {
          // The stage's piece changes with a season's end: it is asked for at the report, not now.
          pending = { piece, season: situation.season as number };
          // A report later than `PENDING_MS` still brings the new piece's first note before the cue back; the timer makes that rarer, it does not remove it.
          cancelPending = host.after(releasePending, PENDING_MS);
        } else askRotation(piece, situation.season);
      }
      if (!cueActive && cue.interlude !== null && cue.interlude !== interlude) {
        interlude = cue.interlude;
        // The mourning plays once; the others go round while their text is up.
        if (cue.interlude === PIECES.mourning) audio.playInterlude(cue.interlude);
        else audio.playInterlude(cue.interlude, { loop: true });
      }

      if (situation.season !== undefined) lastSeason = situation.season;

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
    sound(id) {
      if (!on) return;
      // The two panel sounds are not for a text that has a piece in between (the lead's reading 8, docs/development.md "Readings").
      if ((id === 'sound.panel_open' || id === 'sound.panel_close') && interlude !== null) return;
      audio.playSound(id);
    },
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
      clearPending();
      stopGestures();
      stopVisibility();
      stopScene?.();
    },
  };
}
