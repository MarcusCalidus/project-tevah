import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stayHandler } from '../../../../src/app/rt/stay-work.ts';
import type { StayAsk, StayQuestion, StayReply } from '../../../../src/app/rt/stay-work.ts';
import type { RtState, RtStayCost } from '../../../../src/sim/index.ts';
import { LONG_PLAY_MS } from '../../sim/rt/helpers.ts';
import { pinnedCases, ROTATIONS } from '../../sim/rt/stay-cases.ts';
import type { PinnedAnswer } from '../../sim/rt/stay-cases.ts';
import { restCases } from '../../sim/rt/stay-rest-cases.ts';
import type { PinnedRest } from '../../sim/rt/stay-rest-cases.ts';

/*
 * Step 22k: the worker of decision 204's answers, as the pure handler it runs (`stayHandler`, stay-work.ts): ask in, answer out, equal to
 * the engine's pinned answers (tests/unit/sim/rt/stay-pinned.json and stay-rest-pinned.json, recorded before this step and untouched by
 * it). Each state crosses as a structured clone, as a message to a worker carries it: a new object, which the handler seals so that the
 * asks that follow on its key share the engine's kept play.
 */

const pinned = JSON.parse(readFileSync(new URL('../../sim/rt/stay-pinned.json', import.meta.url), 'utf8')) as PinnedAnswer[];
const pinnedRest = JSON.parse(readFileSync(new URL('../../sim/rt/stay-rest-pinned.json', import.meta.url), 'utf8')) as PinnedRest[];

/** The answer of a reply, or a failure that names the ask. */
function answerOf(reply: StayReply, what: string): RtStayCost | null {
  if (reply.kind !== 'answer') throw new Error(`${what}: ${JSON.stringify(reply)}`);
  return reply.answer;
}

describe('the worker\'s handler answers what the engine answers', () => {
  it('the evening with each rotation and comfort, for the 92 pinned states, each state sent once with its first ask', { timeout: LONG_PLAY_MS }, () => {
    const handle = stayHandler();
    const cases = pinnedCases();
    expect(cases.map((c) => c.name)).toEqual(pinned.map((p) => p.name));
    let id = 0;
    cases.forEach((c, key) => {
      const want = pinned[key] as PinnedAnswer;
      const text = JSON.stringify(c.state);
      const ask = (question: StayQuestion, state?: RtState): StayReply => handle({ id: ++id, key, question, ...(state ? { state } : {}) });
      // Comfort first, with the state; then the evening on the same key, the state not sent again.
      expect(answerOf(ask({ kind: 'comfort' }, structuredClone(c.state)), c.name), `${c.name}: comfort`).toEqual(want.comfort);
      for (const rotation of ROTATIONS.slice(0, 3)) expect(answerOf(ask({ kind: 'evening', rotation }), c.name), `${c.name}: evening ${JSON.stringify(rotation)}`).toEqual(want.evening);
      expect(answerOf(ask({ kind: 'evening', rotation: ROTATIONS[3] ?? [] }), c.name), `${c.name}: refused`).toBeNull();
      // The state sent is not changed (the handler seals a copy of it).
      expect(JSON.stringify(c.state)).toBe(text);
    });
  });

  it('switching the rest days on, for the 130 pinned states, asked before and after the evening and comfort', { timeout: LONG_PLAY_MS }, () => {
    const handle = stayHandler();
    const cases = restCases();
    expect(cases.map((c) => c.name)).toEqual(pinnedRest.map((p) => p.name));
    let id = 0;
    cases.forEach((c, key) => {
      const want = (pinnedRest[key] as PinnedRest).rest;
      const first = key % 2 === 0;
      const ask = (question: StayQuestion, state?: RtState): StayReply => handle({ id: ++id, key, question, ...(state ? { state } : {}) });
      if (first) expect(answerOf(ask({ kind: 'rest' }, structuredClone(c.state)), c.name), `${c.name}: rest first`).toEqual(want);
      else {
        answerOf(ask({ kind: 'evening', rotation: ROTATIONS[0] ?? [] }, structuredClone(c.state)), c.name);
        answerOf(ask({ kind: 'comfort' }), c.name);
        expect(answerOf(ask({ kind: 'rest' }), c.name), `${c.name}: rest after the evening and comfort`).toEqual(want);
      }
    });
  });

  it('fails an ask for a state it does not hold, and one the engine throws on, with its reason; it holds the last state sent', () => {
    const handle = stayHandler();
    expect(handle({ id: 1, key: 7, question: { kind: 'comfort' } })).toEqual({ kind: 'failed', id: 1, reason: 'no_state' });
    const broken = handle({ id: 2, key: 8, state: { tick: 3 } as unknown as RtState, question: { kind: 'rest' } } satisfies StayAsk);
    expect(broken.kind).toBe('failed');
    expect(broken).toMatchObject({ id: 2 });
    // The key it was last sent is the one it holds: an ask on an older key fails.
    expect(handle({ id: 3, key: 7, question: { kind: 'comfort' } })).toEqual({ kind: 'failed', id: 3, reason: 'no_state' });
  });
});

describe('the worker\'s program belongs to the controller\'s layer and reads only the simulation', () => {
  it('imports from src/sim/index.ts and from its own handler only', () => {
    const importsOf = (file: string): string[] => [...readFileSync(new URL(`../../../../src/app/rt/${file}`, import.meta.url), 'utf8').matchAll(/^import\s[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1] ?? '');
    expect(importsOf('stay-worker.ts')).toEqual(['./stay-work.ts', './stay-work.ts']);
    expect(importsOf('stay-work.ts')).toEqual(['../../sim/index.ts', '../../sim/index.ts']);
  });
});
