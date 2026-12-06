import { describe, expect, it } from 'vitest';
import { FAILURES, FAIR, WAIT, createReadiness } from '../../../src/audio/engine/recorded.ts';
import type { Prepared, Recordings } from '../../../src/audio/engine/recorded.ts';
import { buildTimeline } from '../../../src/audio/music/timeline.ts';
import type { Timeline } from '../../../src/audio/music/timeline.ts';

const piece = (id: string): Timeline => buildTimeline({ id, tempo: 60, meter: 4, bars: [{ section: 's', harp: ['G3:4'] }], tail: 1, seed: 1 });
const A = piece('test.a');
const B = piece('test.b');
const C = piece('test.c');
const D = piece('test.d');

/**
 * Recordings that only write down what they are asked, and are as far as the test says. Their bank for a piece
 * is its id in capitals. What is not kept goes back to `idle`, as notes that were given back do.
 */
function recordings() {
  const states = new Map<string, Prepared>();
  const log: string[] = [];
  const of: Recordings<string> = {
    prepare(timeline, urgent) {
      const id = timeline.piece.id;
      log.push(`prepare ${id}${urgent ? ' urgent' : ''}`);
      if ((states.get(id) ?? 'idle') === 'idle') states.set(id, 'preparing');
    },
    state: (id) => states.get(id) ?? 'idle',
    bank: (id) => (states.get(id) === 'ready' ? id.toUpperCase() : undefined),
    keep(ids) {
      log.push(`keep ${ids.join(' ') || 'nothing'}`);
      for (const id of [...states.keys()]) if (!ids.includes(id) && states.get(id) !== 'failed') states.delete(id);
    },
  };
  return { of, log, set: (id: string, state: Prepared) => states.set(id, state) };
}

/** A readiness with a clock that the test moves. */
function desk() {
  const time = { now: 100 };
  const readiness = createReadiness<string>(() => time.now, ['program', 'screen']);
  return { readiness, time };
}

describe('recorded instruments, one piece at a time', () => {
  it('has the synthesized instruments play while there are no recordings, at once and without a wait', () => {
    const { readiness } = desk();
    expect(readiness.state()).toBe('off');
    const turn = readiness.begin(A, false);
    expect(turn.wait).toBe(0);
    expect(turn.settle(false)).toBe('synthesized');
    expect(turn.settle(true)).toBe('synthesized');
  });

  it('has the recorded instruments play a piece that is ready, at once', () => {
    const { readiness } = desk();
    const { of, log, set } = recordings();
    readiness.use(of);
    expect(readiness.state()).toBe('on');
    set('test.a', 'ready');
    const turn = readiness.begin(A, false);
    expect(turn.wait).toBe(0);
    expect(turn.settle(false)).toBe('TEST.A');
    // Nothing had to be asked for: it was there.
    expect(log.filter((line) => line.startsWith('prepare'))).toEqual([]);
  });

  it('asks for a piece that begins without warning before everything else, and lets it wait a moment', () => {
    const { readiness } = desk();
    const { of, log, set } = recordings();
    readiness.use(of);
    const turn = readiness.begin(A, false);
    expect(log).toContain('prepare test.a urgent');
    expect(turn.wait).toBe(WAIT);
    // On their way: no answer yet, however often it is asked.
    expect(turn.settle(false)).toBeUndefined();
    expect(turn.settle(false)).toBeUndefined();
    set('test.a', 'ready');
    expect(turn.settle(false)).toBe('TEST.A');
  });

  it('has the synthesized instruments play a piece whose recordings do not stand when the wait is over, and stays with that answer', () => {
    const { readiness } = desk();
    const { of, set } = recordings();
    readiness.use(of);
    const turn = readiness.begin(A, false);
    expect(turn.settle(false)).toBeUndefined();
    expect(turn.settle(true)).toBe('synthesized');
    // They stand a moment later: too late for this turn. Nothing changes in the middle of a piece.
    set('test.a', 'ready');
    expect(turn.settle(false)).toBe('synthesized');
    expect(turn.settle(true)).toBe('synthesized');
    // The next time the piece begins, they play it.
    expect(readiness.begin(A, false).settle(false)).toBe('TEST.A');
  });

  it('has a piece that goes on in its middle played by what played it before', () => {
    const { readiness } = desk();
    const { of, set } = recordings();
    readiness.use(of);
    // It began too soon for its recordings: the synthesized instruments play it.
    expect(readiness.begin(A, false).settle(true)).toBe('synthesized');
    set('test.a', 'ready');
    // Going on after a silence, it stays with them, though the recordings stand by now.
    const on = readiness.begin(A, true);
    expect(on.wait).toBe(0);
    expect(on.settle(false)).toBe('synthesized');
    // From its top it is a new turn.
    expect(readiness.begin(A, false).settle(false)).toBe('TEST.A');
    // And one that the recorded instruments played goes on with them.
    expect(readiness.begin(A, true).settle(false)).toBe('TEST.A');
  });

  it('keeps a piece that began before there were recordings with the synthesized instruments when it goes on', () => {
    const { readiness } = desk();
    expect(readiness.begin(A, false).settle(false)).toBe('synthesized');
    const { of, set } = recordings();
    readiness.use(of);
    set('test.a', 'ready');
    expect(readiness.begin(A, true).settle(false)).toBe('synthesized');
  });

  it('makes ready ahead what it is told to expect, in the order given, and keeps exactly that', () => {
    const { readiness } = desk();
    const { of, log, set } = recordings();
    readiness.use(of);
    // Nothing is expected yet, so nothing needs to be kept.
    expect(log).toEqual(['keep nothing']);
    log.length = 0;
    readiness.expect('program', [A, B]);
    expect(log).toEqual(['keep test.a test.b', 'prepare test.a', 'prepare test.b']);
    log.length = 0;
    // What a second source expects is kept beside it, and what is on its way already is not asked for again.
    readiness.expect('screen', [C, A]);
    expect(log).toEqual(['keep test.a test.b test.c', 'prepare test.c']);
    // A source that nobody named is not listened to.
    readiness.expect('somebody', [D]);
    expect(log).toHaveLength(2);
    log.length = 0;
    // A source that says something new takes back what it said before: B may be given back.
    set('test.a', 'ready');
    readiness.expect('program', [A]);
    expect(log).toEqual(['keep test.a test.c']);
    log.length = 0;
    readiness.expect('screen', []);
    expect(log).toEqual(['keep test.a']);
  });

  it('remembers what is expected until there are recordings, and asks them for it then: the first source first, whoever spoke first', () => {
    const { readiness } = desk();
    readiness.expect('screen', [B]);
    readiness.expect('program', [A]);
    const { of, log } = recordings();
    readiness.use(of);
    expect(log).toEqual(['keep test.a test.b', 'prepare test.a', 'prepare test.b']);
  });

  it('counts a piece against the recordings when they could not be made ready, and gives them up after three in a row', () => {
    const { readiness } = desk();
    const { of, log, set } = recordings();
    readiness.use(of);
    for (const [index, timeline] of [A, B, C].entries()) {
      expect(readiness.state()).toBe('on');
      set(timeline.piece.id, 'failed');
      const turn = readiness.begin(timeline, false);
      // There is nothing to wait for.
      expect(turn.wait).toBe(0);
      expect(turn.settle(false)).toBe('synthesized');
      expect(index + 1).toBeLessThanOrEqual(FAILURES);
    }
    expect(readiness.state()).toBe('stopped');
    // Everything is given back, and nothing is asked of them any more.
    expect(log.at(-1)).toBe('keep nothing');
    log.length = 0;
    set('test.d', 'ready');
    const turn = readiness.begin(D, false);
    expect(turn.wait).toBe(0);
    expect(turn.settle(false)).toBe('synthesized');
    readiness.expect('program', [D]);
    expect(log).toEqual([]);
  });

  it('counts different pieces: one that fails every time it is asked for does not cost the others their recordings', () => {
    const { readiness } = desk();
    const { of, set } = recordings();
    readiness.use(of);
    set('test.a', 'failed');
    for (let turns = 0; turns < 10; turns++) expect(readiness.begin(A, false).settle(true)).toBe('synthesized');
    expect(readiness.state()).toBe('on');
    // The others are still played by the recorded instruments.
    set('test.b', 'ready');
    expect(readiness.begin(B, false).settle(false)).toBe('TEST.B');
    // Three different pieces in a row are what gives them up: A, C and D, with A as often as one likes.
    set('test.c', 'failed');
    set('test.d', 'failed');
    for (const timeline of [A, C, A, C, A]) readiness.begin(timeline, false).settle(true);
    expect(readiness.state()).toBe('on');
    readiness.begin(D, false).settle(true);
    expect(readiness.state()).toBe('stopped');
  });

  it('counts a piece whose recorded instruments were ready and could not be set up, as if they had never played it', () => {
    const { readiness } = desk();
    const { of, set } = recordings();
    readiness.use(of);
    set('test.a', 'failed');
    set('test.b', 'failed');
    set('test.c', 'ready');
    readiness.begin(A, false).settle(true);
    readiness.begin(B, false).settle(true);
    const turn = readiness.begin(C, false);
    expect(turn.settle(false)).toBe('TEST.C');
    expect(readiness.state()).toBe('on');
    // The player could not set them up. What went against the recordings before still does: this is the third in a row.
    turn.broke();
    expect(turn.settle(false)).toBe('synthesized');
    expect(readiness.state()).toBe('stopped');
  });

  it('has a piece whose recorded instruments broke go on with the synthesized ones, and counts it once', () => {
    const { readiness } = desk();
    const { of, set } = recordings();
    readiness.use(of);
    set('test.a', 'ready');
    const turn = readiness.begin(A, false);
    expect(turn.settle(false)).toBe('TEST.A');
    turn.broke();
    turn.broke();
    turn.broke();
    expect(readiness.state()).toBe('on');
    expect(readiness.begin(A, true).settle(false)).toBe('synthesized');
    // A piece that the synthesized instruments play has nothing that could break.
    const none = desk().readiness.begin(A, false);
    none.broke();
    expect(none.settle(false)).toBe('synthesized');
    // One that still waits has no instruments yet either.
    set('test.b', 'preparing');
    const waiting = readiness.begin(B, false);
    waiting.broke();
    expect(waiting.settle(false)).toBeUndefined();
  });

  it('does not count instruments that broke against other recordings that were handed in meanwhile', () => {
    const { readiness } = desk();
    const first = recordings();
    readiness.use(first.of);
    // Two pieces went against the first recordings, and the third was taken by them.
    first.set('test.a', 'failed');
    first.set('test.b', 'failed');
    first.set('test.c', 'ready');
    readiness.begin(A, false).settle(true);
    readiness.begin(B, false).settle(true);
    const taken = readiness.begin(C, false);
    expect(taken.settle(false)).toBe('TEST.C');
    // Other recordings take their place. What the first ones could not do says nothing about these.
    const second = recordings();
    readiness.use(second.of);
    taken.broke();
    expect(taken.settle(false)).toBe('synthesized');
    expect(readiness.state()).toBe('on');
    // Neither the piece that broke nor the two before it are counted: it takes three of the new ones' own.
    second.set('test.d', 'failed');
    second.set('test.a', 'failed');
    readiness.begin(D, false).settle(true);
    readiness.begin(A, false).settle(true);
    expect(readiness.state()).toBe('on');
    second.set('test.b', 'failed');
    readiness.begin(B, false).settle(true);
    expect(readiness.state()).toBe('stopped');
  });

  it('counts one piece once, however often it is asked', () => {
    const { readiness } = desk();
    const { of, set } = recordings();
    readiness.use(of);
    set('test.a', 'failed');
    const turn = readiness.begin(A, false);
    for (let asked = 0; asked < 10; asked++) expect(turn.settle(true)).toBe('synthesized');
    expect(readiness.state()).toBe('on');
  });

  it('begins the count anew with every piece that the recorded instruments play', () => {
    const { readiness } = desk();
    const { of, set } = recordings();
    readiness.use(of);
    set('test.a', 'failed');
    set('test.b', 'failed');
    set('test.c', 'ready');
    set('test.d', 'failed');
    for (const timeline of [A, B, C, D, A, C, B, D]) readiness.begin(timeline, false).settle(true);
    // Never three in a row: C came between.
    expect(readiness.state()).toBe('on');
    for (const timeline of [A, B]) readiness.begin(timeline, false).settle(true);
    expect(readiness.state()).toBe('stopped');
  });

  it('does not count a piece that was asked for without warning and came too soon', () => {
    const { readiness, time } = desk();
    const { of } = recordings();
    readiness.use(of);
    for (const timeline of [A, B, C, D]) {
      const turn = readiness.begin(timeline, false);
      // A second and a half later the wait is over, and the recordings are not there yet.
      time.now += WAIT;
      expect(turn.settle(true)).toBe('synthesized');
    }
    expect(readiness.state()).toBe('on');
  });

  it('counts a piece whose recordings had been asked for long before and still do not stand', () => {
    const { readiness, time } = desk();
    const { of } = recordings();
    readiness.use(of);
    readiness.expect('screen', [A, B, C]);
    time.now += FAIR - 0.01;
    // Not quite long enough: that is no sign yet.
    expect(readiness.begin(A, false).settle(true)).toBe('synthesized');
    expect(readiness.state()).toBe('on');
    time.now += 0.01;
    for (const timeline of [A, B, C]) expect(readiness.begin(timeline, false).settle(true)).toBe('synthesized');
    expect(readiness.state()).toBe('stopped');
  });

  it('measures how long recordings were asked for from the moment they were asked for again after they were given back', () => {
    const { readiness, time } = desk();
    const { of } = recordings();
    readiness.use(of);
    readiness.expect('screen', [A]);
    time.now += FAIR * 2;
    // Given back, and asked for anew much later: they have had no time at all.
    readiness.expect('screen', []);
    readiness.expect('screen', [A]);
    for (let turns = 0; turns < FAILURES + 1; turns++) expect(readiness.begin(A, false).settle(true)).toBe('synthesized');
    expect(readiness.state()).toBe('on');
  });

  it('does not count a piece that waited when the recordings were taken away under it', () => {
    const { readiness } = desk();
    const first = recordings();
    readiness.use(first.of);
    first.set('test.b', 'failed');
    first.set('test.c', 'failed');
    readiness.begin(B, false).settle(true);
    readiness.begin(C, false).settle(true);
    const waiting = readiness.begin(A, false);
    expect(waiting.settle(false)).toBeUndefined();
    // Other recordings are handed in: the piece that waited is played synthesized, and the new ones begin with a clean count.
    const second = recordings();
    readiness.use(second.of);
    expect(first.log.at(-1)).toBe('keep nothing');
    expect(waiting.settle(false)).toBe('synthesized');
    expect(readiness.state()).toBe('on');
    // Two pieces may still go against the new ones before the third gives them up: the piece that waited was none.
    second.set('test.d', 'failed');
    second.set('test.b', 'failed');
    second.set('test.c', 'failed');
    readiness.begin(D, false).settle(true);
    readiness.begin(B, false).settle(true);
    expect(readiness.state()).toBe('on');
    readiness.begin(C, false).settle(true);
    expect(readiness.state()).toBe('stopped');
  });

  it('begins anew when recordings that were given up are handed in again after nothing', () => {
    const { readiness } = desk();
    const { of, set } = recordings();
    readiness.use(of);
    for (const timeline of [A, B, C]) {
      set(timeline.piece.id, 'failed');
      readiness.begin(timeline, false).settle(true);
    }
    expect(readiness.state()).toBe('stopped');
    // Handing in the same ones changes nothing: they are given up.
    readiness.use(of);
    expect(readiness.state()).toBe('stopped');
    readiness.use(undefined);
    expect(readiness.state()).toBe('off');
    readiness.use(of);
    expect(readiness.state()).toBe('on');
    set('test.d', 'ready');
    expect(readiness.begin(D, false).settle(false)).toBe('TEST.D');
  });

  it('counts recordings that say they are ready and have nothing to play on', () => {
    const { readiness } = desk();
    const broken: Recordings<string> = { prepare: () => undefined, state: () => 'ready', bank: () => undefined, keep: () => undefined };
    readiness.use(broken);
    for (const timeline of [A, B, C]) expect(readiness.begin(timeline, false).settle(false)).toBe('synthesized');
    expect(readiness.state()).toBe('stopped');
  });
});
