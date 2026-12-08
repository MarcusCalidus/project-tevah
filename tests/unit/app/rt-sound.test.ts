import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentItems } from '../../../src/content/index.ts';
import type { AmbientFiles, Engine } from '../../../src/app/sound/engine.ts';
import { ROTATION_PAUSE_MS, createSound } from '../../../src/app/sound/index.ts';
import type { SoundHost, SoundOptions } from '../../../src/app/sound/index.ts';
import { ASIDE_MARGIN_S, FRESH_SECONDS, HAPPENING_PIECES, HAPPENINGS, MOURNING_TEXT, asideOf, isFresh, pieceMs, turnSituationOf } from '../../../src/app/sound/realtime.ts';
import type { Happening, HappeningId, RtSoundSituation } from '../../../src/app/sound/realtime.ts';
import { PIECES } from '../../../src/app/sound/situation.ts';
import type { BuildState } from '../../../src/app/sound/stages.ts';
import { rt, STAGES } from '../../../src/sim/index.ts';

/*
 * The sound of the game in real time (step 30, docs/rtwp-plan.md section 6): the rules of `realTime` in `src/app/sound/index.ts`, run
 * against a stand-in engine that writes down every call, on a page whose clock the test moves by hand.
 */

function stand(): { readonly audio: Engine; readonly calls: string[] } {
  const calls: string[] = [];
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
    setScene: note('setScene'),
    hold: note('hold'),
    release: note('release'),
    prepare: note('prepare'),
    recorded: () => 'off',
    useAmbience: (recordings) => void calls.push(recordings ? 'useAmbience' : 'useAmbience none'),
    setVolume: note('setVolume'),
    pause: () => (calls.push('pause'), Promise.resolve()),
    resume: () => (calls.push('resume'), Promise.resolve()),
  };
  return { audio, calls };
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
const at = (tick: number, ...happenings: Happening[]): RtSoundSituation => ({ screen: 'play', texts: [], build: build(1), tick, speed: 1, happenings });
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
    t.sound.realTime({ screen: 'play', texts: ['event.commission'], build: unbegun, tick: 0, speed: 1, happenings: [] });
    expect(t.calls).toContain(`playMusic "${PIECES.opening}"`);
    t.calls.length = 0;
    t.sound.realTime({ screen: 'play', texts: ['instruction.reason'], build: unbegun, tick: 0, speed: 1, happenings: [] });
    expect(t.calls.slice(0, 2)).toEqual(['hold', `playRotation ["music.clearing","${PIECES.building}"] {"pauseMs":${ROTATION_PAUSE_MS}}`]);
    t.calls.length = 0;
    t.sound.realTime({ screen: 'play', texts: [], build: unbegun, tick: 0, speed: 1, happenings: [] });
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
    ['region_unsafe', PIECES.danger],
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
    // Told at a season's end together with a region that became unsafe: mourning only, before its text not at all.
    t.sound.realTime(at(600, h('alert', 19), h('lamech_death', 599), h('region_unsafe', 599)));
    expect(interludes(t.calls)).toEqual([]);
    t.sound.realTime({ ...at(600, h('alert', 19), h('lamech_death', 599), h('region_unsafe', 599)), texts: [MOURNING_TEXT] });
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.mourning}"`]);
    // Nothing else while it stands, also what comes meanwhile.
    t.sound.realTime({ ...at(600, h('lamech_death', 599), h('evening', 600)), texts: [MOURNING_TEXT] });
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.mourning}"`]);
    // The text closes: mourning ends.
    t.sound.realTime(at(600, h('lamech_death', 599), h('evening', 600)));
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.mourning}"`, 'endInterlude']);
    // The text again (a screen over it and back): the same death is not mourned twice.
    t.sound.realTime({ ...at(600, h('lamech_death', 599)), texts: [MOURNING_TEXT] });
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.mourning}"`, 'endInterlude']);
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
    t.sound.realTime({ screen: 'play', texts: ['instruction.did_so'], phase: 'complete', tick: 90, speed: 1, happenings: [] });
    t.calls.length = 0;
    t.sound.realTime({ screen: 'play', texts: [], phase: 'complete', tick: 90, speed: 1, happenings: [] });
    expect(t.calls).toContain(`playMusic "${PIECES.finishedArk}"`);
  });

  it('every happening has its piece or its sound, and the pieces rank as in the turn-based game, the cue last', () => {
    expect(HAPPENING_PIECES.map(([, piece]) => piece)).toEqual([PIECES.danger, PIECES.danger, PIECES.warning, PIECES.worship, PIECES.market, PIECES.stageChecked]);
    const covered = new Set<string>([...HAPPENING_PIECES.map(([id]) => id), 'lamech_death', 'skill_learned']);
    expect(HAPPENINGS.filter((id) => !covered.has(id))).toEqual([]);
    expect(asideOf([h('stage_finished', 1, 'frame'), h('smith', 1), h('evening', 1)])).toBe(PIECES.worship);
    expect(asideOf([h('stage_finished', 1, 'compartments')])).toBeNull();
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
    gone.sound.realTime(at(600 + FRESH_SECONDS * rt.TICKS_PER_SECOND + 1, h('lamech_death', 599)));
    gone.sound.realTime({ ...at(600 + FRESH_SECONDS * rt.TICKS_PER_SECOND + 1, h('lamech_death', 599)), texts: [MOURNING_TEXT] });
    expect(interludes(gone.calls)).toEqual([]);
  });
});

describe('time: the game\'s speed and pauses never touch the sound', () => {
  it('asks for the same at 1×, 2× and 4×, and nothing at a pause or a resume', () => {
    const runs = ([1, 2, 4] as const).map((speed) => {
      const t = playing();
      t.sound.realTime({ ...at(20, h('evening', 19)), speed });
      t.sound.realTime({ ...at(21, h('evening', 19)), speed });
      return t.calls;
    });
    expect(runs[1]).toEqual(runs[0]);
    expect(runs[2]).toEqual(runs[0]);
    expect(runs[0]).toEqual([`playInterlude "${PIECES.worship}"`]);
  });

  it('plays a piece in between through: what comes while it sounds is dropped, not queued, and the next one after it is heard', () => {
    const t = playing();
    t.sound.realTime({ ...at(20, h('alert', 19)), speed: 4 });
    // At 4×, more come long before the danger has rung out (50 s and its ring): each is dropped.
    t.sound.realTime({ ...at(60, h('alert', 19), h('warned', 59)), speed: 4 });
    t.advance(20_000);
    t.sound.realTime({ ...at(860, h('alert', 19), h('warned', 59), h('smith', 859)), speed: 4 });
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.danger}"`]);
    // When it has rung out, the next happening is heard; the dropped ones never come back.
    t.advance(pieceMs(PIECES.danger) + ASIDE_MARGIN_S * 1000 - 20_000);
    t.sound.realTime({ ...at(2860, h('alert', 19), h('warned', 59), h('smith', 859), h('evening', 2859)), speed: 4 });
    expect(interludes(t.calls)).toEqual([`playInterlude "${PIECES.danger}"`, `playInterlude "${PIECES.worship}"`]);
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

  it('plays nothing for a happening further back than a few seconds of the game (a run of many ticks at once)', () => {
    const fresh = FRESH_SECONDS * rt.TICKS_PER_SECOND;
    expect(isFresh(h('alert', 100), 100 + fresh, 1)).toBe(true);
    expect(isFresh(h('alert', 100), 100 + fresh + 1, 1)).toBe(false);
    expect(isFresh(h('alert', 100), 100 + 4 * fresh, 4)).toBe(true);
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
