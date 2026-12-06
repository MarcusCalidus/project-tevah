import type { Timeline } from '../music/timeline.ts';

/**
 * Recorded instruments, one piece at a time (decision 115). The recordings of the whole orchestra are too much
 * to keep unpacked, so only the notes that the next piece uses are made ready, and they are given back when the
 * piece is no longer needed. This file decides, for every piece that begins, whether the recorded instruments
 * play it or the synthesized ones. Nothing here touches the Web Audio API.
 *
 * The rule is simple. A piece whose recorded instruments are ready is played by them. One whose instruments are
 * still on their way waits for them a moment, and begins when they stand; if they do not stand by then, the
 * synthesized instruments play it, to its end, also when it goes on after a silence or a piece in between. A
 * piece that the recorded instruments played goes on with them. Only when its notes are not there by then (the
 * recordings were given up or taken away, or the notes were lost and do not stand again within the wait) does a
 * piece change instruments in its middle: there is nothing else it could do.
 *
 * Recordings that cannot keep up are given up for the session, and `state()` says so. A piece counts against
 * them if its recordings could not be made ready or set up at all, or were not ready although they had been
 * asked for long before; a piece that was asked for without warning and came too soon does not. Three different
 * pieces in a row, with none between them that the recorded instruments played, and the synthesized ones play
 * from then on. A piece that fails every time it is asked for is one piece: it does not cost the others their
 * recordings.
 */

/** How far the recorded instruments of one piece are. One that has failed is not tried again in this session. */
export type Prepared = 'idle' | 'preparing' | 'ready' | 'failed';

/**
 * The recorded instruments, as the engine asks for them. `Bank` is what the player sets a piece up with; this
 * file only hands it on. A piece is known by the id of its timeline's piece.
 */
export interface Recordings<Bank> {
  /**
   * Begins to make the recorded instruments of a piece ready: the notes this timeline uses are unpacked. Asked
   * again for a piece that is ready or has failed, it changes nothing. `urgent`: the piece is about to begin, so
   * it goes before everything that was asked for ahead, also if it was on its way already.
   */
  prepare(timeline: Timeline, urgent: boolean): void;
  state(id: string): Prepared;
  /** What the player sets the piece up with, once it is ready. */
  bank(id: string): Bank | undefined;
  /**
   * The pieces whose notes are still needed. Everything else may be given back to the memory, at this call and
   * only then: a piece that was asked for a moment ago is named in the next call. What a piece that is playing
   * was set up with goes on sounding, whatever is given back.
   */
  keep(ids: readonly string[]): void;
}

/**
 * Whether recorded instruments are in use: `off`, there are none; `on`; `stopped`, they were given up in this
 * session because they could not keep up.
 */
export type RecordedState = 'off' | 'on' | 'stopped';

/** Seconds by which the first bar of a piece is put off at most while its recorded instruments are on their way. */
export const WAIT = 1.5;
/** Different pieces in a row that count against the recordings before they are given up. */
export const FAILURES = 3;
/**
 * Seconds after which recordings that were asked for should stand. A piece that is not ready after that long
 * counts against them; one that was asked for more lately was only too soon.
 */
export const FAIR = 20;

/** One piece that is about to begin. */
export interface Turn<Bank> {
  /** Seconds its first bar may be put off while the recorded instruments are on their way. 0 if nothing is waited for. */
  readonly wait: number;
  /**
   * Which instruments play it: the bank of the recorded ones, `synthesized`, or nothing yet while the recorded
   * ones are on their way. With `now` it answers for good: the wait is over. What it has answered once, it
   * answers again.
   */
  settle(now: boolean): Bank | 'synthesized' | undefined;
  /**
   * The recorded instruments it was answered with could not be set up: the synthesized ones play it after all,
   * and that goes against the recordings.
   */
  broke(): void;
}

export interface Readiness<Bank> {
  /** The recordings to ask from now on, or none. Giving recordings begins a new count of what goes against them. */
  use(recordings: Recordings<Bank> | undefined): void;
  /**
   * What may be played soon, as one source knows it (the program: what plays, what waits and what comes next in
   * a rotation; a screen: what its buttons can ask for). It takes the place of what that source said before.
   * These pieces are made ready ahead, in this order, and their notes are kept; the notes of every other piece
   * are given back. A source that was not named when this was made is not listened to.
   */
  expect(who: string, timelines: readonly Timeline[]): void;
  /**
   * A piece is about to be started. `goesOn`: it goes on in its middle, after a silence or a piece in between.
   * One that the synthesized instruments began stays with them. One that the recorded instruments played is
   * asked for again, and goes on with them if its notes are still there.
   */
  begin(timeline: Timeline, goesOn: boolean): Turn<Bank>;
  state(): RecordedState;
}

/**
 * `clock` tells the seconds that have passed, from any beginning: how long recordings have been asked for is
 * measured by it. `sources` names who may say what is expected, the one whose pieces are needed soonest first.
 */
export function createReadiness<Bank>(clock: () => number, sources: readonly string[]): Readiness<Bank> {
  let recordings: Recordings<Bank> | undefined;
  let stopped = false;
  /** The pieces that went against the recordings since a piece was last played by them. */
  let against = new Set<string>();
  const expected = new Map<string, readonly Timeline[]>(sources.map((who) => [who, []]));
  /** What plays each piece in the turn it is in, or played it in its last. */
  const kinds = new Map<string, 'recorded' | 'synthesized'>();
  /** When the recordings of each piece were asked for, as long as they are on their way or there. */
  const since = new Map<string, number>();

  const inUse = (): Recordings<Bank> | undefined => (stopped ? undefined : recordings);

  /** Asks for the recordings of a piece, and notes the moment if they were not asked for before. */
  const ask = (using: Recordings<Bank>, timeline: Timeline, urgent: boolean): void => {
    const id = timeline.piece.id;
    if (using.state(id) === 'idle') since.set(id, clock());
    using.prepare(timeline, urgent);
  };

  /** Tells the recordings what is needed, and has what is not ready yet made ready. */
  const refresh = (): void => {
    const using = inUse();
    if (!using) return;
    const wanted = [...expected.values()].flat();
    using.keep([...new Set(wanted.map((timeline) => timeline.piece.id))]);
    for (const timeline of wanted) {
      if (using.state(timeline.piece.id) === 'idle') ask(using, timeline, false);
    }
  };

  const synthesized: Turn<Bank> = { wait: 0, settle: () => 'synthesized', broke: () => undefined };

  return {
    use(next) {
      if (next === recordings) return;
      recordings?.keep([]);
      recordings = next;
      stopped = false;
      against = new Set();
      since.clear();
      refresh();
    },
    expect(who, timelines) {
      if (!expected.has(who)) return;
      expected.set(who, timelines);
      refresh();
    },
    begin(timeline, goesOn) {
      const id = timeline.piece.id;
      const using = inUse();
      if (!using || (goesOn && kinds.get(id) === 'synthesized')) {
        kinds.set(id, 'synthesized');
        return synthesized;
      }
      let answer: Bank | 'synthesized' | undefined;
      /** What went against the recordings before this piece was taken by them: for a piece that broke after all. */
      let before: Set<string> | undefined;
      /** The recorded instruments play it. */
      const take = (bank: Bank): Bank => {
        answer = bank;
        kinds.set(id, 'recorded');
        before = against;
        against = new Set();
        return bank;
      };
      /** The synthesized instruments play it. `counts`: that goes against the recordings. */
      const give = (counts: boolean): 'synthesized' => {
        answer = 'synthesized';
        kinds.set(id, 'synthesized');
        if (counts && !stopped && inUse() === using) {
          against.add(id);
          if (against.size >= FAILURES) {
            stopped = true;
            using.keep([]);
          }
        }
        return answer;
      };
      const settle = (now: boolean): Bank | 'synthesized' | undefined => {
        if (answer !== undefined) return answer;
        // The recordings were taken away or given up while it waited: that does not go against them again.
        if (inUse() !== using) return give(false);
        const state = using.state(id);
        if (state === 'ready') {
          const bank = using.bank(id);
          return bank === undefined ? give(true) : take(bank);
        }
        if (state === 'failed') return give(true);
        // Still on their way. When the wait is over, it counts against them only if they had long enough.
        return now ? give(clock() - (since.get(id) ?? clock()) >= FAIR) : undefined;
      };
      const broke = (): void => {
        if (answer === undefined || answer === 'synthesized') return;
        // It was counted as played by them, and was not: what went against them before it still does.
        if (before && inUse() === using) against = new Set([...before, ...against]);
        give(true);
      };
      const state = using.state(id);
      if (state === 'ready' || state === 'failed') return { wait: 0, settle, broke };
      ask(using, timeline, true);
      return { wait: WAIT, settle, broke };
    },
    state() {
      if (!recordings) return 'off';
      return stopped ? 'stopped' : 'on';
    },
  };
}
