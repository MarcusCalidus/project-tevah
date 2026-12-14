import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAlbum } from '../../../src/audio/engine/album.ts';
import type { MusicFiles } from '../../../src/audio/engine/album.ts';
import { waitFor } from '../../../src/audio/engine/defer.ts';
import { createProgram } from '../../../src/audio/engine/program.ts';
import { JOIN_FADE, REST, runTape, tapeTimeline } from '../../../src/audio/engine/tape.ts';
import type { Reel, TapePiece } from '../../../src/audio/engine/tape.ts';
import type { PlayOptions, Playback } from '../../../src/audio/engine/transport.ts';
import type { Piece } from '../../../src/audio/music/score.ts';
import type { Timeline } from '../../../src/audio/music/timeline.ts';

/** An audio clock that the test moves, with the page's timers. */
function clock() {
  const at = { currentTime: 0, state: 'running' as 'running' | 'suspended' | 'closed' };
  const pass = (seconds: number): void => {
    // The page's timers and the audio clock go together, in steps of 50 ms.
    for (let step = 0; step < Math.round(seconds / 0.05); step++) {
      at.currentTime += 0.05;
      vi.advanceTimersByTime(50);
    }
  };
  return { at, pass };
}

/** A reel that writes down what it is told, by the time on the audio clock. */
function reel() {
  const log: string[] = [];
  let spins = 0;
  const of: Reel = {
    spin(at, offset, cut) {
      const n = ++spins;
      log.push(`spin ${n} at ${at.toFixed(2)} from ${offset.toFixed(2)} ${cut}`);
      return {
        fade: (from, seconds) => log.push(`fade ${n} at ${from.toFixed(2)} over ${seconds.toFixed(2)}`),
        keep: (from) => log.push(`keep ${n} at ${from.toFixed(2)}`),
        stop: (when) => log.push(`stop ${n} at ${when.toFixed(2)}`),
      };
    },
    rise: (at, seconds) => log.push(`rise at ${at.toFixed(2)} over ${seconds.toFixed(2)}`),
    fade: (at, seconds) => log.push(`fade all at ${at.toFixed(2)} over ${seconds.toFixed(2)}`),
    dispose: () => log.push('dispose'),
  };
  return { of, log };
}

const piece = { id: 'music.small', tempo: 60, meter: 4, bars: [], seed: 1 } as unknown as Piece;
/** Segments of a recording of 26 s: 10 s, 10 s and 6 s (`segment.ts`). Here only the album reads them. */
const SEGMENTS = [
  { from: 0, to: 100, frames: 472, lead: 2112, length: 480_000 },
  { from: 90, to: 200, frames: 474, lead: 4096, length: 480_000 },
  { from: 190, to: 260, frames: 286, lead: 4096, length: 288_000 },
];
/** A recording of 20 s of music with a tail of 6 s, in bars of 4 s. */
const tape: TapePiece = { id: 'music.small', seconds: 26, music: 20, gain: 0, bars: [0, 4, 8, 12, 16], segments: SEGMENTS };
/** The same recording, its bars not known. */
const unbarred: TapePiece = { id: 'music.small', seconds: 26, music: 20, gain: 0, segments: SEGMENTS };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('a recording that plays', () => {
  it('is known to the program by its bars and its music, and without them as one stretch', () => {
    expect(tapeTimeline(piece, tape).barTimes).toEqual([0, 4, 8, 12, 16, 20]);
    expect(tapeTimeline(piece, tape).length).toBe(20);
    expect(tapeTimeline(piece, unbarred).barTimes).toEqual([0, 20]);
    expect(tapeTimeline(piece, { ...tape, loop: { seconds: 18, segments: [] } }, 'loop').barTimes).toEqual([0, 18]);
  });

  it('plays whole, its tail too, and ends when the tail has rung out', () => {
    const { at, pass } = clock();
    const { of, log } = reel();
    let ended = 0;
    const playback = runTape(at, of, piece, tape, { onEnded: () => ended++ });
    expect(log).toEqual(['spin 1 at 0.12 from 0.00 whole']);
    pass(10.12);
    expect(playback.position()).toBeCloseTo(10, 1);
    pass(15);
    expect(ended).toBe(0);
    // It is looked at four times a second.
    pass(1.3);
    expect(ended).toBe(1);
    expect(playback.stopped).toBe(true);
    expect(log.at(-1)).toBe('dispose');
  });

  it('loops by beginning again a breath after its last bar, while its tail rings, and takes the tail down there', () => {
    const { at, pass } = clock();
    const { of, log } = reel();
    const playback = runTape(at, of, piece, tape, { loop: true });
    const next = 0.12 + tape.music + REST;
    pass(next - 2.8);
    expect(log).toEqual(['spin 1 at 0.12 from 0.00 whole', `spin 2 at ${next.toFixed(2)} from 0.00 whole`, `fade 1 at ${next.toFixed(2)} over ${JOIN_FADE.toFixed(2)}`]);
    // Between its last bar and the next round it counts as at the top: set aside there, it goes on from its top.
    pass(1);
    expect(playback.position()).toBe(0);
    pass(4);
    expect(playback.position()).toBeCloseTo(at.currentTime - next, 5);
    expect(playback.goesOnAt?.()).toBe(0);
  });

  it('plays its round to its end once it is not to loop any more, and a round that was planned is never heard', () => {
    const { at, pass } = clock();
    const { of, log } = reel();
    let ended = 0;
    const playback = runTape(at, of, piece, tape, { loop: true, onEnded: () => ended++ });
    pass(20);
    playback.setLoop(false);
    expect(log.slice(-2)).toEqual(['stop 2 at 20.00', 'keep 1 at 20.00']);
    pass(6.4);
    expect(ended).toBe(1);
  });

  it('plays a loop cut round and round where it has one, and ends at the end of a round when it is not to loop any more', () => {
    const { at, pass } = clock();
    const { of, log } = reel();
    let ended = 0;
    const playback = runTape(at, of, piece, { ...tape, loop: { seconds: 18, segments: [] } }, { loop: true, onEnded: () => ended++ });
    expect(log).toEqual(['spin 1 at 0.12 from 0.00 loop']);
    pass(40);
    expect(playback.position()).toBeCloseTo((at.currentTime - 0.12) % 18, 5);
    playback.setLoop(false);
    const end = 0.12 + 3 * 18;
    expect(log.slice(-2)).toEqual([`fade 1 at ${(end - 2).toFixed(2)} over 2.00`, `stop 1 at ${end.toFixed(2)}`]);
    pass(end - at.currentTime + 0.3);
    expect(ended).toBe(1);
  });

  it('goes on from a bar line, coming in without a click, and answers the bar it is in when set aside', () => {
    const { at, pass } = clock();
    const { of, log } = reel();
    const playback = runTape(at, of, piece, tape, { from: 8, rise: 2 });
    expect(log).toEqual(['spin 1 at 0.12 from 8.00 whole', 'rise at 0.12 over 2.00']);
    pass(5.12);
    expect(playback.position()).toBeCloseTo(13, 1);
    expect(playback.goesOnAt?.()).toBe(12);
    // Without bars it goes on from where it is.
    const loose = runTape(at, of, piece, unbarred);
    pass(3.12);
    expect(loose.goesOnAt?.()).toBeCloseTo(3, 1);
  });

  it('is silent at once when stopped before it is heard, and fades when it is heard', () => {
    const { at, pass } = clock();
    const { of, log } = reel();
    const waiting = runTape(at, of, piece, tape, { delay: 2 });
    expect(waiting.owes()).toBeCloseTo(2.12, 5);
    waiting.stop(1);
    expect(log.slice(-1)).toEqual(['dispose']);
    expect(waiting.fadeLeft()).toBe(0);

    const heard = runTape(at, of, piece, tape);
    pass(3);
    heard.stop(1.2);
    expect(log.at(-1)).toBe(`fade all at ${at.currentTime.toFixed(2)} over 1.20`);
    expect(heard.fadeLeft()).toBeCloseTo(1.2, 5);
    pass(1.3);
    expect(log.at(-1)).toBe('dispose');
  });
});

/** A playback that writes down how it was begun. */
function begun(log: string[], name: string) {
  return (options: PlayOptions): Playback => {
    log.push(`${name} delay ${(options.delay ?? 0).toFixed(2)} loop ${options.loop ?? false} parts ${JSON.stringify(options.parts ?? {})}`);
    let stopped = false;
    return {
      timeline: { piece, events: [], barTimes: [0, 4], length: 4, parts: [] },
      position: () => 2,
      setPart: () => undefined,
      setLoop: (value) => log.push(`${name} loop ${value}`),
      stop: () => {
        stopped = true;
        log.push(`${name} stop`);
      },
      get stopped() {
        return stopped;
      },
      fadeLeft: () => 0,
      startsIn: () => 0,
      owes: () => 0,
    };
  };
}

describe('a piece that waits to know what plays it', () => {
  const timeline: Timeline = { piece, events: [], barTimes: [0, 2, 4], length: 4, parts: [] };

  it('begins what answers in time, with what is left of its delay, and with what was asked of it meanwhile', () => {
    const { at, pass } = clock();
    const log: string[] = [];
    let ready = false;
    const playback = waitFor(at, 1.5, () => (ready ? begun(log, 'tape') : undefined), timeline, { delay: 1, loop: false });
    expect(playback.owes()).toBeCloseTo(1.12, 5);
    expect(playback.startsIn()).toBeCloseTo(2.62, 5);
    playback.setLoop(true);
    playback.setPart('harp', 0.5);
    pass(0.5);
    ready = true;
    pass(0.1);
    expect(log).toEqual(['tape delay 0.40 loop true parts {"harp":0.5}']);
    expect(playback.position()).toBe(2);
  });

  it('must be answered by the end of its wait, and begins the score then, at once', () => {
    const { at, pass } = clock();
    const log: string[] = [];
    const asked: boolean[] = [];
    waitFor(at, 1.5, (now) => {
      asked.push(now);
      return now ? begun(log, 'score') : undefined;
    }, timeline);
    pass(2);
    expect(asked.at(-1)).toBe(true);
    expect(asked.filter((now) => now)).toHaveLength(1);
    expect(log).toEqual(['score delay 0.00 loop false parts {}']);
  });

  it('is silent and never begins when it is stopped while it waits', () => {
    const { at, pass } = clock();
    const log: string[] = [];
    const playback = waitFor(at, 1.5, (now) => (now ? begun(log, 'score') : undefined), timeline);
    playback.stop(1);
    expect(playback.stopped).toBe(true);
    expect(playback.owes()).toBe(0);
    pass(3);
    expect(log).toEqual([]);
  });

  it('gives up without asking again when its context is closed while it waits, and begins nothing', () => {
    const { at, pass } = clock();
    const log: string[] = [];
    const asked: boolean[] = [];
    const playback = waitFor(at, 1.5, (now) => {
      asked.push(now);
      return now ? begun(log, 'score') : undefined;
    }, timeline);
    at.state = 'closed';
    pass(3);
    expect(asked).toEqual([false]);
    expect(playback.stopped).toBe(true);
    expect(playback.startsIn()).toBe(0);
    expect(log).toEqual([]);
  });
});

/** Files whose bytes arrive when the test says. */
function files(ids: readonly string[]) {
  const arrived = new Map<string, () => void>();
  const failed = new Map<string, (error: Error) => void>();
  const promises = new Map(
    ids.map((id) => [
      id,
      new Promise<void>((resolve, reject) => {
        arrived.set(id, resolve);
        failed.set(id, reject);
      }),
    ]),
  );
  const have = new Set<string>();
  for (const promise of promises.values()) promise.catch(() => undefined);
  const of: MusicFiles = {
    pieces: ids.map((id) => ({ id, seconds: 26, music: 20, gain: 0, segments: SEGMENTS })),
    has: (id) => have.has(id),
    arrived: (id) => promises.get(id) ?? Promise.reject(new Error('none')),
    // The bytes say which piece and where: `music.a 90`.
    read: (id, _cut, from) => Promise.resolve(new TextEncoder().encode(`${id} ${from}`).buffer as ArrayBuffer),
  };
  return {
    of,
    arrive(id: string) {
      have.add(id);
      arrived.get(id)?.();
    },
    lose: (id: string) => failed.get(id)?.(new Error('lost')),
  };
}

const named = (id: string): Timeline => ({ piece: { ...piece, id }, events: [], barTimes: [0], length: 1, parts: [] });
const settled = async (): Promise<void> => {
  for (let round = 0; round < 10; round++) await Promise.resolve();
};

describe('the album', () => {
  it('unpacks the segment a piece begins with only when it is asked for and its bytes have arrived, the most urgent first, one at a time', async () => {
    const { of, arrive } = files(['music.a', 'music.b', 'music.c']);
    const unpacked: string[] = [];
    const album = createAlbum(of, (bytes, _segment, k) => {
      const text = new TextDecoder().decode(bytes);
      unpacked.push(`${text} #${k}`);
      return Promise.resolve({ text });
    });
    expect(album.knows('music.a')).toBe(true);
    expect(album.knows('sound.stage_checked')).toBe(false);
    album.keep(['music.a', 'music.b']);
    album.prepare(named('music.a'), false);
    album.prepare(named('music.b'), true);
    // Nothing has arrived: nothing is unpacked, and that is no failure.
    await settled();
    expect(album.state('music.a')).toBe('idle');
    arrive('music.a');
    arrive('music.b');
    await settled();
    // Each piece's first segment, nothing more: the next is unpacked when a playing needs it.
    expect(unpacked).toEqual(['music.b 0 #0', 'music.a 0 #0']);
    expect(album.state('music.a')).toBe('ready');
    expect(album.bank('music.b')?.whole.get(0)).toEqual({ text: 'music.b 0' });
    expect(album.bank('music.b')?.whole.get(1)).toBeUndefined();
    // What is not kept is let go.
    album.keep(['music.b']);
    expect(album.unpacked()).toEqual(['music.b whole 0']);
    expect(album.state('music.a')).toBe('idle');
  });

  it('fails a piece whose bytes cannot be had or whose first segment cannot be unpacked, and goes on with the others', async () => {
    const { of, arrive, lose } = files(['music.a', 'music.b', 'music.c']);
    const album = createAlbum(of, (bytes) => Promise.resolve(new TextDecoder().decode(bytes).startsWith('music.b') ? undefined : {}));
    for (const id of ['music.a', 'music.b', 'music.c']) album.prepare(named(id), false);
    lose('music.a');
    arrive('music.b');
    arrive('music.c');
    await settled();
    expect([album.state('music.a'), album.state('music.b'), album.state('music.c')]).toEqual(['failed', 'failed', 'ready']);
  });

  it('asks for nothing it has no recording of', async () => {
    const { of } = files(['music.a']);
    const unpack = vi.fn();
    const album = createAlbum(of, unpack);
    album.prepare(named('music.other'), true);
    await settled();
    expect(album.state('music.other')).toBe('idle');
    expect(unpack).not.toHaveBeenCalled();
  });
});

describe('the program with a recording', () => {
  it('sets a recording whose bars are not known aside where it is, and goes on from there', () => {
    const { at, pass } = clock();
    const { of } = reel();
    const begins: number[] = [];
    const program = createProgram();
    program.open((_id, options) => {
      begins.push(options.from ?? 0);
      return runTape(at, of, piece, unbarred, options);
    });
    program.playMusic('music.small');
    pass(7.12);
    program.hold();
    pass(3);
    program.release();
    expect(begins[0]).toBe(0);
    expect(begins[1]).toBeCloseTo(7, 1);
  });

  it('says how long the piece in between is as it was begun: the recording\'s whole length, or nothing while it waits to know', () => {
    const { at, pass } = clock();
    const { of } = reel();
    const program = createProgram();
    let ready = false;
    program.open((_id, options) => waitFor(at, 1.5, () => (ready ? (asked: PlayOptions) => runTape(at, of, piece, tape, asked) : undefined), tapeTimeline(piece, tape), options));
    expect(program.interludeLength('music.small')).toBeUndefined();
    program.playInterlude('music.small');
    expect(program.interludeLength('music.small')).toBeUndefined();
    ready = true;
    pass(0.2);
    expect(program.interludeLength('music.small')).toBe(tape.seconds);
    // Over, it is still known.
    pass(30);
    expect(program.interludeLength('music.small')).toBe(tape.seconds);
  });
});
