import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { guessQuality, isPhoneFacts } from '../../../src/render/quality.ts';
import { createAmbienceFiles, AMBIENCE_FILES } from '../../../src/app/sound/ambience.ts';
import type { AmbientFiles, Engine } from '../../../src/app/sound/engine.ts';
import { PENDING_MS, ROTATION_PAUSE_MS, createSound, keyWakes, QUIET_KEYS, SCENE_EVERY_MS, SWITCH_HOOK } from '../../../src/app/sound/index.ts';
import type { SoundHost, SoundOptions } from '../../../src/app/sound/index.ts';
import { sceneOfMap } from '../../../src/app/sound/scene.ts';
import { FETCH_ORDER, LITTLE_MEMORY_GB, MUSIC_INDEX, createMusicFiles, createSeam, musicSource, readMusicIndex } from '../../../src/app/sound/recorded.ts';
import { MUSIC_IN_BUILD } from '../../../src/app/sound/music-build.ts';
import { VOLUME_SETTLED_S } from '../../../src/app/sound/engine.ts';
import { VOLUME_TIME_CONSTANT } from '../../../src/audio/engine/volume.ts';
import { seasonEndSound } from '../../../src/ui/play/logic.ts';
import { PHASE_OF_STAGE, begun, phaseOf, pieceOfPhase } from '../../../src/app/sound/stages.ts';
import { BUILD_PHASES, CATALOG } from '../../../src/audio/catalog.ts';
import { STAGES } from '../../../src/sim/index.ts';
import { PIECES, SHORT_SOUNDS, cueOf } from '../../../src/app/sound/situation.ts';
import type { SoundSituation } from '../../../src/app/sound/situation.ts';
import { readOptions, soundIsOn, writeOptions } from '../../../src/app/options.ts';
import type { OptionsStorage } from '../../../src/app/options.ts';

/** A stand-in for the sound engine: it plays nothing and writes down every call, in order. */
function stand(): { readonly audio: Engine; readonly calls: string[]; recordedState: 'off' | 'on' | 'stopped' } {
  const calls: string[] = [];
  const state = { recordedState: 'off' as 'off' | 'on' | 'stopped' };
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
    interludeMs: () => undefined,
    setScene: note('setScene'),
    hold: note('hold'),
    release: note('release'),
    prepare: note('prepare'),
    useRecorded: (files) => void calls.push(files ? `useRecorded ${files.pieces.map((piece) => piece.id).join(' ')}` : 'useRecorded none'),
    expectRecordings: () => void calls.push('expectRecordings'),
    recorded: () => state.recordedState,
    useAmbience: (recordings) => void calls.push(recordings ? 'useAmbience' : 'useAmbience none'),
    setVolume: note('setVolume'),
    pause: () => (calls.push('pause'), Promise.resolve()),
    resume: () => (calls.push('resume'), Promise.resolve()),
  };
  return { audio, calls, get recordedState() { return state.recordedState; }, set recordedState(value) { state.recordedState = value; } };
}

/** A page that the test drives by hand. */
function page() {
  const gestures = new Set<(onSwitch: boolean) => void>();
  const waiting = new Map<number, { run: () => void; ms: number; due: number }>();
  let clock = 0;
  const visible = new Set<(hidden: boolean) => void>();
  const timers = new Map<number, () => void>();
  let next = 0;
  const host: SoundHost = {
    gestures: (listener) => (gestures.add(listener), () => void gestures.delete(listener)),
    visibility: (listener) => (visible.add(listener), () => void visible.delete(listener)),
    after: (run, ms) => {
      const id = next++;
      waiting.set(id, { run, ms, due: clock + ms });
      return () => void waiting.delete(id);
    },
    every: (run) => {
      const id = next++;
      timers.set(id, run);
      return () => void timers.delete(id);
    },
  };
  return {
    host,
    tap: (onSwitch = false) => gestures.forEach((listener) => listener(onSwitch)),
    /** The waits that are pending, and the moment they come: the test says when. */
    pending: () => [...waiting.values()].map((one) => one.ms),
    /** Moves the stand-in clock on by `ms` and runs what has come due. */
    advance: (ms: number) => {
      clock += ms;
      const due = [...waiting.entries()].filter(([, one]) => one.due <= clock);
      for (const [id] of due) waiting.delete(id);
      due.forEach(([, one]) => one.run());
    },
    elapse: () => {
      const due = [...waiting.values()];
      waiting.clear();
      due.forEach((one) => one.run());
    },
    hide: (hidden: boolean) => visible.forEach((listener) => listener(hidden)),
    tick: () => [...timers.values()].forEach((run) => run()),
    listeners: () => gestures.size + visible.size + timers.size + waiting.size,
    timers: () => timers.size,
  };
}

const ambience: AmbientFiles = { layers: ['water'], read: () => Promise.resolve(new ArrayBuffer(1)) };

function make(overrides: Partial<SoundOptions> = {}) {
  const engine = stand();
  const world = page();
  const stored: boolean[] = [];
  const sound = createSound({
    audio: engine.audio,
    host: world.host,
    enabled: true,
    store: (on) => void stored.push(on),
    phone: false,
    ambience: () => ambience,
    scene: () => undefined,
    ...overrides,
  });
  return { ...engine, ...world, sound, stored, world };
}

const title: SoundSituation = { title: true, map: false, texts: [], lines: [] };
const map: SoundSituation = { title: false, map: true, texts: [], lines: [] };
const text = (...ids: string[]): SoundSituation => ({ ...map, texts: ids });
const lines = (texts: string[], ...ids: string[]): SoundSituation => ({ ...map, texts, lines: ids });

describe('nothing sounds before the first gesture', () => {
  it('asks the engine for no unlock until a tap, click or key press, and again at every later one', () => {
    const t = make();
    t.sound.situation(title);
    expect(t.calls).not.toContain('unlock');
    t.tap();
    t.tap();
    expect(t.calls.filter((call) => call === 'unlock')).toHaveLength(2);
  });

  it('does not unlock while the sound is off, and unlocks when the switch turns it on (a tap)', () => {
    const t = make({ enabled: false });
    t.tap();
    expect(t.calls).not.toContain('unlock');
    expect(t.calls[0]).toBe('setVolume 0');
    t.sound.setEnabled(true);
    expect(t.calls.at(-1)).toBe('unlock');
  });

  it('pauses when the page is hidden and resumes when it is shown, but not for a sound that is off', () => {
    const t = make();
    t.hide(true);
    t.hide(false);
    expect(t.calls).toEqual(['setVolume 1', 'useAmbience', 'pause', 'resume']);
    t.sound.setEnabled(false);
    t.elapse();
    t.calls.length = 0;
    t.hide(true);
    t.hide(false);
    expect(t.calls).toEqual(['pause']);
  });

  it('stops listening when it is disposed', () => {
    const t = make();
    t.sound.situation(map);
    expect(t.listeners()).toBe(3);
    t.sound.dispose();
    expect(t.listeners()).toBe(0);
  });
});

describe('the switch', () => {
  it('is on for a new player, and the engine volume follows it', () => {
    expect(soundIsOn({})).toBe(true);
    expect(soundIsOn({ sound: true })).toBe(true);
    expect(soundIsOn({ sound: false })).toBe(false);
    const t = make();
    expect(t.sound.enabled()).toBe(true);
    expect(t.calls[0]).toBe('setVolume 1');
  });

  it('turns the volume to nothing and rests the clock when off, back up and awake when on, and stores each choice', () => {
    const t = make();
    t.calls.length = 0;
    t.sound.setEnabled(false);
    t.sound.setEnabled(false);
    t.elapse();
    t.sound.setEnabled(true);
    expect(t.calls).toEqual(['setVolume 0', 'pause', 'setVolume 1', 'unlock']);
    expect(t.stored).toEqual([false, true]);
    expect(t.sound.enabled()).toBe(true);
  });

  it('does not unlock for the first gesture when that gesture is the switch turning the sound off', () => {
    const t = make();
    t.tap(true);
    t.sound.setEnabled(false);
    t.elapse();
    expect(t.calls).not.toContain('unlock');
    // A gesture elsewhere does nothing while it is off; turning it on later unlocks then.
    t.tap();
    expect(t.calls).not.toContain('unlock');
    t.tap(true);
    t.sound.setEnabled(true);
    expect(t.calls.filter((call) => call === 'unlock')).toHaveLength(1);
  });

  it('knows the switch by one hook that the title screen sets', () => {
    expect(SWITCH_HOOK).toBe('[data-role="sound"]');
    expect(readFileSync('src/ui/title/screen.ts', 'utf8')).toContain("soundButton.dataset['role'] = 'sound'");
  });

  it('does not wake the sound for a key that only moves the focus or modifies, and wakes it for any other', () => {
    for (const key of ['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock']) expect(keyWakes(key), key).toBe(false);
    expect(QUIET_KEYS).toHaveLength(6);
    for (const key of ['a', 'ArrowDown', 'Enter', ' ', 'Escape']) expect(keyWakes(key), key).toBe(true);
  });

  it('tabbing to the switch and turning the sound off with Enter makes no unlock', () => {
    const t = make();
    // The Tab presses never reach the controller (the page's listener drops them); Enter on the switch is the switch's own.
    t.tap(true);
    t.sound.setEnabled(false);
    t.elapse();
    expect(t.calls).not.toContain('unlock');
  });

  it('still unlocks for a gesture anywhere else first, a key press included', () => {
    const t = make();
    t.tap();
    expect(t.calls.filter((call) => call === 'unlock')).toHaveLength(1);
  });

  it('stops the clock only after the volume has fallen, and not at all if the sound is turned on again meanwhile', () => {
    const t = make();
    t.calls.length = 0;
    t.sound.setEnabled(false);
    expect(t.calls).toEqual(['setVolume 0']);
    expect(t.pending()).toEqual([Math.ceil(VOLUME_SETTLED_S * 1000)]);
    expect(VOLUME_SETTLED_S).toBeGreaterThan(VOLUME_TIME_CONSTANT * 6);
    t.elapse();
    expect(t.calls).toEqual(['setVolume 0', 'pause']);
    expect(t.pending()).toEqual([]);
    // On again within the fall, in a game of its own: the stop that was waiting is taken back and never comes.
    const again = make();
    again.sound.setEnabled(false);
    expect(again.pending()).toHaveLength(1);
    again.calls.length = 0;
    again.sound.setEnabled(true);
    expect(again.pending()).toEqual([]);
    again.elapse();
    expect(again.calls).toEqual(['setVolume 1', 'unlock']);
    expect(again.calls).not.toContain('pause');
  });

  it('pauses at once when the page is hidden during the fall, and the pending stop is gone', () => {
    const t = make();
    t.sound.setEnabled(false);
    t.calls.length = 0;
    t.hide(true);
    expect(t.calls).toEqual(['pause']);
    expect(t.pending()).toEqual([]);
  });

  it('keeps placing the music while it is off, so that turning it on lets the right piece play', () => {
    const t = make({ enabled: false });
    t.sound.situation(title);
    expect(t.calls).toContain(`playMusic "${PIECES.title}" {"loop":true}`);
  });
});

describe('which piece plays where', () => {
  it('loops the title theme on the title, and prepares the opening that its New game button leads to; nothing once the title is left', () => {
    const t = make();
    t.sound.situation(title);
    t.sound.situation(title);
    expect(t.calls.filter((call) => call.startsWith('playMusic'))).toEqual([`playMusic "music.title_theme" {"loop":true}`]);
    expect(t.calls.filter((call) => call.startsWith('prepare'))).toEqual(['prepare ["music.opening"]']);
    t.sound.situation(map);
    expect(t.calls.filter((call) => call.startsWith('prepare'))).toEqual(['prepare ["music.opening"]', 'prepare []']);
    // The long intro is prepared nowhere: it plays nowhere.
    expect(t.calls.some((call) => call.includes('music.intro'))).toBe(false);
  });

  it('plays the opening once under the first text, never looped, and the building music after the first instruction panel', () => {
    const t = make();
    t.sound.situation(title);
    t.calls.length = 0;
    t.sound.situation(text('event.commission'));
    expect(t.calls.filter((call) => call.startsWith('playMusic'))).toEqual(['playMusic "music.opening"']);
    t.calls.length = 0;
    // The same text again changes nothing.
    t.sound.situation(text('event.commission'));
    expect(t.calls).toEqual([]);
    t.sound.situation(text('instruction.reason'));
    expect(t.calls).toEqual(['hold', 'playMusic "music.seasons" {"loop":true}']);
  });

  it('never begins the opening again within one start, also after a menu and back, but does for a new game after the title', () => {
    const t = make();
    t.sound.situation(text('event.commission'));
    t.sound.situation(text('instruction.reason'));
    // Within one start: the first text, a panel, the first text again; and the player went to a menu over the game and back.
    t.sound.situation({ ...map, map: false });
    t.calls.length = 0;
    t.sound.situation(text('event.commission'));
    t.sound.situation(text('instruction.reason'));
    t.sound.situation(text('event.commission'));
    expect(t.calls.filter((call) => call.startsWith('playMusic'))).toEqual([]);
    t.sound.situation(title);
    t.sound.situation(text('event.commission'));
    expect(t.calls).toContain('playMusic "music.opening"');
  });

  it('gives a new game begun from the menu its own opening once the start\'s texts are over and the map is free', () => {
    const t = make();
    t.sound.situation(title);
    for (const one of [text('event.commission'), text('instruction.reason'), text('instruction.food'), map, lines(['worship.prayer']), map, { ...map, map: false }]) t.sound.situation(one);
    expect(calls(t, /^playMusic "music\.opening"/)).toEqual(['playMusic "music.opening"']);
    // New game, confirm: the commission's first text again.
    t.sound.situation(text('event.commission'));
    t.sound.situation(text('event.commission'));
    expect(calls(t, /^playMusic "music\.opening"/)).toEqual(['playMusic "music.opening"', 'playMusic "music.opening"']);
    t.sound.situation(text('instruction.reason'));
    t.sound.situation(map);
    expect(calls(t, /^playMusic "music\.opening"/)).toHaveLength(2);
  });

  it('plays the building music, looped, on the map', () => {
    const t = make();
    t.sound.situation(map);
    expect(t.calls.filter((call) => call.startsWith('playMusic'))).toEqual([`playMusic "music.seasons" {"loop":true}`]);
  });

  it('keeps the building music on what is opened over the map during play, and does not ask again', () => {
    const t = make();
    t.sound.situation(map);
    t.calls.length = 0;
    // The know-how view, the menu, the earlier years: the map is covered, the music goes on.
    t.sound.situation({ title: false, map: false, texts: [], lines: [] });
    t.sound.situation(map);
    expect(t.calls.filter((call) => /playMusic|stopMusic/.test(call))).toEqual([]);
  });

  const failed = { title: false, map: false, texts: [] as string[], lines: [] as string[], phase: 'failed' as const };

  it('plays not yet once, not looped, as music when a season fails, and the building music from its beginning when it begins again', () => {
    const t = make();
    t.sound.situation(map);
    t.calls.length = 0;
    t.sound.situation(failed);
    // The menu, the design screen read-only: still the failed season, nothing is asked again.
    t.sound.situation({ ...failed, texts: ['instruction.hull'] });
    t.sound.situation(failed);
    expect(t.calls.filter((call) => /playMusic|stopMusic|playInterlude/.test(call))).toEqual(['playMusic "music.not_yet"']);
    t.calls.length = 0;
    t.sound.situation(map);
    expect(t.calls.filter((call) => /playMusic|stopMusic/.test(call))).toEqual(['playMusic "music.seasons" {"loop":true}']);
  });

  it('plays not yet once when the page opens on a failed season, from the first asking on', () => {
    const t = make();
    t.sound.situation(failed);
    expect(t.calls.filter((call) => call.startsWith('playMusic'))).toEqual(['playMusic "music.not_yet"']);
  });

  const closing = { title: false, phase: 'complete' as const, lines: [] as string[] };
  const calls = (t: { calls: string[] }, pattern: RegExp): string[] => t.calls.filter((call) => pattern.test(call));

  it('places the finished ark only when the closing\'s last panel has been read, once, and begins no other music there', () => {
    const t = make({ scene: () => ({ land: {}, nearness: 0 }) });
    t.sound.situation(map);
    t.calls.length = 0;
    // The report that ends the campaign, the first page and the last panel: no music, and the last panel holds.
    t.sound.situation({ ...closing, map: true, texts: [], lines: ['stage_finished'] });
    t.sound.situation({ ...closing, map: true, texts: ['event.complete'] });
    t.sound.situation({ ...closing, map: true, texts: ['instruction.did_so'] });
    expect(calls(t, /playMusic|playInterlude/)).toEqual([]);
    expect(calls(t, /^(hold|release)$/)).toEqual(['hold']);
    // "Look at the ark": the panel is read, the piece begins, once, not looped.
    t.sound.situation({ ...closing, map: true, texts: [] });
    expect(calls(t, /playMusic|playInterlude/)).toEqual(['playMusic "music.finished_ark"']);
    expect(calls(t, /^(hold|release)$/)).toEqual(['hold', 'release']);
    expect(t.timers()).toBe(1);
  });

  it('keeps the finished ark going through the menu, the earlier years, the notes view and the panel, and never begins it twice', () => {
    const t = make();
    t.sound.situation({ ...closing, map: true, texts: ['instruction.did_so'] });
    t.sound.situation({ ...closing, map: true, texts: [] });
    t.calls.length = 0;
    t.sound.situation({ ...closing, map: false, texts: [] });
    t.sound.situation({ ...closing, map: false, texts: [], notes: true });
    t.sound.situation({ ...closing, map: false, texts: [] });
    t.sound.situation({ ...closing, map: true, texts: ['instruction.did_so'] });
    t.sound.situation({ ...closing, map: true, texts: [] });
    expect(calls(t, /playMusic|stopMusic|playInterlude/)).toEqual([]);
    expect(calls(t, /^(hold|release)$/)).toEqual(['hold', 'release', 'hold', 'release']);
  });

  it('begins the finished ark in the menu over the finished campaign when the panel was read and the player goes there', () => {
    const t = make();
    t.sound.situation({ ...closing, map: true, texts: ['instruction.did_so'] });
    t.sound.situation({ ...closing, map: false, texts: [] });
    expect(calls(t, /playMusic/)).toEqual(['playMusic "music.finished_ark"']);
  });

  it('has no finished ark for a closing shown again from the title until its panel is read again, and gives the title its theme', () => {
    const t = make();
    t.sound.situation({ ...closing, map: true, texts: ['instruction.did_so'] });
    t.sound.situation({ ...closing, map: true, texts: [] });
    t.sound.situation(title);
    t.calls.length = 0;
    t.sound.situation({ ...closing, map: true, texts: ['event.complete'] });
    expect(calls(t, /playMusic|playInterlude/)).toEqual([]);
    t.sound.situation({ ...closing, map: true, texts: ['instruction.did_so'] });
    t.sound.situation({ ...closing, map: true, texts: [] });
    expect(calls(t, /playMusic/)).toEqual(['playMusic "music.finished_ark"']);
  });

  it('goes back to the building music when the campaign is played again from an earlier year', () => {
    const t = make();
    t.sound.situation({ ...closing, map: true, texts: ['instruction.did_so'] });
    t.sound.situation({ ...closing, map: true, texts: [] });
    t.calls.length = 0;
    t.sound.situation(map);
    expect(calls(t, /playMusic/)).toEqual(['playMusic "music.seasons" {"loop":true}']);
  });

  it('plays the long intro nowhere, and no piece in between at a failure or the closing', () => {
    const t = make();
    for (const one of [title, text('event.commission'), map, failed, { ...closing, map: true, texts: [] }]) t.sound.situation(one);
    expect(calls(t, /music\.intro/)).toEqual([]);
    expect(cueOf({ ...lines(['worship.prayer'], 'warned'), phase: 'failed' }).interlude).toBeNull();
    expect(cueOf({ ...lines(['worship.prayer'], 'warned'), phase: 'complete' }).interlude).toBeNull();
  });

  it('asks for each of the three pieces in its place and nowhere else', () => {
    const t = make();
    for (const one of [title, text('event.commission'), text('instruction.reason'), map, lines(['worship.prayer']), failed, map, { ...closing, map: true, texts: ['instruction.did_so'] }, { ...closing, map: true, texts: [] }]) t.sound.situation(one);
    expect(calls(t, /^playMusic/)).toEqual([
      'playMusic "music.title_theme" {"loop":true}',
      'playMusic "music.opening"',
      'playMusic "music.seasons" {"loop":true}',
      'playMusic "music.not_yet"',
      'playMusic "music.seasons" {"loop":true}',
      'playMusic "music.finished_ark"',
    ]);
  });

  it('holds the sound while the notes view is open, from the title and from play, and releases it when it closes', () => {
    const t = make();
    t.sound.situation(title);
    t.calls.length = 0;
    t.sound.situation({ ...title, notes: true });
    t.sound.situation(title);
    t.sound.situation(map);
    t.sound.situation({ title: false, map: false, texts: [], lines: [], notes: true });
    t.sound.situation(map);
    expect(t.calls.filter((call) => call === 'hold' || call === 'release')).toEqual(['hold', 'release', 'hold', 'release']);
  });

  it('keeps the sound held in every order the screens can come in: design to notes and back, and notes from play', () => {
    // The screens are exclusive: the notes view replaces the design screen, it is never open over it. Two orders can happen.
    const design = { title: false, map: false, texts: ['instruction.hull'], lines: [] as string[] };
    const notes = { title: false, map: false, texts: [] as string[], lines: [] as string[], notes: true };
    const held = (calls: string[]) => calls.filter((call) => call === 'hold' || call === 'release');
    // 1. Design, then the notes view, then the map: hold, hold before release, release.
    const a = make();
    a.sound.situation(design);
    a.sound.situation(notes);
    a.sound.situation(map);
    expect(held(a.calls)).toEqual(['hold', 'hold', 'release', 'release']);
    // 2. The notes view closes onto the design screen (its panel is up again): held throughout, released when the design screen goes.
    const b = make();
    b.sound.situation(design);
    b.sound.situation(notes);
    b.calls.length = 0;
    b.sound.situation(design);
    expect(held(b.calls)).toEqual(['hold', 'release']);
    b.calls.length = 0;
    b.sound.situation(map);
    expect(held(b.calls)).toEqual(['release']);
    // Counted: two holds and two releases in all, so the engine is free at the end.
  });

  it('keeps the worship piece for the worship evening that tells of the ark\'s instructions', () => {
    const cue = cueOf(lines(['worship.topic.ark_instructions']));
    expect(cue.interlude).toBe(PIECES.worship);
    expect(cue.instruction).toBeNull();
  });

  it.each([
    ['worship.topic.creation', [], PIECES.worship],
    ['worship.prayer', [], PIECES.worship],
    ['response.ridicule', [], PIECES.warning],
    ['event.smith_offer', [], PIECES.market],
    ['event.nephilim_event_2', [], PIECES.danger],
    ['event.lamech_death', [], PIECES.mourning],
    ['event.disagreement', [], null],
  ])('a text %s has its piece in between: %s', (id, line, piece) => {
    expect(cueOf(lines([id], ...line)).interlude).toBe(piece);
  });

  it.each([
    ['warned', PIECES.warning],
    ['tools_repaired', PIECES.market],
    ['tools_unpaid', PIECES.market],
    ['region_threatened', PIECES.danger],
    ['region_unsafe', PIECES.danger],
    ['felled', null],
  ])('a report line %s has its piece in between: %s', (line, piece) => {
    expect(cueOf(lines([], line)).interlude).toBe(piece);
  });

  it('puts danger before the warning, the warning before the worship evening and that before the market', () => {
    expect(cueOf(lines(['worship.prayer', 'event.smith_offer'], 'warned', 'region_unsafe')).interlude).toBe(PIECES.danger);
    expect(cueOf(lines(['worship.prayer', 'event.smith_offer'], 'warned')).interlude).toBe(PIECES.warning);
    expect(cueOf(lines(['worship.prayer', 'event.smith_offer'])).interlude).toBe(PIECES.worship);
    expect(cueOf(lines(['event.smith_offer'])).interlude).toBe(PIECES.market);
  });

  it('plays a piece in between looped while its text is up, and goes back to the building music when it is gone', () => {
    const t = make();
    t.sound.situation(map);
    t.calls.length = 0;
    t.sound.situation(lines(['worship.prayer']));
    t.sound.situation(lines(['worship.prayer']));
    expect(t.calls).toEqual([`playInterlude "music.worship_evening" {"loop":true}`]);
    t.sound.situation(lines(['response.ridicule'], 'warned'));
    expect(t.calls.at(-1)).toBe(`playInterlude "music.warning" {"loop":true}`);
    t.calls.length = 0;
    t.sound.situation(map);
    expect(t.calls).toEqual(['endInterlude']);
  });

  it('plays no piece in between under the commission, and none on the title', () => {
    expect(cueOf({ ...text('event.commission'), lines: ['region_unsafe'] }).interlude).toBeNull();
    expect(cueOf({ ...title, lines: ['warned'] }).interlude).toBeNull();
  });

  it('plays a piece at no level of its own: the only control is the volume', () => {
    const t = make();
    t.sound.situation(map);
    t.sound.situation(lines(['event.nephilim_event_1']));
    expect(t.calls.filter((call) => /setPart|setVolume/.test(call))).toEqual(['setVolume 1']);
  });
});

describe('the silence under instruction panels', () => {
  it('holds when an instruction panel appears and releases when it is gone', () => {
    const t = make();
    t.sound.situation(map);
    t.calls.length = 0;
    t.sound.situation(text('instruction.reason'));
    t.sound.situation(text('instruction.reason'));
    t.sound.situation(map);
    expect(t.calls).toEqual(['hold', 'release']);
  });

  it('holds for the second panel before it releases the first', () => {
    const t = make();
    t.sound.situation(map);
    t.calls.length = 0;
    t.sound.situation(text('instruction.reason'));
    t.sound.situation(text('instruction.household'));
    t.sound.situation(text('instruction.animals'));
    t.sound.situation(map);
    expect(t.calls).toEqual(['hold', 'hold', 'release', 'hold', 'release', 'release']);
  });

  it('holds for no ordinary panel: an event, a response, a worship evening or the commission', () => {
    const t = make();
    t.sound.situation(map);
    t.calls.length = 0;
    for (const id of ['event.commission', 'event.complete', 'event.lamech_death', 'response.indifference', 'worship.prayer']) t.sound.situation(text(id));
    expect(t.calls.filter((call) => call === 'hold' || call === 'release')).toEqual([]);
  });

  it('holds under the design screen\'s instruction panel and the closing\'s, across a change from one part to the next', () => {
    const t = make();
    t.sound.situation({ title: false, map: false, texts: ['instruction.hull'], lines: [] });
    t.sound.situation({ title: false, map: false, texts: ['instruction.door'], lines: [] });
    t.sound.situation({ title: false, map: true, texts: ['event.complete'], lines: [] });
    t.sound.situation({ title: false, map: true, texts: ['instruction.did_so'], lines: [] });
    expect(t.calls.filter((call) => call === 'hold' || call === 'release')).toEqual(['hold', 'hold', 'release', 'release', 'hold']);
  });
});

describe('the map in view', () => {
  it('passes the scene on while the map is in view, a few times a second, and none when it is not', () => {
    let scene: { land: { forest: number }; nearness: number } | undefined = { land: { forest: 0.5 }, nearness: 0.2 };
    const t = make({ scene: () => scene });
    t.sound.situation(map);
    expect(t.calls.filter((call) => call.startsWith('setScene'))).toEqual(['setScene {"land":{"forest":0.5},"nearness":0.2}']);
    // Nothing has changed: nothing is told.
    t.tick();
    expect(t.calls.filter((call) => call.startsWith('setScene'))).toHaveLength(1);
    scene = { land: { forest: 0.6 }, nearness: 0.2 };
    t.tick();
    expect(t.calls.filter((call) => call.startsWith('setScene'))).toHaveLength(2);
    t.sound.situation({ ...map, map: false });
    expect(t.calls.at(-1)).toBe('setScene undefined');
    expect(t.timers()).toBe(0);
    expect(SCENE_EVERY_MS).toBeLessThanOrEqual(500);
  });

  it('has no scene to tell while the map gives none, and no timer when there is no map', () => {
    const t = make();
    t.sound.situation(title);
    expect(t.timers()).toBe(0);
    expect(t.calls.filter((call) => call.startsWith('setScene'))).toEqual(['setScene undefined']);
    t.sound.situation(map);
    t.tick();
    expect(t.calls.filter((call) => call.startsWith('setScene'))).toEqual(['setScene undefined']);
  });

  it('is read from the map that is mounted, and none when there is no map', () => {
    const held: { view?: { sceneInView(): { land: { forest: number }; nearness: number } } } = {};
    const source = sceneOfMap(() => held.view);
    expect(source()).toBeUndefined();
    held.view = { sceneInView: () => ({ land: { forest: 1 }, nearness: 0.5 }) };
    expect(source()).toEqual({ land: { forest: 1 }, nearness: 0.5 });
  });

  it('is told to the engine while the map is in view and never while the page is hidden, and again when it is shown', () => {
    let reads = 0;
    const t = make({ scene: () => (reads++, { land: { forest: reads }, nearness: 0 }) });
    t.sound.situation(map);
    const told = () => t.calls.filter((call) => call.startsWith('setScene')).length;
    expect(told()).toBe(1);
    t.hide(true);
    t.tick();
    t.tick();
    expect(told()).toBe(1);
    expect(reads).toBe(1);
    t.hide(false);
    expect(told()).toBe(2);
  });

  it('calls no strike: the engine of the controller has none', () => {
    const t = make();
    expect(Object.keys(t.audio)).not.toContain('strike');
  });
});

describe('phones', () => {
  it('get no recorded layers: the ambience is not made and not handed in', () => {
    let made = 0;
    const t = make({ phone: true, ambience: () => (made++, ambience) });
    expect(made).toBe(0);
    expect(t.calls).not.toContain('useAmbience');
  });

  it('others have them made once, at the start, before any gesture', () => {
    let made = 0;
    const t = make({ ambience: () => (made++, ambience) });
    expect(made).toBe(1);
    expect(t.calls.filter((call) => call === 'useAmbience')).toHaveLength(1);
    expect(t.calls).not.toContain('unlock');
  });
});

describe('the ambient files', () => {
  const loads = () => {
    const asked: string[] = [];
    const load = (address: string): Promise<ArrayBuffer> => (asked.push(address), Promise.resolve(new Uint8Array([1, 2, 3]).buffer));
    return { asked, load };
  };

  it('are all asked for at once, from the start, with relative addresses, five of them, the market among them', () => {
    const { asked, load } = loads();
    const files = createAmbienceFiles(load);
    expect(asked.sort()).toEqual(Object.values(AMBIENCE_FILES).sort());
    expect(asked.every((address) => address.startsWith('./audio/ambience/'))).toBe(true);
    expect([...files.layers].sort()).toEqual(['birds', 'herd', 'leaves', 'market', 'water']);
  });

  it('are answered by `read` from what arrived, and `read` never starts a request', async () => {
    const { asked, load } = loads();
    const files = createAmbienceFiles(load);
    const count = asked.length;
    const first = await files.read('water');
    const second = await files.read('water');
    await files.read('birds');
    expect(asked).toHaveLength(count);
    expect(first).not.toBe(second);
    expect([...new Uint8Array(first)]).toEqual([1, 2, 3]);
    await expect(files.read('wind' as never)).rejects.toThrow();
    expect(asked).toHaveLength(count);
  });

  it('wait for the arrival: a read that comes first is answered when the file does', async () => {
    const waiting = new Map<string, (bytes: ArrayBuffer) => void>();
    const files = createAmbienceFiles((address) => new Promise((resolve) => waiting.set(address, resolve)));
    let answered = false;
    const read = files.read('herd').then((bytes) => ((answered = true), bytes));
    await Promise.resolve();
    expect(answered).toBe(false);
    waiting.get(AMBIENCE_FILES.herd)?.(new Uint8Array([9]).buffer);
    expect([...new Uint8Array(await read)]).toEqual([9]);
  });

  it('leave a layer silent when its file cannot be had: the read is refused, nothing else is', async () => {
    const files = createAmbienceFiles((address) => (address === AMBIENCE_FILES.birds ? Promise.reject(new Error('gone')) : Promise.resolve(new ArrayBuffer(1))));
    await expect(files.read('birds')).rejects.toThrow('gone');
    await expect(files.read('water')).resolves.toBeInstanceOf(ArrayBuffer);
  });
});

/** One segment that holds a whole recording of 26 s (1 248 000 samples) after a priming of 2112. */
const SEGMENTS_26 = [{ from: 0, to: 2, frames: 1221, lead: 2112, length: 1_248_000 }];
/** A music index of format 2 with these pieces, each 26 s with 20 s of music, as `npm run music:import` writes it. */
const musicIndex = (ids: readonly string[], extra: Record<string, unknown> = {}) => ({
  format: 2,
  made: '2026-12-14',
  encoder: 'x',
  kbps: 160,
  pieces: Object.fromEntries(ids.map((id) => [id, { file: `${id.slice(6)}.aac`, bytes: 2, sha256: '0'.repeat(64), seconds: 26, music: 20, lufs: -16, peak: -1, gain: 1, bars: [0, 4, 8], segments: SEGMENTS_26, ...extra }])),
});
const asBytes = (value: unknown): ArrayBuffer => new TextEncoder().encode(JSON.stringify(value)).buffer as ArrayBuffer;
const settled = async (): Promise<void> => {
  for (let round = 0; round < 20; round++) await Promise.resolve();
};

describe('the seam for the album\'s recordings', () => {
  it('fetches nothing and hands nothing in without a source: a build without music asks for nothing', () => {
    const t = stand();
    createSeam(t.audio).start();
    expect(t.calls).toEqual([]);
    // The unit tests are not built: the constant says what a build without a music index says.
    expect(MUSIC_IN_BUILD).toBe(false);
    expect(musicSource(false, 16, () => Promise.reject(new Error('never')))).toBeUndefined();
  });

  it('is no source on a device that reports little memory, and is one where a device reports enough or nothing', () => {
    const load = () => Promise.reject(new Error('never'));
    expect(musicSource(true, LITTLE_MEMORY_GB / 2, load)).toBeUndefined();
    expect(musicSource(true, LITTLE_MEMORY_GB, load)).toEqual({ load });
    expect(musicSource(true, undefined, load)).toEqual({ load });
  });

  it('names what the buttons of a screen lead to, and reads whether recordings are in use', () => {
    const t = stand();
    const seam = createSeam(t.audio);
    seam.prepare(['music.intro']);
    seam.prepare([]);
    expect(t.calls).toEqual(['prepare ["music.intro"]', 'prepare []']);
    expect(seam.state()).toBe('off');
    t.recordedState = 'stopped';
    expect(seam.state()).toBe('stopped');
  });

  it('is what the sound exposes for a switch', () => {
    const t = make();
    expect(t.sound.recorded()).toBe('off');
  });

  it('fetches the index first, hands it in at once, and then fetches the recordings one at a time, the title\'s first', async () => {
    const t = stand();
    const asked: string[] = [];
    const answers = new Map<string, (bytes: ArrayBuffer) => void>();
    const load = (address: string): Promise<ArrayBuffer> => {
      asked.push(address);
      return address === MUSIC_INDEX ? Promise.resolve(asBytes(musicIndex(['music.window', 'music.seasons', 'music.title_theme', 'music.opening', 'music.lullaby']))) : new Promise((resolve) => answers.set(address, resolve));
    };
    const seam = createSeam(t.audio, { load });
    // Said at once, before any fetch and any tap: the game's context is to be made at the recordings' rate.
    expect(t.calls).toEqual(['expectRecordings']);
    seam.start();
    expect(asked).toEqual([MUSIC_INDEX]);
    await settled();
    // A piece the game has no music for (`music.lullaby`) is not handed in, and never fetched.
    expect(t.calls).toEqual(['expectRecordings', 'useRecorded music.title_theme music.opening music.seasons music.window']);
    expect(asked).toEqual([MUSIC_INDEX, './audio/music/title_theme.aac']);
    answers.get('./audio/music/title_theme.aac')?.(new ArrayBuffer(2));
    await settled();
    expect(asked.at(-1)).toBe('./audio/music/opening.aac');
    for (const name of ['opening', 'seasons', 'window']) {
      answers.get(`./audio/music/${name}.aac`)?.(new ArrayBuffer(2));
      await settled();
    }
    expect(asked.slice(1)).toEqual(['./audio/music/title_theme.aac', './audio/music/opening.aac', './audio/music/seasons.aac', './audio/music/window.aac']);
    expect(asked.every((address) => address.startsWith('./audio/music/'))).toBe(true);
  });

  it('stays synthesized where the index cannot be had or read: nothing is handed in', async () => {
    for (const load of [() => Promise.reject(new Error('404')), () => Promise.resolve(new TextEncoder().encode('not json').buffer as ArrayBuffer), () => Promise.resolve(asBytes({ format: 2, pieces: {} })), () => Promise.resolve(asBytes({ ...musicIndex(['music.seasons']), format: 1 }))]) {
      const t = stand();
      createSeam(t.audio, { load }).start();
      await settled();
      expect(t.calls).toEqual(['expectRecordings']);
    }
  });

  it('is given no source on a phone, which fetches nothing', () => {
    const asked: string[] = [];
    const phone = make({ phone: true, music: { load: (address) => (asked.push(address), Promise.reject(new Error('never'))) } });
    expect(asked).toEqual([]);
    // Nor is its context made at the recordings' rate: a phone's sound is as it was (decision 113).
    expect(phone.calls).not.toContain('expectRecordings');
    const tablet = make({ music: { load: (address) => (asked.push(address), Promise.reject(new Error('never'))) } });
    expect(asked).toEqual([MUSIC_INDEX]);
    expect(tablet.calls).toContain('expectRecordings');
  });
});

describe('the music index, as the game reads it', () => {
  it('fetches in the order the game needs: the title, the opening, the building music and the first stage, the pieces in between, then the rest', () => {
    expect(FETCH_ORDER.slice(0, 4)).toEqual(['music.title_theme', 'music.opening', 'music.seasons', 'music.clearing']);
    expect(FETCH_ORDER.slice(4, 9)).toEqual(['music.worship_evening', 'music.warning', 'music.market', 'music.danger', 'music.mourning']);
    expect(FETCH_ORDER.at(-1)).toBe('music.intro');
    const ids = new Set(CATALOG.map((entry) => entry.id));
    expect(FETCH_ORDER.filter((id) => !ids.has(id))).toEqual([]);
    expect(new Set(FETCH_ORDER).size).toBe(18);
  });

  it('passes over a piece that is not as expected, and keeps its bars only where they are a rising list inside its music', () => {
    const index = musicIndex(['music.seasons', 'music.window']);
    const pieces = index.pieces as Record<string, Record<string, unknown>>;
    pieces['music.window'] = { ...pieces['music.window'], file: '../window.aac' };
    pieces['sound.order_given'] = { ...pieces['music.seasons'], file: 'order.aac' };
    const loopSegments = [{ from: 0, to: 2, frames: 846, lead: 2112, length: 864_000 }];
    pieces['music.danger'] = { ...pieces['music.seasons'], file: 'danger.aac', bars: [0, 30], loop: { file: 'danger.loop.aac', bytes: 2, sha256: 'x', seconds: 18, segments: loopSegments } };
    // Segments that are not the recording, or that a segment's frames cannot hold, or none: passed over.
    pieces['music.market'] = { ...pieces['music.seasons'], file: 'market.aac', segments: [{ ...SEGMENTS_26[0], length: 1_247_999 }] };
    pieces['music.warning'] = { ...pieces['music.seasons'], file: 'warning.aac', segments: [{ ...SEGMENTS_26[0], frames: 1000 }] };
    pieces['music.decks'] = { ...pieces['music.seasons'], file: 'decks.aac', segments: [] };
    pieces['music.frame'] = { ...pieces['music.seasons'], file: 'frame.m4a' };
    // An id the game has no piece of music for: it could never play, so it is passed over and never fetched.
    pieces['music.lullaby'] = { ...pieces['music.seasons'], file: 'lullaby.aac' };
    expect(readMusicIndex(index)).toEqual([
      { piece: { id: 'music.seasons', seconds: 26, music: 20, gain: 1, bars: [0, 4, 8], segments: SEGMENTS_26 }, file: 'seasons.aac' },
      { piece: { id: 'music.danger', seconds: 26, music: 20, gain: 1, segments: SEGMENTS_26, loop: { seconds: 18, segments: loopSegments } }, file: 'danger.aac', loopFile: 'danger.loop.aac' },
    ]);
    expect(readMusicIndex({ format: 2, pieces: {} })).toEqual([]);
    expect(readMusicIndex({ ...index, format: 1 })).toEqual([]);
    expect(readMusicIndex('index')).toEqual([]);
  });

  it('answers a read from what has arrived, a buffer of its own each time, and fails a piece whose file cannot be had', async () => {
    const files = createMusicFiles(readMusicIndex(musicIndex(['music.seasons', 'music.window'])), (address) =>
      address.includes('window') ? Promise.reject(new Error('gone')) : Promise.resolve(new Uint8Array([7, 8]).buffer as ArrayBuffer),
    );
    await files.fetched;
    expect(files.has('music.seasons')).toBe(true);
    const first = await files.read('music.seasons', 'whole', 0, 2);
    const second = await files.read('music.seasons', 'whole', 0, 2);
    expect(first).not.toBe(second);
    expect([...new Uint8Array(first)]).toEqual([7, 8]);
    // Some bytes of it, as a segment is read; none beyond it.
    expect([...new Uint8Array(await files.read('music.seasons', 'whole', 1, 2))]).toEqual([8]);
    await expect(files.read('music.seasons', 'whole', 1, 3)).rejects.toThrow();
    await expect(files.read('music.seasons', 'whole', 1, 1)).rejects.toThrow();
    await expect(files.read('music.seasons', 'loop', 0, 2)).rejects.toThrow();
    expect(files.has('music.window')).toBe(false);
    await expect(files.arrived('music.window')).rejects.toThrow('gone');
    await expect(files.arrived('music.other')).rejects.toThrow();
  });
});

describe('the options', () => {
  const memory = (initial?: string): OptionsStorage & { text: string | null } => {
    const box = { text: initial ?? null };
    return {
      getItem: () => box.text,
      setItem: (_key, value) => void (box.text = value),
      get text() {
        return box.text;
      },
    };
  };

  it('read an old stored text that has only the language, with the sound at its default', () => {
    const options = readOptions(memory('{"lang":"de"}'));
    expect(options).toEqual({ lang: 'de' });
    expect(soundIsOn(options)).toBe(true);
  });

  it('read nothing from a blocked, empty or unreadable store', () => {
    expect(readOptions(undefined)).toEqual({});
    expect(readOptions(memory())).toEqual({});
    expect(readOptions(memory('{"lang":'))).toEqual({});
    expect(readOptions(memory('{"lang":3,"sound":"no"}'))).toEqual({});
    expect(readOptions({ getItem: () => { throw new Error('blocked'); }, setItem: () => undefined })).toEqual({});
  });

  it('write one option and keep the others', () => {
    const storage = memory('{"lang":"de"}');
    writeOptions(storage, { sound: false });
    expect(readOptions(storage)).toEqual({ lang: 'de', sound: false });
    writeOptions(storage, { lang: 'en' });
    expect(readOptions(storage)).toEqual({ lang: 'en', sound: false });
    expect(soundIsOn(readOptions(storage))).toBe(false);
  });

  it('write nowhere where nothing is stored, and do not fail where storage refuses', () => {
    writeOptions(undefined, { sound: false });
    expect(() => writeOptions({ getItem: () => null, setItem: () => { throw new Error('full'); } }, { sound: false })).not.toThrow();
  });
});

describe('the phone test', () => {
  it('is one function, used by the sound and by the map\'s quality level', () => {
    const facts = { renderer: 'x', coarsePointer: true, shortSide: 390, cores: 8, memory: 8, maxTexture: 8192 };
    expect(isPhoneFacts(facts)).toBe(true);
    expect(guessQuality(facts)).toBe('low');
    expect(isPhoneFacts({ ...facts, shortSide: 820 })).toBe(false);
    expect(isPhoneFacts({ ...facts, coarsePointer: false })).toBe(false);
    const read = (file: string): string => readFileSync(file, 'utf8');
    expect(read('src/app/sound/browser.ts')).toContain('isPhoneFacts(');
    expect(read('src/render/quality.ts')).toMatch(/if \(isPhoneFacts\(f\)\)/);
    expect(read('src/app/sound/browser.ts')).not.toMatch(/shortSide\s*</);
  });
});

/** What the view says of the stages: one that holds material when something was begun, none when nothing was. */
const build = (id: string | null, begun = true) => ({ id, stages: begun ? [{ built: 1, finished: false }] : [] });

describe('the stage pieces', () => {
  const calls = (t: { calls: string[] }, pattern: RegExp): string[] => t.calls.filter((call) => pattern.test(call));
  const at = (id: string | null, begun = true, extra: Partial<SoundSituation> = {}): SoundSituation => ({ ...map, build: build(id, begun), ...extra });

  it('has a piece for every stage of the game, every phase, and the piece in the catalog', () => {
    for (const stage of STAGES) {
      const phase = PHASE_OF_STAGE[stage];
      expect(BUILD_PHASES, stage).toContain(phase);
      expect(pieceOfPhase(phase), stage).toMatch(/^music\./);
    }
    // The entrance takes the frame's piece; nothing built is the clearing; every stage finished is the stores.
    expect(PHASE_OF_STAGE.door).toBe(PHASE_OF_STAGE.frame);
    expect(phaseOf(build('frame', false))).toBe('before_frame');
    expect(phaseOf(build(null))).toBe('stores');
    // Whether any stage was begun is worked out here from what the view says: material built, or a stage finished.
    expect(begun({ id: 'frame', stages: [{ built: 0, finished: false }] })).toBe(false);
    expect(begun({ id: 'door', stages: [{ built: 0, finished: true }] })).toBe(true);
    expect(begun({ id: 'frame', stages: [{ built: 0.5, finished: false }] })).toBe(true);
    expect(phaseOf(build('mystery'))).toBeUndefined();
    const used = new Set([...STAGES.map((stage) => PHASE_OF_STAGE[stage]), 'before_frame', 'stores']);
    expect([...used].sort()).toEqual([...BUILD_PHASES].sort());
    expect(CATALOG.filter((entry) => entry.phase !== undefined)).toHaveLength(BUILD_PHASES.length);
  });

  it('asks for the stage\'s piece and the building music in turn, the stage\'s first, with 30 seconds between', () => {
    const t = make();
    t.sound.situation(at('frame', false));
    expect(calls(t, /^(playRotation|playMusic)/)).toEqual(['playRotation ["music.clearing","music.seasons"] {"pauseMs":30000}']);
    t.sound.situation(at('frame', false));
    t.sound.situation({ ...at('frame', false), map: false });
    expect(calls(t, /^playRotation/)).toHaveLength(1);
    // The stage is begun: its piece. The entrance and the decks: the frame's, and the decks'.
    t.sound.situation(at('frame'));
    t.sound.situation(at('door'));
    t.sound.situation(at('deck_1'));
    t.sound.situation(at('deck_3'));
    expect(calls(t, /^playRotation/).map((call) => call.split(' ')[1])).toEqual(['["music.clearing","music.seasons"]', '["music.frame","music.seasons"]', '["music.decks","music.seasons"]'].map((x) => x));
  });

  it('asks again after a failed season begins again, so that the engine goes on where its turn was', () => {
    const t = make();
    t.sound.situation(at('coating'));
    t.sound.situation({ ...at('coating'), phase: 'failed', map: false });
    t.calls.length = 0;
    t.sound.situation(at('coating'));
    expect(calls(t, /^(playRotation|playMusic)/)).toEqual(['playRotation ["music.coating","music.seasons"] {"pauseMs":30000}']);
  });

  const ending = (id: string | null, begun = true, season = 1): SoundSituation => ({ ...map, build: build(id, begun), season, lines: ['stage_finished'] });

  it('cues a stage finished and checked once, with the next piece asked for twice in the same moment, in order, and never after the cue', () => {
    const t = make();
    t.sound.situation(at('door'));
    t.calls.length = 0;
    t.sound.situation(ending('deck_1'));
    t.sound.situation(ending('deck_1'));
    expect(calls(t, /^(playRotation|playInterlude|playMusic|stopMusic|endInterlude)/)).toEqual([
      'playRotation ["music.decks"] {"pauseMs":30000}',
      'playRotation ["music.decks","music.seasons"] {"pauseMs":30000}',
      'playInterlude "sound.stage_checked"',
    ]);
    // The report closes while the cue sounds: nothing cuts it, and nothing is asked again.
    t.sound.situation(at('deck_1'));
    expect(calls(t, /^(playMusic|stopMusic|endInterlude)/)).toEqual([]);
    expect(calls(t, /^playRotation/)).toHaveLength(2);
  });

  it('names the pause in both calls at a stage\'s end, from the one constant', () => {
    const t = make();
    t.sound.situation(at('door'));
    t.calls.length = 0;
    t.sound.situation(ending('deck_1'));
    const named = calls(t, /^playRotation/).map((call) => JSON.parse(call.slice(call.lastIndexOf(' {')).trim()) as { pauseMs?: number });
    expect(named).toEqual([{ pauseMs: ROTATION_PAUSE_MS }, { pauseMs: ROTATION_PAUSE_MS }]);
    expect(ROTATION_PAUSE_MS).toBe(30_000);
  });

  it('asks for nothing at the view\'s change with a season\'s end, and at the report exactly the two calls and the cue', () => {
    const t = make();
    t.sound.situation(at('compartments', true, { season: 7 }));
    t.calls.length = 0;
    // The view has the next stage already (season 8); the report with the finished line comes a moment later.
    t.sound.situation(at('coating', true, { season: 8 }));
    expect(calls(t, /^(playRotation|playInterlude|playMusic|stopMusic)/)).toEqual([]);
    t.sound.situation({ ...ending('coating', true, 8) });
    expect(calls(t, /^(playRotation|playInterlude|playMusic|stopMusic|endInterlude)/)).toEqual([
      'playRotation ["music.coating"] {"pauseMs":30000}',
      'playRotation ["music.coating","music.seasons"] {"pauseMs":30000}',
      'playInterlude "sound.stage_checked"',
    ]);
    // The waiting piece is not asked for again when the timer comes.
    t.elapse();
    expect(calls(t, /^playRotation/)).toHaveLength(2);
  });

  it('does the same with the mourning in the cue\'s place (the compartments\' end with Lamech\'s death)', () => {
    const t = make();
    t.sound.situation(at('compartments', true, { season: 7 }));
    t.calls.length = 0;
    t.sound.situation(at('coating', true, { season: 8 }));
    t.sound.situation({ ...ending('coating', true, 8), texts: ['event.lamech_death'] });
    expect(calls(t, /^(playRotation|playInterlude|playMusic|stopMusic)/)).toEqual([
      'playRotation ["music.coating"] {"pauseMs":30000}',
      'playRotation ["music.coating","music.seasons"] {"pauseMs":30000}',
      'playInterlude "music.mourning"',
    ]);
  });

  it('asks at the report for a piece that changed with a season\'s end without a finished stage (the first stage begun), and at once without a season\'s end', () => {
    const t = make();
    t.sound.situation(at('frame', false, { season: 7 }));
    t.calls.length = 0;
    t.sound.situation(at('frame', true, { season: 8 }));
    expect(calls(t, /^playRotation/)).toEqual([]);
    t.sound.situation({ ...at('frame', true, { season: 8 }), lines: ['felled'] });
    expect(calls(t, /^playRotation/)).toEqual(['playRotation ["music.frame","music.seasons"] {"pauseMs":30000}']);
    // A restore to an earlier year, and a continued or opened game: the rotation is set at once.
    t.calls.length = 0;
    t.sound.situation(at('frame', false, { season: 3 }));
    expect(calls(t, /^playRotation/)).toEqual(['playRotation ["music.clearing","music.seasons"] {"pauseMs":30000}']);
    const first = make();
    first.sound.situation(at('coating', true, { season: 40 }));
    expect(calls(first, /^playRotation/)).toEqual(['playRotation ["music.coating","music.seasons"] {"pauseMs":30000}']);
  });

  it('never leaves the old stage\'s piece playing if the report does not come: the timer asks, and so does the next season', () => {
    const t = make();
    t.sound.situation(at('compartments', true, { season: 7 }));
    t.calls.length = 0;
    t.sound.situation(at('coating', true, { season: 8 }));
    expect(calls(t, /^playRotation/)).toEqual([]);
    t.elapse();
    expect(calls(t, /^playRotation/)).toEqual(['playRotation ["music.coating","music.seasons"] {"pauseMs":30000}']);
    const u = make();
    u.sound.situation(at('compartments', true, { season: 7 }));
    u.calls.length = 0;
    u.sound.situation(at('coating', true, { season: 8 }));
    u.sound.situation(at('coating', true, { season: 9 }));
    expect(calls(u, /^playRotation/)).toEqual(['playRotation ["music.coating","music.seasons"] {"pauseMs":30000}']);
    u.elapse();
    expect(calls(u, /^playRotation/)).toHaveLength(1);
  });

  it('asks for no rotation when the season fails while a piece waits for its report: not yet plays, and the timer is cleared', () => {
    const t = make();
    t.sound.situation(at('compartments', true, { season: 7 }));
    t.calls.length = 0;
    t.sound.situation(at('coating', true, { season: 8 }));
    t.sound.situation({ title: false, map: false, texts: [], lines: [], phase: 'failed', season: 8, build: build('coating') });
    expect(calls(t, /^(playRotation|playMusic)/)).toEqual(['playMusic "music.not_yet"']);
    expect(t.pending()).toEqual([]);
    t.elapse();
    expect(calls(t, /^playRotation/)).toEqual([]);
  });

  it('clears the waiting piece at the title and at dispose: the clock moving on asks nothing of the engine', () => {
    const title2 = make();
    title2.sound.situation(at('compartments', true, { season: 7 }));
    title2.sound.situation(at('coating', true, { season: 8 }));
    title2.sound.situation(title);
    title2.calls.length = 0;
    title2.advance(PENDING_MS * 2);
    expect(title2.calls).toEqual([]);
    const gone = make();
    gone.sound.situation(at('compartments', true, { season: 7 }));
    gone.sound.situation(at('coating', true, { season: 8 }));
    gone.sound.dispose();
    gone.calls.length = 0;
    gone.advance(PENDING_MS * 2);
    expect(gone.calls).toEqual([]);
    expect(gone.pending()).toEqual([]);
  });

  it('lets the waiting piece go at PENDING_MS and not before', () => {
    const t = make();
    t.sound.situation(at('compartments', true, { season: 7 }));
    t.calls.length = 0;
    t.sound.situation(at('coating', true, { season: 8 }));
    expect(t.pending()).toEqual([PENDING_MS]);
    t.advance(PENDING_MS - 1);
    expect(calls(t, /^playRotation/)).toEqual([]);
    t.advance(1);
    expect(calls(t, /^playRotation/)).toEqual(['playRotation ["music.coating","music.seasons"] {"pauseMs":30000}']);
    t.advance(PENDING_MS * 3);
    expect(calls(t, /^playRotation/)).toHaveLength(1);
  });

  it('knows in the real order that the piece is the same (deck to deck): the cue only', () => {
    const t = make();
    t.sound.situation(at('deck_1', true, { season: 7 }));
    t.calls.length = 0;
    t.sound.situation(at('deck_2', true, { season: 8 }));
    t.sound.situation({ ...ending('deck_2', true, 8) });
    expect(calls(t, /^(playRotation|playInterlude)/)).toEqual(['playInterlude "sound.stage_checked"']);
  });

  it('asks for nothing but the cue where the next stage has the same piece (the frame to the entrance, deck to deck)', () => {
    const t = make();
    t.sound.situation(at('frame'));
    t.calls.length = 0;
    t.sound.situation(ending('door'));
    expect(calls(t, /^(playRotation|playInterlude|playMusic|stopMusic|endInterlude)/)).toEqual(['playInterlude "sound.stage_checked"']);
    t.sound.situation(at('deck_1'));
    t.calls.length = 0;
    t.sound.situation(ending('deck_2', true, 2));
    expect(calls(t, /^(playRotation|playInterlude|playMusic|stopMusic|endInterlude)/)).toEqual(['playInterlude "sound.stage_checked"']);
  });

  it('plays the report\'s own piece (a worship evening) and no cue when a stage ends in the same report, and does not cut it', () => {
    const t = make();
    t.sound.situation(at('compartments'));
    t.calls.length = 0;
    t.sound.situation({ ...ending('coating'), texts: ['worship.prayer'] });
    t.sound.situation({ ...ending('coating'), texts: ['worship.prayer'] });
    expect(calls(t, /^playInterlude/)).toEqual(['playInterlude "music.worship_evening" {"loop":true}']);
    t.sound.situation(at('coating'));
    expect(calls(t, /^(playMusic|stopMusic)/)).toEqual([]);
    expect(calls(t, /^endInterlude/)).toEqual(['endInterlude']);
  });

  it('cues no stage at the campaign\'s end, where the closing\'s rules hold', () => {
    const t = make();
    t.sound.situation(at('window'));
    t.calls.length = 0;
    t.sound.situation({ ...ending(null), phase: 'complete' });
    expect(calls(t, /^playInterlude/)).toEqual([]);
  });

  it('keeps an event\'s own piece when a stage ends in the same report: no cue for that report, the next stage\'s rotation asked for as always', () => {
    const t = make();
    t.sound.situation(at('compartments'));
    t.calls.length = 0;
    t.sound.situation({ ...ending('coating'), texts: ['event.lamech_death'] });
    t.sound.situation({ ...ending('coating'), texts: ['event.lamech_death'] });
    expect(calls(t, /^playInterlude/)).toEqual(['playInterlude "music.mourning"']);
    expect(calls(t, /^playRotation/)).toEqual(['playRotation ["music.coating"] {"pauseMs":30000}', 'playRotation ["music.coating","music.seasons"] {"pauseMs":30000}']);
    t.sound.situation({ ...ending('coating'), texts: ['event.nephilim_event_1'], season: 2 });
    expect(calls(t, /^playInterlude/)).toEqual(['playInterlude "music.mourning"', 'playInterlude "music.danger" {"loop":true}']);
    expect(calls(t, /^(playMusic|stopMusic)/)).toEqual([]);
  });

  it('cues a stage once for the report of a season, however often the report is left and entered again, and again for the next season', () => {
    const t = make();
    t.sound.situation(at('door'));
    t.calls.length = 0;
    t.sound.situation(ending('deck_1', true, 5));
    t.sound.situation(at('deck_1'));
    t.sound.situation(ending('deck_1', true, 5));
    expect(calls(t, /^playInterlude/)).toEqual(['playInterlude "sound.stage_checked"']);
    expect(calls(t, /^playRotation/)).toHaveLength(2);
    t.sound.situation(at('deck_1'));
    t.sound.situation(ending('deck_2', true, 6));
    expect(calls(t, /^playInterlude/)).toHaveLength(2);
    // Back to an earlier year: the same turn number comes round again, and its report is a new one.
    t.sound.situation(at('door'));
    t.sound.situation(at('frame'));
    t.sound.situation(ending('door', true, 3));
    expect(calls(t, /^playInterlude/)).toHaveLength(3);
  });

  it('plays the mourning once under the text of Lamech\'s death, without loop, and ends it with the text', () => {
    const t = make();
    t.sound.situation(map);
    t.calls.length = 0;
    t.sound.situation(lines(['event.lamech_death']));
    t.sound.situation(lines(['event.lamech_death']));
    expect(calls(t, /^playInterlude/)).toEqual(['playInterlude "music.mourning"']);
    t.sound.situation(map);
    expect(t.calls.at(-1)).toBe('endInterlude');
    // Before every other piece in between: danger, the warning, the worship evening and the market.
    expect(cueOf(lines(['event.lamech_death', 'worship.prayer', 'event.smith_offer'])).interlude).toBe(PIECES.mourning);
    expect(cueOf(lines(['event.lamech_death', 'response.ridicule'])).interlude).toBe(PIECES.mourning);
    expect(cueOf(lines(['event.lamech_death', 'event.nephilim_event_1'])).interlude).toBe(PIECES.mourning);
    expect(cueOf(lines(['event.lamech_death'], 'region_unsafe')).interlude).toBe(PIECES.mourning);
    expect(cueOf(lines(['event.lamech_death'], 'region_threatened', 'warned')).interlude).toBe(PIECES.mourning);
    // Without Lamech's death the danger piece still comes first.
    expect(cueOf(lines(['worship.prayer'], 'region_unsafe')).interlude).toBe(PIECES.danger);
  });
});

describe('the short sounds of the interface', () => {
  it('has a season\'s-end sound for a season that was resolved, and none for a failed one', () => {
    expect(seasonEndSound('playing')).toBe('sound.season_end');
    expect(seasonEndSound('complete')).toBe('sound.season_end');
    expect(seasonEndSound('failed')).toBeNull();
    // The play screen asks through it.
    expect(readFileSync('src/ui/play/screen.ts', 'utf8')).toMatch(/seasonEndSound\(host\.status\(\)\.kind\)/);
    expect(readFileSync('src/ui/play/screen.ts', 'utf8')).not.toContain("options.sound?.('sound.season_end')");
  });
});

describe('the short sounds', () => {
  it('are asked of the engine one for each happening, and only while the sound is on', () => {
    const t = make();
    for (const id of SHORT_SOUNDS) t.sound.sound(id);
    expect(t.calls.filter((call) => call.startsWith('playSound'))).toEqual(SHORT_SOUNDS.map((id) => `playSound "${id}"`));
    const off = make({ enabled: false });
    for (const id of SHORT_SOUNDS) off.sound.sound(id);
    expect(off.calls.filter((call) => call.startsWith('playSound'))).toEqual([]);
    expect(off.calls).not.toContain('unlock');
  });

  it('leave the two panel sounds out for a text that has a piece in between, and keep the others', () => {
    const t = make();
    t.sound.situation(lines(['worship.prayer']));
    t.calls.length = 0;
    t.sound.sound('sound.panel_open');
    t.sound.sound('sound.panel_close');
    t.sound.sound('sound.skill_learned');
    expect(t.calls).toEqual(['playSound "sound.skill_learned"']);
    t.sound.situation(map);
    t.sound.sound('sound.panel_open');
    expect(t.calls.at(-1)).toBe('playSound "sound.panel_open"');
  });
});
