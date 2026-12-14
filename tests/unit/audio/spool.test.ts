import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAlbum } from '../../../src/audio/engine/album.ts';
import type { MusicFiles } from '../../../src/audio/engine/album.ts';
import { createProgram } from '../../../src/audio/engine/program.ts';
import { JOIN, segmentTimes } from '../../../src/audio/engine/segment.ts';
import type { Segment } from '../../../src/audio/engine/segment.ts';
import { segmentReel, segmentsFor } from '../../../src/audio/engine/spool.ts';
import type { Hand, Joins, Strip } from '../../../src/audio/engine/spool.ts';
import { REST, cueing, runTape } from '../../../src/audio/engine/tape.ts';
import type { Tape, TapePiece } from '../../../src/audio/engine/tape.ts';
import type { Piece } from '../../../src/audio/music/score.ts';

/*
 * A recording played in segments (step 33, round 2: `src/audio/engine/spool.ts` on `tape.ts`), with stand-ins for what
 * sounds and for the album: which segment sounds when on the audio clock, how two meet at a join, what happens when one
 * is late, and which segments are asked for and let go.
 */

/** An audio clock that the test moves, with the page's timers. */
function clock() {
  const at = { currentTime: 0, state: 'running' as 'running' | 'suspended' | 'closed' };
  const pass = (seconds: number): void => {
    for (let step = 0; step < Math.round(seconds / 0.05); step++) {
      at.currentTime += 0.05;
      vi.advanceTimersByTime(50);
    }
  };
  return { at, pass };
}

const piece = { id: 'music.small', tempo: 60, meter: 4, bars: [], seed: 1 } as unknown as Piece;
const J = JOIN / 48_000;
/** A segment of `seconds`, as the index lists it (its bytes do not matter here). */
const seg = (seconds: number, k: number): Segment => ({ from: k * 100, to: k * 100 + 120, frames: 2000, lead: 4096, length: Math.round(seconds * 48_000) });
/** A recording of 20 s of music and a tail of 6 s, in segments of 10, 10 and 6 s, in bars of 4 s. */
const SEGMENTS = [seg(10, 0), seg(10, 1), seg(6, 2)];
const small: TapePiece = { id: 'music.small', seconds: 26, music: 20, gain: 0, bars: [0, 4, 8, 12, 16], segments: SEGMENTS };

/** What sounds, written down: `g1 s0 at 0.120 from 0.000`, a voice's ramps, a group's fades. */
function hand(log: string[]): Hand<string> {
  let groups = 0;
  const t = (x: number): string => x.toFixed(3);
  return {
    group() {
      const g = ++groups;
      return {
        play(sound, at, offset) {
          log.push(`g${g} ${sound} at ${t(at)} from ${t(offset)}`);
          return {
            rampIn: (from, to) => log.push(`g${g} ${sound} in ${t(from)}-${t(to)}`),
            rampOut: (from, to) => log.push(`g${g} ${sound} out ${t(from)}-${t(to)}`),
            keep: (from) => log.push(`g${g} ${sound} keep ${t(from)}`),
            stop: (when) => log.push(`g${g} ${sound} stop ${t(when)}`),
          };
        },
        fade: (from, seconds) => log.push(`g${g} fade ${t(from)} over ${seconds}`),
        keep: (from) => log.push(`g${g} keep ${t(from)}`),
        dispose: () => log.push(`g${g} gone`),
      };
    },
    rise: (at, seconds) => log.push(`rise ${t(at)} over ${seconds}`),
    fade: (at, seconds) => log.push(`fade ${t(at)} over ${seconds}`),
    dispose: () => log.push('hand gone'),
  };
}

/** A strip whose segments are unpacked as the test says (`s0`, `s1`, ...), writing down what is asked for. */
function strip(segments: readonly Segment[], ready: Set<number>, wants: string[], failed = new Set<number>()): Strip<string> {
  const owners = new Map<object, number>();
  return {
    ...segmentTimes(segments),
    get: (k) => (ready.has(k) ? `s${k}` : failed.has(k) ? 'failed' : undefined),
    want(owner, ks) {
      if (!owners.has(owner)) owners.set(owner, owners.size + 1);
      wants.push(`o${owners.get(owner)} ${ks.join(',')}`);
    },
    release(owner) {
      wants.push(`o${owners.get(owner)} none`);
    },
  };
}

function setup(segments: readonly Segment[] = SEGMENTS, ready = new Set(segments.map((_, k) => k)), failed = new Set<number>()) {
  const { at, pass } = clock();
  const log: string[] = [];
  const wants: string[] = [];
  const cues: number[] = [];
  const joins: Joins = { late: 0 };
  const tape: Tape<string> = { piece: { ...small, segments }, whole: strip(segments, ready, wants, failed), cue: (seconds) => cues.push(seconds) };
  const reel = segmentReel(at, tape, hand(log), joins);
  return { at, pass, log, wants, cues, joins, tape, reel, ready };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('a recording in segments', () => {
  it('plays its segments back to back on the audio clock, crossing over the samples each join has on both sides', () => {
    const { at, pass, log, joins, reel } = setup();
    let ended = 0;
    runTape(at, reel, piece, small, { onEnded: () => ended++ });
    expect(log).toEqual(['g1 s0 at 0.120 from 0.000']);
    // The next segment is planned three seconds ahead of its join, never earlier (it is looked at four times a second).
    pass(7.0);
    expect(log).toHaveLength(1);
    pass(0.3);
    const join = 10.12;
    expect(log.slice(1)).toEqual([`g1 s1 at ${(join - J).toFixed(3)} from 0.000`, `g1 s1 in ${(join - J).toFixed(3)}-${(join + J).toFixed(3)}`, `g1 s0 out ${(join - J).toFixed(3)}-${(join + J).toFixed(3)}`]);
    pass(10);
    expect(log.slice(4)).toEqual([`g1 s2 at ${(20.12 - J).toFixed(3)} from 0.000`, `g1 s2 in ${(20.12 - J).toFixed(3)}-${(20.12 + J).toFixed(3)}`, `g1 s1 out ${(20.12 - J).toFixed(3)}-${(20.12 + J).toFixed(3)}`]);
    pass(9);
    expect(ended).toBe(1);
    expect(log.slice(-2)).toEqual(['g1 gone', 'hand gone']);
    expect(joins.late).toBe(0);
  });

  it('asks for the segment that plays and the next two, and for none once it is over', () => {
    const { at, pass, wants, reel } = setup();
    runTape(at, reel, piece, small);
    expect(wants[0]).toBe('o1 0,1,2');
    pass(12);
    expect(wants.at(-1)).toBe('o1 1,2');
    pass(10);
    expect(wants.at(-1)).toBe('o1 2');
    pass(5);
    expect(wants.at(-1)).toBe('o1 none');
  });

  it('fades to silence at a join whose segment is late, brings it in from where the recording is when it comes, and counts it', () => {
    const { at, pass, log, joins, reel, ready } = setup(SEGMENTS, new Set([0, 2]));
    const playback = runTape(at, reel, piece, small);
    // A second and a half before the join, the playing before is set to fade out at the join's end.
    pass(8.6);
    expect(log.slice(1)).toEqual([]);
    pass(0.2);
    const ends = 10.12 + J;
    expect(log.slice(1)).toEqual([`g1 s0 out ${(ends - 0.05).toFixed(3)}-${ends.toFixed(3)}`]);
    pass(2.3);
    ready.add(1);
    pass(0.25);
    const now = at.currentTime;
    // It comes in a moment after it is there, at the place the recording has reached, fading up; the time is kept.
    const line = log.find((one) => one.startsWith('g1 s1 at')) as string;
    const [, from, offset] = /at ([\d.]+) from ([\d.]+)/.exec(line) as unknown as [string, string, string];
    expect(Number(from)).toBeGreaterThan(now - 0.3);
    expect(Number(offset)).toBeCloseTo(J + (Number(from) - 10.12), 3);
    expect(log).toContain(`g1 s1 in ${from}-${(Number(from) + 0.05).toFixed(3)}`);
    expect(joins.late).toBe(1);
    expect(playback.position()).toBeCloseTo(at.currentTime - 0.12, 5);
  });

  it('takes the fade back and joins as planned when the late segment comes before the fade begins', () => {
    const { at, pass, log, joins, reel, ready } = setup(SEGMENTS, new Set([0, 2]));
    runTape(at, reel, piece, small);
    pass(9.0);
    ready.add(1);
    pass(0.25);
    expect(log.slice(1, 3)).toEqual([`g1 s0 out ${(10.12 + J - 0.05).toFixed(3)}-${(10.12 + J).toFixed(3)}`, `g1 s0 keep ${at.currentTime.toFixed(3)}`]);
    expect(log.slice(3)).toEqual([`g1 s1 at ${(10.12 - J).toFixed(3)} from 0.000`, `g1 s1 in ${(10.12 - J).toFixed(3)}-${(10.12 + J).toFixed(3)}`, `g1 s0 out ${(10.12 - J).toFixed(3)}-${(10.12 + J).toFixed(3)}`]);
    expect(joins.late).toBe(0);
  });

  it('passes over a segment that cannot be unpacked: silence there, then the next, in time', () => {
    const { at, pass, log, joins, reel } = setup(SEGMENTS, new Set([0, 2]), new Set([1]));
    runTape(at, reel, piece, small);
    pass(7.3);
    // The playing before fades out at its end; the second is passed over.
    expect(log.slice(1)).toEqual([`g1 s0 out ${(10.12 + J - 0.05).toFixed(3)}-${(10.12 + J).toFixed(3)}`]);
    pass(10);
    // The third comes in at its own place, fading up from the silence.
    expect(log.slice(2)).toEqual([`g1 s2 at 20.120 from ${J.toFixed(3)}`, 'g1 s2 in 20.120-20.170']);
    expect(joins.late).toBe(2);
  });

  it('plays a piece shorter than one segment, with no join', () => {
    const one = [seg(8, 0)];
    const { at, pass, log, reel } = setup(one);
    let ended = 0;
    runTape(at, reel, piece, { ...small, seconds: 8, music: 6, bars: [0, 4], segments: one }, { onEnded: () => ended++ });
    pass(9);
    expect(log).toEqual(['g1 s0 at 0.120 from 0.000', 'g1 gone', 'hand gone']);
    expect(ended).toBe(1);
  });

  it('goes on from the middle of a segment, coming in without a click, and has the next ready from there', () => {
    const { at, pass, log, wants, reel } = setup();
    runTape(at, reel, piece, small, { from: 12 });
    expect(log).toEqual([`g1 s1 at 0.120 from ${(J + 2).toFixed(3)}`, 'g1 s1 in 0.120-0.140']);
    expect(wants[0]).toBe('o1 1,2');
    pass(7.2);
    expect(log.slice(2)).toEqual([`g1 s2 at ${(8.12 - J).toFixed(3)} from 0.000`, `g1 s2 in ${(8.12 - J).toFixed(3)}-${(8.12 + J).toFixed(3)}`, `g1 s1 out ${(8.12 - J).toFixed(3)}-${(8.12 + J).toFixed(3)}`]);
  });

  it('when it loops, begins again while its tail rings: two playings, each with its own segments, the first fading', () => {
    const { at, pass, log, wants, reel } = setup();
    runTape(at, reel, piece, small, { loop: true });
    const next = 0.12 + 20 + REST;
    pass(next - 3 + 0.2);
    expect(log.slice(-2)).toEqual([`g2 s0 at ${next.toFixed(3)} from 0.000`, `g1 fade ${next.toFixed(3)} over 4`]);
    expect(log.filter((one) => one.startsWith('g1 s'))).toHaveLength(7);
    // The first asks for its last segment, the second for its first three: both are held while they overlap.
    expect(wants.slice(-2).sort()).toEqual(['o1 2', 'o2 0,1,2']);
    pass(6.5);
    expect(wants).toContain('o1 none');
    expect(log).toContain('g1 gone');
  });
});

describe('a recording that is set aside and goes on', () => {
  it('fades over a join while it is held (the join is planned during the fade), keeps the bar it goes on from, and goes on there', () => {
    const { at, pass, log, cues, reel, tape } = setup();
    const program = createProgram();
    const begins: number[] = [];
    program.open((_id, options) => {
      begins.push(options.from ?? 0);
      return cueing(runTape(at, reel, piece, small, options), tape);
    });
    program.playMusic('music.small');
    expect(cues).toEqual([0]);
    pass(9.6);
    program.hold();
    // The fade of the hold runs over the join at 10.12: the next segment is planned during it.
    pass(1.0);
    expect(log.some((one) => one.startsWith('g1 s1 at'))).toBe(true);
    // Set aside in the bar from 8 s: the album is told to keep that segment ready.
    expect(cues).toEqual([0, 8]);
    pass(2);
    program.release();
    pass(0.5);
    expect(begins).toEqual([0, 8]);
    expect(log.filter((one) => one.startsWith('g2'))).toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`^g2 s0 at [\\d.]+ from ${(8).toFixed(3)}$`))]));
  });
});

describe('the album, a segment at a time', () => {
  /** Files that have all arrived; their bytes say which piece and where. */
  function files(pieces: readonly TapePiece[]): MusicFiles {
    return {
      pieces,
      has: () => true,
      arrived: () => Promise.resolve(),
      read: (id, _cut, from) => Promise.resolve(new TextEncoder().encode(`${id}@${from}`).buffer as ArrayBuffer),
    };
  }
  const settled = async (): Promise<void> => {
    for (let round = 0; round < 30; round++) await Promise.resolve();
  };
  const named = (id: string) => ({ piece: { ...piece, id }, events: [], barTimes: [0], length: 1, parts: [] });

  it('lets go of a loop cut that cannot be had or unpacked: the piece is whole, loops by beginning again, and is ready', async () => {
    const looped: TapePiece = { ...small, loop: { seconds: 16, segments: [seg(10, 0), seg(6, 1)] } };
    for (const lost of ['bytes', 'unpack'] as const) {
      const of: MusicFiles = {
        ...files([looped]),
        // The cut's bytes did not come (the loader leaves the piece whole then), or they come and cannot be unpacked.
        read: (id, cut, from) => (cut === 'loop' && lost === 'bytes' ? Promise.reject(new Error('no loop recording')) : Promise.resolve(new TextEncoder().encode(`${id} ${cut}@${from}`).buffer as ArrayBuffer)),
      };
      const album = createAlbum(of, (bytes) => {
        const text = new TextDecoder().decode(bytes);
        return Promise.resolve(text.includes(' loop@') ? undefined : text);
      });
      album.prepare(named('music.small'), true);
      await settled();
      // Nothing counts against the recordings: the piece is ready, by its whole recording.
      expect(album.state('music.small')).toBe('ready');
      expect(album.unpacked()).toEqual(['music.small whole 0']);
      const tape = album.bank('music.small') as Tape<string>;
      expect(tape.loop).toBeUndefined();
      expect(tape.piece.loop).toBeUndefined();
      // Played to loop, it plays its whole recording and begins it again.
      const spins: string[] = [];
      const reel = { spin: (_at: number, _offset: number, cut: string) => (spins.push(cut), { fade: () => undefined, keep: () => undefined, stop: () => undefined }), rise: () => undefined, fade: () => undefined, dispose: () => undefined };
      const { at } = clock();
      runTape(at, reel, piece, tape.piece, { loop: true }).stop(0);
      expect(spins).toEqual(['whole']);
    }
  });

  it('keeps the segment a piece begins with and those a playing asks for, and lets go of the rest at once', async () => {
    const order: string[] = [];
    const album = createAlbum(files([{ ...small, id: 'music.a' }, { ...small, id: 'music.b' }]), (bytes) => {
      const text = new TextDecoder().decode(bytes);
      order.push(text);
      return Promise.resolve(text);
    });
    album.prepare(named('music.a'), true);
    album.prepare(named('music.b'), false);
    await settled();
    expect(album.unpacked()).toEqual(['music.a whole 0', 'music.b whole 0']);
    // A playing of a asks for its next two: they are unpacked, before anything else.
    const tape = album.bank('music.a') as Tape<string>;
    const owner = {};
    tape.whole.want(owner, [0, 1, 2]);
    await settled();
    expect(order).toEqual(['music.a@0', 'music.b@0', 'music.a@100', 'music.a@200']);
    expect(album.unpacked()).toEqual(['music.a whole 0', 'music.a whole 1', 'music.a whole 2', 'music.b whole 0']);
    // It moves on: what lies behind it is let go, but the top, where a is to begin next, stays.
    tape.whole.want(owner, [2]);
    expect(album.unpacked()).toEqual(['music.a whole 0', 'music.a whole 2', 'music.b whole 0']);
    // Set aside at 12 s: the segment that holds it is kept instead of the top; the next is kept too where 12 s lies near its end.
    album.cue('music.a', 12);
    tape.whole.release(owner);
    await settled();
    expect(album.unpacked()).toEqual(['music.a whole 1', 'music.b whole 0']);
    expect(segmentsFor(tape.whole, 12)).toEqual([1]);
    expect(segmentsFor(tape.whole, 16)).toEqual([1, 2]);
    expect(album.state('music.a')).toBe('ready');
    // Not expected any more: let go, however it was cued.
    album.keep(['music.b']);
    expect(album.unpacked()).toEqual(['music.b whole 0']);
    expect(album.state('music.a')).toBe('idle');
  });

  it('is ready to begin a piece where it was set aside only once that segment is unpacked', async () => {
    let release: (() => void) | undefined;
    const album = createAlbum(files([small]), (bytes) => new Promise<string>((resolve) => (release = () => resolve(new TextDecoder().decode(bytes)))));
    album.prepare(named('music.small'), true);
    await settled();
    expect(album.state('music.small')).toBe('preparing');
    release?.();
    await settled();
    expect(album.state('music.small')).toBe('ready');
    album.cue('music.small', 21);
    await settled();
    expect(album.state('music.small')).toBe('preparing');
    release?.();
    await settled();
    expect(album.state('music.small')).toBe('ready');
    expect(album.unpacked()).toEqual(['music.small whole 2']);
  });
});

describe('a loop cut lost under a playing', () => {
  /** An audio clock that the test moves, letting the album's unpacking run between the looks. */
  function asyncClock() {
    const at = { currentTime: 0, state: 'running' as 'running' | 'suspended' | 'closed' };
    const pass = async (seconds: number): Promise<void> => {
      for (let step = 0; step < Math.round(seconds / 0.05); step++) {
        at.currentTime += 0.05;
        await vi.advanceTimersByTimeAsync(50);
      }
    };
    return { at, pass };
  }

  /**
   * A piece with a loop cut of four segments (10, 10, 10 and 6 s), on the real album, and the segment `failing` of the cut
   * failing to unpack at its `time`-th unpacking (from 1): a sound is `W1` (whole, segment 1) or `L2` (loop, segment 2).
   */
  async function looping(failing: number, time: number) {
    const looped: TapePiece = { ...small, loop: { seconds: 36, segments: [seg(10, 0), seg(10, 1), seg(10, 2), seg(6, 3)] } };
    const tries = new Map<number, number>();
    const of: MusicFiles = {
      pieces: [looped],
      has: () => true,
      arrived: () => Promise.resolve(),
      read: (_id, cut, from) => Promise.resolve(new TextEncoder().encode(`${cut} ${from}`).buffer as ArrayBuffer),
    };
    const album = createAlbum(of, (bytes, _segment, k) => {
      const [cut] = new TextDecoder().decode(bytes).split(' ');
      if (cut === 'loop' && k === failing) {
        const count = (tries.get(k) ?? 0) + 1;
        tries.set(k, count);
        if (count === time) return Promise.resolve(undefined);
      }
      return Promise.resolve(`${cut === 'loop' ? 'L' : 'W'}${k}`);
    });
    const { at, pass } = asyncClock();
    album.prepare({ piece: { ...piece, id: 'music.small' }, events: [], barTimes: [0], length: 20, parts: [] }, true);
    await pass(0.05);
    const log: string[] = [];
    const joins: Joins = { late: 0 };
    const tape = album.bank('music.small') as Tape<string>;
    const playback = runTape(at, segmentReel(at, tape, hand(log), joins), piece, tape.piece, { loop: true });
    const played = (): string[] => log.filter((one) => / at /.test(one));
    return { album, at, pass, log, joins, playback, played };
  }

  const afterwards = (album: ReturnType<typeof createAlbum<string>>, joins: Joins): void => {
    expect(joins.late).toBe(0);
    expect(album.state('music.small')).toBe('ready');
    expect(album.unpacked().filter((one) => one.includes(' loop '))).toEqual([]);
  };

  it('(a) before any playing: the piece plays whole from the start and loops by beginning again', async () => {
    const { album, pass, joins, played } = await looping(0, 1);
    expect(played()[0]).toBe('g1 W0 at 0.170 from 0.000');
    await pass(25);
    // Its next playing a breath after its music: 0.17 + 20 + 2.5.
    expect(played()).toContain('g2 W0 at 22.670 from 0.000');
    afterwards(album, joins);
  });

  it('(b) while its first pass plays: what was planned of the cut plays to its end, and the whole piece follows at once', async () => {
    const { album, pass, joins, played, playback } = await looping(1, 1);
    expect(played()[0]).toBe('g1 L0 at 0.170 from 0.000');
    await pass(12);
    const end = 10.17 + J;
    // The cut's first segment plays out; where it ends the whole piece begins, from its top.
    expect(played()).toEqual(['g1 L0 at 0.170 from 0.000', `g2 W0 at ${end.toFixed(3)} from 0.000`]);
    expect(playback.position()).toBeCloseTo(12.05 - end, 1);
    await pass(30);
    expect(played()).toContain(`g3 W0 at ${(end + 22.5).toFixed(3)} from 0.000`);
    afterwards(album, joins);
  });

  it('(c) in a later pass: the pass plays what it had, and the whole piece follows within one restart', async () => {
    // The cut's third segment unpacks for the first pass, is let go, and fails when it is asked for again in the second.
    const { album, pass, joins, played } = await looping(2, 2);
    await pass(36);
    expect(played().filter((one) => one.startsWith('g1 '))).toHaveLength(5);
    await pass(14);
    const sounds = played();
    // The second pass's first segment was planned before the loss and plays to its end; the whole piece begins there.
    expect(sounds.at(-2)).toBe('g1 L0 at 36.170 from 0.000');
    expect(sounds.at(-1)).toBe(`g2 W0 at ${(46.17 + J).toFixed(3)} from 0.000`);
    afterwards(album, joins);
  });
});
