import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HORNS, STRINGS } from '../../../src/audio/engine/ensemble-kinds.ts';
import { run } from '../../../src/audio/engine/transport.ts';
import type { Stage } from '../../../src/audio/engine/transport.ts';
import { buildTimeline } from '../../../src/audio/music/timeline.ts';
import type { TimedEvent } from '../../../src/audio/music/timeline.ts';
import { frequencyOf, midiOf } from '../../../src/audio/pitch.ts';

/** One bar of four seconds with a harp note on every beat, and one second in which it rings out. */
const timeline = buildTimeline({ id: 'test.piece', tempo: 60, meter: 4, bars: [{ section: 's', harp: ['G3:1 A3:1 Bb3:1 C4:1'] }], tail: 1, seed: 1 });

/** The audio context's clock, moved by hand, and instruments that only write down what they are told. */
function desk() {
  const clock = { currentTime: 10, state: 'running' };
  const played: { event: TimedEvent; at: number }[] = [];
  const log: string[] = [];
  const stage: Stage = {
    dispatch: (event, offset) => played.push({ event, at: offset + event.time }),
    setPart: (part, level, at) => log.push(`${part} ${level} ${at}`),
    fade: (at) => log.push(`fade ${at}`),
    dispose: () => log.push('dispose'),
  };
  return { clock, played, log, stage };
}

describe('the player goes by the audio clock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('hands the notes to the instruments a few seconds ahead, and no further', () => {
    const { clock, played, stage } = desk();
    const playback = run(clock, stage, timeline);
    // The harp's notes are a hair early or late, as a hand plays them: count them by their beat.
    expect(played.map(({ event }) => Math.round(event.time))).toEqual([0, 1, 2]);
    expect(played[0]?.at).toBeCloseTo(10.12, 1);
    clock.currentTime = 11;
    vi.advanceTimersByTime(300);
    expect(played.map(({ event }) => Math.round(event.time))).toEqual([0, 1, 2, 3]);
    playback.stop();
  });

  it('does not end a piece while the audio clock stands still, however long the page waits', () => {
    const { clock, log, stage } = desk();
    const ended = vi.fn();
    const playback = run(clock, stage, timeline, { onEnded: ended });
    clock.currentTime = 12;
    vi.advanceTimersByTime(60_000);
    expect(ended).not.toHaveBeenCalled();
    expect(log).toEqual([]);
    expect(playback.stopped).toBe(false);

    // Four seconds of music and one of ringing out, from 10.12 on.
    clock.currentTime = 15.1;
    vi.advanceTimersByTime(300);
    expect(ended).not.toHaveBeenCalled();
    clock.currentTime = 15.13;
    vi.advanceTimersByTime(300);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(log).toEqual(['dispose']);
    expect(playback.stopped).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('goes round again when it is looped, and never ends by itself', () => {
    const { clock, played, stage } = desk();
    const ended = vi.fn();
    const playback = run(clock, stage, timeline, { loop: true, onEnded: ended });
    for (let seconds = 11; seconds <= 30; seconds++) {
      clock.currentTime = seconds;
      vi.advanceTimersByTime(300);
    }
    expect(ended).not.toHaveBeenCalled();
    expect(played.length).toBeGreaterThan(16);
    // The second round begins exactly one length after the first.
    expect((played[4]?.at ?? 0) - (played[0]?.at ?? 0)).toBeCloseTo(timeline.length, 6);
    expect(playback.position()).toBeLessThan(timeline.length);
    playback.stop();
  });

  it('frees the instruments after a stop only when the fade has been heard', () => {
    const { clock, log, stage } = desk();
    const ended = vi.fn();
    const playback = run(clock, stage, timeline, { onEnded: ended });
    clock.currentTime = 11;
    playback.stop();
    expect(log).toEqual(['fade 11']);
    vi.advanceTimersByTime(60_000);
    expect(log).toEqual(['fade 11']);
    clock.currentTime = 11.3;
    vi.advanceTimersByTime(100);
    expect(log).toEqual(['fade 11', 'dispose']);
    vi.advanceTimersByTime(60_000);
    expect(log).toEqual(['fade 11', 'dispose']);
    expect(ended).not.toHaveBeenCalled();
  });

  it('fades a part in or out at the moment of the audio clock', () => {
    const { clock, log, stage } = desk();
    const playback = run(clock, stage, timeline);
    clock.currentTime = 12;
    playback.setPart('harp', 0);
    playback.setPart('harp', -3);
    expect(log).toEqual(['harp 0 12', 'harp 0 12']);
    playback.stop();
  });

  it('frees them at once when the context has been closed', () => {
    const { clock, log, stage } = desk();
    const playback = run(clock, stage, timeline);
    clock.state = 'closed';
    playback.stop();
    vi.advanceTimersByTime(100);
    expect(log).toEqual(['fade 10', 'dispose']);
  });

  it('drops a note whose moment has passed while the page slept, but gives the pipe every note', () => {
    const { clock, played, stage } = desk();
    const both = buildTimeline({ id: 'test.piece', tempo: 60, meter: 4, bars: [{ section: 's', harp: ['G3:1 A3:1 Bb3:1 C4:1'], pipe: 'G4:1 A4:1 Bb4:1 C5:1' }, { section: 's', harp: ['G3:4'], pipe: 'G4:4' }], tail: 1, seed: 1 });
    const playback = run(clock, stage, both);
    // The timers did not run for four seconds.
    clock.currentTime = 14;
    vi.advanceTimersByTime(300);
    const of = (part: string): number[] => played.filter(({ event }) => event.part === part).map(({ event }) => Math.round(event.time));
    expect(of('pipe')).toEqual([0, 1, 2, 3, 4]);
    expect(of('harp')).toEqual([0, 1, 2, 4]);
    playback.stop();
  });
});

describe('the strings and the horns', () => {
  const pitches = ['G2', 'D3', 'G3', 'D4', 'G4', 'D5', 'G5'].map((name) => frequencyOf(midiOf(name)));

  it.each([
    ['strings', STRINGS],
    ['horns', HORNS],
  ] as const)('%s: soft is dark and loud is bright, on every note', (_name, kind) => {
    for (const pitch of pitches) {
      expect(kind.bright(pitch, 0.9)).toBeGreaterThan(1.5 * kind.bright(pitch, 0.35));
      expect(kind.bright(pitch, 0.35)).toBeGreaterThan(pitch);
      expect(kind.bright(pitch, 1)).toBeLessThanOrEqual(9000);
    }
  });

  it.each([
    ['strings', STRINGS],
    ['horns', HORNS],
  ] as const)('%s: several players to a note, none in tune with another, each in a place of their own', (_name, kind) => {
    expect(kind.players.length).toBeGreaterThanOrEqual(3);
    expect(new Set(kind.players.map((player) => player.cents)).size).toBe(kind.players.length);
    expect(new Set(kind.players.map((player) => player.place)).size).toBe(kind.players.length);
    expect(new Set(kind.players.map((player) => player.rate)).size).toBe(kind.players.length);
    expect(Math.abs(kind.players.reduce((sum, player) => sum + player.cents, 0) / kind.players.length)).toBeLessThan(2);
    for (const name of ['F2', 'G3', 'G4', 'D6']) {
      for (const player of kind.players) expect(Math.abs(kind.seat(midiOf(name)) + player.place)).toBeLessThanOrEqual(1);
    }
  });

  it('seats the high strings to the left of the low strings', () => {
    expect(STRINGS.seat(midiOf('G5'))).toBeLessThan(STRINGS.seat(midiOf('G3')));
    expect(STRINGS.seat(midiOf('G3'))).toBeLessThan(STRINGS.seat(midiOf('G2')));
  });

  it('lets a bow begin a note sooner than a horn can, and leave the string on a short note', () => {
    expect(STRINGS.attack[0]).toBeLessThan(HORNS.attack[0]);
    expect(STRINGS.detached[1]).toBeLessThan(HORNS.detached[1]);
    expect(STRINGS.scoop).toBe(0);
    expect(HORNS.scoop).toBeGreaterThan(0);
  });
});
