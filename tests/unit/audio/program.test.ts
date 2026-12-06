import { describe, expect, it } from 'vitest';
import { BREATH, CHANGE_FADE, FADE_OVER, LONGEST_FADE, PART_GLIDE, createProgram } from '../../../src/audio/engine/program.ts';
import type { Start } from '../../../src/audio/engine/program.ts';
import { fadeConstant } from '../../../src/audio/engine/transport.ts';
import type { PlayOptions, Playback } from '../../../src/audio/engine/transport.ts';
import { buildTimeline } from '../../../src/audio/music/timeline.ts';

/** Four bars of four seconds: bar lines at 0, 4, 8 and 12, and the end at 16. */
const timeline = buildTimeline({ id: 'test.piece', tempo: 60, meter: 4, bars: [1, 2, 3, 4].map(() => ({ section: 's', harp: ['G3:4'] })), tail: 1, seed: 1 });

/** A piece that was started: it writes down what is asked of it, and the test says where it is and when it ends. */
interface Started {
  readonly id: string;
  readonly options: PlayOptions;
  readonly log: string[];
  at: number;
  /** Whether its first note has sounded: a piece that is stopped before that is silent at once. */
  heard: boolean;
  /** The piece rings out by itself. */
  end(): void;
}

/** Instruments that play nothing and remember every piece that was started on them. */
function stand() {
  /** The audio clock, moved by hand. */
  const clock = { now: 0 };
  const started: Started[] = [];
  const start: Start = (id, options) => {
    if (id === 'music.none') return undefined;
    let stopped = false;
    let gone: number | undefined;
    const log: string[] = [];
    const piece: Started = {
      id,
      options,
      log,
      at: options.from ?? 0,
      heard: true,
      end() {
        stopped = true;
        options.onEnded?.();
      },
    };
    started.push(piece);
    const playback: Playback = {
      timeline,
      position: () => piece.at,
      setPart: (part, level, seconds) => log.push(`${part} ${level} ${seconds}`),
      setLoop: (loop) => log.push(`loop ${loop}`),
      stop: (seconds = 0.25) => {
        if (stopped) return;
        stopped = true;
        log.push(`stop ${seconds}`);
        if (piece.heard) gone = clock.now + seconds;
      },
      get stopped() {
        return stopped;
      },
      fadeLeft: () => (gone === undefined ? 0 : Math.max(0, gone - clock.now)),
    };
    return playback;
  };
  const program = createProgram();
  /** The pieces in the order they were started, each with what it was started with. */
  const order = (): string[] => started.map(({ id, options }) => `${id} loop ${options.loop ?? false} delay ${options.delay ?? 0} from ${options.from ?? 0}`);
  return { program, start, started, order, clock };
}

describe('which piece plays', () => {
  it('remembers what was asked for before sound is possible, and begins it when sound is', () => {
    const { program, start, order } = stand();
    program.playMusic('music.title', { loop: true });
    program.playMusic('music.seasons', { loop: true });
    expect(order()).toEqual([]);
    program.open(start);
    expect(order()).toEqual(['music.seasons loop true delay 0 from 0']);
    program.open(start);
    expect(order()).toHaveLength(1);
  });

  /** Decibels by which a piece is down when the given share of its fade of `seconds` is over. */
  const down = (seconds: number, share: number): number => -20 * Math.log10(Math.exp((-share * seconds) / fadeConstant(seconds)));

  it('lets the piece before fade, and begins the next when that one is more than 45 dB down', () => {
    const { program, start, started, order } = stand();
    program.open(start);
    program.playMusic('music.title', { loop: true });
    program.playMusic('music.seasons', { loop: true });
    expect(started[0]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(order()[1]).toBe(`music.seasons loop true delay ${BREATH} from 0`);
    expect(BREATH).toBe(CHANGE_FADE * FADE_OVER);
    for (const seconds of [0.25, CHANGE_FADE, 1.5, 4]) expect(down(seconds, FADE_OVER)).toBeGreaterThan(45);
  });

  it('waits for the fade of a stop as well, however soon the next piece is asked for', () => {
    const { program, start, started, clock } = stand();
    program.open(start);
    program.playMusic('music.seasons', { loop: true });
    clock.now = 20;
    program.stopMusic({ fadeMs: 4000 });
    // One second into a fade of four: the next piece begins when three of them are over.
    clock.now = 21;
    program.playMusic('music.title');
    expect(started[1]?.options.delay).toBe(2);

    // Asked for in the same moment as the stop.
    clock.now = 100;
    program.stopMusic({ fadeMs: 1500 });
    program.playMusic('music.seasons', { loop: true });
    expect(started[2]?.options.delay).toBe(1.5 * FADE_OVER);

    // A tenth of a second after a stop that names no length.
    clock.now = 200;
    program.stopMusic();
    clock.now = 200.1;
    program.playMusic('music.title');
    expect(started[3]?.options.delay).toBeCloseTo(0.25 * FADE_OVER - 0.1, 6);
  });

  it('waits for the longest of the fades that are running, whichever began first, and for nothing once they are over', () => {
    const { program, start, started, clock } = stand();
    program.open(start);
    // A long fade, and a short one that begins after it: the long one is waited for.
    program.playMusic('music.seasons', { loop: true });
    clock.now = 20;
    program.stopMusic({ fadeMs: 4000 });
    program.playMusic('music.title');
    clock.now = 21;
    program.stopMusic({ fadeMs: 300 });
    program.playMusic('music.danger', { loop: true });
    expect(started[2]?.options.delay).toBe(2);

    // A short fade, and a long one that begins after it: again the long one.
    clock.now = 40;
    program.stopMusic({ fadeMs: 300 });
    program.playMusic('music.market');
    program.stopMusic({ fadeMs: 4000 });
    clock.now = 40.1;
    program.playMusic('music.warning');
    expect(started[4]?.options.delay).toBeCloseTo(2.9, 6);

    clock.now = 90;
    program.stopMusic();
    clock.now = 120;
    program.playMusic('music.title');
    expect(started[5]?.options.delay).toBe(0);
  });

  it('takes the length of a fade from the piece itself: one that was silent at once is not waited for', () => {
    const { program, start, started } = stand();
    program.open(start);
    program.playMusic('music.title');
    (started[0] as Started).heard = false;
    program.playMusic('music.seasons', { loop: true });
    expect(started[0]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(started[1]?.options.delay).toBe(0);
  });

  it('changes nothing but the loop when it is asked for the piece that plays', () => {
    const { program, start, started, order } = stand();
    program.open(start);
    program.playMusic('music.seasons', { loop: true });
    program.playMusic('music.seasons', { loop: true });
    program.playMusic('music.seasons');
    expect(order()).toHaveLength(1);
    expect(started[0]?.log).toEqual(['loop true', 'loop false']);
  });

  it('begins a piece again that is asked for as a loop while it rings out; asked for once more, it rings out', () => {
    const { program, start, started, order } = stand();
    program.open(start);
    program.playMusic('music.title');
    // Past its last bar line, which is at 16.
    (started[0] as Started).at = 16.4;
    program.playMusic('music.title');
    expect(started[0]?.log).toEqual(['loop false']);
    program.playMusic('music.title', { loop: true });
    expect(started[0]?.log).toEqual(['loop false', `stop ${CHANGE_FADE}`]);
    expect(order()[1]).toBe(`music.title loop true delay ${BREATH} from 0`);
  });

  it('plays a piece again that has ended by itself, without a wait', () => {
    const { program, start, started, order } = stand();
    program.open(start);
    program.playMusic('music.title');
    started[0]?.end();
    program.playMusic('music.title');
    expect(order()).toEqual(['music.title loop false delay 0 from 0', 'music.title loop false delay 0 from 0']);
  });

  it('plays nothing for an id that names no piece, and still lets the piece before fade', () => {
    const { program, start, started, order } = stand();
    program.open(start);
    program.playMusic('music.title', { loop: true });
    program.playMusic('music.none');
    expect(order()).toHaveLength(1);
    expect(started[0]?.log).toEqual([`stop ${CHANGE_FADE}`]);
  });

  it('stops with a fade as long as it is asked for, or within a quarter of a second', () => {
    const { program, start, started, clock } = stand();
    program.open(start);
    program.playMusic('music.title', { loop: true });
    program.stopMusic({ fadeMs: 1500 });
    clock.now = 60;
    program.playMusic('music.title', { loop: true });
    program.stopMusic();
    expect(started.map((piece) => piece.log)).toEqual([['stop 1.5'], ['stop 0.25']]);
    // Long after a stop nothing is waited for: the next piece begins at once.
    expect(started[1]?.options.delay).toBe(0);
  });

  it('stops within a quarter of a second when the length of the fade is no number, and at once for less than nothing', () => {
    const { program, start, started, clock } = stand();
    program.open(start);
    for (const fadeMs of [Number.NaN, Number.POSITIVE_INFINITY, -200]) {
      clock.now += 60;
      program.playMusic('music.title', { loop: true });
      program.stopMusic({ fadeMs });
    }
    expect(started.map((piece) => piece.log)).toEqual([['stop 0.25'], ['stop 0.25'], ['stop 0']]);
  });

  it('fades for ten seconds at most, so that the music can always come back', () => {
    const { program, start, started, clock } = stand();
    program.open(start);
    program.playMusic('music.title', { loop: true });
    program.stopMusic({ fadeMs: 1e12 });
    expect(started[0]?.log).toEqual([`stop ${LONGEST_FADE}`]);
    clock.now = 1;
    program.playMusic('music.seasons', { loop: true });
    expect(started[1]?.options.delay).toBe(LONGEST_FADE * FADE_OVER - 1);
  });
});

describe('a piece in between', () => {
  const playing = () => {
    const all = stand();
    all.program.open(all.start);
    all.program.playMusic('music.seasons', { loop: true });
    const seasons = all.started[0] as Started;
    // In the middle of its third bar.
    seasons.at = 9.3;
    return { ...all, seasons };
  };

  it('lets the music fade and wait, and when it has rung out the music goes on from the bar it had reached', () => {
    const { program, started, order, seasons, clock } = playing();
    program.playInterlude('music.warning');
    expect(seasons.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(order()[1]).toBe(`music.warning loop false delay ${BREATH} from 0`);
    clock.now = 30;
    started[1]?.end();
    expect(order()[2]).toBe('music.seasons loop true delay 0 from 8');
    expect(order()).toHaveLength(3);
  });

  it('can be ended early, with a fade and a breath', () => {
    const { program, started, order } = playing();
    program.playInterlude('music.warning');
    program.endInterlude();
    expect(started[1]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(order()[2]).toBe(`music.seasons loop true delay ${BREATH} from 8`);
    // Ended once: a second call and the end of the faded piece change nothing.
    program.endInterlude();
    started[1]?.end();
    expect(order()).toHaveLength(3);
  });

  it('ends when the waiting piece is asked for, which then goes on where it was', () => {
    const { program, order } = playing();
    program.playInterlude('music.warning');
    program.playMusic('music.seasons', { loop: true });
    expect(order()[2]).toBe(`music.seasons loop true delay ${BREATH} from 8`);
  });

  it('gives way with the waiting music when another piece is asked for', () => {
    const { program, started, order } = playing();
    program.playInterlude('music.warning');
    program.playMusic('music.danger', { loop: true });
    expect(started[1]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(order()[2]).toBe(`music.danger loop true delay ${BREATH} from 0`);
    started[1]?.end();
    expect(order()).toHaveLength(3);
  });

  it('is replaced by a second one, and the music still goes on where it was', () => {
    const { program, started, order, clock } = playing();
    program.playInterlude('music.warning');
    program.playInterlude('music.market');
    expect(started[1]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    clock.now = 30;
    started[2]?.end();
    expect(order().slice(2)).toEqual([`music.market loop false delay ${BREATH} from 0`, 'music.seasons loop true delay 0 from 8']);
  });

  it('brings nothing back after the music was stopped', () => {
    const { program, started, order } = playing();
    program.playInterlude('music.warning');
    program.stopMusic({ fadeMs: 1500 });
    expect(started[1]?.log).toEqual(['stop 1.5']);
    started[1]?.end();
    program.endInterlude();
    expect(order()).toHaveLength(2);
  });

  it('does not begin a piece again that was ringing out, or one that had ended by itself', () => {
    const ringing = stand();
    ringing.program.open(ringing.start);
    ringing.program.playMusic('music.title');
    (ringing.started[0] as Started).at = 16.4;
    ringing.program.playInterlude('music.warning');
    ringing.started[1]?.end();
    expect(ringing.order()).toHaveLength(2);

    const ended = stand();
    ended.program.open(ended.start);
    ended.program.playMusic('music.title');
    ended.started[0]?.end();
    ended.program.playInterlude('music.warning');
    ended.started[1]?.end();
    expect(ended.order()).toEqual(['music.title loop false delay 0 from 0', 'music.warning loop false delay 0 from 0']);
  });

  it('changes nothing for an id that names no piece: the music plays on, and so does a piece in between', () => {
    const { program, started, order, seasons, clock } = playing();
    program.playInterlude('music.none');
    expect(order()).toHaveLength(1);
    expect(seasons.log).toEqual([]);

    program.playInterlude('music.warning');
    program.playInterlude('music.none');
    expect(started[1]?.log).toEqual([]);
    // The piece in between is still the one that brings the music back.
    clock.now = 30;
    started[1]?.end();
    expect(order()[2]).toBe('music.seasons loop true delay 0 from 8');
  });

  it('begins later than a breath when a longer fade is still running', () => {
    const { program, start, started, clock } = stand();
    program.open(start);
    program.playMusic('music.seasons', { loop: true });
    program.stopMusic({ fadeMs: 4000 });
    clock.now = 1;
    program.playInterlude('music.warning');
    expect(started[1]?.options.delay).toBe(2);
  });

  it('goes on to the music when what was asked for in between, before sound was possible, names no piece', () => {
    const { program, start, order } = stand();
    program.playMusic('music.seasons', { loop: true });
    program.playInterlude('music.none');
    program.open(start);
    expect(order()).toEqual(['music.seasons loop true delay 0 from 0']);
  });

  it('asked for before sound is possible, it is played first and the music after it', () => {
    const { program, start, started, order } = stand();
    program.playMusic('music.seasons', { loop: true });
    program.playInterlude('music.worship_evening');
    program.open(start);
    expect(order()).toEqual(['music.worship_evening loop false delay 0 from 0']);
    started[0]?.end();
    expect(order()[1]).toBe('music.seasons loop true delay 0 from 0');
  });
});

describe('the parts of a piece', () => {
  it('are set for one piece and hold whenever it plays; in the piece that plays they come in over a few seconds', () => {
    const { program, start, started } = stand();
    program.open(start);
    program.setPart('music.seasons', 'drum', 0);
    program.setPart('music.seasons', 'voices', 0.5);
    program.playMusic('music.seasons', { loop: true });
    expect(started[0]?.options.parts).toEqual({ drum: 0, voices: 0.5 });
    program.setPart('music.seasons', 'drum', 1);
    program.setPart('music.seasons', 'pipe', -2);
    program.setPart('music.danger', 'pipe', 0);
    expect(started[0]?.log).toEqual([`drum 1 ${PART_GLIDE}`, `pipe 0 ${PART_GLIDE}`]);

    // Another piece is not touched by them, and the first has them again when it comes back.
    program.playMusic('music.title');
    expect(started[1]?.options.parts).toEqual({});
    program.playMusic('music.seasons', { loop: true });
    expect(started[2]?.options.parts).toEqual({ drum: 1, voices: 0.5, pipe: 0 });
  });

  it('lie between silent and as mixed; a level that is no number is ignored', () => {
    const { program, start, started } = stand();
    program.open(start);
    program.setPart('music.seasons', 'harp', 5);
    program.setPart('music.seasons', 'drum', Number.NaN);
    program.setPart('music.seasons', 'voices', 0.4);
    program.setPart('music.seasons', 'voices', Number.POSITIVE_INFINITY);
    program.playMusic('music.seasons', { loop: true });
    expect(started[0]?.options.parts).toEqual({ harp: 1, voices: 0.4 });
    program.setPart('music.seasons', 'harp', Number.NaN);
    program.setPart('music.seasons', 'pipe', 3);
    expect(started[0]?.log).toEqual([`pipe 1 ${PART_GLIDE}`]);
  });

  it('reach a piece in between as well', () => {
    const { program, start, started } = stand();
    program.open(start);
    program.playMusic('music.seasons', { loop: true });
    program.playInterlude('music.warning');
    program.setPart('music.warning', 'voices', 0);
    program.setPart('music.seasons', 'drum', 0);
    expect(started[1]?.log).toEqual([`voices 0 ${PART_GLIDE}`]);
    started[1]?.end();
    expect(started[2]?.options.parts).toEqual({ drum: 0 });
  });
});
