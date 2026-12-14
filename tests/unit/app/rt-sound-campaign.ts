import type { AmbientFiles, Engine } from '../../../src/app/sound/engine.ts';
import { createSound } from '../../../src/app/sound/index.ts';
import type { SoundHost } from '../../../src/app/sound/index.ts';
import { ASIDE_MARGIN_S, MOURNING_STAGE, MOURNING_TEXT, pieceMs } from '../../../src/app/sound/realtime.ts';
import type { RtSoundSituation } from '../../../src/app/sound/realtime.ts';
import { CLOSING_PANEL, PIECES } from '../../../src/app/sound/situation.ts';
import type { BuildState } from '../../../src/app/sound/stages.ts';
import { rt, rtEngine } from '../../../src/sim/index.ts';
import type { RtEvent, RtState } from '../../../src/sim/index.ts';
import { happeningsOf } from '../../../src/ui/rt/sound.ts';
import { CAREFUL } from '../../../tools/campaign/rt-policy.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';

/*
 * A whole campaign heard (the review of step 30 began it): the harness's careful player plays a seed to its end, every tick's events go
 * through the interface's `happeningsOf` into the real `createSound` against a stand-in engine, on a page whose clock moves as the game's
 * time would at the speed chosen. Lamech's text stands for a minute while the game is paused by it, as a player reads it. What is told
 * back is what a player would hear over the campaign: how often each piece in between was asked for, how long it sounded, and whether
 * every stage's end had its cue.
 */

export interface PieceShare {
  readonly calls: number;
  readonly minutes: number;
  /** The share of the whole time the piece sounded, in per cent. */
  readonly share: number;
  /** The most of it back to back (the next one begun within its length, the margin and five seconds of the one before). */
  readonly inARow: number;
}

export interface Heard {
  readonly status: string;
  readonly minutes: number;
  readonly pieces: Readonly<Record<string, PieceShare>>;
  /** The stages finished (events), and those of them that had their cue (`cueOwed` says which should). */
  readonly stagesFinished: readonly string[];
  /** The stage whose end fell in the tick the ark was completed, or null: the closing begins there, and it has no cue. */
  readonly completedWith: string | null;
  readonly cued: readonly string[];
  /** The happenings that came, by kind (`alert` only where it concerns a member). */
  readonly came: Readonly<Record<string, number>>;
  /**
   * The closing, where the ark was completed: the music the engine was asked for from the report of the completing tick on, while the
   * closing's last panel stands and after it is read (`stop` for `stopMusic`, else the piece's id), and the pieces in between asked for
   * from then on. Null where the campaign did not complete.
   */
  readonly closing: { readonly music: readonly string[]; readonly between: readonly string[] } | null;
}

const ambience: AmbientFiles = { layers: [], read: () => Promise.resolve(new ArrayBuffer(1)) };

/** How long Lamech's text stands while the game is paused by it, as a player reads it. */
const READ_MS = 60_000;

export function hearCampaign(seed: number, speed: 1 | 2 | 4, turnLimit = 400): Heard {
  const asked: { readonly at: number; readonly id: string }[] = [];
  const music: { readonly at: number; readonly id: string }[] = [];
  let clock = 0;
  const note = (call: (id: string) => void) => call;
  const audio = {
    unlock: () => Promise.resolve(),
    playMusic: (id: string) => void music.push({ at: clock, id }),
    stopMusic: () => void music.push({ at: clock, id: 'stop' }),
    playRotation: () => undefined,
    playSound: () => undefined,
    playInterlude: note((id: string) => void asked.push({ at: clock, id })),
    endInterlude: () => void asked.push({ at: clock, id: 'end' }),
    interludeMs: () => undefined,
    setScene: () => undefined,
    hold: () => undefined,
    release: () => undefined,
    prepare: () => undefined,
    recorded: () => 'off',
    useAmbience: () => undefined,
    setVolume: () => undefined,
    pause: () => Promise.resolve(),
    resume: () => Promise.resolve(),
  } as unknown as Engine;
  const gestures: ((onSwitch: boolean) => void)[] = [];
  const host: SoundHost = {
    gestures: (listener) => (gestures.push(listener), () => undefined),
    visibility: () => () => undefined,
    after: () => () => undefined,
    every: () => () => undefined,
    now: () => clock,
  };
  const sound = createSound({ audio, host, enabled: true, store: () => undefined, phone: false, ambience: () => ambience, scene: () => undefined });
  for (const listener of gestures) listener(false);

  type Ticked = { readonly tick: number; readonly event: RtEvent };
  let running: Ticked[] = [];
  let ended: Ticked[] = [];
  let last = -1;
  let build: BuildState | undefined;
  const stagesFinished: string[] = [];
  let completedWith: string | null = null;
  let completed: RtState | null = null;
  let completedAt = 0;
  const cueAt: number[] = [];
  const came: Record<string, number> = {};
  const msPerTick = 1000 / (rt.TICKS_PER_SECOND * speed);
  const buildOf = (state: RtState): BuildState => {
    const view = rtEngine.view(state);
    return { id: view.currentStage, stages: view.stages.map((stage) => ({ built: stage.built, finished: stage.finished })) };
  };
  // As `situationOf` in src/ui/rt/sound.ts reports it from the same state: a completed ark is the closing (`phase: 'complete'`). A failure
  // is never held here: the driver returns the campaign to its restore point at once and tells the observer nothing of it, so no report
  // with `phase: 'failed'` can be made; what follows is a return to an earlier tick, which the reports do show.
  const report = (state: RtState, texts: readonly string[]): void => {
    const situation: RtSoundSituation = {
      screen: 'play',
      texts,
      ...(state.complete ? { phase: 'complete' as const } : {}),
      ...(build ? { build } : {}),
      tick: state.tick,
      happenings: happeningsOf([...ended, ...running]),
    };
    sound.realTime(situation);
  };

  const session = tickRunDriver(CAREFUL, () => ({
    tick(before: RtState, after: RtState, events: readonly RtEvent[]) {
      // A return to an earlier point: the interface lists only what came from there on.
      if (before.tick <= last) {
        running = [];
        ended = [];
      }
      last = before.tick;
      for (const event of events) running.push({ tick: before.tick, event });
      for (const happening of happeningsOf(events.map((event) => ({ tick: before.tick, event })))) came[happening.id] = (came[happening.id] ?? 0) + 1;
      if (rt.endsSeason(before.tick)) {
        ended = running;
        running = [];
      }
      const finished = events.filter((event) => event.id === 'stage_finished').map((event) => String(event.params['stage']));
      if (build === undefined || finished.length > 0 || after.tick % 100 === 0) build = buildOf(after);
      clock += msPerTick;
      if (after.complete && completed === null) {
        completed = after;
        completedAt = clock;
      }
      const cues = asked.filter((call) => call.id === PIECES.stageChecked).length;
      report(after, []);
      for (const stage of finished) {
        stagesFinished.push(stage);
        if (after.complete) completedWith = stage;
        if (asked.filter((call) => call.id === PIECES.stageChecked).length > cues) cueAt.push(stagesFinished.length - 1);
      }
      if (events.some((event) => event.id === 'lamech_death')) {
        // The game pauses under Lamech's text: a minute of reading, then the text is closed.
        for (let ms = 0; ms < READ_MS; ms += 1000) {
          report(after, [MOURNING_TEXT]);
          clock += 1000;
        }
        report(after, []);
      }
    },
  })).open(seed, turnLimit);
  let status = 'playing';
  for (let guard = 0; status === 'playing' && guard < 1000; guard++) status = session.advance().status;
  // The campaign's time, and what was heard in it, is measured to the completing tick; the closing after it is told apart (`closing`).
  const total = clock;
  if (completed !== null) {
    // The closing as the interface shows it (src/ui/rt/sound.ts): its pages over the map, the last one the panel of Genesis 6:22, read for
    // a minute; then the panel is gone and the finished ark may begin.
    for (let ms = 0; ms < READ_MS; ms += 1000) {
      report(completed, [CLOSING_PANEL]);
      clock += 1000;
    }
    report(completed, []);
    clock += 1000;
  }

  const pieces: Record<string, PieceShare> = {};
  const plays = asked.filter((call) => call.id !== 'end');
  for (const id of [PIECES.danger, PIECES.warning, PIECES.worship, PIECES.market, PIECES.mourning, PIECES.stageChecked]) {
    let sounded = 0;
    let calls = 0;
    let inARow = 0;
    let row = 0;
    let previous: number | undefined;
    for (let i = 0; i < asked.length; i++) {
      const call = asked[i];
      if (call?.id !== id) continue;
      calls++;
      const next = asked[i + 1]?.at ?? Infinity;
      sounded += Math.min(call.at + pieceMs(id), next, total) - call.at;
      row = previous !== undefined && call.at - previous <= pieceMs(id) + ASIDE_MARGIN_S * 1000 + 5000 ? row + 1 : 1;
      inARow = Math.max(inARow, row);
      previous = call.at;
    }
    pieces[id] = { calls, minutes: sounded / 60_000, share: (100 * sounded) / total, inARow };
  }
  void plays;
  return {
    status,
    minutes: total / 60_000,
    pieces,
    stagesFinished,
    completedWith,
    cued: cueAt.map((index) => stagesFinished[index] ?? ''),
    came,
    closing:
      completed === null
        ? null
        : {
            music: music.filter((call) => call.at >= completedAt).map((call) => call.id),
            between: asked.filter((call) => call.at >= completedAt && call.id !== 'end').map((call) => call.id),
          },
  };
}

/**
 * The stages whose end is owed the cue: every one but the compartments' (decision 150: mourning only) and the one whose end falls in the
 * tick the ark is completed (the closing begins there, with no piece in between and no cue, as in the turn-based game).
 */
export const cueOwed = (heard: Pick<Heard, 'stagesFinished' | 'completedWith'>): string[] =>
  heard.stagesFinished.filter((stage) => stage !== MOURNING_STAGE && stage !== heard.completedWith);
