import { describe, expect, it } from 'vitest';
import { BREATH, CHANGE_FADE, FADE_OVER, HOLD_FADE, LAST, LONGEST_FADE, LONGEST_PAUSE, PART_GLIDE, PAUSE, RETURN, RISE, SHORT_PAUSE, createProgram } from '../../../src/audio/engine/program.ts';
import type { Start } from '../../../src/audio/engine/program.ts';
import { fadeConstant, glideConstant } from '../../../src/audio/engine/transport.ts';
import type { PlayOptions, Playback } from '../../../src/audio/engine/transport.ts';
import { STAGE_CHECKED } from '../../../src/audio/music/cues.ts';
import { buildTimeline } from '../../../src/audio/music/timeline.ts';

/** Four bars of four seconds: bar lines at 0, 4, 8 and 12, and the end at 16. */
const timeline = buildTimeline({ id: 'test.piece', tempo: 60, meter: 4, bars: [1, 2, 3, 4].map(() => ({ section: 's', harp: ['G3:4'] })), tail: 1, seed: 1 });

/** A piece that was started: it writes down what is asked of it, and the test says where it is and when it ends. */
interface Started {
  readonly id: string;
  readonly options: PlayOptions;
  readonly log: string[];
  at: number;
  /**
   * Whether its first note has sounded. Left alone, the clock says: it has when the delay it was started with is
   * over. A piece that is stopped before its first note is silent at once.
   */
  heard: boolean | undefined;
  /** Seconds it may still wait for its instruments beyond the silence it owes; nothing if the test does not say. */
  patience?: number;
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
    /** When its first bar begins, by the clock: after the delay it was started with. */
    const begins = clock.now + (options.delay ?? 0);
    /** What is left of the silence it was started with. */
    const owes = (): number => (stopped || piece.heard === true ? 0 : Math.max(0, begins - clock.now));
    const startsIn = (): number => {
      if (stopped || piece.heard === true) return 0;
      return Math.max(piece.heard === false ? 0.1 : 0, begins - clock.now) + (piece.patience ?? 0);
    };
    const piece: Started = {
      id,
      options,
      log,
      at: options.from ?? 0,
      heard: undefined,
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
        if (stopped) {
          // As the player has it: a fade that would be over sooner takes the place of the one that runs.
          if (gone === undefined || clock.now + seconds >= gone) return;
          gone = clock.now + seconds;
          log.push(`stop ${seconds}`);
          return;
        }
        const sounded = startsIn() <= 0;
        stopped = true;
        log.push(`stop ${seconds}`);
        if (sounded) gone = clock.now + seconds;
      },
      get stopped() {
        return stopped;
      },
      fadeLeft: () => (gone === undefined ? 0 : Math.max(0, gone - clock.now)),
      startsIn,
      owes,
    };
    return playback;
  };
  /** Every list of the pieces that may begin soon, as the program told it. */
  const told: string[][] = [];
  const program = createProgram({ expect: (ids) => told.push([...ids]) });
  /** The pieces in the order they were started, each with what it was started with. */
  const order = (): string[] => started.map(({ id, options }) => `${id} loop ${options.loop ?? false} delay ${options.delay ?? 0} from ${options.from ?? 0}`);
  return { program, start, started, order, clock, told };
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
    // Two fades whose breaths both still count do not come about with the real player: a piece begins only when
    // the breath before it is over, and one that is stopped earlier is silent at once. The rule is held anyway,
    // so the stand-in is told that the piece has sounded.
    (started[1] as Started).heard = true;
    clock.now = 21;
    program.stopMusic({ fadeMs: 300 });
    program.playMusic('music.danger', { loop: true });
    expect(started[2]?.options.delay).toBe(2);

    // A short fade, and a long one that begins after it: again the long one.
    clock.now = 40;
    program.stopMusic({ fadeMs: 300 });
    program.playMusic('music.market');
    (started[3] as Started).heard = true;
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

  it('changes nothing but the loop when it is asked for a piece that still waits out the breath before it', () => {
    const { program, start, started, order, clock } = stand();
    program.open(start);
    program.playMusic('music.title', { loop: true });
    clock.now = 20;
    program.playMusic('music.seasons');
    expect(started[1]?.options.delay).toBeCloseTo(BREATH, 9);
    clock.now = 20.4;
    program.playMusic('music.seasons', { loop: true });
    expect(order()).toHaveLength(2);
    expect(started[1]?.log).toEqual(['loop true']);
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

  describe('that comes while a piece that is played once has only seconds of its bars left', () => {
    const A = 'music.clearing';
    const B = 'music.frame';
    /** A piece by itself, ten seconds after it began, at that place in its sixteen seconds of bars. */
    const alone = (at: number, loop = false) => {
      const all = stand();
      all.program.open(all.start);
      all.program.playMusic('music.seasons', { loop });
      const seasons = all.started[0] as Started;
      seasons.at = at;
      all.clock.now = 10;
      return { ...all, seasons };
    };
    /** A rotation of two pieces with twenty seconds between them, the first in its last bar, which begins at 12. */
    const turning = () => {
      const all = stand();
      all.program.open(all.start);
      all.program.playRotation([A, B], { pauseMs: 20_000 });
      (all.started[0] as Started).at = 13;
      all.clock.now = 14;
      return all;
    };

    it('counts the piece as over: it is not brought back for its last bar, nothing is said to wait behind the piece in between, and asked for again it begins at its first note (the maintainer\'s choice, 2026-12-07)', () => {
      // In its last bar, which begins at 12: four seconds of its bars are left.
      const { program, started, order, seasons, clock, told } = alone(12.5);
      program.playInterlude('music.market');
      expect(seasons.log).toEqual([`stop ${CHANGE_FADE}`]);
      expect(told.at(-1)).toEqual(['music.market']);
      clock.now = 40;
      started[1]?.end();
      expect(order()).toHaveLength(2);
      expect(told.at(-1)).toEqual([]);
      // It was heard, so it is played again when it is asked for.
      clock.now = 60;
      program.playMusic('music.seasons');
      expect(order()[2]).toBe('music.seasons loop false delay 0 from 0');
    });

    it('still brings the piece back when eight seconds are left, counted from the beginning of the bar it is in; a looped piece always comes back', () => {
      expect(16 - 8).toBe(LAST);
      // Near the end of the bar that begins at 8.
      const earlier = alone(11.9);
      earlier.program.playInterlude('music.market');
      earlier.clock.now = 40;
      earlier.started[1]?.end();
      expect(earlier.order()[2]).toBe('music.seasons loop false delay 0 from 8');

      // A looped piece comes round again, so it goes on from its last bar too.
      const round = alone(15, true);
      round.program.playInterlude('music.market');
      round.clock.now = 40;
      round.started[1]?.end();
      expect(round.order()[2]).toBe('music.seasons loop true delay 0 from 12');
    });

    it.each(['rings out', 'is ended'] as const)('gives the next piece of a rotation its turn after the pause, counted from the moment the piece in between %s; the piece that was cut short is not said to wait', (how) => {
      const { program, started, order, clock, told } = turning();
      program.playInterlude('music.market');
      expect(started[0]?.log).toEqual([`stop ${CHANGE_FADE}`]);
      expect(told.at(-1)).toEqual(['music.market', B]);
      clock.now = 60;
      if (how === 'rings out') started[1]?.end();
      else program.endInterlude();
      expect(order().slice(2)).toEqual([`${B} loop false delay 20 from 0`]);
      expect(started[2]?.options.rise ?? 0).toBe(0);
    });

    it('keeps that through a hold: at the release the piece in between goes on, and the next piece of the rotation follows it after the pause', () => {
      const { program, started, order, clock } = turning();
      program.playInterlude('music.market');
      clock.now = 20;
      // The piece in between is in its second bar.
      (started[1] as Started).at = 4.2;
      program.hold();
      clock.now = 50;
      program.release();
      expect(order().slice(2)).toEqual([`music.market loop false delay ${RETURN} from 4`]);
      clock.now = 80;
      started[2]?.end();
      expect(order().slice(3)).toEqual([`${B} loop false delay 20 from 0`]);
    });

    it('keeps the next piece and its pause when the same list is asked for again while the piece in between plays', () => {
      const { program, started, order, clock } = turning();
      program.playInterlude('music.market');
      clock.now = 30;
      program.playRotation([A, B], { pauseMs: 20_000 });
      expect(order()).toHaveLength(2);
      clock.now = 60;
      started[1]?.end();
      expect(order().slice(2)).toEqual([`${B} loop false delay 20 from 0`]);
    });

    it('begins the piece at its first note when it is asked for by name while the piece in between still plays: it no longer waits behind it at its bar', () => {
      const { program, started, seasons, clock } = alone(12.5);
      program.playInterlude('music.market', { loop: true });
      clock.now = 40;
      (started[1] as Started).heard = true;
      program.playMusic('music.seasons');
      expect(started[1]?.log).toEqual([`stop ${CHANGE_FADE}`]);
      expect(seasons.log).toEqual([`stop ${CHANGE_FADE}`]);
      expect(started[2]).toMatchObject({ id: 'music.seasons', options: { loop: false, from: 0 } });
      expect(started[2]?.options.delay).toBeCloseTo(BREATH, 9);
    });
  });
});

describe('pieces in rotation', () => {
  const A = 'music.clearing';
  const B = 'music.frame';
  const C = 'music.seasons';
  /** The ids of the pieces in the order they were started. */
  const ids = (started: readonly Started[]): string[] => started.map((piece) => piece.id);
  /** Lets the piece that plays ring out, long after anything has faded. */
  const next = (all: ReturnType<typeof stand>): void => {
    all.clock.now += 300;
    all.started.at(-1)?.end();
  };

  it('are played one at a time, each once, in their order and round again, with the pause between them', () => {
    const all = stand();
    const { program, start, order } = all;
    program.open(start);
    program.playRotation([A, B, C], { pauseMs: 40_000 });
    expect(order()).toEqual([`${A} loop false delay 0 from 0`]);
    for (let turn = 0; turn < 4; turn++) next(all);
    expect(order().slice(1)).toEqual([B, C, A, B].map((id) => `${id} loop false delay 40 from 0`));
  });

  it('never play the same piece twice running, also when the list names it twice; a piece that is alone comes again after the pause', () => {
    const twice = stand();
    twice.program.open(twice.start);
    twice.program.playRotation([A, A, B]);
    for (let turn = 0; turn < 4; turn++) next(twice);
    expect(ids(twice.started)).toEqual([A, B, A, B, A]);

    const alone = stand();
    alone.program.open(alone.start);
    alone.program.playRotation([A]);
    next(alone);
    expect(alone.order()).toEqual([`${A} loop false delay 0 from 0`, `${A} loop false delay ${PAUSE} from 0`]);
  });

  it('pause for half a minute if nothing is said, for ten minutes at most, and not at all for less than nothing', () => {
    for (const [pauseMs, seconds] of [[undefined, PAUSE], [Number.NaN, PAUSE], [5e9, LONGEST_PAUSE], [-3, 0], [12_000, 12]] as const) {
      const all = stand();
      all.program.open(all.start);
      all.program.playRotation([A, B], pauseMs === undefined ? undefined : { pauseMs });
      next(all);
      expect(all.started[1]?.options.delay, String(pauseMs)).toBe(seconds);
    }
  });

  it('change nothing when the same list is asked for again, so it can be asked for on every change of screen', () => {
    const all = stand();
    const { program, start, started } = all;
    program.open(start);
    program.playRotation([A, B]);
    program.playRotation([A, B]);
    program.playRotation([A, B]);
    expect(started).toHaveLength(1);
    expect(started[0]?.log).toEqual([]);
    next(all);
    expect(ids(started)).toEqual([A, B]);
  });

  it('let the piece that plays finish when another list has it too, and go on from there in the new order', () => {
    const all = stand();
    const { program, start, started } = all;
    program.open(start);
    program.playRotation([A, B]);
    next(all);
    // B plays; the new list has it in another place, and another pause.
    program.playRotation([C, B, A], { pauseMs: 10_000 });
    expect(started[1]?.log).toEqual([]);
    next(all);
    next(all);
    expect(ids(started)).toEqual([A, B, A, C]);
    expect(started[2]?.options.delay).toBe(10);
  });

  it('let the piece that plays fade when another list does not have it, and begin with the first of that list after a breath', () => {
    const { program, start, started, order } = stand();
    program.open(start);
    program.playRotation([A, B]);
    program.playRotation([C, B]);
    expect(started[0]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(order()[1]).toBe(`${C} loop false delay ${BREATH} from 0`);
  });

  it('pass over an id that names no piece, and give up when no id of the list names one', () => {
    const all = stand();
    all.program.open(all.start);
    all.program.playRotation(['music.none', A, 'music.none', B]);
    for (let turn = 0; turn < 3; turn++) next(all);
    expect(ids(all.started)).toEqual([A, B, A, B]);

    // An id that names no piece between two turns of the same piece does not make that piece play twice running.
    const between = stand();
    between.program.open(between.start);
    between.program.playRotation([A, 'music.none', A, B]);
    for (let turn = 0; turn < 3; turn++) next(between);
    expect(ids(between.started)).toEqual([A, B, A, B]);

    // With one piece that is there and one that is not, the one that is there comes round again.
    const alone = stand();
    alone.program.open(alone.start);
    alone.program.playRotation([A, 'music.none']);
    for (let turn = 0; turn < 2; turn++) next(alone);
    expect(ids(alone.started)).toEqual([A, A, A]);

    const none = stand();
    none.program.open(none.start);
    none.program.playRotation(['music.none', 'music.none']);
    none.program.playRotation([]);
    expect(none.started).toEqual([]);
  });

  it('are remembered from before sound is possible, and begin when it is', () => {
    const { program, start, order } = stand();
    program.playRotation([A, B]);
    program.playRotation([B, A]);
    expect(order()).toEqual([]);
    program.open(start);
    // The piece whose turn it was stayed when the second list came, which has it too.
    expect(order()).toEqual([`${A} loop false delay 0 from 0`]);
  });

  it('wait for a piece in between and go on at the bar they had reached; a piece that was ringing out is followed by the next', () => {
    const all = stand();
    const { program, start, started, order, clock } = all;
    program.open(start);
    program.playRotation([A, B]);
    (started[0] as Started).at = 9.3;
    program.playInterlude('music.warning');
    expect(started[0]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    clock.now = 30;
    started[1]?.end();
    expect(order()[2]).toBe(`${A} loop false delay 0 from 8`);
    // The rotation goes on after it.
    next(all);
    expect(started[3]?.id).toBe(B);

    // B is past its last bar line when the next piece in between comes: after it, A has its turn, and the pause
    // between two pieces of the rotation is kept.
    clock.now += 60;
    (started[3] as Started).at = 16.4;
    program.playInterlude('music.market');
    clock.now += 300;
    started[4]?.end();
    expect(order()[5]).toBe(`${A} loop false delay ${PAUSE} from 0`);
  });

  it('never begin with the piece that has just rung out when another list is asked for during the pause, and keep what is left of the pause', () => {
    const all = stand();
    const { program, start, started, order, clock } = all;
    program.open(start);
    program.playRotation([A, B], { pauseMs: 40_000 });
    next(all);
    // A has rung out and B waits out the pause. Twelve seconds into it the list changes to one without B.
    clock.now += 12;
    program.playRotation([A, C], { pauseMs: 40_000 });
    expect(started[1]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(order()[2]).toBe(`${C} loop false delay 28 from 0`);
    // And from there the rotation goes on in the new list.
    for (let turn = 0; turn < 2; turn++) next(all);
    expect(ids(started)).toEqual([A, B, C, A, C]);

    // A list whose only piece is the one that rang out: it comes again, and also not before the pause is over.
    const alone = stand();
    alone.program.open(alone.start);
    alone.program.playRotation([A, B]);
    next(alone);
    alone.clock.now += 10;
    alone.program.playRotation([A]);
    expect(alone.order()[2]).toBe(`${A} loop false delay ${PAUSE - 10} from 0`);
  });

  it('change nothing when the same list is asked for during the pause: the piece that waits goes on waiting', () => {
    const all = stand();
    const { program, start, started, clock } = all;
    program.open(start);
    program.playRotation([A, B]);
    next(all);
    clock.now += 12;
    program.playRotation([A, B]);
    program.playRotation([B, A]);
    expect(started).toHaveLength(2);
    expect(started[1]?.log).toEqual([]);
  });

  it('give a piece that waits out the pause to playMusic at once: the pause belonged to the rotation', () => {
    const all = stand();
    const { program, start, started, order, clock } = all;
    program.open(start);
    program.playRotation([A, B], { pauseMs: 600_000 });
    next(all);
    expect(order()[1]).toBe(`${B} loop false delay ${LONGEST_PAUSE} from 0`);
    clock.now += 5;
    program.playMusic(B, { loop: true });
    expect(started[1]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(order()[2]).toBe(`${B} loop true delay 0 from 0`);
    // It is the music now, and no rotation: when it is asked for again, nothing changes.
    program.playMusic(B, { loop: true });
    expect(started).toHaveLength(3);
  });

  it('let a piece in between begin at once during the pause, and wait out what is left of the pause after it', () => {
    const all = stand();
    const { program, start, started, order, clock } = all;
    program.open(start);
    program.playRotation([A, B], { pauseMs: 40_000 });
    next(all);
    clock.now += 10;
    // Nothing sounds, so there is nothing to wait for.
    program.playInterlude('music.warning');
    expect(order()[2]).toBe('music.warning loop false delay 0 from 0');
    expect(started[1]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    clock.now += 50;
    started[2]?.end();
    expect(order()[3]).toBe(`${B} loop false delay 30 from 0`);

    // Another list that is asked for while the piece in between plays keeps that silence too.
    const other = stand();
    other.program.open(other.start);
    other.program.playRotation([A, B], { pauseMs: 40_000 });
    next(other);
    other.clock.now += 10;
    other.program.playInterlude('music.warning');
    other.program.playRotation([A, C], { pauseMs: 40_000 });
    other.clock.now += 50;
    other.started[2]?.end();
    expect(other.order()[3]).toBe(`${C} loop false delay 30 from 0`);
  });

  it('go on with the next piece when they are asked for again after a stop, at once: never the piece that was heard last', () => {
    // Stopped during the pause, as for a panel that is read in silence: A has rung out, B had not begun.
    const paused = stand();
    paused.program.open(paused.start);
    paused.program.playRotation([A, B]);
    next(paused);
    paused.clock.now += 5;
    paused.program.stopMusic();
    paused.clock.now += 10;
    paused.program.playRotation([A, B]);
    expect(paused.order()[2]).toBe(`${B} loop false delay 0 from 0`);

    // Stopped in the middle of a piece: that piece has been heard, and the one after it comes.
    const cut = stand();
    cut.program.open(cut.start);
    cut.program.playRotation([A, B, C]);
    next(cut);
    cut.clock.now += 60;
    cut.program.stopMusic({ fadeMs: 1000 });
    expect(cut.started[1]?.log).toEqual(['stop 1']);
    cut.clock.now += 20;
    cut.program.playRotation([A, B, C]);
    expect(cut.order()[2]).toBe(`${C} loop false delay 0 from 0`);
    // And from there round as before.
    next(cut);
    expect(cut.started[3]?.id).toBe(A);
  });

  it('go on where they were after other music: the piece that was cut for it is not the one that comes back', () => {
    const all = stand();
    const { program, start, started, clock } = all;
    program.open(start);
    program.playRotation([A, B]);
    clock.now += 40;
    program.playMusic('music.danger', { loop: true });
    clock.now += 40;
    program.playRotation([A, B]);
    expect(started[2]?.id).toBe(B);
    expect(started[2]?.options.delay).toBeCloseTo(BREATH, 9);
  });

  it('do not begin with a piece that has just rung out as music by itself, if the list has another', () => {
    const all = stand();
    const { program, start, started, order, clock } = all;
    program.open(start);
    program.playMusic(A);
    clock.now += 300;
    started[0]?.end();
    program.playRotation([A, B]);
    expect(order()[1]).toBe(`${B} loop false delay 0 from 0`);

    // If it is the only piece of the list, it comes again.
    const alone = stand();
    alone.program.open(alone.start);
    alone.program.playMusic(A);
    alone.clock.now += 300;
    alone.started[0]?.end();
    alone.program.playRotation([A]);
    expect(alone.order()[1]).toBe(`${A} loop false delay 0 from 0`);
  });

  it('let a piece that waits to come round again, because it was alone, give way when the list grows; one that is in the middle of its turn goes on', () => {
    const all = stand();
    const { program, start, started, order, clock } = all;
    program.open(start);
    program.playRotation([A], { pauseMs: 40_000 });
    next(all);
    expect(order()[1]).toBe(`${A} loop false delay 40 from 0`);
    clock.now += 15;
    program.playRotation([A, B], { pauseMs: 40_000 });
    expect(started[1]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(order()[2]).toBe(`${B} loop false delay 25 from 0`);

    // A alone, come round again and in the middle of its second turn when a piece in between plays and the list
    // grows: it is not taken away, it goes on at the bar it had reached.
    const middle = stand();
    middle.program.open(middle.start);
    middle.program.playRotation([A]);
    next(middle);
    middle.clock.now += 60;
    (middle.started[1] as Started).at = 9.3;
    middle.program.playInterlude('music.warning');
    middle.program.playRotation([A, B]);
    middle.clock.now += 30;
    middle.started[2]?.end();
    expect(middle.order()[3]).toBe(`${A} loop false delay 0 from 8`);
    next(middle);
    expect(middle.started[4]?.id).toBe(B);
  });

  it('keep the pause when another list is asked for while a piece rings out, its last bar over', () => {
    const all = stand();
    const { program, start, started, order, clock } = all;
    program.open(start);
    program.playRotation([A, B], { pauseMs: 20_000 });
    clock.now += 100;
    (started[0] as Started).at = 16.4;
    program.playRotation([C, B], { pauseMs: 20_000 });
    expect(started[0]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(order()[1]).toBe(`${C} loop false delay 20 from 0`);

    // In the middle of a piece there is no pause to keep: the new list begins after a breath.
    const middle = stand();
    middle.program.open(middle.start);
    middle.program.playRotation([A, B], { pauseMs: 20_000 });
    middle.clock.now += 100;
    (middle.started[0] as Started).at = 9.3;
    middle.program.playRotation([C, B], { pauseMs: 20_000 });
    expect(middle.started[1]?.id).toBe(C);
    expect(middle.started[1]?.options.delay).toBeCloseTo(BREATH, 9);
  });

  it('do not cut a piece in between short: asked for while it plays, they wait behind it', () => {
    const { program, start, started, order, clock } = stand();
    program.open(start);
    program.playMusic(C, { loop: true });
    program.playInterlude('music.worship_evening');
    program.playRotation([A, B]);
    expect(started[1]?.log).toEqual([]);
    expect(order()).toHaveLength(2);
    clock.now = 60;
    started[1]?.end();
    expect(order()[2]).toBe(`${A} loop false delay 0 from 0`);
  });

  it('take a looped piece that is playing into their round: it plays to its end and the next follows', () => {
    const all = stand();
    const { program, start, started } = all;
    program.open(start);
    program.playMusic(C, { loop: true });
    program.playRotation([A, C]);
    expect(started).toHaveLength(1);
    expect(started[0]?.log).toEqual(['loop false']);
    next(all);
    expect(ids(started)).toEqual([C, A]);
  });

  it('end when one piece is asked for by itself, also the one that plays, and when the music is stopped', () => {
    const one = stand();
    one.program.open(one.start);
    one.program.playRotation([A, B]);
    one.program.playMusic(A);
    expect(one.started).toHaveLength(1);
    next(one);
    expect(one.started).toHaveLength(1);

    const stopped = stand();
    stopped.program.open(stopped.start);
    stopped.program.playRotation([A, B]);
    stopped.program.stopMusic({ fadeMs: 1500 });
    stopped.clock.now = 60;
    stopped.started[0]?.end();
    expect(stopped.started).toHaveLength(1);
  });
});

describe('a hold', () => {
  const A = 'music.clearing';
  const B = 'music.frame';
  const C = 'music.decks';
  /** A piece by itself in the middle of its third bar, ten seconds after it began. */
  const playing = (loop = true) => {
    const all = stand();
    all.program.open(all.start);
    all.program.playMusic('music.seasons', { loop });
    const seasons = all.started[0] as Started;
    seasons.at = 9.3;
    all.clock.now = 10;
    return { ...all, seasons };
  };

  it('lets what plays fade within a second and a half and begins nothing until the release; then the piece goes on from the bar it had reached, a moment later, coming up from silence', () => {
    const { program, started, order, seasons, clock } = playing();
    program.hold();
    expect(seasons.log).toEqual([`stop ${HOLD_FADE}`]);
    expect(HOLD_FADE).toBeLessThanOrEqual(1.5);
    // A second hold is the same hold.
    program.hold();
    expect(seasons.log).toHaveLength(1);
    clock.now = 60;
    expect(order()).toHaveLength(1);
    program.release();
    expect(order()[1]).toBe(`music.seasons loop true delay ${RETURN} from 8`);
    expect(started[1]?.options.rise).toBe(RISE);
    expect(RETURN).toBeGreaterThan(0);
    // Nothing begins at full level: from a tenth of its loudness to nine tenths takes more than 0.4 s.
    expect(Math.log(9) * glideConstant(RISE)).toBeGreaterThan(0.4);
    // Released once.
    program.release();
    expect(order()).toHaveLength(2);
  });

  it('waits for the fade of the hold when the release comes soon after it', () => {
    const { program, started, clock } = playing();
    program.hold();
    clock.now += 0.2;
    program.release();
    expect(HOLD_FADE * FADE_OVER - 0.2).toBeGreaterThan(RETURN);
    expect(started[1]?.options.delay).toBeCloseTo(HOLD_FADE * FADE_OVER - 0.2, 9);
  });

  it('is one silence with a hold that follows the release in the same moment: nothing sounds between them', () => {
    const { program, started, order, seasons, clock } = playing();
    program.hold();
    clock.now = 40;
    // The first panel goes and the second comes.
    program.release();
    program.hold();
    // What the release began was stopped before its first bar: it is silent at once, and no fade is waited for.
    expect(started[1]?.options.delay).toBeGreaterThan(0);
    expect(started[1]?.log).toEqual([`stop ${HOLD_FADE}`]);
    clock.now = 40.1;
    program.release();
    expect(order()[2]).toBe(`music.seasons loop true delay ${RETURN} from 8`);
    expect(started[2]?.options.rise).toBe(RISE);
    expect(seasons.log).toHaveLength(1);
    expect(order()).toHaveLength(3);
  });

  it('begins a piece that had not begun as it is written: one from before sound was possible, and one asked for during the hold', () => {
    const { program, start, started, order } = stand();
    program.playMusic('music.title', { loop: true });
    program.hold();
    program.open(start);
    expect(order()).toEqual([]);
    program.release();
    expect(order()).toEqual([`music.title loop true delay ${RETURN} from 0`]);
    expect(started[0]?.options.rise).toBe(0);

    // Asked for while the music is held: the piece before is over, and this one begins at the release.
    const held = playing();
    held.program.hold();
    held.program.playMusic('music.title');
    expect(held.order()).toHaveLength(1);
    held.clock.now = 30;
    held.program.release();
    expect(held.order().slice(1)).toEqual([`music.title loop false delay ${RETURN} from 0`]);
    expect(held.started[1]?.options.rise).toBe(0);

    // A piece in between from before sound was possible waits for the release as well, and is played first.
    const between = stand();
    between.program.playMusic('music.title', { loop: true });
    between.program.playInterlude('music.mourning');
    between.program.hold();
    between.program.open(between.start);
    expect(between.order()).toEqual([]);
    between.program.release();
    expect(between.order()).toEqual([`music.mourning loop false delay ${RETURN} from 0`]);
    between.clock.now = 90;
    between.started[0]?.end();
    expect(between.order().slice(1)).toEqual(['music.title loop true delay 0 from 0']);

    // A hold before sound is possible that is released before it too changes nothing.
    const early = stand();
    early.program.hold();
    early.program.release();
    early.program.playMusic('music.title');
    early.program.open(early.start);
    expect(early.order()).toEqual(['music.title loop false delay 0 from 0']);
  });

  it('leaves the held piece at its bar when it is asked for again, by itself or with its rotation: only the loop changes', () => {
    const { program, order, clock } = playing();
    program.hold();
    program.playMusic('music.seasons', { loop: true });
    program.playMusic('music.seasons');
    clock.now = 30;
    program.release();
    expect(order().slice(1)).toEqual([`music.seasons loop false delay ${RETURN} from 8`]);

    const all = stand();
    all.program.open(all.start);
    all.program.playRotation([A, B]);
    (all.started[0] as Started).at = 5;
    all.clock.now = 6;
    all.program.hold();
    all.program.playRotation([A, B]);
    all.program.playRotation([B, A]);
    all.clock.now = 30;
    all.program.release();
    expect(all.order().slice(1)).toEqual([`${A} loop false delay ${RETURN} from 4`]);
    expect(all.started[1]?.options.rise).toBe(RISE);
    // The rotation goes on after it.
    all.clock.now += 300;
    all.started[1]?.end();
    expect(all.order()[2]).toBe(`${B} loop false delay ${PAUSE} from 0`);
  });

  it('leaves a piece of a rotation at its bar when it is asked for by name in the moment after the release, before it sounds again', () => {
    const { program, start, started, order, clock } = stand();
    program.open(start);
    program.playRotation([A, B]);
    (started[0] as Started).at = 9.3;
    clock.now = 10;
    program.hold();
    clock.now = 15;
    program.release();
    expect(order().slice(1)).toEqual([`${A} loop false delay ${RETURN} from 8`]);
    // It still waits out the moment after the release. That is no pause of the rotation: it is not begun anew.
    clock.now = 15.1;
    program.playMusic(A);
    expect(order()).toHaveLength(2);
    expect(started[1]?.log).toEqual(['loop false']);
    // It is the music by itself now: when it has rung out, nothing follows.
    clock.now = 100;
    started[1]?.end();
    expect(order()).toHaveLength(2);

    // The same after a piece in between: the piece goes on at its bar and is asked for before it sounds.
    const between = stand();
    between.program.open(between.start);
    between.program.playRotation([A, B]);
    (between.started[0] as Started).at = 9.3;
    between.clock.now = 10;
    between.program.playInterlude('music.mourning');
    between.clock.now = 12;
    between.program.endInterlude();
    expect(between.started.slice(2).map((piece) => `${piece.id} from ${piece.options.from}`)).toEqual([`${A} from 8`]);
    expect(between.started[2]?.options.delay).toBeCloseTo(BREATH, 9);
    between.clock.now = 12.1;
    between.program.playMusic(A, { loop: true });
    expect(between.order()).toHaveLength(3);
    expect(between.started[2]?.log).toEqual(['loop true']);
  });

  it('counts a piece as over that is held in its last bars or while it rings out; a looped piece always goes on', () => {
    // By itself and not looped, in its last bar: four seconds of its bars are left.
    const late = playing(false);
    late.seasons.at = 12.5;
    late.program.hold();
    expect(late.seasons.log).toEqual([`stop ${HOLD_FADE}`]);
    late.clock.now = 40;
    late.program.release();
    expect(late.order()).toHaveLength(1);
    // It was heard, so it is played again when it is asked for.
    late.program.playMusic('music.seasons');
    expect(late.order()[1]).toBe('music.seasons loop false delay 0 from 0');

    // With eight seconds left it goes on: that is not less than the least there must be.
    expect(16 - 8).toBe(LAST);
    const earlier = playing(false);
    earlier.seasons.at = 8.1;
    earlier.program.hold();
    earlier.clock.now = 40;
    earlier.program.release();
    expect(earlier.order()[1]).toBe(`music.seasons loop false delay ${RETURN} from 8`);

    // Ringing out, its last bar over.
    const rings = playing(false);
    rings.seasons.at = 16.4;
    rings.program.hold();
    rings.clock.now = 40;
    rings.program.release();
    expect(rings.order()).toHaveLength(1);

    // A looped piece comes round again, so it goes on from its last bar too.
    const round = playing(true);
    round.seasons.at = 15;
    round.program.hold();
    round.clock.now = 40;
    round.program.release();
    expect(round.order()[1]).toBe(`music.seasons loop true delay ${RETURN} from 12`);
    expect(round.started[1]?.options.rise).toBe(RISE);
  });

  it('gives the next piece of a rotation its turn, after the pause, when the piece that was held is over', () => {
    const { program, start, started, order, clock } = stand();
    program.open(start);
    program.playRotation([A, B], { pauseMs: 20_000 });
    (started[0] as Started).at = 13;
    clock.now = 14;
    program.hold();
    clock.now = 60;
    program.release();
    expect(order().slice(1)).toEqual([`${B} loop false delay 20 from 0`]);
    expect(started[1]?.options.rise).toBe(0);

    // B rings out when the next hold comes: A follows, never B again.
    clock.now = 200;
    (started[1] as Started).at = 16.5;
    program.hold();
    clock.now = 260;
    program.release();
    expect(order().slice(2)).toEqual([`${A} loop false delay 20 from 0`]);
  });

  it('does not let the pause of a rotation run during a hold: what was left of it is waited out afterwards', () => {
    const { program, start, started, order, clock } = stand();
    program.open(start);
    program.playRotation([A, B]);
    clock.now = 100;
    started[0]?.end();
    expect(order()[1]).toBe(`${B} loop false delay ${PAUSE} from 0`);
    // Ten seconds into the pause.
    clock.now = 110;
    program.hold();
    expect(started[1]?.log).toEqual([`stop ${HOLD_FADE}`]);
    clock.now = 500;
    program.release();
    expect(order().slice(2)).toEqual([`${B} loop false delay ${PAUSE - 10} from 0`]);

    // Another list that is asked for during the hold owes the same silence.
    clock.now = 505;
    program.hold();
    program.playRotation([C]);
    clock.now = 900;
    program.release();
    expect(order().slice(3)).toEqual([`${C} loop false delay ${PAUSE - 15} from 0`]);
  });

  it('holds a piece in between as it holds the music: it goes on from its bar and the music follows it; one that is nearly over is over', () => {
    const { program, started, order, clock } = playing();
    program.playInterlude('music.mourning');
    clock.now = 20;
    (started[1] as Started).at = 6;
    program.hold();
    expect(started[1]?.log).toEqual([`stop ${HOLD_FADE}`]);
    clock.now = 50;
    program.release();
    expect(order().slice(2)).toEqual([`music.mourning loop false delay ${RETURN} from 4`]);
    expect(started[2]?.options.rise).toBe(RISE);
    // When it has rung out, the music goes on as after any piece in between.
    clock.now = 80;
    started[2]?.end();
    expect(order().slice(3)).toEqual(['music.seasons loop true delay 0 from 8']);

    // Held in its last bar, the piece in between is over, and the music goes on at the release.
    const late = playing();
    late.program.playInterlude('sound.stage_checked');
    late.clock.now = 20;
    (late.started[1] as Started).at = 13;
    late.program.hold();
    late.clock.now = 50;
    late.program.release();
    expect(late.order().slice(2)).toEqual([`music.seasons loop true delay ${RETURN} from 8`]);
    expect(late.started[2]?.options.rise).toBe(RISE);

    // One that still waited for the breath before it has not been heard: it begins at its top.
    const soon = playing();
    soon.program.playInterlude('music.mourning');
    soon.program.hold();
    expect(soon.started[1]?.log).toEqual([`stop ${HOLD_FADE}`]);
    soon.clock.now = 50;
    soon.program.release();
    expect(soon.order().slice(2)).toEqual([`music.mourning loop false delay ${RETURN} from 0`]);
    expect(soon.started[2]?.options.rise).toBe(0);
  });

  it('remembers a piece in between that is asked for during a hold and plays it first at the release; one that names no piece or is ended meanwhile is passed over', () => {
    const { program, started, order, clock } = playing();
    program.hold();
    program.playInterlude('music.mourning');
    expect(order()).toHaveLength(1);
    clock.now = 40;
    program.release();
    expect(order().slice(1)).toEqual([`music.mourning loop false delay ${RETURN} from 0`]);
    clock.now = 80;
    started[1]?.end();
    expect(order().slice(2)).toEqual(['music.seasons loop true delay 0 from 8']);

    const none = playing();
    none.program.hold();
    none.program.playInterlude('music.none');
    none.clock.now = 40;
    none.program.release();
    expect(none.order().slice(1)).toEqual([`music.seasons loop true delay ${RETURN} from 8`]);

    const ended = playing();
    ended.program.hold();
    ended.program.playInterlude('music.mourning');
    ended.program.endInterlude();
    ended.clock.now = 40;
    ended.program.release();
    expect(ended.order().slice(1)).toEqual([`music.seasons loop true delay ${RETURN} from 8`]);
  });

  it('brings nothing back after a stop during the hold, and plays what is asked for after the release at once', () => {
    const { program, order, clock } = playing();
    program.hold();
    program.stopMusic();
    clock.now = 40;
    program.release();
    expect(order()).toHaveLength(1);
    program.playMusic('music.title');
    expect(order()[1]).toBe('music.title loop false delay 0 from 0');
  });

  it('hurries a fade that was running and would take longer, and leaves a shorter one alone', () => {
    const { program, started, seasons, clock } = playing();
    program.stopMusic({ fadeMs: 8000 });
    clock.now = 11;
    program.hold();
    expect(seasons.log).toEqual(['stop 8', `stop ${HOLD_FADE}`]);
    // What begins at the release waits for the fade as it is now.
    program.playMusic('music.title');
    program.release();
    expect(started[1]?.options.delay).toBeCloseTo(HOLD_FADE * FADE_OVER, 9);

    const short = playing();
    short.program.stopMusic({ fadeMs: 1000 });
    short.program.hold();
    expect(short.seasons.log).toEqual(['stop 1']);
  });

  it('lets a rotation that is asked for during a hold begin at the release; another list takes the place of the held piece, which was heard', () => {
    const fresh = stand();
    fresh.program.open(fresh.start);
    fresh.program.hold();
    fresh.program.playRotation([A, B]);
    expect(fresh.order()).toEqual([]);
    fresh.program.release();
    expect(fresh.order()).toEqual([`${A} loop false delay ${RETURN} from 0`]);

    // Another list, without the piece that is held in its middle.
    const { program, start, started, order, clock } = stand();
    program.open(start);
    program.playRotation([A, B]);
    (started[0] as Started).at = 5;
    clock.now = 6;
    program.hold();
    program.playRotation([C, B]);
    clock.now = 40;
    program.release();
    expect(order().slice(1)).toEqual([`${C} loop false delay ${RETURN} from 0`]);

    // The held piece was heard. Other music takes its place during the hold, and then its rotation is asked for
    // again: the rotation goes on after it and does not begin it anew.
    const other = stand();
    other.program.open(other.start);
    other.program.playRotation([A, B]);
    (other.started[0] as Started).at = 5;
    other.clock.now = 6;
    other.program.hold();
    other.program.playMusic('music.title');
    other.program.playRotation([A, B]);
    other.clock.now = 40;
    other.program.release();
    expect(other.order().slice(1)).toEqual([`${B} loop false delay ${RETURN} from 0`]);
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

describe('what may begin soon', () => {
  it('is the music that was asked for, also before sound is possible, and is told only when it changes', () => {
    const { program, start, told } = stand();
    program.playMusic('music.title', { loop: true });
    expect(told).toEqual([['music.title']]);
    program.open(start);
    program.playMusic('music.title', { loop: true });
    program.setPart('music.title', 'drum', 0);
    program.hold();
    program.release();
    expect(told).toEqual([['music.title']]);
    program.playMusic('music.seasons', { loop: true });
    expect(told).toEqual([['music.title'], ['music.seasons']]);
  });

  it('is nothing after a stop', () => {
    const { program, start, told } = stand();
    program.open(start);
    program.playMusic('music.seasons', { loop: true });
    program.stopMusic();
    expect(told.at(-1)).toEqual([]);
  });

  it('names a piece in between before the music that waits behind it, and the music alone when the piece has rung out', () => {
    const { program, start, started, told } = stand();
    program.open(start);
    program.playMusic('music.seasons', { loop: true });
    program.playInterlude('music.warning');
    expect(told.at(-1)).toEqual(['music.warning', 'music.seasons']);
    started[1]?.end();
    expect(told.at(-1)).toEqual(['music.seasons']);
    // Ended from outside, it is the same.
    program.playInterlude('music.market');
    expect(told.at(-1)).toEqual(['music.market', 'music.seasons']);
    program.endInterlude();
    expect(told.at(-1)).toEqual(['music.seasons']);
  });

  it('names what is asked for during a hold and before sound is possible, though nothing begins', () => {
    const { program, start, started, told } = stand();
    program.playMusic('music.seasons', { loop: true });
    program.playInterlude('music.warning');
    expect(told.at(-1)).toEqual(['music.warning', 'music.seasons']);
    program.hold();
    program.open(start);
    expect(started).toEqual([]);
    program.playInterlude('music.market');
    expect(told.at(-1)).toEqual(['music.market', 'music.seasons']);
  });

  it('no longer names a piece that has rung out and is not played again', () => {
    const { program, start, started, told } = stand();
    program.open(start);
    program.playMusic('music.intro');
    expect(told.at(-1)).toEqual(['music.intro']);
    started[0]?.end();
    expect(told.at(-1)).toEqual([]);
    // Asked for again, it is a piece that begins.
    program.playMusic('music.intro');
    expect(told.at(-1)).toEqual(['music.intro']);
  });

  it('names the piece of a rotation whose turn it is, and the next one only when the pause is too short to get it ready in', () => {
    const long = stand();
    long.program.open(long.start);
    long.program.playRotation(['music.a', 'music.b', 'music.c'], { pauseMs: SHORT_PAUSE * 1000 });
    expect(long.told.at(-1)).toEqual(['music.a']);
    // When it has rung out the pause begins, and with it the turn of the next piece: that is when it is named.
    long.started[0]?.end();
    expect(long.told.at(-1)).toEqual(['music.b']);

    const short = stand();
    short.program.open(short.start);
    short.program.playRotation(['music.a', 'music.b', 'music.c'], { pauseMs: SHORT_PAUSE * 1000 - 1 });
    expect(short.told.at(-1)).toEqual(['music.a', 'music.b']);
    short.started[0]?.end();
    expect(short.told.at(-1)).toEqual(['music.b', 'music.c']);
    short.started[1]?.end();
    expect(short.told.at(-1)).toEqual(['music.c', 'music.a']);
    // What it named is what came: the pieces began in that order.
    expect(short.started.map(({ id }) => id)).toEqual(['music.a', 'music.b', 'music.c']);
  });

  it('does not name the next piece of a rotation that waits behind a piece in between, however short its pause', () => {
    const { program, start, started, told } = stand();
    program.open(start);
    program.playRotation(['music.a', 'music.b'], { pauseMs: 0 });
    expect(told.at(-1)).toEqual(['music.a', 'music.b']);
    program.playInterlude('music.worship', { loop: true });
    expect(told.at(-1)).toEqual(['music.worship', 'music.a']);
    program.endInterlude();
    expect(told.at(-1)).toEqual(['music.a', 'music.b']);
    // A piece in between that rings out by itself gives the rotation its turn back as well.
    program.playInterlude('music.warning');
    expect(told.at(-1)).toEqual(['music.warning', 'music.a']);
    started.at(-1)?.end();
    expect(told.at(-1)).toEqual(['music.a', 'music.b']);
  });

  it('names a piece that is alone in its rotation once', () => {
    const { program, start, told } = stand();
    program.open(start);
    program.playRotation(['music.a'], { pauseMs: 0 });
    expect(told.at(-1)).toEqual(['music.a']);
  });

  it('names the next piece of the list that is asked for when the rotation changes under a piece that stays', () => {
    const { program, start, told } = stand();
    program.open(start);
    program.playRotation(['music.a', 'music.b'], { pauseMs: 0 });
    expect(told.at(-1)).toEqual(['music.a', 'music.b']);
    program.playRotation(['music.c', 'music.a', 'music.d'], { pauseMs: 0 });
    expect(told.at(-1)).toEqual(['music.a', 'music.d']);
    // Asked for by name, it is a piece by itself: nothing follows it.
    program.playMusic('music.a');
    expect(told.at(-1)).toEqual(['music.a']);
  });

  it('passes over a piece of the rotation that is known not to be there', () => {
    const { program, start, started, told } = stand();
    program.open(start);
    program.playRotation(['music.none', 'music.a', 'music.b'], { pauseMs: 0 });
    // The first of the list was not there: the rotation began with the next, and names the one after it.
    expect(started.map(({ id }) => id)).toEqual(['music.a']);
    expect(told.at(-1)).toEqual(['music.a', 'music.b']);
    started[0]?.end();
    expect(told.at(-1)).toEqual(['music.b', 'music.a']);
  });

  it('names the next piece of a rotation when one is held in its last bars and is over', () => {
    const { program, start, started, told } = stand();
    program.open(start);
    program.playRotation(['music.a', 'music.b'], { pauseMs: 30_000 });
    // In its last bar, which begins at 12: fewer seconds of its bars are left than a piece needs to come back for.
    (started[0] as Started).at = 13;
    expect(16 - 12).toBeLessThan(LAST);
    program.hold();
    expect(told.at(-1)).toEqual(['music.b']);
  });

  it('works without anybody to tell', () => {
    const program = createProgram();
    program.playMusic('music.seasons', { loop: true });
    program.playInterlude('music.warning');
    program.stopMusic();
  });
});

describe('a piece in between that goes round and round', () => {
  it('is played as a loop when it is asked for as one, and the music goes on at its bar when it is ended', () => {
    const { program, start, started, order, clock } = stand();
    program.open(start);
    program.playMusic('music.seasons', { loop: true });
    (started[0] as Started).at = 9;
    program.playInterlude('music.worship', { loop: true });
    expect(order()[1]).toBe(`music.worship loop true delay ${BREATH} from 0`);
    clock.now = 60;
    program.endInterlude();
    expect(started[1]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    // The music comes back a breath after the piece in between began to fade, at the bar it had reached.
    expect(started[2]).toMatchObject({ id: 'music.seasons', options: { loop: true, from: 8 } });
    expect(started[2]?.options.delay).toBeCloseTo(BREATH, 9);
  });

  it('is played once when nothing is said, as before', () => {
    const { program, start, started } = stand();
    program.open(start);
    program.playMusic('music.seasons', { loop: true });
    program.playInterlude('music.warning');
    expect(started[1]?.options.loop).toBe(false);
  });

  it('changes nothing but the loop when it is asked for again as a loop while it plays', () => {
    const { program, start, started, told } = stand();
    program.open(start);
    program.playMusic('music.seasons', { loop: true });
    program.playInterlude('music.worship', { loop: true });
    program.playInterlude('music.worship', { loop: true });
    program.playInterlude('music.worship', { loop: true });
    expect(started.map(({ id }) => id)).toEqual(['music.seasons', 'music.worship']);
    expect(started[1]?.log).toEqual(['loop true', 'loop true']);
    expect(told).toEqual([['music.seasons'], ['music.worship', 'music.seasons']]);

    // One that was asked for once and plays becomes a loop when it is asked for as one.
    program.playInterlude('music.warning');
    program.playInterlude('music.warning', { loop: true });
    expect(started.map(({ id }) => id)).toEqual(['music.seasons', 'music.worship', 'music.warning']);
    expect(started[2]?.log).toEqual(['loop true']);
  });

  it('is begun at its top each time it is asked for without the loop', () => {
    const { program, start, started } = stand();
    program.open(start);
    program.playMusic('music.seasons', { loop: true });
    program.playInterlude('music.warning');
    program.playInterlude('music.warning');
    expect(started.map(({ id }) => id)).toEqual(['music.seasons', 'music.warning', 'music.warning']);
    expect(started[1]?.log).toEqual([`stop ${CHANGE_FADE}`]);
  });

  it('is begun again when it is asked for as a loop while it rings out: it cannot go round any more', () => {
    const { program, start, started } = stand();
    program.open(start);
    program.playMusic('music.seasons', { loop: true });
    program.playInterlude('music.warning');
    (started[1] as Started).at = 16.5;
    program.playInterlude('music.warning', { loop: true });
    expect(started.map(({ id, options }) => `${id} ${options.loop}`)).toEqual(['music.seasons true', 'music.warning false', 'music.warning true']);
    expect(started[1]?.log).toEqual([`stop ${CHANGE_FADE}`]);
  });

  it('always goes on after a hold, also from its last bars, where a piece that is played once is over', () => {
    const looped = stand();
    looped.program.open(looped.start);
    looped.program.playMusic('music.seasons', { loop: true });
    looped.program.playInterlude('music.worship', { loop: true });
    // It has been playing for a while, and is in its last bar.
    looped.clock.now = 60;
    (looped.started[1] as Started).at = 13;
    looped.program.hold();
    looped.clock.now = 70;
    looped.program.release();
    expect(looped.order()[2]).toBe(`music.worship loop true delay ${RETURN} from 12`);
    expect(looped.started[2]?.options.rise).toBe(RISE);

    const once = stand();
    once.program.open(once.start);
    once.program.playMusic('music.seasons', { loop: true });
    once.program.playInterlude('music.warning');
    once.clock.now = 60;
    (once.started[1] as Started).at = 13;
    once.program.hold();
    once.clock.now = 70;
    once.program.release();
    expect(once.started[2]?.id).toBe('music.seasons');
  });

  it('is remembered as a loop when it is asked for before sound is possible or during a hold', () => {
    const before = stand();
    before.program.playMusic('music.seasons', { loop: true });
    before.program.playInterlude('music.worship', { loop: true });
    before.program.open(before.start);
    expect(before.started.map(({ id, options }) => `${id} ${options.loop}`)).toEqual(['music.worship true']);

    const held = stand();
    held.program.open(held.start);
    held.program.playMusic('music.seasons', { loop: true });
    held.program.hold();
    held.program.playInterlude('music.worship', { loop: true });
    held.program.release();
    expect(held.started.map(({ id, options }) => `${id} ${options.loop}`)).toEqual(['music.seasons true', 'music.worship true']);
  });

  it('stays at its bar when it is asked for again as a loop during a hold', () => {
    const { program, start, started, order, clock } = stand();
    program.open(start);
    program.playMusic('music.seasons', { loop: true });
    program.playInterlude('music.worship', { loop: true });
    clock.now = 60;
    (started[1] as Started).at = 9;
    program.hold();
    program.playInterlude('music.worship', { loop: true });
    clock.now = 70;
    program.release();
    expect(order()[2]).toBe(`music.worship loop true delay ${RETURN} from 8`);

    // Asked for once during the hold, it is a new piece in between and begins at its top.
    clock.now = 130;
    (started[2] as Started).at = 5;
    program.hold();
    program.playInterlude('music.worship');
    clock.now = 140;
    program.release();
    expect(order()[3]).toBe(`music.worship loop false delay ${RETURN} from 0`);
  });

  it('is stopped by a stop together with the music that waits behind it, and plays alone when nothing waits', () => {
    const { program, start, started, told, clock } = stand();
    program.open(start);
    program.playMusic('music.seasons', { loop: true });
    clock.now = 20;
    program.playInterlude('music.worship', { loop: true });
    clock.now = 20.5;
    program.stopMusic();
    // The music was already fading for the piece in between, and fades on as it was. The piece in between is stopped.
    expect(started[0]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(started[1]?.log).toEqual(['stop 0.25']);
    expect(told.at(-1)).toEqual([]);
    // Nothing waits now: a piece in between that is asked for plays alone, and when it is ended nothing follows.
    clock.now = 30;
    program.playInterlude('music.worship', { loop: true });
    clock.now = 40;
    program.endInterlude();
    expect(started.map(({ id }) => id)).toEqual(['music.seasons', 'music.worship', 'music.worship']);
    expect(started[2]?.log).toEqual([`stop ${CHANGE_FADE}`]);
  });
});

describe('the pause of a rotation and a piece that waits for its instruments', () => {
  it('carries on what is left of the pause itself when the piece is held, not the wait for its instruments', () => {
    const { program, start, started, clock } = stand();
    program.open(start);
    program.playRotation(['music.a', 'music.b'], { pauseMs: 30_000 });
    clock.now = 100;
    started[0]?.end();
    // The next piece has its turn: 30 s of pause, and it may wait a second and a half more for its instruments.
    expect(started[1]).toMatchObject({ id: 'music.b', options: { delay: 30 } });
    (started[1] as Started).patience = 1.5;
    clock.now = 110;
    program.hold();
    program.release();
    // 20 s of the pause were left. The wait for instruments is not a part of the pause, and is not added to it.
    expect(started[2]).toMatchObject({ id: 'music.b', options: { delay: 20 } });
  });

  it('carries on what is left of the pause itself when another list is asked for', () => {
    const { program, start, started, clock } = stand();
    program.open(start);
    program.playRotation(['music.a', 'music.b'], { pauseMs: 30_000 });
    clock.now = 100;
    started[0]?.end();
    (started[1] as Started).patience = 1.5;
    clock.now = 110;
    program.playRotation(['music.c', 'music.d'], { pauseMs: 30_000 });
    expect(started[2]).toMatchObject({ id: 'music.c', options: { delay: 20 } });
  });

  it('carries on what is left of the pause itself when a piece comes in between', () => {
    const { program, start, started, clock } = stand();
    program.open(start);
    program.playRotation(['music.a', 'music.b'], { pauseMs: 30_000 });
    clock.now = 100;
    started[0]?.end();
    (started[1] as Started).patience = 1.5;
    clock.now = 110;
    program.playInterlude('music.warning');
    clock.now = 112;
    program.endInterlude();
    expect(started.at(-1)).toMatchObject({ id: 'music.b', options: { delay: 20 } });
  });
});

describe('a stage of the build ends: the cue between two rotations', () => {
  const OLD = 'music.frame';
  const NEW = 'music.decks';
  const BUILDING = 'music.seasons';
  const CUE = 'sound.stage_checked';
  const ids = (started: readonly Started[]): string[] => started.map((piece) => piece.id);
  /** The rotation of a stage: its piece and the building music taking turns, with one of them in its third bar. */
  const stage = (sounding: typeof OLD | typeof BUILDING) => {
    const all = stand();
    const { program, start, started, clock } = all;
    program.open(start);
    program.playRotation([OLD, BUILDING]);
    if (sounding === BUILDING) {
      clock.now += 300;
      started[0]?.end();
      clock.now += PAUSE + 1;
    }
    clock.now += 20;
    const piece = started.at(-1) as Started;
    piece.at = 9.3;
    piece.heard = true;
    expect(piece.id).toBe(sounding);
    return { ...all, piece };
  };
  /** Lets the cue ring out, and says what was asked of it while it sounded. */
  const cueOver = ({ started, clock }: ReturnType<typeof stand>): string[] => {
    const cue = started.filter((piece) => piece.id === CUE).at(-1) as Started;
    clock.now += 10;
    cue.end();
    return cue.log;
  };
  /** Lets the piece that plays ring out, long after anything has faded. */
  const next = (all: ReturnType<typeof stand>): void => {
    all.clock.now += 300;
    all.started.at(-1)?.end();
  };

  it('lets the cue sound whole and begins the next stage\'s piece after it, at once and from its beginning, when the next list is asked for while the cue sounds; the old piece does not come back', () => {
    const all = stage(OLD);
    const { program, started, clock, piece } = all;
    program.playInterlude(CUE);
    clock.now += 3;
    program.playRotation([NEW, BUILDING]);
    expect(ids(started)).toEqual([OLD, CUE]);
    expect(cueOver(all)).toEqual([]);
    expect(ids(started)).toEqual([OLD, CUE, NEW]);
    expect(started[2]?.options).toMatchObject({ loop: false, delay: 0, from: 0 });
    expect(piece.log).toEqual([`stop ${CHANGE_FADE}`]);
    // The building music has its turn after it, and the pause between the two is kept.
    next(all);
    expect(started[3]).toMatchObject({ id: BUILDING, options: { delay: PAUSE } });
  });

  it('begins the next stage\'s piece after the cue too when the next list is asked for in the moment before the cue, a breath later: it is taken back before its first note and still owes the breath it was begun with', () => {
    const all = stage(OLD);
    const { program, started, piece } = all;
    program.playRotation([NEW, BUILDING]);
    program.playInterlude(CUE);
    expect(ids(started)).toEqual([OLD, NEW, CUE]);
    // It was begun behind the old piece's fade and is stopped in the same moment: it has not sounded.
    expect(started[1]?.options.delay).toBeGreaterThan(0);
    expect(started[1]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(piece.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(cueOver(all)).toEqual([]);
    expect(ids(started)).toEqual([OLD, NEW, CUE, NEW]);
    expect(started[3]?.options.from ?? 0).toBe(0);
    expect(started[3]?.options.delay).toBeCloseTo(BREATH, 6);
    next(all);
    expect(started[4]).toMatchObject({ id: BUILDING, options: { delay: PAUSE } });
  });

  it('brings the old piece back at its bar when the next list is asked for only after the cue has rung out, and makes it give way then', () => {
    const all = stage(OLD);
    const { program, started, clock } = all;
    program.playInterlude(CUE);
    cueOver(all);
    expect(started[2]).toMatchObject({ id: OLD, options: { from: 8 } });
    (started[2] as Started).heard = true;
    clock.now += 1;
    program.playRotation([NEW, BUILDING]);
    expect(started[2]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(started[3]?.id).toBe(NEW);
  });

  it.each(['while the cue sounds', 'before the cue'] as const)('lets the building music go on from its bar after the cue when it was the one that sounded, and the next stage\'s piece follow it after the pause: both lists have it (asked %s)', (when) => {
    const all = stage(BUILDING);
    const { program, started } = all;
    if (when === 'before the cue') program.playRotation([NEW, BUILDING]);
    program.playInterlude(CUE);
    if (when === 'while the cue sounds') program.playRotation([NEW, BUILDING]);
    expect(cueOver(all)).toEqual([]);
    expect(ids(started)).toEqual([OLD, BUILDING, CUE, BUILDING]);
    expect(started[3]?.options.from).toBe(8);
    next(all);
    expect(started[4]).toMatchObject({ id: NEW, options: { delay: PAUSE } });
    expect(started[4]?.options.from ?? 0).toBe(0);
  });

  /** The next stage's list, asked for twice: first without the building music and then with it. */
  const twice = (program: ReturnType<typeof stand>['program']): void => {
    program.playRotation([NEW], { pauseMs: 5000 });
    program.playRotation([NEW, BUILDING], { pauseMs: 20_000 });
  };
  /** What was begun after the cue. */
  const afterCue = (started: readonly Started[]): Started[] => started.slice(ids(started).lastIndexOf(CUE) + 1);

  it.each([
    [OLD, 'while the cue sounds'],
    [OLD, 'before the cue'],
    [BUILDING, 'while the cue sounds'],
    [BUILDING, 'before the cue'],
  ] as const)('begins the next stage\'s piece after the cue whichever piece sounded, when the list is asked for twice, first without the building music and then with it (%s sounded, asked %s)', (sounding, when) => {
    const all = stage(sounding);
    const { program, started, clock, piece } = all;
    if (when === 'before the cue') twice(program);
    program.playInterlude(CUE);
    clock.now += 3;
    if (when === 'while the cue sounds') twice(program);
    expect(cueOver(all)).toEqual([]);
    // What sounded faded once, for whichever came first, and is not begun again behind the cue.
    expect(piece.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(ids(afterCue(started))).toEqual([NEW]);
    expect(afterCue(started)[0]?.options.from ?? 0).toBe(0);
    // Asked for while the cue sounds, it follows the cue at once; asked for before, a breath later.
    expect(afterCue(started)[0]?.options.delay ?? 0).toBeCloseTo(when === 'before the cue' ? BREATH : 0, 6);
    // The building music has its turn after it, and the pause that was named with the list that stays is kept.
    next(all);
    expect(started.at(-1)).toMatchObject({ id: BUILDING, options: { delay: 20 } });
    expect(started.at(-1)?.options.from ?? 0).toBe(0);
  });

  it.each([OLD, BUILDING] as const)('gives the next stage\'s piece its turn only after a pause when %s was ringing out as the cue came: a piece that has been heard to its end is followed by the pause of its rotation', (sounding) => {
    const all = stage(sounding);
    const { program, started, clock, piece } = all;
    piece.at = 16.4;
    program.playInterlude(CUE);
    clock.now += 3;
    twice(program);
    expect(cueOver(all)).toEqual([]);
    expect(ids(afterCue(started))).toEqual([NEW]);
    // The pause of the rotation that was playing, not the one named with the next list.
    expect(afterCue(started)[0]?.options).toMatchObject({ delay: PAUSE, from: 0 });
  });

  it.each([OLD, BUILDING] as const)('gives the next stage\'s piece its turn only after a pause too when %s was in its last bar as the cue came and the lists are asked for while the cue sounds: set aside there, the piece counts as heard to its end', (sounding) => {
    const all = stage(sounding);
    const { program, started, clock, piece } = all;
    // In its last bar, which begins at 12.
    piece.at = 13;
    program.playInterlude(CUE);
    clock.now += 3;
    twice(program);
    expect(cueOver(all)).toEqual([]);
    expect(ids(afterCue(started))).toEqual([NEW]);
    expect(afterCue(started)[0]?.options).toMatchObject({ delay: PAUSE, from: 0 });
  });

  it('does not make the next stage\'s piece wait for a pause when the lists are asked for in the moment before the cue and the old piece was in its last bar: there the old piece gave way to the new list, and the cue set aside a piece that had not sounded', () => {
    const all = stage(OLD);
    const { program, started, piece } = all;
    piece.at = 13;
    twice(program);
    program.playInterlude(CUE);
    expect(piece.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(cueOver(all)).toEqual([]);
    expect(ids(afterCue(started))).toEqual([NEW]);
    expect(afterCue(started)[0]?.options.from ?? 0).toBe(0);
    expect(afterCue(started)[0]?.options.delay).toBeCloseTo(BREATH, 6);
  });

  it.each([[OLD, BUILDING], [BUILDING, OLD]] as const)('waits out what was left of the pause after the cue when the cue fell into the silence after %s, before %s, and begins the next stage\'s piece then', (sounding, other) => {
    const all = stage(sounding);
    const { program, started, clock } = all;
    next(all);
    expect(started.at(-1)).toMatchObject({ id: other, options: { delay: PAUSE } });
    clock.now += 12;
    program.playInterlude(CUE);
    clock.now += 3;
    twice(program);
    expect(cueOver(all)).toEqual([]);
    expect(ids(afterCue(started))).toEqual([NEW]);
    expect(afterCue(started)[0]?.options.from ?? 0).toBe(0);
    expect(afterCue(started)[0]?.options.delay).toBeCloseTo(PAUSE - 12, 6);
  });

  // The lists asked for in the moment before the cue, as a controller does that makes all its calls at once.
  it.each([OLD, BUILDING] as const)('gives the next stage\'s piece its turn only after a pause too when the lists are asked for in the moment before the cue and %s was ringing out: the pause named with the first list, with which the piece was begun', (sounding) => {
    const all = stage(sounding);
    const { program, started, piece } = all;
    piece.at = 16.4;
    twice(program);
    program.playInterlude(CUE);
    expect(cueOver(all)).toEqual([]);
    expect(ids(afterCue(started))).toEqual([NEW]);
    // Five seconds: the first list's pause. Not the pause of the rotation that was playing, and not the second list's.
    expect(afterCue(started)[0]?.options).toMatchObject({ delay: 5, from: 0 });
    next(all);
    expect(started.at(-1)).toMatchObject({ id: BUILDING, options: { delay: 20 } });
  });

  it.each([OLD, BUILDING] as const)('waits out what was left of the pause after %s too when the lists are asked for in the moment before the cue, and begins the next stage\'s piece then', (sounding) => {
    const all = stage(sounding);
    const { program, started, clock } = all;
    next(all);
    clock.now += 12;
    twice(program);
    program.playInterlude(CUE);
    expect(cueOver(all)).toEqual([]);
    expect(ids(afterCue(started))).toEqual([NEW]);
    expect(afterCue(started)[0]?.options.from ?? 0).toBe(0);
    expect(afterCue(started)[0]?.options.delay).toBeCloseTo(PAUSE - 12, 6);
  });

  // The next stage keeps the piece (the entrance after the frame, a deck after a deck): nothing but the cue is asked for.
  const turns = [[OLD, BUILDING], [BUILDING, OLD]] as const;

  it.each(turns)('lets %s go on from its bar after the cue when nothing but the cue is asked for, and %s has its turn after the pause', (sounding, other) => {
    const all = stage(sounding);
    const { program, started } = all;
    program.playInterlude(CUE);
    expect(cueOver(all)).toEqual([]);
    expect(ids(afterCue(started))).toEqual([sounding]);
    expect(afterCue(started)[0]?.options).toMatchObject({ delay: 0, from: 8 });
    next(all);
    expect(started.at(-1)).toMatchObject({ id: other, options: { delay: PAUSE, from: 0 } });
  });

  it.each(turns)('does not begin %s again when it was ringing out as the cue came and nothing but the cue is asked for: %s has its turn after the pause', (sounding, other) => {
    const all = stage(sounding);
    const { program, started, piece } = all;
    piece.at = 16.4;
    program.playInterlude(CUE);
    expect(cueOver(all)).toEqual([]);
    expect(ids(afterCue(started))).toEqual([other]);
    expect(afterCue(started)[0]?.options).toMatchObject({ delay: PAUSE, from: 0 });
  });

  it.each(turns)('does not bring %s back for its last bar when the cue came in it and nothing but the cue is asked for: with fewer seconds of its bars left than a piece comes back for it has been heard, and %s has its turn after the pause (the maintainer\'s choice, 2026-12-07)', (sounding, other) => {
    const all = stage(sounding);
    const { program, started, piece } = all;
    // In its last bar, which begins at 12: four seconds of its bars are left.
    piece.at = 15.7;
    expect(16 - 12).toBeLessThan(LAST);
    program.playInterlude(CUE);
    expect(piece.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(cueOver(all)).toEqual([]);
    expect(ids(afterCue(started))).toEqual([other]);
    expect(afterCue(started)[0]?.options).toMatchObject({ delay: PAUSE, from: 0 });
    // The rotation goes on from there: the piece that was cut short has its next turn after the other one.
    next(all);
    expect(started.at(-1)).toMatchObject({ id: sounding, options: { delay: PAUSE, from: 0 } });
  });

  it.each(turns)('still lets %s go on from its bar after the cue when exactly the seconds are left that a piece comes back for', (sounding, other) => {
    const all = stage(sounding);
    const { program, started, piece } = all;
    // At the end of the bar that begins at 8: eight seconds of its bars are left, counted from that bar line.
    piece.at = 11.9;
    expect(16 - 8).toBe(LAST);
    program.playInterlude(CUE);
    expect(cueOver(all)).toEqual([]);
    expect(ids(afterCue(started))).toEqual([sounding]);
    expect(afterCue(started)[0]?.options).toMatchObject({ delay: 0, from: 8 });
    next(all);
    expect(started.at(-1)).toMatchObject({ id: other, options: { delay: PAUSE, from: 0 } });
  });

  it.each(turns)('waits out what was left of the pause after %s when the cue fell into it and nothing but the cue is asked for, and %s begins then', (sounding, other) => {
    const all = stage(sounding);
    const { program, started, clock } = all;
    next(all);
    clock.now += 12;
    program.playInterlude(CUE);
    expect(cueOver(all)).toEqual([]);
    expect(ids(afterCue(started))).toEqual([other]);
    expect(afterCue(started)[0]?.options.from ?? 0).toBe(0);
    expect(afterCue(started)[0]?.options.delay).toBeCloseTo(PAUSE - 12, 6);
  });

  it('begins the stage\'s piece again from its first note after the cue, still owing the breath it was begun with, when the two lists are asked for with an unchanged piece while the building music sounds: so a controller whose piece stays asks for nothing but the cue', () => {
    const all = stage(BUILDING);
    const { program, started, piece } = all;
    program.playRotation([OLD]);
    program.playRotation([OLD, BUILDING], { pauseMs: 20_000 });
    program.playInterlude(CUE);
    expect(cueOver(all)).toEqual([]);
    // The first list has no building music in it: the building music is let go and does not come back at its bar.
    expect(piece.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(ids(afterCue(started))).toEqual([OLD]);
    expect(afterCue(started)[0]?.options.from ?? 0).toBe(0);
    // The whole breath here, because the lists and the cue come in the same moment.
    expect(afterCue(started)[0]?.options.delay).toBeCloseTo(BREATH, 6);
  });

  it('ends the cue for a hold once its first note has sounded, because the cue as written is shorter than what a hold lets a piece come back for; the next stage\'s piece begins at the release', () => {
    // However far the cue has got, fewer seconds of its bars are left than a held piece needs to come back.
    expect(buildTimeline(STAGE_CHECKED).length).toBeLessThan(LAST);
    const all = stage(OLD);
    const { program, started, clock } = all;
    program.playInterlude(CUE);
    clock.now += 3;
    twice(program);
    const cue = started.at(-1) as Started;
    expect(cue.id).toBe(CUE);
    // The stand-in's pieces are sixteen seconds long: the cue is put where fewer than eight are left.
    cue.heard = true;
    cue.at = 12.5;
    program.hold();
    expect(cue.log).toEqual([`stop ${HOLD_FADE}`]);
    clock.now += 20;
    program.release();
    expect(ids(started).filter((id) => id === CUE)).toHaveLength(1);
    expect(ids(afterCue(started))).toEqual([NEW]);
    expect(afterCue(started)[0]?.options.from ?? 0).toBe(0);
  });
});
