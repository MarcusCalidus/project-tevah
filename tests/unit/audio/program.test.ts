import { describe, expect, it } from 'vitest';
import { BREATH, CHANGE_FADE, PART_GLIDE, createProgram } from '../../../src/audio/engine/program.ts';
import type { Start } from '../../../src/audio/engine/program.ts';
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
  /** The piece rings out by itself. */
  end(): void;
}

/** Instruments that play nothing and remember every piece that was started on them. */
function stand() {
  const started: Started[] = [];
  const start: Start = (id, options) => {
    if (id === 'music.none') return undefined;
    let stopped = false;
    const log: string[] = [];
    const piece: Started = {
      id,
      options,
      log,
      at: options.from ?? 0,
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
      stop: (seconds) => {
        if (stopped) return;
        stopped = true;
        log.push(`stop ${seconds}`);
      },
      get stopped() {
        return stopped;
      },
    };
    return playback;
  };
  const program = createProgram();
  /** The pieces in the order they were started, each with what it was started with. */
  const order = (): string[] => started.map(({ id, options }) => `${id} loop ${options.loop ?? false} delay ${options.delay ?? 0} from ${options.from ?? 0}`);
  return { program, start, started, order };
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

  it('lets the piece before fade, and begins the next after a breath: two pieces never sound together', () => {
    const { program, start, started, order } = stand();
    program.open(start);
    program.playMusic('music.title', { loop: true });
    program.playMusic('music.seasons', { loop: true });
    expect(started[0]?.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(order()[1]).toBe(`music.seasons loop true delay ${BREATH} from 0`);
    // The fade is nearly over when the next piece begins.
    expect(BREATH).toBeGreaterThan(0.6 * CHANGE_FADE);
    expect(BREATH).toBeLessThanOrEqual(CHANGE_FADE);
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
    const { program, start, started } = stand();
    program.open(start);
    program.playMusic('music.title', { loop: true });
    program.stopMusic({ fadeMs: 1500 });
    program.playMusic('music.title', { loop: true });
    program.stopMusic();
    expect(started.map((piece) => piece.log)).toEqual([['stop 1.5'], ['stop 0.25']]);
    // After a stop nothing waits: the next piece begins at once.
    expect(started[1]?.options.delay).toBe(0);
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
    const { program, started, order, seasons } = playing();
    program.playInterlude('music.warning');
    expect(seasons.log).toEqual([`stop ${CHANGE_FADE}`]);
    expect(order()[1]).toBe(`music.warning loop false delay ${BREATH} from 0`);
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
    const { program, started, order } = playing();
    program.playInterlude('music.warning');
    program.playInterlude('music.market');
    expect(started[1]?.log).toEqual([`stop ${CHANGE_FADE}`]);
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

  it('plays nothing in between for an id that names no piece: the music goes on from its bar', () => {
    const { program, order } = playing();
    program.playInterlude('music.none');
    expect(order()[1]).toBe(`music.seasons loop true delay ${BREATH} from 8`);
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
    expect(started[0]?.log).toEqual([`drum 1 ${PART_GLIDE}`, `pipe -2 ${PART_GLIDE}`]);

    // Another piece is not touched by them, and the first has them again when it comes back.
    program.playMusic('music.title');
    expect(started[1]?.options.parts).toEqual({});
    program.playMusic('music.seasons', { loop: true });
    expect(started[2]?.options.parts).toEqual({ drum: 1, voices: 0.5, pipe: 0 });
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
