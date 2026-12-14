import { owned, rtEngine } from '../../sim/index.ts';
import type { RtState, RtStayCost, RtWorship } from '../../sim/index.ts';

/*
 * Step 22k: the three answers of decision 204 (what arranging the evening, taking comfort or switching the rest days on would keep the
 * family from: `rtEngine.eveningCost`, `comfortCost`, `restCost`), as a pure function of a state and a question, and the messages that
 * carry them to the worker (`stay-worker.ts`) and back. This file is the worker's whole program: it imports from `src/sim` only and
 * touches no DOM and no clock, so it runs as well on the main thread (the fallback of `stay-asker.ts`) and in the unit tests.
 */

/** Which answer is asked: the evening with its rotation, comfort, or the rest days. */
export type StayQuestion = { readonly kind: 'evening'; readonly rotation: readonly RtWorship[] } | { readonly kind: 'comfort' } | { readonly kind: 'rest' };

/**
 * An ask, main thread to worker. `key` names the state the answer is asked on; the state itself travels only with the first ask on it
 * (`state`), so that the asks that belong to one state share it, and with it what the engine keeps beside a sealed state (staycost.ts
 * `keptFor`: the play without the stay, played on as far as each answer needs).
 */
export interface StayAsk {
  readonly id: number;
  readonly key: number;
  readonly state?: RtState;
  readonly question: StayQuestion;
}

/** A reply, worker to main thread: the worker is ready (its program has run), an answer to the ask `id`, or the ask failed. */
export type StayReply =
  | { readonly kind: 'ready' }
  | { readonly kind: 'answer'; readonly id: number; readonly answer: RtStayCost | null }
  | { readonly kind: 'failed'; readonly id: number; readonly reason: string };

/** The engine's answer to `question` on `state` (a state the engine sealed keeps its play between the asks on it). */
export function answerStay(state: RtState, question: StayQuestion): RtStayCost | null {
  if (question.kind === 'evening') return rtEngine.eveningCost(state, question.rotation);
  if (question.kind === 'comfort') return rtEngine.comfortCost(state);
  return rtEngine.restCost(state);
}

/** The key of a question, for keeping and for the newest ask winning: the evening by its rotation. */
export function questionKey(question: StayQuestion): string {
  return question.kind === 'evening' ? `evening:${JSON.stringify(question.rotation)}` : question.kind;
}

/**
 * The worker's side as a pure handler: it holds the last state it was sent, sealed (`owned`: a copy that came across a message boundary
 * is a new object, which the engine keeps nothing beside until it is sealed), and answers each ask on it. An ask for a state it does not
 * hold, or one the engine throws on, fails with its reason; the main thread then works the answers out itself.
 */
export function stayHandler(): (ask: StayAsk) => StayReply {
  let held: { readonly key: number; readonly state: RtState } | null = null;
  return (ask) => {
    try {
      if (ask.state !== undefined) held = { key: ask.key, state: owned(ask.state) };
      if (held?.key !== ask.key) return { kind: 'failed', id: ask.id, reason: 'no_state' };
      return { kind: 'answer', id: ask.id, answer: answerStay(held.state, ask.question) };
    } catch (error) {
      return { kind: 'failed', id: ask.id, reason: error instanceof Error ? error.message : String(error) };
    }
  };
}
