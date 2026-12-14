import { VOLUME_SETTLED_S } from './engine.ts';
import type { AmbientFiles, Engine, RecordedState } from './engine.ts';
import { phaseOf, pieceOfPhase } from './stages.ts';
import type { BuildState } from './stages.ts';
import { CLOSING_PANEL, PIECES, STAGE_LINE, cueOf } from './situation.ts';
import type { ShortSound } from './situation.ts';
import type { SoundSituation } from './situation.ts';
import { createSeam } from './recorded.ts';
import type { MusicSource } from './recorded.ts';
import type { SceneSource } from './scene.ts';
import { ASIDE_MARGIN_S, DANGER_REST_MS, MOURNING_TEXT, asideOf, cueDue, happeningKey, isFresh, pieceMs, turnSituationOf } from './realtime.ts';
import type { Happening, RtSoundSituation } from './realtime.ts';

export type { SoundSituation } from './situation.ts';
export type { Happening, HappeningId, RtSoundSituation } from './realtime.ts';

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
  /**
   * Milliseconds on a steady clock (the page's `performance.now()`). The game in real time reads it to know whether a piece in between it
   * asked for still sounds (`realTime`); the turn-based game does not read it. Without it, a piece in between counts as sounding for its
   * whole length from the moment it is asked for only while that moment is read again, so happenings would be dropped.
   */
  now?(): number;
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
  /**
   * Where the album's recordings of the music come from (step 33): only where the build has them, and never on a phone
   * or a device that reports little memory (`musicSource` in recorded.ts). Without it the music is synthesized.
   */
  readonly music?: MusicSource | undefined;
  /** What the map has in view, read a few times a second while it is. */
  readonly scene: SceneSource;
}

/** The sound the game controls: what the interface reports, and the player's switch. */
export interface Sound {
  /** What is on the screen now; called on every change of it. */
  situation(situation: SoundSituation): void;
  /**
   * The game in real time: what is on the screen and what has happened, called on every change of it (docs/development.md, the sound in
   * real time). Never with `situation` in the same page.
   */
  realTime(situation: RtSoundSituation): void;
  enabled(): boolean;
  /** The player's switch: turns the sound on or off, and stores the choice. */
  setEnabled(on: boolean): void;
  /** A short sound for something that happened (an id per happening, never text). Nothing while the sound is off. */
  sound(id: ShortSound): void;
  /** Whether the album's recordings are in use (for a switch for them, when there is one). */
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
  const seam = createSeam(audio, options.phone ? undefined : options.music);
  seam.start();

  // ------------------------------------------------------------ The gesture, the page's visibility

  /** The page is hidden: nothing is told to the engine then. */
  let hidden = false;
  /** The game in real time: the next report lays down what stands as dealt with and plays none of it (the page was opened or shown again, or the game went back). */
  let baseline = true;
  /** A gesture (or the switch) has woken the sound: before it, nothing is asked for a happening of the game in real time. */
  let awake = false;
  /** Runs a change of what lets the sound be heard, with the sound's clock of the game in real time kept (set below). */
  let changeClock = (change: () => void): void => change();
  /** The clock's stop that waits for the volume to have fallen. */
  let resting: (() => void) | undefined;
  const cancelRest = (): void => {
    resting?.();
    resting = undefined;
  };
  // A gesture on the switch is the switch's own to handle (`setEnabled` unlocks only if the result is on): a player whose
  // first act is to turn the sound off gets no audio context at all.
  const wake = (onSwitch: boolean): void => {
    if (on && !onSwitch) {
      audio.unlock().catch(() => undefined);
      changeClock(() => (awake = true));
    }
  };
  const stopGestures = host.gestures(wake);
  const stopVisibility = host.visibility((now) => {
    changeClock(() => (hidden = now));
    // Shown again: what happened before is laid down, so that nothing bursts out (the game in real time).
    if (!hidden) baseline = true;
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

  // The silence under an instruction panel. Where one panel follows another, hold for the second before the
  // first is released, so that it is one silence.
  const applyHold = (instruction: string | null): void => {
    if (instruction !== holding) {
      const before = holding;
      holding = instruction;
      if (holding !== null) audio.hold();
      if (before !== null) audio.release();
    }
  };

  const applySituation = (situation: SoundSituation): void => {
    const cue = cueOf(situation);

    applyHold(cue.instruction);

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

    // What the buttons of this screen lead to: the title's "New game" leads to the opening (it does nothing without
    // the album's recordings; the long intro plays nowhere and is prepared nowhere).
    const title = cue.base === PIECES.title;
    if (title !== prepared) {
      prepared = title;
      seam.prepare(title ? [PIECES.opening] : []);
    }

    mapView(cue.map);
  };

  // ------------------------------------------------------------ The game in real time (docs/rtwp-plan.md section 6)

  /** The happenings dealt with, by their names (`happeningKey`): each is asked for at most once. */
  let seen = new Set<string>();
  /** The tick of the report before, to see the game go back (a return to a restore point, a failure, a new game). */
  let lastTick: number | undefined;
  /** The piece in between that sounds (the cue among them), and when it was begun on the sound's clock. */
  let aside: { readonly id: string; readonly at: number } | null = null;
  /**
   * Mourning (decision 146: under Lamech's text): `sounding` while it plays; `covered` where a screen over the game took its text away
   * and the text still stands behind it, so that it sounds again from its start on the return (as in the turn-based game).
   */
  let mourning: 'sounding' | 'covered' | null = null;
  /** Lamech's death was heard: its mourning waits for its text to stand (and for a hold to end). */
  let mourningDue: { readonly tick: number } | null = null;
  /** When the danger piece was last asked for, on the sound's clock: it rests `DANGER_REST_MS` from then. */
  let dangerAt: number | undefined;
  /** The build of the last report without a hold: a stage's new piece is asked for at the release, never during a hold. */
  let heldBuild: RtSoundSituation['build'];
  // The sound's own clock: it runs only while the sound can be heard (on, woken, the page shown, nothing held), as the engine's own does.
  // The game's speed and its pauses never touch it.
  let soundMs = 0;
  let since: number | undefined;
  const clockRuns = (): boolean => on && awake && !hidden && holding === null;
  const tickClock = (): void => {
    const now = host.now?.() ?? 0;
    if (since !== undefined) soundMs += Math.max(0, now - since);
    since = clockRuns() ? now : undefined;
  };
  changeClock = (change: () => void): void => {
    tickClock();
    change();
    tickClock();
  };
  // A piece in between lasts as long as what plays it: its recording or its score, as the engine says once it knows; until
  // then (the wait for a recording) the score's length from the catalogue.
  const asideSounds = (): boolean => aside !== null && soundMs < aside.at + (audio.interludeMs(aside.id) ?? pieceMs(aside.id)) + ASIDE_MARGIN_S * 1000;
  const playAside = (id: string): void => {
    audio.playInterlude(id);
    aside = { id, at: soundMs };
  };
  const endAside = (): void => {
    if (aside !== null && asideSounds()) audio.endInterlude();
    aside = null;
  };

  /**
   * The rules of the sound in real time (docs/development.md): the hold for an instruction panel comes first, and under a hold nothing is
   * asked for. What holds as in the turn-based game goes through `applySituation`; the happenings are dealt with here. A happening is heard
   * once, only when it is new (not laid down when the page was opened or shown again, or the game went back) and lies no more than
   * `FRESH_TICKS` back, only with the sound on and woken. Mourning plays under Lamech's text before everything. The cue for a finished
   * stage comes next: it is never dropped but under a hold or mourning, and it takes the place of any other piece in between. Of the others
   * one plays at a time and plays through: what comes while one sounds, or while the sound is held, is dropped and never queued, so that
   * the music never runs behind the game; and danger rests `DANGER_REST_MS` after it was asked for.
   */
  const realTime = (situation: RtSoundSituation): void => {
    tickClock();
    const cue = cueOf(turnSituationOf(situation));
    // The hold first, before anything else is asked of the engine in this report.
    applyHold(cue.instruction);
    tickClock();
    const held = holding !== null;
    if (!held || heldBuild === undefined) heldBuild = situation.build;
    // Under a hold the stage stands as it stood before it: its new piece is asked for at the release.
    const turn = turnSituationOf(held && heldBuild !== undefined ? { ...situation, build: heldBuild } : situation);

    if (situation.tick !== undefined && lastTick !== undefined && situation.tick < lastTick) {
      // The game went back: what comes again from here on is new; what stands at the point it went back to is laid down.
      seen = new Set();
      baseline = true;
      mourningDue = null;
    }
    lastTick = situation.tick;
    const fresh: Happening[] = [];
    const listed = new Set<string>();
    for (const happening of situation.happenings) {
      const key = happeningKey(happening);
      listed.add(key);
      if (seen.has(key)) continue;
      seen.add(key);
      // (Under a hold a happening is laid down too: everything that uses it below waits for no hold, but mourning, which waits for its text.)
      if (baseline || hidden || !on || !awake || !isFresh(happening, situation.tick)) continue;
      fresh.push(happening);
    }
    baseline = false;
    // Only what the interface still lists can come again; the rest is forgotten.
    for (const key of seen) if (!listed.has(key)) seen.delete(key);

    const building = cue.base === PIECES.building && base === PIECES.building;
    // A failure, the title, the closing: a piece in between and mourning give way to the music of the moment.
    if (cue.base !== PIECES.building) {
      if (mourning === 'sounding') audio.endInterlude();
      else endAside();
      aside = null;
      mourning = null;
      mourningDue = null;
    }

    // Mourning: under Lamech's text, once, in the place of whatever piece in between sounds (decisions 146 and 150). A screen over the game
    // takes the text away for a while: mourning ends, and sounds again from its start when the text is back. Closed, it is over.
    const textUp = situation.texts.includes(MOURNING_TEXT);
    if (fresh.some((h) => h.id === 'lamech_death')) mourningDue = { tick: situation.tick ?? 0 };
    if (mourning === 'sounding' && !textUp) {
      audio.endInterlude();
      mourning = situation.screen === 'cover' ? 'covered' : null;
    } else if (mourning === 'covered' && situation.screen === 'play' && !textUp) mourning = null;
    if ((mourningDue !== null || mourning === 'covered') && building && textUp && !held) {
      audio.playInterlude(PIECES.mourning);
      mourning = 'sounding';
      mourningDue = null;
      aside = null;
    } else if (mourningDue !== null && !textUp && !isFresh({ id: 'lamech_death', tick: mourningDue.tick }, situation.tick)) {
      mourningDue = null;
    }

    if (building && !held) {
      // A stage finished: where the next stage's piece is another one, it is asked for twice in the same moment, as in the turn-based game
      // (reading 6 of the guide), so that it is the next music after whatever sounds; the same piece is not asked again.
      const piece = stagePiece(turn.build);
      if (piece !== undefined && piece !== rotation && fresh.some((h) => h.id === 'stage_finished')) {
        audio.playRotation([piece], { pauseMs: ROTATION_PAUSE_MS });
        askRotation(piece, undefined);
      }
      // The cue: at every stage's end but the compartments', at once, in the place of any other piece in between; only mourning stands above it.
      if (aside !== null && !asideSounds()) aside = null;
      if (cueDue(fresh) && mourning !== 'sounding') playAside(PIECES.stageChecked);
      else if (mourning !== 'sounding' && aside === null) {
        // The other pieces in between: one at a time, played through; danger rests after it was asked for.
        const next = asideOf(fresh, dangerAt !== undefined && soundMs - dangerAt < DANGER_REST_MS);
        if (next !== null) {
          playAside(next);
          if (next === PIECES.danger) dangerAt = soundMs;
        }
      }
      // The skill's sound is a short sound, heard over the music.
      if (fresh.some((h) => h.id === 'skill_learned')) audio.playSound('sound.skill_learned');
    }

    applySituation(turn);
    tickClock();
  };

  return {
    situation: applySituation,
    realTime,
    enabled: () => on,
    sound(id) {
      if (!on) return;
      // The two panel sounds are not for a text that has a piece in between (the lead's reading 8, docs/development.md "Readings").
      if ((id === 'sound.panel_open' || id === 'sound.panel_close') && interlude !== null) return;
      audio.playSound(id);
    },
    setEnabled(next) {
      if (next === on) return;
      changeClock(() => {
        on = next;
        if (next) awake = true;
      });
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
