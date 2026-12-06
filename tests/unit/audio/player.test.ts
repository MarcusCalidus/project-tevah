import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HORNS, STRINGS, shapeOf } from '../../../src/audio/engine/ensemble-kinds.ts';
import { fadeConstant, glideConstant, run } from '../../../src/audio/engine/transport.ts';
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
    setPart: (part, level, at, seconds) => log.push(`${part} ${level} ${at} ${seconds}`),
    fade: (at, seconds) => log.push(`fade ${at} ${seconds}`),
    rise: (at, seconds) => log.push(`rise ${at} ${seconds}`),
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
    expect(log).toEqual(['fade 11 0.25']);
    vi.advanceTimersByTime(60_000);
    expect(log).toEqual(['fade 11 0.25']);
    clock.currentTime = 11.3;
    vi.advanceTimersByTime(100);
    expect(log).toEqual(['fade 11 0.25', 'dispose']);
    vi.advanceTimersByTime(60_000);
    expect(log).toEqual(['fade 11 0.25', 'dispose']);
    expect(ended).not.toHaveBeenCalled();
  });

  it('fades a part in or out at the moment of the audio clock', () => {
    const { clock, log, stage } = desk();
    const playback = run(clock, stage, timeline);
    clock.currentTime = 12;
    playback.setPart('harp', 0);
    playback.setPart('harp', -3);
    expect(log).toEqual(['harp 0 12 0.15', 'harp 0 12 0.15']);
    playback.stop();
  });

  it('frees them at once when the context has been closed', () => {
    const { clock, log, stage } = desk();
    const playback = run(clock, stage, timeline);
    clock.currentTime = 11;
    clock.state = 'closed';
    playback.stop(4);
    expect(playback.fadeLeft()).toBe(0);
    vi.advanceTimersByTime(100);
    expect(log).toEqual(['fade 11 4', 'dispose']);
  });

  it('is silent at once when it is stopped before its first bar begins: what was handed out already does not sound into a fade', () => {
    const { clock, log, played, stage } = desk();
    const playback = run(clock, stage, timeline, { delay: 0.9 });
    // Its first notes are with the instruments already; the first is due at 11.02.
    expect(played.length).toBeGreaterThan(0);
    clock.currentTime = 10.9;
    playback.stop(4);
    expect(log).toEqual(['dispose']);
    expect(playback.fadeLeft()).toBe(0);
    expect(playback.stopped).toBe(true);
    expect(vi.getTimerCount()).toBe(0);

    // From its first note on it fades as it is told.
    const sounding = desk();
    const second = run(sounding.clock, sounding.stage, timeline, { delay: 0.9 });
    sounding.clock.currentTime = 11.02;
    second.stop(4);
    expect(sounding.log).toEqual(['fade 11.02 4']);

    // The same holds for a piece that begins at a later bar: its first bar begins at 10.12, and a note may come
    // a hair before the bar line, so from two hundredths of a second before it the piece counts as heard.
    const two = buildTimeline({ id: 'test.piece', tempo: 60, meter: 4, bars: [{ section: 's', harp: ['G3:4'] }, { section: 's', harp: ['A3:4'] }], tail: 1, seed: 1 });
    const early = desk();
    const cut = run(early.clock, early.stage, two, { from: 4, loop: true });
    early.clock.currentTime = 10.09;
    cut.stop(4);
    expect(early.log).toEqual(['dispose']);
    const late = desk();
    const faded = run(late.clock, late.stage, two, { from: 4, loop: true });
    late.clock.currentTime = 10.105;
    faded.stop(4);
    expect(late.log).toEqual(['fade 10.105 4']);
  });

  it('says how long it is until its first bar begins, by the audio clock, and is silent at once when it is stopped before', () => {
    const { clock, log, stage } = desk();
    const playback = run(clock, stage, timeline, { delay: 30 });
    // The delay, and the moment by which the notes are handed out ahead.
    expect(playback.startsIn()).toBeCloseTo(30.12, 1);
    // The page waits, the audio clock stands still: nothing of the wait is over.
    vi.advanceTimersByTime(60_000);
    expect(playback.startsIn()).toBeCloseTo(30.12, 1);
    clock.currentTime = 25;
    expect(playback.startsIn()).toBeCloseTo(15.12, 1);
    playback.stop(4);
    expect(log).toEqual(['dispose']);
    expect(playback.fadeLeft()).toBe(0);
    expect(playback.startsIn()).toBe(0);

    // A piece that has begun waits for nothing, also when it is stopped and fades.
    const begun = desk();
    const second = run(begun.clock, begun.stage, timeline, { delay: 2 });
    expect(second.startsIn()).toBeGreaterThan(2);
    begun.clock.currentTime = 12.2;
    expect(second.startsIn()).toBe(0);
    second.stop(1);
    expect(second.startsIn()).toBe(0);
    expect(second.fadeLeft()).toBe(1);
  });

  it('says how much of its fade is left, by the audio clock', () => {
    const { clock, stage } = desk();
    const playback = run(clock, stage, timeline, { loop: true });
    clock.currentTime = 11;
    expect(playback.fadeLeft()).toBe(0);
    playback.stop(1.5);
    expect(playback.fadeLeft()).toBe(1.5);
    // The page waits, the audio clock stands still: nothing of the fade has been heard.
    vi.advanceTimersByTime(60_000);
    expect(playback.fadeLeft()).toBe(1.5);
    clock.currentTime = 12;
    expect(playback.fadeLeft()).toBe(0.5);
    clock.currentTime = 13;
    expect(playback.fadeLeft()).toBe(0);

    // A piece that has rung out by itself did not fade.
    const whole = desk();
    const ended = run(whole.clock, whole.stage, timeline);
    whole.clock.currentTime = 15.2;
    vi.advanceTimersByTime(300);
    expect(ended.stopped).toBe(true);
    expect(ended.fadeLeft()).toBe(0);
  });

  it('is 60 dB down when the time of a fade is over, which is when the instruments are freed; a part has all but arrived', () => {
    for (const seconds of [0.02, 0.25, 1.2, 4]) {
      expect(-20 * Math.log10(Math.exp(-seconds / fadeConstant(seconds)))).toBeGreaterThanOrEqual(60);
      expect(Math.exp(-seconds / glideConstant(seconds))).toBeLessThan(0.02);
      // Not much sooner either: halfway through, a fade can still be heard, and a part is still on its way.
      expect(-20 * Math.log10(Math.exp(-seconds / 2 / fadeConstant(seconds)))).toBeLessThan(40);
      expect(Math.exp(-seconds / 2 / glideConstant(seconds))).toBeGreaterThan(0.1);
    }
  });

  it('takes what is no number as if nothing had been said', () => {
    const { clock, log, played, stage } = desk();
    const playback = run(clock, stage, timeline, { delay: Number.NaN, from: Number.NaN, parts: { harp: Number.NaN, drum: 0.5 } });
    expect(log).toEqual(['drum 0.5 10 0']);
    expect(played[0]?.at).toBeCloseTo(10.12, 1);
    expect(playback.position()).toBe(0);
    clock.currentTime = 11;
    playback.setPart('harp', Number.NaN);
    playback.setPart('harp', 0.5, Number.NaN);
    playback.stop(Number.NaN);
    expect(log).toEqual(['drum 0.5 10 0', 'harp 0.5 11 0.15', 'fade 11 0.25']);
    expect(playback.fadeLeft()).toBe(0.25);

    const endless = desk();
    const second = run(endless.clock, endless.stage, timeline);
    endless.clock.currentTime = 11;
    second.stop(Number.POSITIVE_INFINITY);
    expect(endless.log).toEqual(['fade 11 0.25']);
  });

  it('fades for as long as it is asked to, and frees the instruments only then', () => {
    const { clock, log, stage } = desk();
    const playback = run(clock, stage, timeline);
    clock.currentTime = 11;
    playback.stop(1.5);
    clock.currentTime = 12.4;
    vi.advanceTimersByTime(100);
    expect(log).toEqual(['fade 11 1.5']);
    clock.currentTime = 12.5;
    vi.advanceTimersByTime(100);
    expect(log).toEqual(['fade 11 1.5', 'dispose']);
  });

  it('brings a part in over the time it is given', () => {
    const { clock, log, stage } = desk();
    const playback = run(clock, stage, timeline);
    clock.currentTime = 12;
    playback.setPart('harp', 1, 2.5);
    expect(log).toEqual(['harp 1 12 2.5']);
    playback.stop();
  });

  it('sets the loudness of its parts before the first note, at once', () => {
    const { clock, log, played, stage } = desk();
    stage.dispatch = () => log.push('note');
    const playback = run(clock, stage, timeline, { parts: { harp: 0.5, drum: 0 } });
    expect(played).toEqual([]);
    expect(log.slice(0, 3)).toEqual(['harp 0.5 10 0', 'drum 0 10 0', 'note']);
    playback.stop();
  });

  it('waits a breath before the first note when it is asked to', () => {
    const { clock, played, stage } = desk();
    const ended = vi.fn();
    const playback = run(clock, stage, timeline, { delay: 0.9, onEnded: ended });
    expect(played[0]?.at).toBeCloseTo(11.02, 1);
    expect(playback.position()).toBe(0);
    // It ends a breath later too: 10.12 + 0.9 + four seconds + one of ringing out.
    for (const seconds of [12, 14, 16]) {
      clock.currentTime = seconds;
      vi.advanceTimersByTime(300);
    }
    expect(ended).not.toHaveBeenCalled();
    clock.currentTime = 16.03;
    vi.advanceTimersByTime(300);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('begins at a later bar: what lies before is left out the first time round, and the tune begins there afresh', () => {
    const { clock, played, stage } = desk();
    // Three bars of four seconds; the pipe is slurred across the second bar line.
    const three = buildTimeline({
      id: 'test.piece',
      tempo: 60,
      meter: 4,
      bars: [
        { section: 'a', harp: ['G3:2 A3:2'], pipe: 'G4:4' },
        { section: 'a', harp: ['Bb3:2 C4:2'], pipe: 'A4:4~' },
        { section: 'b', harp: ['D4:2 E4:2'], pipe: 'Bb4:2~ C5:2' },
      ],
      tail: 1,
      seed: 1,
    });
    const playback = run(clock, stage, three, { from: 8, loop: true });
    const heard = (): string[] => played.map(({ event, at }) => `${event.part} bar ${event.bar} at ${Math.round(at - 10.12)}`);
    expect(playback.position()).toBe(8);
    clock.currentTime = 10.5;
    vi.advanceTimersByTime(300);
    // The third bar is the first thing heard, at once.
    expect(heard()).toEqual(['harp bar 3 at 0', 'pipe bar 3 at 0', 'harp bar 3 at 2', 'pipe bar 3 at 2']);
    const first = played.find(({ event }) => event.part === 'pipe')?.event;
    expect(first?.part === 'pipe' && first.slurred).toBe(false);
    expect(three.events.find((event) => event.part === 'pipe' && event.bar === 3)).toMatchObject({ slurred: true });
    // Only that one: the slur onto the bar's second note is played, in this round as in every other.
    const next = played.filter(({ event }) => event.part === 'pipe')[1]?.event;
    expect(next?.part === 'pipe' && next.slurred).toBe(true);
    expect(playback.position()).toBeCloseTo(8.38, 2);

    // The next round is the whole piece, and in it the slur is played as it is written.
    for (const seconds of [12, 14, 16, 18, 20]) {
      clock.currentTime = seconds;
      vi.advanceTimersByTime(300);
    }
    const second = heard().slice(4);
    expect(second.filter((text) => text.includes('bar 1')).sort()).toEqual(['harp bar 1 at 4', 'harp bar 1 at 6', 'pipe bar 1 at 4']);
    expect(second).toContain('pipe bar 2 at 8');
    expect(second).toContain('harp bar 3 at 12');
    const again = played.filter(({ event }) => event.part === 'pipe' && event.bar === 3)[2]?.event;
    expect(again?.part === 'pipe' && again.slurred).toBe(true);
    // In later rounds the position counts from the top of the piece again: round two began at 14.12.
    expect(playback.position()).toBeCloseTo(5.88, 2);
    clock.currentTime = 27;
    expect(playback.position()).toBeCloseTo(0.88, 2);
    playback.stop();
  });

  it('ends a piece that began at a later bar when what was played of it has rung out', () => {
    const { clock, log, stage } = desk();
    const ended = vi.fn();
    const two = buildTimeline({ id: 'test.piece', tempo: 60, meter: 4, bars: [{ section: 's', harp: ['G3:4'] }, { section: 's', harp: ['A3:4'] }], tail: 1, seed: 1 });
    const playback = run(clock, stage, two, { from: 4, onEnded: ended });
    // One bar of four seconds from 10.12 on, and one second of ringing out.
    clock.currentTime = 14.5;
    vi.advanceTimersByTime(300);
    expect(playback.position()).toBeCloseTo(8.38, 2);
    clock.currentTime = 15.1;
    vi.advanceTimersByTime(300);
    expect(ended).not.toHaveBeenCalled();
    clock.currentTime = 15.13;
    vi.advanceTimersByTime(300);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(log).toEqual(['dispose']);
  });

  it('begins at the next bar line when it is asked for a moment inside a bar, and at the top when asked for more than there is', () => {
    const inside = desk();
    const two = buildTimeline({ id: 'test.piece', tempo: 60, meter: 4, bars: [{ section: 's', harp: ['G3:4'] }, { section: 's', harp: ['A3:4'] }], tail: 1, seed: 1 });
    const playback = run(inside.clock, inside.stage, two, { from: 1.5 });
    expect(playback.position()).toBe(4);
    expect(inside.played.map(({ event }) => event.bar)).toEqual([2]);
    playback.stop();

    // The end of the piece is no bar line to begin at, and neither is a moment before its beginning.
    for (const from of [99, 8, -3]) {
      const beyond = desk();
      const whole = run(beyond.clock, beyond.stage, two, { from });
      expect(whole.position()).toBe(0);
      expect(beyond.played.map(({ event }) => event.bar)).toEqual([1]);
      whole.stop();
    }
  });

  it('frees a piece whose context was closed under it, and tells nobody that it ended', () => {
    const { clock, log, stage } = desk();
    const ended = vi.fn();
    const playback = run(clock, stage, timeline, { onEnded: ended });
    clock.currentTime = 11;
    clock.state = 'closed';
    vi.advanceTimersByTime(300);
    expect(log).toEqual(['dispose']);
    expect(playback.stopped).toBe(true);
    // Its timer is gone: nothing more happens, however long the page stays open.
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(log).toEqual(['dispose']);
    expect(ended).not.toHaveBeenCalled();
  });

  it('hurries a fade that is running when it is stopped again for a shorter one, and leaves it alone for a longer one', () => {
    const { clock, log, stage } = desk();
    const playback = run(clock, stage, timeline, { loop: true });
    clock.currentTime = 11;
    playback.stop(8);
    clock.currentTime = 12;
    // Seven seconds of the fade are left. A longer one, and one that would end at the same moment, change nothing.
    playback.stop(10);
    playback.stop(7);
    expect(log).toEqual(['fade 11 8']);
    expect(playback.fadeLeft()).toBe(7);
    playback.stop(1.5);
    expect(log).toEqual(['fade 11 8', 'fade 12 1.5']);
    expect(playback.fadeLeft()).toBe(1.5);
    // The instruments are freed when the shorter fade has been heard, not at the end of the first.
    clock.currentTime = 13.4;
    vi.advanceTimersByTime(100);
    expect(log).toHaveLength(2);
    clock.currentTime = 13.5;
    vi.advanceTimersByTime(100);
    expect(log).toEqual(['fade 11 8', 'fade 12 1.5', 'dispose']);
    // Gone is gone: nothing fades again.
    playback.stop(0.1);
    vi.advanceTimersByTime(60_000);
    expect(log).toHaveLength(3);
    expect(vi.getTimerCount()).toBe(0);

    // One that was silent at once, stopped before its first bar, has no fade to hurry.
    const early = desk();
    const waiting = run(early.clock, early.stage, timeline, { delay: 5 });
    waiting.stop(4);
    waiting.stop(1);
    expect(early.log).toEqual(['dispose']);
    // On a closed context nothing is hurried either: the instruments are freed as they are.
    const shut = desk();
    const closed = run(shut.clock, shut.stage, timeline);
    shut.clock.currentTime = 11;
    closed.stop(8);
    shut.clock.state = 'closed';
    closed.stop(1);
    vi.advanceTimersByTime(100);
    expect(shut.log).toEqual(['fade 11 8', 'dispose']);
  });

  it('comes up from silence over the time it is given, from the first bar it plays; without that it begins as it is written', () => {
    const two = buildTimeline({ id: 'test.two', tempo: 60, meter: 4, bars: [1, 2].map(() => ({ section: 's', harp: ['G3:1 A3:1 Bb3:1 C4:1'] })), tail: 1, seed: 1 });
    const { clock, log, played, stage } = desk();
    const playback = run(clock, stage, two, { from: 4, delay: 0.6, rise: 2 });
    // Its first bar begins 0.12 s and the delay after the call: that is where the rise begins.
    expect(log).toHaveLength(1);
    const [, at, seconds] = (log[0] as string).split(' ').map(Number);
    expect(log[0]).toMatch(/^rise /);
    expect(at).toBeCloseTo(10.72, 6);
    expect(seconds).toBe(2);
    expect(at as number).toBeLessThanOrEqual(Math.min(...played.map((note) => note.at)) + 0.03);
    expect(playback.startsIn()).toBeCloseTo(0.72, 6);
    playback.stop();

    for (const rise of [undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const plain = desk();
      run(plain.clock, plain.stage, two, rise === undefined ? { from: 4 } : { from: 4, rise }).stop();
      expect(plain.log).toEqual(['dispose']);
    }
  });

  it('counts a piece that comes up from silence as waiting until its first bar line itself: stopped a moment before, it is silent at once and no fade is asked for', () => {
    // With a rise: the first bar is at 10.72. A hundredth of a second before it, nothing has been heard.
    const { clock, log, stage } = desk();
    const rising = run(clock, stage, timeline, { delay: 0.6, rise: 2 });
    clock.currentTime = 10.71;
    expect(rising.startsIn()).toBeCloseTo(0.01, 6);
    rising.stop(1.5);
    // A fade here would begin before the rise, and the rise would bring the piece up again after it.
    expect(log.filter((line) => line.startsWith('fade'))).toEqual([]);
    expect(log.at(-1)).toBe('dispose');
    expect(rising.fadeLeft()).toBe(0);
    expect(rising.startsIn()).toBe(0);

    // From the bar line on it has begun, and a stop fades it: the fade begins after the rise has.
    const begun = desk();
    const second = run(begun.clock, begun.stage, timeline, { delay: 0.6, rise: 2 });
    const line = Number((begun.log[0] as string).split(' ')[1]);
    expect(line).toBeCloseTo(10.72, 6);
    begun.clock.currentTime = line;
    expect(second.startsIn()).toBe(0);
    second.stop(1.5);
    expect(begun.log).toEqual([`rise ${line} 2`, `fade ${line} 1.5`]);

    // Without a rise a note may sound a moment before the bar line, so a stop there is a fade, as before.
    const plain = desk();
    const written = run(plain.clock, plain.stage, timeline, { delay: 0.6 });
    plain.clock.currentTime = 10.71;
    expect(written.startsIn()).toBe(0);
    written.stop(1.5);
    expect(plain.log).toEqual(['fade 10.71 1.5']);
  });

  it('stops once: a second stop that is no shorter does nothing, and neither does a part that is set afterwards', () => {
    const { clock, log, stage } = desk();
    const playback = run(clock, stage, timeline);
    clock.currentTime = 11;
    playback.stop();
    playback.stop();
    playback.setPart('harp', 0.5);
    clock.currentTime = 11.3;
    vi.advanceTimersByTime(100);
    playback.stop();
    playback.setPart('harp', 0.5);
    vi.advanceTimersByTime(60_000);
    expect(log).toEqual(['fade 11 0.25', 'dispose']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('can be stopped while it rings out: it fades, and it is not said to have ended', () => {
    const { clock, log, stage } = desk();
    const ended = vi.fn();
    const playback = run(clock, stage, timeline, { onEnded: ended });
    // The last bar line was at 14.12; the piece rings out until 15.12.
    clock.currentTime = 14.6;
    vi.advanceTimersByTime(300);
    playback.stop();
    clock.currentTime = 16;
    vi.advanceTimersByTime(300);
    expect(log).toEqual(['fade 14.6 0.25', 'dispose']);
    expect(ended).not.toHaveBeenCalled();
  });

  it('ends after the round in which its loop is switched off, and goes round again when it is switched on in the last round', () => {
    const { clock, played, stage } = desk();
    const ended = vi.fn();
    const playback = run(clock, stage, timeline, { loop: true, onEnded: ended });
    const to = (seconds: number): void => {
      clock.currentTime = seconds;
      vi.advanceTimersByTime(300);
    };
    // The second round is from 14.12 to 18.12. The loop is switched off before that round's last note is handed
    // on, which is when the player decides whether to go round again.
    to(13);
    playback.setLoop(false);
    for (let seconds = 14; seconds <= 19; seconds++) to(seconds);
    expect(played).toHaveLength(8);
    expect(ended).not.toHaveBeenCalled();
    to(19.13);
    expect(ended).toHaveBeenCalledTimes(1);

    // A piece that is in its only round is asked to go round after all.
    const second = desk();
    const again = run(second.clock, second.stage, timeline);
    second.clock.currentTime = 13;
    vi.advanceTimersByTime(300);
    expect(second.played).toHaveLength(4);
    second.clock.currentTime = 13.5;
    again.setLoop(true);
    second.clock.currentTime = 15;
    vi.advanceTimersByTime(300);
    expect(second.played.length).toBeGreaterThan(4);
    expect((second.played[4]?.at ?? 0) - (second.played[0]?.at ?? 0)).toBeCloseTo(timeline.length, 6);
    again.stop();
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

  const note = (name: string, duration: number, velocity = 0.6, accent = false) => ({ midi: midiOf(name), duration, velocity, accent });

  it('plays a short note detached and a long one for its whole length; a bow leaves the string sooner than a horn stops', () => {
    for (const kind of [STRINGS, HORNS]) {
      expect(shapeOf(kind, note('G4', 0.25)).duration).toBeLessThan(0.25);
      expect(shapeOf(kind, note('G4', 2)).duration).toBe(2);
    }
    expect(shapeOf(STRINGS, note('G4', 0.25)).duration).toBeLessThan(shapeOf(HORNS, note('G4', 0.25)).duration);
  });

  it('lets a bow begin the shortest note sooner than a horn can, and a long note grow slowly, where a horn has spoken within a tenth of a second; an accent begins a note twice as fast', () => {
    expect(shapeOf(STRINGS, note('G4', 0.1)).attack).toBeLessThan(shapeOf(HORNS, note('G4', 0.1)).attack);
    expect(shapeOf(STRINGS, note('G4', 3)).attack).toBeGreaterThan(4 * shapeOf(STRINGS, note('G4', 0.25)).attack);
    expect(shapeOf(STRINGS, note('G4', 3)).attack).toBeLessThan(0.3);
    expect(shapeOf(HORNS, note('G4', 3)).attack).toBeLessThan(0.1);
    for (const kind of [STRINGS, HORNS]) {
      for (const length of [0.25, 1, 4]) {
        const plain = shapeOf(kind, note('G4', length));
        expect(shapeOf(kind, note('G4', length, 0.6, true)).attack).toBeCloseTo(plain.attack / 2, 9);
        // Every note is begun and let go within its own time.
        expect(plain.attack).toBeLessThan(length);
        expect(plain.release).toBeLessThanOrEqual(0.4);
      }
      expect(shapeOf(kind, note('G4', 4)).release).toBeGreaterThan(shapeOf(kind, note('G4', 0.25)).release);
    }
  });

  it.each([
    ['strings', STRINGS],
    ['horns', HORNS],
  ] as const)('%s: louder is louder and brighter, a low note is helped a little, and more players are fuller but not louder', (_name, kind) => {
    const soft = shapeOf(kind, note('G4', 2, 0.35));
    const loud = shapeOf(kind, note('G4', 2, 0.9));
    expect(loud.level).toBeGreaterThan(2 * soft.level);
    expect(loud.open).toBeGreaterThan(soft.open);

    const low = shapeOf(kind, note('G2', 2));
    const high = shapeOf(kind, note('G5', 2));
    expect(low.level).toBeGreaterThan(high.level);
    expect(low.level / high.level).toBeLessThan(1.7);

    // The players of a note together carry the power of one player who plays alone.
    const alone = shapeOf({ ...kind, players: kind.players.slice(0, 1) }, note('G4', 2));
    const together = shapeOf(kind, note('G4', 2));
    expect(kind.players.length * together.level ** 2).toBeCloseTo(alone.level ** 2, 9);
  });

  it('starts a horn a little under its pitch, and a string on it', () => {
    expect(STRINGS.scoop).toBe(0);
    expect(HORNS.scoop).toBeGreaterThan(0);
    expect(HORNS.scoop).toBeLessThan(30);
  });
});

describe('a piece whose instruments are not there yet', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A stage that says which notes it plays when the test lets it, or when it is made to; it writes down how it was asked. */
  function waiting(notes: readonly TimedEvent[] = timeline.events) {
    const base = desk();
    const asked: boolean[] = [];
    const state = { ready: false };
    const stage: Stage = {
      ...base.stage,
      settle: (now) => {
        asked.push(now);
        return state.ready || now ? notes : undefined;
      },
    };
    return { ...base, stage, asked, state };
  }
  /** Moves the audio clock to a moment and lets one tick of the player pass. */
  const tick = (clock: { currentTime: number }, to: number): void => {
    clock.currentTime = to;
    vi.advanceTimersByTime(250);
  };

  it('hands out no note before the stage has said which instruments play, and begins as soon as they stand', () => {
    const { clock, played, stage, asked, state } = waiting();
    const playback = run(clock, stage, timeline, { patience: 1.5 });
    expect(asked).toEqual([false]);
    tick(clock, 10.25);
    expect(asked).toEqual([false, false]);
    expect(played).toEqual([]);
    state.ready = true;
    tick(clock, 10.5);
    expect(asked).toEqual([false, false, false]);
    // The first bar is 0.12 s after the answer, long before the wait would have been over (11.62).
    expect(Math.round(played[0]?.event.time ?? -1)).toBe(0);
    expect(played[0]?.at).toBeCloseTo(10.62, 1);
    expect(playback.startsIn()).toBeCloseTo(0.12, 6);
    // It has its answer, and does not ask again.
    tick(clock, 11);
    tick(clock, 12);
    expect(asked).toHaveLength(3);
    playback.stop();
  });

  it('makes the stage answer in time for the piece to begin by the end of its patience', () => {
    const { clock, played, stage, asked } = waiting();
    const playback = run(clock, stage, timeline, { patience: 1.5 });
    // The latest first bar is at 10 + 0.12 + 1.5. Until 0.4 s before it the stage may say that it still waits.
    tick(clock, 11.2);
    expect(asked.at(-1)).toBe(false);
    expect(played).toEqual([]);
    tick(clock, 11.24);
    expect(asked.at(-1)).toBe(true);
    expect(played[0]?.at).toBeCloseTo(11.36, 1);
    expect(played[0]?.at ?? 99).toBeLessThan(11.62);
    playback.stop();
  });

  it('never begins before the silence it owes is over, however soon the instruments stand', () => {
    const { clock, played, stage, state } = waiting();
    state.ready = true;
    const playback = run(clock, stage, timeline, { delay: 2, patience: 1.5 });
    expect(playback.startsIn()).toBeCloseTo(2.12, 6);
    tick(clock, 10.5);
    expect(played[0]?.at).toBeCloseTo(12.12, 1);
    playback.stop();
  });

  it('must be answered at once where there is no patience', () => {
    const { clock, played, stage, asked } = waiting();
    const playback = run(clock, stage, timeline);
    expect(asked).toEqual([true]);
    expect(played[0]?.at).toBeCloseTo(10.12, 1);
    playback.stop();
  });

  it('begins later rather than lose a note when the answer was looked for late', () => {
    const { clock, played, stage, asked } = waiting();
    const playback = run(clock, stage, timeline, { patience: 1.5 });
    // The page was busy: the next look comes long after the wait should have been over.
    tick(clock, 13);
    expect(asked).toEqual([false, true]);
    for (const to of [14, 15, 16]) tick(clock, to);
    expect(played.map(({ event }) => Math.round(event.time))).toEqual([0, 1, 2, 3]);
    expect(played[0]?.at).toBeCloseTo(13.12, 1);
    expect(playback.position()).toBeCloseTo(16 - 13.12, 6);
    playback.stop();
  });

  it('plays the notes the stage answers with, which may be another arrangement, and keeps the time of the piece as written', () => {
    const fuller = buildTimeline({ id: 'test.piece', tempo: 60, meter: 4, bars: [{ section: 's', harp: ['G3:1 A3:1 Bb3:1 C4:1'], pipe: 'G4:2 A4:2' }], tail: 1, seed: 1 });
    const { clock, played, stage, state } = waiting(fuller.events);
    state.ready = true;
    const ended = vi.fn();
    const playback = run(clock, stage, timeline, { onEnded: ended });
    for (const to of [11, 12, 13, 14]) tick(clock, to);
    expect(played.filter(({ event }) => event.part === 'pipe')).toHaveLength(2);
    expect(played.filter(({ event }) => event.part === 'harp')).toHaveLength(4);
    expect(playback.timeline).toBe(timeline);
    // Four seconds of music and one of ringing out, from 10.12 on.
    tick(clock, 15.1);
    expect(ended).not.toHaveBeenCalled();
    tick(clock, 15.13);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('ends when what it played has rung out, counted from the bar at which it began in the end', () => {
    const { clock, stage, state } = waiting();
    const ended = vi.fn();
    run(clock, stage, timeline, { patience: 1.5, onEnded: ended });
    state.ready = true;
    tick(clock, 10.5);
    // It began at 10.62: four seconds of music and one of ringing out.
    for (const to of [12, 14, 15.6]) tick(clock, to);
    expect(ended).not.toHaveBeenCalled();
    tick(clock, 15.63);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('is silent at once when it is stopped while it waits, and the stage is not asked again', () => {
    const { clock, log, played, stage, asked } = waiting();
    const playback = run(clock, stage, timeline, { patience: 1.5 });
    tick(clock, 10.25);
    expect(playback.startsIn()).toBeGreaterThan(1);
    playback.stop(1.5);
    expect(log).toEqual(['dispose']);
    expect(playback.fadeLeft()).toBe(0);
    expect(playback.startsIn()).toBe(0);
    const before = asked.length;
    for (const to of [11, 12, 13]) tick(clock, to);
    expect(asked).toHaveLength(before);
    expect(played).toEqual([]);
  });

  it('says the longest the wait can be while the stage waits, and the true time once it has answered', () => {
    const { clock, stage, state } = waiting();
    const playback = run(clock, stage, timeline, { delay: 0.5, patience: 1.5 });
    expect(playback.startsIn()).toBeCloseTo(2.12, 6);
    state.ready = true;
    tick(clock, 10.25);
    // The delay is not over yet: the first bar is where it would have been without any wait.
    expect(playback.startsIn()).toBeCloseTo(0.37, 6);
    playback.stop();
  });

  it('says what is left of the silence it was started with, apart from any wait for its instruments', () => {
    const { clock, stage, state } = waiting();
    const playback = run(clock, stage, timeline, { delay: 2, patience: 1.5 });
    // Its first bar may be as late as 3.62 s from now; the silence it owes ends at 2.12 s.
    expect(playback.startsIn()).toBeCloseTo(3.62, 6);
    expect(playback.owes()).toBeCloseTo(2.12, 6);
    tick(clock, 11);
    expect(playback.owes()).toBeCloseTo(1.12, 6);
    // The silence is over and it still waits: it owes nothing more, and has not begun.
    tick(clock, 12.5);
    expect(playback.owes()).toBe(0);
    expect(playback.startsIn()).toBeGreaterThan(0);
    // Its instruments stand, late: it begins as soon as it can, and that moment is no part of the silence either.
    state.ready = true;
    tick(clock, 12.75);
    expect(playback.owes()).toBe(0);
    expect(playback.startsIn()).toBeCloseTo(0.12, 6);
    tick(clock, 13);
    expect(playback.owes()).toBe(0);
    expect(playback.startsIn()).toBe(0);
    playback.stop();

    // Instruments that stand early change nothing about the silence: it is owed to its end.
    const early = waiting();
    early.state.ready = true;
    const soon = run(early.clock, early.stage, timeline, { delay: 2, patience: 1.5 });
    tick(early.clock, 10.25);
    expect(soon.owes()).toBeCloseTo(1.87, 6);
    expect(soon.startsIn()).toBeCloseTo(1.87, 6);
    soon.stop();

    // A piece that waits for nothing owes exactly the time until it begins, and nothing once it is stopped.
    const plain = desk();
    const second = run(plain.clock, plain.stage, timeline, { delay: 2 });
    expect(second.owes()).toBeCloseTo(second.startsIn(), 9);
    expect(second.owes()).toBeCloseTo(2.12, 6);
    second.stop();
    expect(second.owes()).toBe(0);
  });

  it('comes up from silence from the bar at which it begins in the end', () => {
    const two = buildTimeline({ id: 'test.two', tempo: 60, meter: 4, bars: [1, 2].map(() => ({ section: 's', harp: ['G3:1 A3:1 Bb3:1 C4:1'] })), tail: 1, seed: 1 });
    const { clock, log, stage, state } = waiting(two.events);
    const playback = run(clock, stage, two, { from: 4, rise: 2, patience: 1.5 });
    // No rise is set while nobody knows when the first bar is.
    expect(log).toEqual([]);
    state.ready = true;
    tick(clock, 10.5);
    expect(log).toHaveLength(1);
    const [, at, seconds] = (log[0] as string).split(' ').map(Number);
    expect(log[0]).toMatch(/^rise /);
    expect(at).toBeCloseTo(10.62, 6);
    expect(seconds).toBe(2);
    playback.stop();
  });

  it('means nothing to a stage that does not wait: its piece begins as it always did', () => {
    const { clock, played, stage } = desk();
    const playback = run(clock, stage, timeline, { patience: 5 });
    expect(played[0]?.at).toBeCloseTo(10.12, 1);
    expect(playback.startsIn()).toBeCloseTo(0.12, 6);
    playback.stop();
  });

  it('frees a waiting piece whose context was closed under it, without asking the stage', () => {
    const { clock, log, stage, asked } = waiting();
    const ended = vi.fn();
    const playback = run(clock, stage, timeline, { patience: 1.5, onEnded: ended });
    clock.state = 'closed';
    tick(clock, 10.25);
    expect(asked).toEqual([false]);
    expect(log).toEqual(['dispose']);
    expect(playback.stopped).toBe(true);
    expect(ended).not.toHaveBeenCalled();
  });
});
