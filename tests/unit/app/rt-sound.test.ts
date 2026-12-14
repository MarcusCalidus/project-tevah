import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentItems } from '../../../src/content/index.ts';
import type { AmbientFiles, Engine } from '../../../src/app/sound/engine.ts';
import { ROTATION_PAUSE_MS, createSound } from '../../../src/app/sound/index.ts';
import type { SoundHost, SoundOptions } from '../../../src/app/sound/index.ts';
import { ASIDE_MARGIN_S, DANGER_REST_MS, FRESH_TICKS, HAPPENING_PIECES, HAPPENINGS, MOURNING_TEXT, asideOf, cueDue, isFresh, pieceMs, turnSituationOf } from '../../../src/app/sound/realtime.ts';
import type { Happening, HappeningId, RtSoundSituation } from '../../../src/app/sound/realtime.ts';
import { PIECES } from '../../../src/app/sound/situation.ts';
import type { BuildState } from '../../../src/app/sound/stages.ts';
import { rt, STAGES } from '../../../src/sim/index.ts';

/*
 * The sound of the game in real time (step 30, docs/rtwp-plan.md section 6): the rules of `realTime` in `src/app/sound/index.ts`, run
 * against a stand-in engine that writes down every call, on a page whose clock the test moves by hand.
 */

/**
 * A stand-in engine. `lengths` is what it says a piece in between lasts as it was begun (its recording or its score);
 * a piece it says nothing of is as long as the catalogue's score.
 */
function stand(): { readonly audio: Engine; readonly calls: string[]; readonly lengths: Map<string, number> } {
  const calls: string[] = [];
  const lengths = new Map<string, number>();
  const note = (name: string) => (...args: unknown[]): void => {
    calls.push(args.length > 0 ? `${name} ${args.map((a) => JSON.stringify(a) ?? 'undefined').join(' ')}` : name);
  };
  const audio: Engine = {
    unlock: () => (calls.push('unlock'), Promise.resolve()),
    playMusic: note('playMusic'),
    stopMusic: note('stopMusic'),
    playRotation: note('playRotation'),
    playSound: note('playSound'),
    playInterlude: note('playInterlude'),
    endInterlude: note('endInterlude'),
    interludeMs: (id) => lengths.get(id),
    setScene: note('setScene'),
    hold: note('hold'),
    release: note('release'),
    prepare: note('prepare'),
    useRecorded: (files) => void calls.push(files ? 'useRecorded' : 'useRecorded none'),
    expectRecordings: () => void calls.push('expectRecordings'),
    recorded: () => 'off',
    useAmbience: (recordings) => void calls.push(recordings ? 'useAmbience' : 'useAmbience none'),
    setVolume: note('setVolume'),
    pause: () => (calls.push('pause'), Promise.resolve()),
    resume: () => (calls.push('resume'), Promise.resolve()),
  };
  return { audio, calls, lengths };
}

/** A page with a clock the test moves by hand. */
function page() {
  const gestures = new Set<(onSwitch: boolean) => void>();
  const visible = new Set<(hidden: boolean) => void>();
  const waiting = new Map<number, { run: () => void; due: number }>();
  let clock = 0;
  let next = 0;
  const host: SoundHost = {
    gestures: (listener) => (gestures.add(listener), () => void gestures.delete(listener)),
    visibility: (listener) => (visible.add(listener), () => void visible.delete(listener)),
    after: (run, ms) => {
      const id = next++;
      waiting.set(id, { run, due: clock + ms });
      return () => void waiting.delete(id);
    },
    every: () => () => undefined,
    now: () => clock,
  };
  return {
    host,
    tap: (onSwitch = false) => gestures.forEach((listener) => listener(onSwitch)),
    hide: (hidden: boolean) => visible.forEach((listener) => listener(hidden)),
    /** Moves the clock on by `ms` and runs what has come due. */
    advance: (ms: number) => {
      clock += ms;
      for (const [id, one] of [...waiting.entries()]) {
        if (one.due > clock) continue;
        waiting.delete(id);
        one.run();
      }
    },
  };
}

const ambience: AmbientFiles = { layers: [], read: () => Promise.resolve(new ArrayBuffer(1)) };

function make(overrides: Partial<SoundOptions> = {}) {
  const engine = stand();
  const world = page();
  const sound = createSound({ audio: engine.audio, host: world.host, enabled: true, store: () => undefined, phone: false, ambience: () => ambience, scene: () => undefined, ...overrides });
  return { ...engine, ...world, sound };
}

/** The stages of a campaign with nothing built yet, or with the first `done` stages finished and the next begun. */
function build(done: number): BuildState {
  return {
    id: STAGES[done] ?? null,
    stages: STAGES.map((_, index) => ({ built: index <= done ? 1 : 0, finished: index < done })),
  };
}

/** Nothing begun: the clearing's piece. */
const unbegun: BuildState = { id: STAGES[0] ?? null, stages: STAGES.map(() => ({ built: 0, finished: false })) };
const at = (tick: number, ...happenings: Happening[]): RtSoundSituation => ({ screen: 'play', texts: [], build: build(1), tick, happenings });
const h = (id: HappeningId, tick: number, stage?: string): Happening => (stage === undefined ? { id, tick } : { id, tick, stage });
const interludes = (calls: readonly string[]): string[] => calls.filter((call) => call.startsWith('playInterlude') || call === 'endInterlude');

/** A game on the map, woken by a tap, at tick 10, with nothing that happened. */
function playing(overrides: Partial<SoundOptions> = {}) {
  const t = make(overrides);
  t.tap();
  t.sound.realTime(at(10));
  t.calls.length = 0;
  return t;
}

describe('what the game in real time hands on to the rules of the turn-based game', () => {
  it('leaves out the texts that have a piece in between there (an event of danger, a response, an evening, the smith, Lamech), and keeps the rest', () => {
    const kept = turnSituationOf({ screen: 'play', texts: ['event.commission', 'instruction.reason', MOURNING_TEXT, 'event.nephilim_event_1', 'event.smith_offer', 'failure.food_out'], happenings: [] });
    expect(kept).toEqual({ title: false, map: true, texts: ['event.commission', 'instruction.reason', 'failure.food_out'], lines: [] });
    const responses = contentItems.filter((item) => item.kind === 'response' || item.kind === 'worship').map((item) => item.id);
    expect(responses.length).toBeGreaterThan(0);
    expect(turnSituationOf({ screen: 'play', texts: responses, happenings: [] }).texts).toEqual([]);
  });

  it('names the screen as the turn-based situation does: the title, the map, or neither under a screen that covers the game', () => {
    expect(turnSituationOf({ screen: 'title', texts: [], happenings: [] })).toMatchObject({ title: true, map: false });
    expect(turnSituationOf({ screen: 'cover', texts: [], happenings: [] })).toMatchObject({ title: false, map: false });
    expect(turnSituationOf({ screen: 'cover', texts: [], notes: true, phase: 'failed', build: build(0), happenings: [] })).toEqual({ title: false, map: false, texts: [], lines: [], notes: true, phase: 'failed', build: build(0) });
  });
});

describe('which piece plays where in real time', () => {
  it('the title, the opening under the commission until the first instruction panel, then the stage\'s rotation on the map, as in the turn-based game', () => {
    const t = make();
    t.sound.realTime({ screen: 'title', texts: [], happenings: [] });
    expect(t.calls).toContain(`playMusic "${PIECES.title}" {"loop":true}`);
    t.calls.length = 0;
    t.sound.realTime({ screen: 'play', texts: ['event.commission'], build: unbegun, tick: 0, happenings: [] });
    expect(t.calls).toContain(`playMusic "${PIECES.opening}"`);
    t.calls.length = 0;
    t.sound.realTime({ screen: 'play', texts: ['instruction.reason'], build: unbegun, tick: 0, happenings: [] });
    expect(t.calls.slice(0, 2)).toEqual(['hold', `playRotation ["music.clearing","${PIECES.building}"] {"pauseMs":${ROTATION_PAUSE_MS}}`]);
    t.calls.length = 0;
    t.sound.realTime({ screen: 'play', texts: [], build: unbegun, tick: 0, happenings: [] });
    expect(t.calls).toEqual(['release']);
  });

  it('a stage finished: the cue, with the next stage\'s piece asked for twice where it is another one', () => {
    const before = make();
    before.tap();
    before.sound.realTime({ ...at(10), build: build(1) });
    before.calls.length = 0;
    // The door is finished and the first deck begins: the decks' piece is another one than the frame's.
    before.sound.realTime({ ...at(50, h('stage_finished', 49, 'door')), build: build(2) });
    expect(before.calls).toEqual([
      `playRotation ["music.decks"] {"pauseMs":${ROTATION_PAUSE_MS}}`,
      `playRotation ["music.decks","${PIECES.building}"] {"pauseMs":${ROTATION_PAUSE_MS}}`,
      `playInterlude "${PIECES.stageChecked}"`,
    ]);
  });

  it('a stage finished with the same piece next (the frame to the entrance, deck to deck): the cue only', () => {
    const t = playing();
    t.sound.realTime({ ...at(50, h('stage_finished', 49, 'frame')), build: build(1) });
    expect(t.calls).toEqual([`playInterlude "${PIECES.stageChecked}"`]);
  });

  it('the compartments\' end has no cue (decision 150: mourning only); the coating\'s piece is asked for all the same', () => {
    const compartments = STAGES.indexOf('compartments');
    const t = make();
    t.tap();
    t.sound.realTime({ ...at(10), build: build(compartments) });
    t.calls.length = 0;
    t.sound.realTime({ ...at(50, h('stage_finished', 49, 'compartments')), build: build(compartments + 1) });
    expect(t.calls).toEqual([`playRotation ["music.coating"] {"pauseMs":${ROTATION_PAUSE_MS}}`, `playRotation ["music.coating","${PIECES.building}"] {"pauseMs":${ROTATION_PAUSE_MS}}`]);
  });

  it.each([
    ['alert', PIECES.danger],
    ['evening', PIECES.worship],
    ['warned', PIECES.warning],
    ['smith', PIECES.market],
  ] as const)('%s: its piece, once, as a piece in between, never looped', (id, piece) => {
    const t = playing();
    t.sound.realTime(at(20, h(id, 19)));
    expect(t.calls).toEqual([`playInterlude "${piece}"`]);
    // Reported again and again (every frame), it is never asked again.
    t.sound.realTime(at(21, h(id, 19)));
    t.sound.realTime(at(22, h(id, 19)));
    expect(t.calls).toEqual([`playInterlude "${piece}"`]);
  });

  it('a skill learned: the skill\'s short sound, heard over a piece in between', () => {
    const t = playing();
    t.sound.realTime(at(20, h('alert', 19), h('skill_learned', 19)));
    expect(t.calls).toEqual([`playInterlude "${PIECES.danger}"`, 'playSound "sound.skill_learned"']);
  });

  it('Lamech\'s death: mourning under its text, once, in the place of the piece that sounds; it ends with the text, and the building music returns', () => {
    const t = playing();
    t.sound.realTime(at(20, h('alert', 19)));
    t.calls.length = 0;
    // Told at a season's end together with a warning's response: mourning only, before its text not at all.
    t.sound.realTime(at(600, h('alert', 19), h('lamech_death', 599), h('warned', 599)));
    expect(interludes(t.calls)).toEqual([]);
    t.sound.realTime({ ...at(600, h('alert', 19), h('lamech_death', 599), h('warned', 599)), texts: [MOURNING_TEXT] });
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.mourning}"`]);
    // Nothing else while it stands, also what comes meanwhile.
    t.sound.realTime({ ...at(600, h('lamech_death', 599), h('evening', 600)), texts: [MOURNING_TEXT] });
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.mourning}"`]);
    // The text closes: mourning ends.
    t.sound.realTime(at(600, h('lamech_death', 599), h('evening', 600)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.mourning}"`, 'endInterlude']);
    // Closed on the play screen and opened again later from its notice: the same death is not mourned twice (the reading that stands).
    t.sound.realTime({ ...at(600, h('lamech_death', 599)), texts: [MOURNING_TEXT] });
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.mourning}"`, 'endInterlude']);
  });

  it('Lamech\'s death under a screen that covers the game: mourning ends, and sounds again from its start when the text that still stands is back, as in the turn-based game', () => {
    const t = playing();
    t.sound.realTime({ ...at(600, h('lamech_death', 599)), texts: [MOURNING_TEXT] });
    // The menu (or the skills) over the game: the text is out of view, mourning ends.
    t.sound.realTime({ ...at(600, h('lamech_death', 599)), screen: 'cover' });
    t.sound.realTime({ ...at(600, h('lamech_death', 599)), screen: 'cover' });
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.mourning}"`, 'endInterlude']);
    // Back at the text: mourning again, from its start.
    t.sound.realTime({ ...at(600, h('lamech_death', 599)), texts: [MOURNING_TEXT] });
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.mourning}"`, 'endInterlude', `playInterlude "${PIECES.mourning}"`]);
    // Closed for good, and again under the menu and back without its text: nothing more.
    t.sound.realTime(at(600, h('lamech_death', 599)));
    t.sound.realTime({ ...at(600, h('lamech_death', 599)), screen: 'cover' });
    t.sound.realTime({ ...at(600, h('lamech_death', 599)), texts: [MOURNING_TEXT] });
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.mourning}"`, 'endInterlude', `playInterlude "${PIECES.mourning}"`, 'endInterlude']);
  });

  it('a failure: `not yet` takes the place of a piece in between; the building music comes back when the game plays again', () => {
    const t = playing();
    t.sound.realTime(at(20, h('alert', 19)));
    t.calls.length = 0;
    t.sound.realTime({ ...at(20, h('alert', 19)), phase: 'failed', texts: ['failure.member_in_danger'] });
    expect(t.calls.slice(0, 2)).toEqual(['endInterlude', `playMusic "${PIECES.notYet}"`]);
    t.calls.length = 0;
    t.sound.realTime(at(20));
    expect(t.calls[0]).toMatch(/^playRotation /);
  });

  it('the closing: no piece in between and no cue; the finished ark after its last panel, as today', () => {
    const t = playing();
    t.sound.realTime({ ...at(90, h('stage_finished', 89, 'window')), build: { id: null, stages: STAGES.map(() => ({ built: 1, finished: true })) }, phase: 'complete', texts: ['event.complete'] });
    expect(interludes(t.calls)).toEqual([]);
    expect(t.calls).toContain('stopMusic {"fadeMs":1500}');
    t.sound.realTime({ screen: 'play', texts: ['instruction.did_so'], phase: 'complete', tick: 90, happenings: [] });
    t.calls.length = 0;
    t.sound.realTime({ screen: 'play', texts: [], phase: 'complete', tick: 90, happenings: [] });
    expect(t.calls).toContain(`playMusic "${PIECES.finishedArk}"`);
  });

  it('every happening has its piece or its sound; the pieces rank as in the turn-based game; danger is the alert\'s alone', () => {
    expect(HAPPENING_PIECES).toEqual([
      ['alert', PIECES.danger],
      ['warned', PIECES.warning],
      ['evening', PIECES.worship],
      ['smith', PIECES.market],
    ]);
    const covered = new Set<string>([...HAPPENING_PIECES.map(([id]) => id), 'stage_finished', 'lamech_death', 'skill_learned']);
    expect(HAPPENINGS.filter((id) => !covered.has(id))).toEqual([]);
    expect(HAPPENINGS).not.toContain('region_unsafe');
    expect(asideOf([h('stage_finished', 1, 'frame'), h('smith', 1), h('evening', 1)])).toBe(PIECES.worship);
    expect(asideOf([h('stage_finished', 1, 'frame')])).toBeNull();
    expect(asideOf([h('alert', 1), h('smith', 1)], true)).toBe(PIECES.market);
    expect(cueDue([h('stage_finished', 1, 'frame')])).toBe(true);
    expect(cueDue([h('stage_finished', 1, 'compartments')])).toBe(false);
  });
});

describe('the silence under instruction panels, the design screen and the notes view', () => {
  const instructions = contentItems.filter((item) => item.kind === 'instruction').map((item) => item.id);

  it.each(instructions)('%s holds the sound while it stands and releases it when it goes, and no happening sounds into it', (id) => {
    const t = playing();
    // The start's four on the play screen, the design's on the design screen over the game, the closing's over the map.
    const screen = id === 'instruction.reason' || id === 'instruction.household' || id === 'instruction.animals' || id === 'instruction.food' || id === 'instruction.did_so' ? 'play' : 'cover';
    t.sound.realTime({ ...at(20), screen, texts: [id] });
    expect(t.calls[0]).toBe('hold');
    t.sound.realTime({ ...at(21, h('alert', 21), h('stage_finished', 21, 'frame')), screen, texts: [id] });
    expect(interludes(t.calls)).toEqual([]);
    t.sound.realTime({ ...at(21, h('alert', 21)), screen, texts: [] });
    expect(t.calls.filter((call) => call === 'release')).toHaveLength(1);
    // The happening that came during the hold is dropped, not kept for the release.
    expect(interludes(t.calls)).toEqual([]);
  });

  it('has a test for every instruction panel of the content index', () => {
    expect(instructions).toHaveLength(11);
  });

  it('the notes view holds for as long as it is open', () => {
    const t = playing();
    t.sound.realTime({ ...at(20), screen: 'cover', notes: true });
    t.sound.realTime({ ...at(20, h('evening', 20)), screen: 'cover', notes: true });
    expect(t.calls).toEqual(['hold', 'setScene undefined']);
    t.sound.realTime({ ...at(20, h('evening', 20)), screen: 'play' });
    expect(t.calls.filter((call) => call === 'release')).toHaveLength(1);
    expect(interludes(t.calls)).toEqual([]);
  });

  it('mourning waits for the end of a hold where its text still stands, and is dropped where it does not', () => {
    const t = playing();
    t.sound.realTime({ ...at(600, h('lamech_death', 599)), texts: ['instruction.reason', MOURNING_TEXT] });
    expect(interludes(t.calls)).toEqual([]);
    t.sound.realTime({ ...at(600, h('lamech_death', 599)), texts: [MOURNING_TEXT] });
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.mourning}"`]);
    const gone = playing();
    gone.sound.realTime({ ...at(600, h('lamech_death', 599)), screen: 'cover', notes: true });
    // Time runs on before its text ever stood: it is let go of.
    gone.sound.realTime(at(600 + FRESH_TICKS + 1, h('lamech_death', 599)));
    gone.sound.realTime({ ...at(600 + FRESH_TICKS + 1, h('lamech_death', 599)), texts: [MOURNING_TEXT] });
    expect(interludes(gone.calls)).toEqual([]);
  });
});

describe('time: the game\'s speed and pauses never touch the sound', () => {
  it('asks for the same whether a report comes every tick, every second or every fourth, and nothing at a pause or a resume', () => {
    const runs = [1, 2, 4].map((step) => {
      const t = playing();
      for (let tick = 11; tick <= 30; tick += step) t.sound.realTime(at(tick, ...(tick >= 19 ? [h('evening', 19)] : [])));
      // Paused: the same report again and again.
      for (let i = 0; i < 5; i++) t.sound.realTime(at(30, h('evening', 19)));
      return t.calls;
    });
    expect(runs[1]).toEqual(runs[0]);
    expect(runs[2]).toEqual(runs[0]);
    expect(runs[0]).toEqual([`playInterlude "${PIECES.worship}"`]);
  });

  it('plays a piece in between through: what comes while it sounds is dropped, not queued, and the next one after it is heard', () => {
    const t = playing();
    t.sound.realTime(at(20, h('alert', 19)));
    // At 4×, more come long before the danger has rung out (50 s and its ring): each is dropped.
    t.sound.realTime({ ...at(60, h('alert', 19), h('warned', 59)) });
    t.advance(20_000);
    t.sound.realTime({ ...at(860, h('alert', 19), h('warned', 59), h('smith', 859)) });
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.danger}"`]);
    // When it has rung out, the next happening is heard; the dropped ones never come back.
    t.advance(pieceMs(PIECES.danger) + ASIDE_MARGIN_S * 1000 - 20_000);
    t.sound.realTime({ ...at(2860, h('alert', 19), h('warned', 59), h('smith', 859), h('evening', 2859)) });
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.danger}"`, `playInterlude "${PIECES.worship}"`]);
  });

  it('times a piece in between by its recording where the recording plays it: what comes before the recording has rung out is dropped', () => {
    const t = playing();
    t.sound.realTime(at(20, h('evening', 19)));
    // The engine began the recording, two and a half minutes long, far longer than the synthesized score.
    const recording = 158_000;
    expect(recording).toBeGreaterThan(pieceMs(PIECES.worship) + 30_000);
    t.lengths.set(PIECES.worship, recording);
    t.advance(pieceMs(PIECES.worship) + ASIDE_MARGIN_S * 1000);
    t.sound.realTime(at(21, h('warned', 21)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.worship}"`]);
    // Once the recording has rung out, the next happening is heard.
    t.advance(recording - pieceMs(PIECES.worship));
    t.sound.realTime(at(22, h('warned', 21), h('smith', 22)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.worship}"`, `playInterlude "${PIECES.market}"`]);
  });

  it('times a piece in between by its score where the score plays it (its recording came too late), and by the score while that is not known yet', () => {
    const t = playing();
    t.sound.realTime(at(20, h('alert', 19)));
    // While the engine waits for the recording it says nothing: the score's length holds, and the piece counts as sounding.
    t.advance(1_000);
    t.sound.realTime(at(21, h('warned', 21)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.danger}"`]);
    // The recording did not come in time: the engine began the score, and says its length.
    t.lengths.set(PIECES.danger, pieceMs(PIECES.danger));
    t.advance(pieceMs(PIECES.danger) + ASIDE_MARGIN_S * 1000 - 1_000);
    t.sound.realTime(at(22, h('warned', 21), h('smith', 22)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.danger}"`, `playInterlude "${PIECES.market}"`]);
  });

  it('ends a piece in between that the recording plays at its end, as one the score plays: only while it still sounds', () => {
    const t = playing();
    t.sound.realTime(at(20, h('evening', 19)));
    t.lengths.set(PIECES.worship, 158_000);
    // Leaving the building music while the recording sounds ends it; after its end nothing is ended.
    t.advance(100_000);
    t.sound.realTime({ ...at(21), screen: 'title' });
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.worship}"`, 'endInterlude']);
    const late = playing();
    late.sound.realTime(at(20, h('evening', 19)));
    late.lengths.set(PIECES.worship, 158_000);
    late.advance(158_000 + ASIDE_MARGIN_S * 1000);
    late.sound.realTime({ ...at(21), screen: 'title' });
    expect(interludes(late.calls)).toEqual([`playInterlude "${PIECES.worship}"`]);
  });

  it('counts a piece\'s time only while the sound can be heard: a hold and a hidden page add to it', () => {
    const t = playing();
    t.sound.realTime(at(20, h('evening', 19)));
    t.sound.realTime({ ...at(20), screen: 'cover', notes: true });
    t.advance(pieceMs(PIECES.worship) + ASIDE_MARGIN_S * 1000);
    t.sound.realTime({ ...at(20), screen: 'play' });
    t.hide(true);
    t.advance(600_000);
    t.hide(false);
    t.sound.realTime(at(21));
    // Still the worship evening's turn: a warning that comes now is dropped.
    t.sound.realTime(at(22, h('warned', 22)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.worship}"`]);
    t.advance(pieceMs(PIECES.worship) + ASIDE_MARGIN_S * 1000);
    t.sound.realTime(at(23, h('warned', 22), h('smith', 23)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.worship}"`, `playInterlude "${PIECES.market}"`]);
  });

  it('plays nothing for a happening further back than three seconds of the game at 1× (a run of many ticks at once); the speed is not read', () => {
    expect(FRESH_TICKS).toBe(3 * rt.TICKS_PER_SECOND);
    expect(isFresh(h('alert', 100), 100 + FRESH_TICKS)).toBe(true);
    expect(isFresh(h('alert', 100), 100 + FRESH_TICKS + 1)).toBe(false);
    const t = playing();
    t.sound.realTime(at(1000, h('alert', 100), h('warned', 999)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.warning}"`]);
  });

  it('plays nothing for what stands when the page is opened, or shown again', () => {
    const opened = make();
    opened.tap();
    opened.sound.realTime(at(500, h('alert', 499), h('stage_finished', 499, 'frame')));
    expect(interludes(opened.calls)).toEqual([]);
    const shown = playing();
    shown.hide(true);
    shown.sound.realTime(at(11, h('alert', 11)));
    shown.hide(false);
    shown.sound.realTime(at(12, h('alert', 11), h('smith', 12)));
    expect(interludes(shown.calls)).toEqual([]);
    // What comes afterwards is heard.
    shown.sound.realTime(at(13, h('alert', 11), h('smith', 12), h('warned', 13)));
    expect(interludes(shown.calls)).toEqual([`playInterlude "${PIECES.warning}"`]);
  });

  it('after a return to a restore point, a happening that comes again is a new one; what stands at the point returned to is not played', () => {
    const t = playing();
    t.sound.realTime(at(700, h('alert', 650)));
    expect(interludes(t.calls)).toEqual([]);
    t.sound.realTime(at(651, h('alert', 650)));
    expect(interludes(t.calls)).toEqual([]);
    t.advance(pieceMs(PIECES.danger) + ASIDE_MARGIN_S * 1000);
    // Back to tick 600 (the alert of tick 599 stands there, as the state's last events): laid down, not played.
    t.sound.realTime(at(600, h('alert', 599)));
    expect(interludes(t.calls)).toEqual([]);
    t.sound.realTime(at(651, h('alert', 599), h('warned', 650)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.warning}"`]);
    // And the same warning at the same tick after another return is heard again.
    t.advance(pieceMs(PIECES.warning) + ASIDE_MARGIN_S * 1000);
    t.sound.realTime(at(600));
    t.sound.realTime(at(651, h('warned', 650)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.warning}"`, `playInterlude "${PIECES.warning}"`]);
  });

  it('asks nothing for a happening before the first gesture, or with the sound off', () => {
    const asleep = make();
    asleep.sound.realTime(at(10));
    asleep.sound.realTime(at(20, h('alert', 20)));
    expect(interludes(asleep.calls)).toEqual([]);
    const off = make({ enabled: false });
    off.tap();
    off.sound.realTime(at(10));
    off.calls.length = 0;
    off.sound.realTime({ ...at(20, h('alert', 20), h('stage_finished', 20, 'door'), h('skill_learned', 20), h('lamech_death', 20)), texts: [MOURNING_TEXT], build: build(2) });
    // The music is still placed (the stage's rotation, once), so that turning it on lets the right piece begin: no happening is asked for.
    expect(off.calls).toEqual([`playRotation ["music.decks","${PIECES.building}"] {"pauseMs":${ROTATION_PAUSE_MS}}`]);
  });
});

describe('no sound at a season\'s end (decision 179)', () => {
  it('the game in real time never asks for `sound.season_end`', () => {
    const files = ['src/app/rt', 'src/ui/rt'].flatMap((dir) => readdirSync(dir).filter((name) => name.endsWith('.ts')).map((name) => join(dir, name)));
    for (const file of [...files, 'src/app/sound/realtime.ts']) expect(readFileSync(file, 'utf8'), file).not.toContain('sound.season_end');
    const t = playing();
    t.sound.realTime(at(rt.SEASON_TICKS - 1));
    t.sound.realTime(at(rt.SEASON_TICKS));
    t.sound.realTime(at(rt.SEASON_TICKS + 1));
    expect(t.calls).toEqual([]);
  });
});

describe('the cue for a finished stage is never dropped (decision 150), but under mourning and a hold', () => {
  it.each([
    ['alert', PIECES.danger],
    ['warned', PIECES.warning],
    ['evening', PIECES.worship],
    ['smith', PIECES.market],
  ] as const)('a stage\'s end while the piece of %s sounds: the cue at once, in its place, and that piece is not asked for again', (id, piece) => {
    const t = playing();
    t.sound.realTime(at(20, h(id, 19)));
    t.advance(5_000);
    t.sound.realTime({ ...at(40, h(id, 19), h('stage_finished', 39, 'frame')), build: build(1) });
    expect(interludes(t.calls)).toEqual([`playInterlude "${piece}"`, `playInterlude "${PIECES.stageChecked}"`]);
    // The cue sounds now: what comes meanwhile is dropped, the piece it replaced does not come back.
    t.advance(1_000);
    t.sound.realTime(at(41, h(id, 19), h('stage_finished', 39, 'frame'), h('smith', 41)));
    t.advance(pieceMs(PIECES.stageChecked) + 3000);
    t.sound.realTime(at(42, h(id, 19), h('stage_finished', 39, 'frame'), h('smith', 41)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${piece}"`, `playInterlude "${PIECES.stageChecked}"`]);
  });

  it('a stage\'s end in the same moment as an alert, a warning and an evening: the cue, and none of them', () => {
    const t = playing();
    t.sound.realTime(at(20, h('alert', 19), h('warned', 19), h('evening', 19), h('stage_finished', 19, 'frame')));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.stageChecked}"`]);
  });

  it('a cue in the place of another cue (two stages in a row): the second is heard too', () => {
    const t = playing();
    t.sound.realTime(at(20, h('stage_finished', 19, 'frame')));
    t.advance(2_000);
    t.sound.realTime(at(21, h('stage_finished', 19, 'frame'), h('stage_finished', 21, 'door')));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.stageChecked}"`, `playInterlude "${PIECES.stageChecked}"`]);
  });

  it('under mourning: no cue (mourning before everything); the next stage\'s piece is asked for all the same', () => {
    const t = playing();
    t.sound.realTime({ ...at(600, h('lamech_death', 599)), texts: [MOURNING_TEXT] });
    t.calls.length = 0;
    t.sound.realTime({ ...at(601, h('lamech_death', 599), h('stage_finished', 600, 'door')), texts: [MOURNING_TEXT], build: build(2) });
    expect(interludes(t.calls)).toEqual([]);
    expect(t.calls.filter((call) => call.startsWith('playRotation'))).toHaveLength(2);
  });

  it('under a hold: no cue, then or at the release; the next stage\'s piece is asked for after the release', () => {
    const t = playing();
    t.sound.realTime({ ...at(20), texts: ['instruction.reason'] });
    t.sound.realTime({ ...at(21, h('stage_finished', 20, 'door')), texts: ['instruction.reason'], build: build(2) });
    expect(t.calls).toEqual(['hold']);
    t.sound.realTime({ ...at(22, h('stage_finished', 20, 'door')), build: build(2) });
    expect(t.calls).toEqual(['hold', 'release', `playRotation ["music.decks","${PIECES.building}"] {"pauseMs":${ROTATION_PAUSE_MS}}`]);
  });
});

describe('the danger piece rests', () => {
  it('is not asked for again for five minutes of the sound\'s own clock, however many alerts come; the others are not held back', () => {
    expect(DANGER_REST_MS).toBe(300_000);
    const t = playing();
    t.sound.realTime(at(20, h('alert', 19)));
    t.advance(pieceMs(PIECES.danger) + 3000);
    // An alert in the rest: no piece, and it is not kept for later.
    t.sound.realTime(at(30, h('alert', 19), h('alert', 29)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.danger}"`]);
    // A warning in the rest is heard.
    t.sound.realTime(at(40, h('alert', 19), h('alert', 29), h('warned', 39)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.danger}"`, `playInterlude "${PIECES.warning}"`]);
    // A hold does not count towards the rest: the clock stands under it.
    t.sound.realTime({ ...at(41), texts: ['instruction.reason'] });
    t.advance(600_000);
    t.sound.realTime(at(42));
    t.advance(300_000 - (pieceMs(PIECES.danger) + 3000) - 1);
    t.sound.realTime(at(50, h('alert', 49)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.danger}"`, `playInterlude "${PIECES.warning}"`]);
    // Five minutes after it was asked for, an alert has its piece again.
    t.advance(1);
    t.sound.realTime(at(60, h('alert', 49), h('alert', 59)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.danger}"`, `playInterlude "${PIECES.warning}"`, `playInterlude "${PIECES.danger}"`]);
  });

  it('a region that becomes unsafe has no piece (it is not a happening)', () => {
    expect((HAPPENINGS as readonly string[]).includes('region_unsafe')).toBe(false);
  });
});

describe('what a piece in between is counted by', () => {
  it('two happenings of a kind at different ticks are two: each is heard', () => {
    for (const id of ['alert', 'warned', 'evening', 'smith'] as const) {
      const t = playing();
      t.sound.realTime(at(20, h(id, 19)));
      t.advance(DANGER_REST_MS);
      t.sound.realTime(at(2000, h(id, 19), h(id, 1999)));
      expect(interludes(t.calls), id).toHaveLength(2);
    }
  });

  it('the margin after a piece is three seconds: another piece is dropped 2999 ms after the piece\'s own length, and heard at 3000', () => {
    expect(ASIDE_MARGIN_S).toBe(3);
    const t = playing();
    t.sound.realTime(at(20, h('warned', 19)));
    t.advance(pieceMs(PIECES.warning) + 2999);
    t.sound.realTime(at(21, h('warned', 19), h('evening', 21)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.warning}"`]);
    t.advance(1);
    t.sound.realTime(at(22, h('warned', 19), h('evening', 21), h('smith', 22)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.warning}"`, `playInterlude "${PIECES.market}"`]);
  });

  it('the clock stands while the sound is off: turned off and on again, the piece still has its time, and what comes is dropped', () => {
    const t = playing();
    t.sound.realTime(at(20, h('warned', 19)));
    t.sound.setEnabled(false);
    t.advance(pieceMs(PIECES.warning) + 60_000);
    t.sound.setEnabled(true);
    t.sound.realTime(at(30, h('warned', 19), h('evening', 30)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.warning}"`]);
    t.advance(pieceMs(PIECES.warning) + 3000);
    t.sound.realTime(at(40, h('warned', 19), h('evening', 30), h('smith', 40)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.warning}"`, `playInterlude "${PIECES.market}"`]);
  });
});

describe('the hold comes first: under a hold nothing is asked of the engine (the reviewer\'s probe)', () => {
  const build2 = build(2);
  const instructions = contentItems.filter((item) => item.kind === 'instruction').map((item) => item.id);
  const ON_PLAY = new Set(['instruction.reason', 'instruction.household', 'instruction.animals', 'instruction.food', 'instruction.did_so']);
  const panels: { readonly name: string; readonly extra: Partial<RtSoundSituation> }[] = [
    ...instructions.map((id) => ({ name: id, extra: { texts: [id], screen: ON_PLAY.has(id) ? ('play' as const) : ('cover' as const) } })),
    { name: 'notes', extra: { screen: 'cover' as const, notes: true } },
  ];
  /** What a report may ask of the engine while a hold stands: the hold, and (where a screen covers the map) that no map is in view. */
  const allowed = (call: string): boolean => call === 'hold' || call === 'setScene undefined';
  /** What begins or asks for music or a short sound: never while a hold stands, in any case below. */
  const beginsSound = (call: string): boolean => /^(playMusic|playRotation|playInterlude|playSound|prepare)\b/.test(call);
  const cases = panels.flatMap((panel) => HAPPENINGS.flatMap((id) => (['before', 'same', 'after'] as const).map((when) => [panel.name, id, when, panel.extra] as const)));

  it('has a case for every instruction panel and the notes view, every happening, and the tick before, of and after (252: the review\'s 288 without `region_unsafe`, which is no happening now)', () => {
    expect(HAPPENINGS).toHaveLength(7);
    expect(cases).toHaveLength(12 * 7 * 3);
  });

  it.each(cases)('%s / %s / %s', (_name, id, when, extra) => {
    const t = playing();
    const happening: Happening = id === 'stage_finished' ? { id, tick: 0, stage: 'door' } : { id, tick: 0 };
    const texts = (base: readonly string[]): string[] => (id === 'lamech_death' ? [...base, MOURNING_TEXT] : [...base]);
    const stage = id === 'stage_finished' ? build2 : build(1);
    const hs: Happening[] = [];
    if (when === 'before') {
      hs.push({ ...happening, tick: 19 });
      t.sound.realTime({ ...at(20, ...hs), texts: texts([]), build: stage });
      t.advance(25);
    } else if (when === 'after') {
      t.sound.realTime({ ...at(20), ...extra });
      t.advance(25);
      hs.push({ ...happening, tick: 20 });
    } else hs.push({ ...happening, tick: 20 });
    const mark = t.calls.length;
    t.sound.realTime({ ...at(21, ...hs), ...extra, texts: texts(extra.texts ?? []), build: stage });
    t.advance(25);
    t.sound.realTime({ ...at(22, ...hs), ...extra, texts: texts(extra.texts ?? []), build: stage });
    const held = t.calls.slice(mark);
    // The panel's report begins with its hold (unless it stood already), and nothing but the hold is asked while it stands.
    if (when !== 'after') expect(held[0]).toBe('hold');
    expect(held.filter(beginsSound)).toEqual([]);
    expect(held.filter((call) => !allowed(call))).toEqual([]);
    // At the release: the release first; mourning comes back under its text that still stands, and nothing else in between is played.
    const release = t.calls.length;
    t.advance(25);
    t.sound.realTime({ ...at(23, ...hs), texts: texts([]), build: stage });
    const after = t.calls.slice(release);
    expect(after[0]).toBe('release');
    const played = after.filter((call) => call.startsWith('playInterlude') || call.startsWith('playSound'));
    expect(played).toEqual(id === 'lamech_death' && when !== 'before' ? [`playInterlude "${PIECES.mourning}"`] : []);
  });

  // A panel that appears while something sounds: a piece in between, the cue, or mourning; and the closing's last panel, which also
  // comes straight over the building music. While the hold stands, the only further calls allowed are those that stop music:
  // `endInterlude` (a piece in between or mourning gives way), and `stopMusic` for the closing's panel (the turn-based body fades the
  // music out until the closing's last panel has been read).
  const SOUNDING = ['danger', 'warning', 'evening', 'market', 'cue', 'mourning'] as const;
  type Sounding = (typeof SOUNDING)[number] | 'nothing';
  const CLOSING: Partial<RtSoundSituation> = { screen: 'play', texts: ['instruction.did_so'], phase: 'complete' };
  const sounding: (readonly [string, Sounding, Partial<RtSoundSituation>])[] = [
    ...panels.flatMap((panel) => SOUNDING.map((kind) => [panel.name, kind, panel.extra] as const)),
    ...(['nothing', ...SOUNDING] as const).map((kind) => ['closing', kind, CLOSING] as const),
  ];
  /** What may be asked while the hold stands where something sounded: the hold, no map in view, and what stops music. */
  const stops = (call: string): boolean => allowed(call) || call === 'endInterlude' || call.startsWith('stopMusic');

  it('has a case for every instruction panel and the notes view with each kind of piece sounding, and for the closing\'s last panel (79)', () => {
    expect(sounding).toHaveLength(12 * 6 + 7);
  });

  it.each(sounding)('%s over %s', (_name, kind, extra) => {
    const t = playing();
    const start: Record<Sounding, Happening[]> = {
      nothing: [],
      danger: [h('alert', 19)],
      warning: [h('warned', 19)],
      evening: [h('evening', 19)],
      market: [h('smith', 19)],
      cue: [h('stage_finished', 19, 'frame')],
      mourning: [h('lamech_death', 19)],
    };
    const hs = start[kind];
    t.sound.realTime({ ...at(20, ...hs), texts: kind === 'mourning' ? [MOURNING_TEXT] : [] });
    if (kind !== 'nothing') expect(interludes(t.calls)).toHaveLength(1);
    t.advance(25);
    const mark = t.calls.length;
    t.sound.realTime({ ...at(21, ...hs), ...extra });
    t.advance(25);
    t.sound.realTime({ ...at(22, ...hs), ...extra });
    const held = t.calls.slice(mark);
    expect(held[0]).toBe('hold');
    expect(held.filter(beginsSound)).toEqual([]);
    expect(held.filter((call) => !stops(call))).toEqual([]);
    if (extra === CLOSING) expect(held).toContain('stopMusic {"fadeMs":1500}');
  });
});
