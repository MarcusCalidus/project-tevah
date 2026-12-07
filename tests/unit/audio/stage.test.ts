import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTimeline } from '../../../src/audio/music/timeline.ts';
import type { Timeline } from '../../../src/audio/music/timeline.ts';

const file = (...parts: string[]): string => join(process.cwd(), 'src', 'audio', ...parts);

/** The piece as written: a harp alone. Its fuller arrangement has a pipe as well, over the same bars. */
const written = buildTimeline({ id: 'test.piece', tempo: 60, meter: 4, bars: [{ section: 's', harp: ['G3:1 A3:1 Bb3:1 C4:1'] }], tail: 1, seed: 1 });
const fuller = buildTimeline({ id: 'test.piece', tempo: 60, meter: 4, bars: [{ section: 's', harp: ['G3:1 A3:1 Bb3:1 C4:1'], pipe: 'G4:2 A4:2' }], tail: 1, seed: 1 });

/** What the tests use of a piece that plays. */
interface Playing {
  setPart(part: string, level: number, seconds?: number): void;
  stop(seconds?: number): void;
}
type Choice = { timeline: Timeline; instruments: unknown } | 'synthesized' | undefined;
interface Setup {
  readonly bus?: 'music' | 'sound';
  readonly settle?: (now: boolean) => Choice;
  readonly failed?: () => void;
}
interface Player {
  play(mixer: unknown, timeline: Timeline, options?: { patience?: number; delay?: number }, setup?: Setup): Playing;
  scheduleAll(mixer: unknown, timeline: Timeline, at?: number, mute?: readonly string[], setup?: Setup): void;
}

/**
 * The player on stand-ins: nodes that only count what is asked of them, and instruments, synthesized and
 * recorded, that write down that they were made, what they were given to play and that they were freed.
 */
async function desk() {
  /** Which instruments were made and freed, in order. */
  const made: string[] = [];
  /** What the instruments were given to play. */
  const heard: string[] = [];
  /** How often the loudness of a part was changed over time. */
  const glides: number[] = [];
  /** Every node that something was connected to, once for each connection. */
  const wired: unknown[] = [];
  /** Every connection: what leads into what. */
  const routes: (readonly [unknown, unknown])[] = [];
  /** Every node that was taken off what it led into. */
  const cut: unknown[] = [];
  class Node {
    connect(to: unknown): void {
      wired.push(to);
      routes.push([this, to]);
    }
    disconnect(): void {
      cut.push(this);
    }
  }
  class Loudness extends Node {
    /** The loudness the node was made with. */
    readonly made: number;
    constructor(_context?: unknown, options: { readonly gain?: number } = {}) {
      super();
      this.made = options.gain ?? 1;
    }
    readonly gain = {
      setValueAtTime: (): void => undefined,
      setTargetAtTime: (level: number): void => void glides.push(level),
      cancelScheduledValues: (): void => undefined,
    };
  }
  vi.stubGlobal('GainNode', Loudness);
  vi.stubGlobal('StereoPannerNode', Node);
  const instrument = (kind: string, part: string) => {
    made.push(`${kind} ${part}`);
    const note = (played: { midi?: number; stroke?: string }): void => void heard.push(`${kind} ${part} ${played.midi ?? played.stroke}`);
    return { pluck: note, play: note, hit: note, sing: note, prepare: () => undefined, dispose: () => made.push(`${kind} ${part} freed`) };
  };
  vi.doMock(file('engine', 'harp.ts'), () => ({ createHarp: () => instrument('synthesized', 'harp') }));
  vi.doMock(file('engine', 'pipe.ts'), () => ({ createPipe: () => instrument('synthesized', 'pipe') }));
  vi.doMock(file('engine', 'hand-drum.ts'), () => ({ createHandDrum: () => instrument('synthesized', 'drum') }));
  vi.doMock(file('engine', 'voices.ts'), () => ({ createVoices: () => instrument('synthesized', 'voices') }));
  vi.doMock(file('engine', 'ensemble.ts'), () => ({ createEnsemble: () => instrument('synthesized', 'ensemble') }));
  vi.resetModules();
  // Loaded by its path: the module's types need the browser's library, which the tests are checked without.
  const player = (await import(pathToFileURL(file('engine', 'player.ts')).href)) as Player;
  const clock = { currentTime: 10, state: 'running' };
  const mixer = { context: clock, music: new Node(), sound: new Node(), room: new Node(), musicRoom: new Node() };
  /** Recorded instruments: one maker for every part, each given the timeline it is to play. */
  const recorded = Object.fromEntries(
    ['harp', 'pipe', 'drum', 'voices', 'strings', 'horns'].map((part) => [part, (_context: unknown, _output: unknown, timeline: Timeline) => instrument(`recorded, ${timeline.parts.length} parts,`, part)]),
  );
  /** Moves the audio clock to a moment and lets one tick of the player pass. */
  const tick = (to: number): void => {
    clock.currentTime = to;
    vi.advanceTimersByTime(250);
  };
  /** How many connections lead into each input of the mixer: the music, its room, the single sounds, their room. */
  const inputs = (): number[] => [mixer.music, mixer.musicRoom, mixer.sound, mixer.room].map((input) => wired.filter((to) => to === input).length);
  /** The loudness of what leads into an input of the mixer. */
  const into = (input: unknown): number[] => routes.filter(([, to]) => to === input).map(([from]) => (from as Loudness).made);
  /** Whether everything that led into an input of the mixer has been taken off it. */
  const gone = (input: unknown): boolean => routes.filter(([, to]) => to === input).every(([from]) => cut.includes(from));
  return { player, mixer, made, heard, glides, recorded, tick, inputs, into, gone };
}

describe('the instruments of a piece', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    for (const name of ['harp.ts', 'pipe.ts', 'hand-drum.ts', 'voices.ts', 'ensemble.ts']) vi.doUnmock(file('engine', name));
    vi.resetModules();
  });

  it('are the synthesized ones, set up at once, where nothing is waited for: one for each part the piece has', async () => {
    const { player, mixer, made, heard } = await desk();
    const playing = player.play(mixer, written);
    expect(made).toEqual(['synthesized harp']);
    expect(heard).toEqual(['synthesized harp 55', 'synthesized harp 57', 'synthesized harp 58']);
    playing.stop();
  });

  it('sound with the music and in its room, and with the single sounds and in theirs only where they are set up so', async () => {
    const plain = await desk();
    plain.player.play(plain.mixer, written).stop();
    expect(plain.inputs()).toEqual([1, 1, 0, 0]);

    const music = await desk();
    music.player.play(music.mixer, written, { patience: 1.5 }, { bus: 'music', settle: () => undefined }).stop();
    expect(music.inputs()).toEqual([1, 1, 0, 0]);

    const single = await desk();
    single.player.play(single.mixer, written, {}, { bus: 'sound' }).stop();
    expect(single.inputs()).toEqual([0, 0, 1, 1]);

    const whole = await desk();
    whole.player.scheduleAll(whole.mixer, written, 0, [], { bus: 'sound' });
    expect(whole.inputs()).toEqual([0, 0, 1, 1]);
  });

  it('let go of what made them louder when the piece is over', async () => {
    const { player, mixer, tick, gone } = await desk();
    const playing = player.play(mixer, buildTimeline({ ...written.piece, lift: 6 }), {}, { bus: 'sound' });
    tick(11);
    expect(gone(mixer.sound) || gone(mixer.room)).toBe(false);
    playing.stop(0.25);
    tick(11.5);
    expect(gone(mixer.sound) && gone(mixer.room)).toBe(true);
  });

  it('are louder as a whole, and in their room as well, where the piece is played louder than written: by so many decibels, on whichever input', async () => {
    const lifted = buildTimeline({ ...written.piece, lift: 6 });
    const plain = await desk();
    plain.player.play(plain.mixer, written, {}, { bus: 'sound' }).stop();
    expect(plain.into(plain.mixer.sound)).toEqual([1]);
    expect(plain.into(plain.mixer.room)).toEqual([1]);

    const single = await desk();
    single.player.play(single.mixer, lifted, {}, { bus: 'sound' }).stop();
    expect(single.inputs()).toEqual([0, 0, 1, 1]);
    expect(single.into(single.mixer.sound)[0]).toBeCloseTo(10 ** (6 / 20), 9);
    expect(single.into(single.mixer.room)[0]).toBeCloseTo(10 ** (6 / 20), 9);

    const whole = await desk();
    whole.player.scheduleAll(whole.mixer, lifted, 0, []);
    expect(whole.inputs()).toEqual([1, 1, 0, 0]);
    expect(whole.into(whole.mixer.music)[0]).toBeCloseTo(10 ** (6 / 20), 9);
    expect(whole.into(whole.mixer.musicRoom)[0]).toBeCloseTo(10 ** (6 / 20), 9);
  });

  it('are not set up while the piece waits for them, and are the recorded ones when they are there, for the notes they are to play', async () => {
    const { player, mixer, made, heard, recorded, tick } = await desk();
    let ready = false;
    const playing = player.play(mixer, written, { patience: 1.5 }, { settle: () => (ready ? { timeline: fuller, instruments: recorded } : undefined) });
    tick(10.25);
    expect(made).toEqual([]);
    expect(heard).toEqual([]);
    ready = true;
    tick(10.5);
    // The arrangement they play has a pipe, which the piece as written has not: both are set up, each for that arrangement.
    expect(made).toEqual(['recorded, 2 parts, harp', 'recorded, 2 parts, pipe']);
    expect(heard).toContain('recorded, 2 parts, harp 55');
    expect(heard).toContain('recorded, 2 parts, pipe 67');
    expect(heard.filter((line) => line.startsWith('synthesized'))).toEqual([]);
    playing.stop();
  });

  it('are the synthesized ones for the piece as written when that is the answer', async () => {
    const { player, mixer, made, heard, tick } = await desk();
    const state: { answer: Choice } = { answer: undefined };
    const playing = player.play(mixer, written, { patience: 1.5 }, { settle: () => state.answer });
    tick(10.25);
    expect(made).toEqual([]);
    state.answer = 'synthesized';
    tick(10.5);
    expect(made).toEqual(['synthesized harp']);
    expect(heard[0]).toBe('synthesized harp 55');
    playing.stop();
  });

  it('are the synthesized ones when the wait is over and there is still no answer: a piece is never left waiting', async () => {
    const { player, mixer, made, heard, tick } = await desk();
    const asked: boolean[] = [];
    const playing = player.play(
      mixer,
      written,
      { patience: 1.5 },
      {
        settle: (now) => {
          asked.push(now);
          return undefined;
        },
      },
    );
    for (const to of [10.5, 11, 11.3]) tick(to);
    expect(asked.at(-1)).toBe(true);
    expect(made).toEqual(['synthesized harp']);
    expect(heard[0]).toBe('synthesized harp 55');
    // Once they are set up, nobody is asked again.
    const before = asked.length;
    for (const to of [12, 13]) tick(to);
    expect(asked).toHaveLength(before);
    playing.stop();
  });

  it('are the synthesized ones when the recorded ones cannot be set up: what stood of them is freed, and it is said', async () => {
    const { player, mixer, made, heard, recorded, tick } = await desk();
    let said = 0;
    const broken = {
      ...recorded,
      pipe: () => {
        throw new Error('no such note');
      },
    };
    const playing = player.play(
      mixer,
      written,
      {},
      {
        settle: () => ({ timeline: fuller, instruments: broken }),
        failed: () => {
          said++;
        },
      },
    );
    // The harp stood already when the pipe failed. It is freed, and the piece is played as it is written.
    expect(made).toEqual(['recorded, 2 parts, harp', 'recorded, 2 parts, harp freed', 'synthesized harp']);
    expect(said).toBe(1);
    expect(heard[0]).toBe('synthesized harp 55');
    expect(heard.filter((line) => line.startsWith('recorded'))).toEqual([]);
    for (const to of [11, 12, 13]) tick(to);
    expect(said).toBe(1);
    playing.stop();
  });

  it('are set up once, whatever is answered later', async () => {
    const { player, mixer, made, recorded, tick } = await desk();
    let answer: Choice = 'synthesized';
    const playing = player.play(mixer, written, {}, { settle: () => answer });
    expect(made).toEqual(['synthesized harp']);
    answer = { timeline: fuller, instruments: recorded };
    for (const to of [11, 12, 13]) tick(to);
    expect(made).toEqual(['synthesized harp']);
    playing.stop();
  });

  it('are freed when the piece is stopped, and there is nothing to free while it still waited', async () => {
    const waited = await desk();
    waited.player.play(waited.mixer, written, { patience: 1.5 }, { settle: () => undefined }).stop();
    expect(waited.made).toEqual([]);

    const { player, mixer, made, recorded, tick } = await desk();
    const playing = player.play(mixer, written, {}, { settle: () => ({ timeline: fuller, instruments: recorded }) });
    tick(11);
    playing.stop(0.25);
    tick(11.5);
    expect(made).toEqual(['recorded, 2 parts, harp', 'recorded, 2 parts, pipe', 'recorded, 2 parts, harp freed', 'recorded, 2 parts, pipe freed']);
  });

  it('have their parts from the beginning: a part can be set before they stand, also one that only the fuller arrangement has', async () => {
    const { player, mixer, glides } = await desk();
    const playing = player.play(mixer, written, { patience: 1.5 }, { settle: () => undefined });
    playing.setPart('pipe', 0, 2);
    playing.setPart('harp', 0.5, 2);
    expect(glides).toEqual([0, 0.5]);
    playing.stop();

    // A piece that waits for nothing has the parts it is written with, and no others.
    const plain = await desk();
    const second = plain.player.play(plain.mixer, written);
    second.setPart('pipe', 0, 2);
    second.setPart('harp', 0.5, 2);
    expect(plain.glides).toEqual([0.5]);
    second.stop();
  });

  it('are those that are ready now when a piece is scheduled all at once: there is nothing to wait for', async () => {
    const ready = await desk();
    ready.player.scheduleAll(ready.mixer, written, 0, [], { settle: () => ({ timeline: fuller, instruments: ready.recorded }) });
    expect(ready.made).toEqual(['recorded, 2 parts, harp', 'recorded, 2 parts, pipe']);
    expect(ready.heard).toHaveLength(fuller.events.length);

    const late = await desk();
    const asked: boolean[] = [];
    late.player.scheduleAll(late.mixer, written, 0, [], {
      settle: (now) => {
        asked.push(now);
        return undefined;
      },
    });
    expect(asked).toEqual([true]);
    expect(late.made).toEqual(['synthesized harp']);
    expect(late.heard).toHaveLength(written.events.length);

    const plain = await desk();
    plain.player.scheduleAll(plain.mixer, written);
    expect(plain.made).toEqual(['synthesized harp']);
    expect(plain.heard).toHaveLength(written.events.length);
  });
});
