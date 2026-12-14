import { afterEach, describe, expect, it, vi } from 'vitest';
import { STAY_ANSWER_LIMIT_MS, consoleWarning, createStayAsker } from '../../../../src/app/rt/stay-asker.ts';
import type { StayAsker, StayMode, StayWorkerPort } from '../../../../src/app/rt/stay-asker.ts';
import { stayHandler } from '../../../../src/app/rt/stay-work.ts';
import type { StayAsk, StayQuestion, StayReply } from '../../../../src/app/rt/stay-work.ts';
import type { RtStayAnswer } from '../../../../src/app/rt/index.ts';
import { rtEngine } from '../../../../src/sim/index.ts';
import type { RtCampaign, RtState } from '../../../../src/sim/index.ts';
import { ACCOUNT } from '../../sim/rt/helpers.ts';
import { restCases } from '../../sim/rt/stay-rest-cases.ts';
import { harness, started } from './helpers.ts';

/*
 * Step 22k: where the answers of decision 204 are worked out (stay-asker.ts) and how the controller keeps them. With a worker (here a
 * stand-in that runs the worker's own handler behind a message boundary: each ask is a structured clone, each reply comes in a later
 * task), off the main thread; without one, or once it has failed, on the main thread, one question to a task, as before. The newest ask
 * of a question wins; the controller keeps one promise per question for the state it was asked on.
 */

const EVENING: StayQuestion = { kind: 'evening', rotation: [ACCOUNT] };
const COMFORT: StayQuestion = { kind: 'comfort' };
const REST: StayQuestion = { kind: 'rest' };

/** A state where rest is neglected in a harvest and an errand is under way (the engine's case rest 12 errand @1230): every answer is worked out. */
let found: RtState | null = null;
function restState(): RtState {
  if (found) return found;
  const named = restCases().find((c) => c.name === 'rest 12 errand @1230');
  if (!named) throw new Error('the engine\'s case is gone');
  found = named.state;
  return found;
}

const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A worker that runs the worker's handler: what it was sent, and whether each ask carried a state. `throws` makes `post` throw. */
function standIn(options: { ready?: boolean; fails?: 'post' | 'reply' | 'error' | 'silent' } = {}): StayWorkerPort & { asks: StayAsk[]; stopped: number } {
  const handle = stayHandler();
  let reply: ((r: StayReply) => void) | null = null;
  let error: ((reason: string) => void) | null = null;
  const port = {
    asks: [] as StayAsk[],
    stopped: 0,
    post(ask: StayAsk) {
      if (options.fails === 'post') throw new Error('DataCloneError');
      port.asks.push(ask);
      const copy = structuredClone(ask);
      if (options.fails === 'silent') return; // a worker that never answers
      setTimeout(() => {
        if (options.fails === 'error') error?.('the worker died');
        else if (options.fails === 'reply') reply?.({ kind: 'failed', id: copy.id, reason: 'thrown' });
        else reply?.(structuredClone(handle(copy)));
      }, 0);
    },
    listen(onReply: (r: StayReply) => void, onError: (reason: string) => void) {
      reply = onReply;
      error = onError;
      if (options.ready !== false) setTimeout(() => onReply({ kind: 'ready' }), 0);
    },
    stop() {
      port.stopped++;
    },
  };
  return port;
}

describe('the answers in a worker', () => {
  it('are the engine\'s; a state is sent once for the asks on it, and again only for another state; the mode says the worker is used', async () => {
    const state = restState();
    const worker = standIn();
    const modes: StayMode[] = [];
    const asker = createStayAsker({ worker, onMode: (mode) => modes.push(mode) });
    expect(asker.mode()).toBe('starting');
    const answers = await Promise.all([asker.ask(state, EVENING), asker.ask(state, COMFORT), asker.ask(state, REST)]);
    expect(answers).toEqual([rtEngine.eveningCost(state, [ACCOUNT]), rtEngine.comfortCost(state), rtEngine.restCost(state)]);
    expect(answers[2]).not.toBeNull();
    expect(asker.mode()).toBe('worker');
    expect(modes).toEqual(['worker']);
    // One at a time, in the order asked, the state with the first only.
    expect(worker.asks.map((a) => [a.question.kind, a.state !== undefined])).toEqual([
      ['evening', true],
      ['comfort', false],
      ['rest', false],
    ]);
    const later = { ...state, tick: state.tick };
    await asker.ask(later, REST);
    expect(worker.asks.at(-1)?.state).toBe(later);
    asker.dispose();
    expect(worker.stopped).toBe(1);
  });

  it('the newest ask of a question wins: an older one still waiting is never worked out, one being worked out is answered dropped', async () => {
    const state = restState();
    const other = { ...state };
    const newest = { ...state };
    const worker = standIn();
    const asker = createStayAsker({ worker });
    const inFlight = asker.ask(state, REST);
    const waiting = asker.ask(other, REST);
    const last = asker.ask(newest, REST);
    expect(await inFlight).toBe('dropped');
    expect(await waiting).toBe('dropped');
    expect(await last).toEqual(rtEngine.restCost(state));
    // Two were worked out: the one in flight and the newest; the one that waited between them never went to the worker.
    expect(worker.asks.map((a) => a.state)).toEqual([state, newest]);
    asker.dispose();
  });

  it('after dispose, every open ask is dropped and nothing more is sent', async () => {
    const worker = standIn();
    const asker = createStayAsker({ worker });
    const open = asker.ask(restState(), REST);
    asker.dispose();
    expect(await open).toBe('dropped');
    expect(await asker.ask(restState(), COMFORT)).toBe('dropped');
    expect(worker.asks).toHaveLength(1);
  });
});

describe('without a worker, or when it fails, on the main thread', () => {
  it('without one: the engine\'s answers, one question to a task (`later`), and an ask overtaken while it waits is not worked out', async () => {
    const state = restState();
    const tasks: (() => void)[] = [];
    const asker = createStayAsker({ later: (run) => tasks.push(run) });
    expect(asker.mode()).toBe('main');
    const given: RtStayAnswer[] = [];
    const evening = asker.ask(state, EVENING).then((a) => given.push(a));
    const rest = asker.ask(state, REST).then((a) => given.push(a));
    // One task at a time: the second waits for the first to be done.
    expect(tasks).toHaveLength(1);
    tasks.shift()?.();
    await evening;
    expect(given).toEqual([rtEngine.eveningCost(state, [ACCOUNT])]);
    expect(tasks).toHaveLength(1);
    tasks.shift()?.();
    await rest;
    expect(given[1]).toEqual(rtEngine.restCost(state));
    // Asked, then overtaken before its task runs: answered dropped without the engine being asked (on a state it would throw on).
    const first = asker.ask({ tick: 3 } as unknown as RtState, COMFORT);
    const second = asker.ask(state, COMFORT);
    tasks.shift()?.();
    expect(await first).toBe('dropped');
    tasks.shift()?.();
    expect(await second).toEqual(rtEngine.comfortCost(state));
    // A question the engine throws on: its promise is rejected, and the next is worked out.
    const thrown = asker.ask({ tick: 3 } as unknown as RtState, REST);
    const after = asker.ask(state, EVENING);
    tasks.shift()?.();
    await expect(thrown).rejects.toThrow();
    tasks.shift()?.();
    expect(await after).toEqual(rtEngine.eveningCost(state, [ACCOUNT]));
  });

  for (const fails of ['post', 'reply', 'error'] as const) {
    it(`a worker that fails (${fails === 'post' ? 'cannot take an ask' : fails === 'reply' ? 'throws on an ask' : 'dies'}): the answers move to the main thread, the same ones, and it is said once`, async () => {
      const state = restState();
      const warned: string[] = [];
      const worker = standIn({ ready: false, fails });
      const asker = createStayAsker({ worker, warn: (reason) => warned.push(reason) });
      const answers = await Promise.all([asker.ask(state, REST), asker.ask(state, COMFORT)]);
      expect(answers).toEqual([rtEngine.restCost(state), rtEngine.comfortCost(state)]);
      expect(await asker.ask({ ...state }, EVENING)).toEqual(rtEngine.eveningCost(state, [ACCOUNT]));
      expect(asker.mode()).toBe('main');
      expect(warned).toHaveLength(1);
      expect(worker.stopped).toBe(1);
      // Nothing more goes to the worker once it has failed.
      expect(worker.asks.length).toBeLessThanOrEqual(1);
      asker.dispose();
    });
  }
});

/** The page's timer, run by hand: what was asked to run after how long, and whether it was cancelled. */
function handTimer(): { after: (ms: number, run: () => void) => () => void; due: { ms: number; run: () => void; cancelled: boolean }[]; fire: () => void } {
  const due: { ms: number; run: () => void; cancelled: boolean }[] = [];
  return {
    due,
    after(ms, run) {
      const timer = { ms, run, cancelled: false };
      due.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    fire() {
      for (const timer of due.splice(0)) if (!timer.cancelled) timer.run();
    },
  };
}

describe('a worker that never answers', () => {
  it('after the limit the answer is worked out on the main thread, and every later one; it is said once; an answer in time stops the limit', async () => {
    const state = restState();
    // In time: the limit is set with the ask and cancelled by the answer.
    const quick = handTimer();
    const answering = createStayAsker({ worker: standIn(), after: quick.after });
    expect(await answering.ask(state, REST)).toEqual(rtEngine.restCost(state));
    expect(quick.due.map((t) => [t.ms, t.cancelled])).toEqual([[STAY_ANSWER_LIMIT_MS, true]]);
    answering.dispose();
    // Never answered: nothing comes until the limit, then the main thread answers.
    const clock = handTimer();
    const tasks: (() => void)[] = [];
    const warned: string[] = [];
    const worker = standIn({ fails: 'silent' });
    const asker = createStayAsker({ worker, after: clock.after, later: (run) => tasks.push(run), warn: (reason) => warned.push(reason) });
    let given: RtStayAnswer | 'none' = 'none';
    const rest = asker.ask(state, REST).then((answer) => (given = answer));
    const comfort = asker.ask(state, COMFORT);
    await nextTask();
    await nextTask();
    expect(given).toBe('none');
    expect(tasks).toHaveLength(0);
    expect(clock.due.map((t) => t.ms)).toEqual([STAY_ANSWER_LIMIT_MS]);
    clock.fire();
    expect(asker.mode()).toBe('main');
    expect(warned).toEqual(['timeout']);
    expect(worker.stopped).toBe(1);
    tasks.shift()?.();
    await rest;
    expect(given).toEqual(rtEngine.restCost(state));
    tasks.shift()?.();
    expect(await comfort).toEqual(rtEngine.comfortCost(state));
    // Only the one ask reached the worker; no further limit is set on the main thread.
    expect(worker.asks).toHaveLength(1);
    expect(clock.due).toHaveLength(0);
    asker.dispose();
  });
});

describe('what the page says when the worker fails', () => {
  afterEach(() => vi.restoreAllMocks());

  it('on the console once, in development only', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const developing of [false, true]) {
      const asker = createStayAsker({ worker: standIn({ ready: false, fails: 'error' }), ...consoleWarning(developing) });
      await asker.ask(restState(), REST);
      await asker.ask(restState(), COMFORT);
      asker.dispose();
      expect(warn, `developing: ${String(developing)}`).toHaveBeenCalledTimes(developing ? 1 : 0);
    }
  });
});

describe('the controller keeps the answers per state', () => {
  /** A stand-in for the asker that counts the asks and answers each when the test says so. */
  function counting(): StayAsker & { asked: { state: RtState; question: StayQuestion; answer: (a: RtStayAnswer) => void }[]; disposed: number } {
    const asker = {
      asked: [] as { state: RtState; question: StayQuestion; answer: (a: RtStayAnswer) => void }[],
      disposed: 0,
      ask(state: RtState, question: StayQuestion) {
        return new Promise<RtStayAnswer>((answer) => asker.asked.push({ state, question, answer }));
      },
      mode: () => 'worker' as const,
      dispose() {
        asker.disposed++;
      },
    };
    return asker;
  }

  it('asks once per question on a state, with the state it stands on; anew for another state; a dropped answer is not kept; dispose stops it', async () => {
    const stay = counting();
    const campaign: RtCampaign = { ...rtEngine.newRtCampaign(12), current: restState() };
    const controller = await started(harness({ testCampaignOverStoredText: campaign, stay }), 12);
    const rest = controller.restCost();
    expect(controller.restCost()).toBe(rest);
    const evening = controller.eveningCost([ACCOUNT]);
    expect(controller.eveningCost([ACCOUNT])).toBe(evening);
    // Another rotation is another question.
    expect(controller.eveningCost([ACCOUNT, ACCOUNT])).not.toBe(evening);
    expect(stay.asked.map((a) => a.question.kind)).toEqual(['rest', 'evening', 'evening']);
    expect(stay.asked.every((a) => a.state === campaign.current)).toBe(true);
    stay.asked[0]?.answer(null);
    expect(await rest).toBeNull();
    // Dropped (a newer ask overtook it): not kept, asked again.
    stay.asked[1]?.answer('dropped');
    expect(await evening).toBe('dropped');
    await nextTask();
    expect(controller.eveningCost([ACCOUNT])).not.toBe(evening);
    expect(stay.asked).toHaveLength(4);
    // A tick later: another state, asked anew.
    await controller.step(1);
    expect(controller.restCost()).not.toBe(rest);
    expect(stay.asked.at(-1)?.state).not.toBe(campaign.current);
    controller.dispose();
    expect(stay.disposed).toBe(1);
  });

  it('without a worker it answers on the main thread what the engine answers', async () => {
    const state = restState();
    const controller = await started(harness({ testCampaignOverStoredText: { ...rtEngine.newRtCampaign(12), current: state } }), 12);
    expect(await controller.restCost()).toEqual(rtEngine.restCost(state));
    controller.dispose();
  });
});
