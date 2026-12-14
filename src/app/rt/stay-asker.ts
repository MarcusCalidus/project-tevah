import type { RtState, RtStayCost } from '../../sim/index.ts';
import { answerStay, questionKey } from './stay-work.ts';
import type { StayAsk, StayQuestion, StayReply } from './stay-work.ts';
import type { RtStayAnswer } from './types.ts';

/*
 * Step 22k: where the three answers of decision 204 are worked out. With a worker (made when the page of the game in real time starts,
 * `page.ts`), off the main thread; without one, or once it has failed, on the main thread exactly as before, each in a task of its own
 * (`later`). Both behind one asynchronous face, so that nothing else has to know which.
 *
 * One question is worked out at a time, in the order asked. The newest ask of a question wins: an older ask of it that is still waiting is
 * never worked out, and one that is being worked out is answered `dropped`. An ask that waits is otherwise worked out on the state it was
 * asked on, whatever has happened since (while time runs, the interface holds an answer for some seconds: stay.ts decides which answer it
 * still wants). To the worker the state goes once for the asks on it, with a key; the worker holds the last state it was sent, sealed, so
 * that the evening's, comfort's and the rest's answers on one state share the play the engine keeps beside it (staycost.ts `keptFor`).
 */

/** Where the answers are worked out: `starting` (a worker was made and has not said it is ready), `worker`, or `main` (the main thread). */
export type StayMode = 'starting' | 'worker' | 'main';

/** What the asker needs of a worker: the page wraps the browser's `Worker` in it, a test hands in its own. */
export interface StayWorkerPort {
  /** Posts an ask; may throw (a state that cannot be copied, a worker that is gone): the asker then works on without it. */
  post(ask: StayAsk): void;
  /** Hands the worker's replies and its errors (it failed to load, or died) to the asker; called once. */
  listen(onReply: (reply: StayReply) => void, onError: (reason: string) => void): void;
  stop(): void;
}

export interface StayAskerDeps {
  /** The worker, or null: the answers are then worked out on the main thread. */
  readonly worker?: StayWorkerPort | null;
  /** On the main thread: runs one question in a task of its own (the page: after a painted frame). Default: a timer. */
  readonly later?: (run: () => void) => void;
  /** Told once, when the worker fails and the answers move to the main thread (the page: on the console, in development only). */
  readonly warn?: (reason: string) => void;
  /** Told when the mode changes (the page writes it onto its root, for the browser tests). */
  readonly onMode?: (mode: StayMode) => void;
  /** Runs `run` after `ms` real milliseconds and returns a way to cancel it: the limit on a worker's answer. Default: a timer. */
  readonly after?: (ms: number, run: () => void) => () => void;
}

/**
 * How long the worker may take over one answer before it counts as failed, and the main thread works the answers out (real
 * milliseconds). The same as the interface's REASK_MS (src/ui/rt/stay.ts; a unit test keeps them equal): while time runs the interface
 * holds an answer that long, and an answer awaited that long can no longer be vouched for and is taken off the screen. The longest answer
 * measured in step 22k, at sixfold CPU throttling, took 0.7 s; a worker that has not answered after 6 s (loading its file included) is
 * taken to be stuck.
 */
export const STAY_ANSWER_LIMIT_MS = 6000;

export interface StayAsker {
  ask(state: RtState, question: StayQuestion): Promise<RtStayAnswer>;
  mode(): StayMode;
  /** Stops the worker; every ask still open is answered `dropped`, and nothing is worked out after this. */
  dispose(): void;
}

interface Job {
  readonly id: number;
  readonly key: string;
  readonly state: RtState;
  readonly question: StayQuestion;
  readonly resolve: (answer: RtStayAnswer) => void;
  readonly reject: (error: unknown) => void;
  /** A newer ask of the same question came while this one was being worked out. */
  superseded: boolean;
}

/**
 * The page's `warn`: on the console, once (the asker tells it once), and on the development server only (`developing`); a published game
 * says nothing there, and works on as before.
 */
export function consoleWarning(developing: boolean): Pick<StayAskerDeps, 'warn'> {
  return developing ? { warn: (reason) => console.warn(`The worker of the stay's answers failed (${reason}); they are worked out on the main thread.`) } : {};
}

const timer = (run: () => void): void => {
  setTimeout(run, 0);
};

const limitTimer = (ms: number, run: () => void): (() => void) => {
  const id = setTimeout(run, ms);
  return () => clearTimeout(id);
};

export function createStayAsker(deps: StayAskerDeps = {}): StayAsker {
  const later = deps.later ?? timer;
  const after = deps.after ?? limitTimer;
  /** Cancels the limit on the answer the worker is working out now. */
  let stopLimit: (() => void) | null = null;
  const unlimit = (): void => {
    stopLimit?.();
    stopLimit = null;
  };
  let worker: StayWorkerPort | null = deps.worker ?? null;
  let mode: StayMode = worker ? 'starting' : 'main';
  /** The asks not yet worked out, one per question (the newest), in the order asked. */
  const waiting = new Map<string, Job>();
  let current: Job | null = null;
  let disposed = false;
  let ids = 0;
  /** A number for each state asked on, and the one the worker holds now. */
  const stateKeys = new WeakMap<RtState, number>();
  let states = 0;
  let held: number | null = null;

  const setMode = (next: StayMode): void => {
    if (mode === next) return;
    mode = next;
    deps.onMode?.(next);
  };

  const settle = (job: Job, answer: RtStayCost | null): void => {
    unlimit();
    if (current === job) current = null;
    job.resolve(job.superseded ? 'dropped' : answer);
    pump();
  };

  /** Works one ask out on the main thread, in a task of its own; an ask overtaken meanwhile is not worked out. */
  const onMain = (job: Job): void => {
    later(() => {
      if (disposed || current !== job) return;
      if (job.superseded) {
        settle(job, null);
        return;
      }
      let answer: RtStayCost | null;
      try {
        answer = answerStay(job.state, job.question);
      } catch (error) {
        current = null;
        job.reject(error);
        pump();
        return;
      }
      settle(job, answer);
    });
  };

  /** The worker failed (it did not load, died, or could not take an ask): from now on the main thread works the answers out. */
  const fail = (reason: string): void => {
    const gone = worker;
    if (!gone) return;
    unlimit();
    worker = null;
    held = null;
    try {
      gone.stop();
    } catch {
      // A worker that cannot be stopped is left to the page.
    }
    setMode('main');
    deps.warn?.(reason);
    if (current) onMain(current);
    else pump();
  };

  function pump(): void {
    if (disposed || current) return;
    const next = waiting.values().next();
    if (next.done) return;
    const job = next.value;
    waiting.delete(job.key);
    current = job;
    if (!worker) {
      onMain(job);
      return;
    }
    let key = stateKeys.get(job.state);
    if (key === undefined) {
      key = ++states;
      stateKeys.set(job.state, key);
    }
    const ask: StayAsk = held === key ? { id: job.id, key, question: job.question } : { id: job.id, key, state: job.state, question: job.question };
    try {
      worker.post(ask);
      held = key;
      stopLimit = after(STAY_ANSWER_LIMIT_MS, () => {
        stopLimit = null;
        if (!disposed && current === job) fail('timeout');
      });
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  }

  worker?.listen(
    (reply) => {
      if (disposed || !worker) return;
      if (reply.kind === 'ready') {
        setMode('worker');
        return;
      }
      const job = current;
      if (!job || reply.id !== job.id) return;
      if (reply.kind === 'failed') {
        fail(reply.reason);
        return;
      }
      setMode('worker');
      settle(job, reply.answer);
    },
    (reason) => {
      if (!disposed) fail(reason);
    },
  );

  return {
    ask(state, question) {
      if (disposed) return Promise.resolve('dropped');
      const key = questionKey(question);
      return new Promise<RtStayAnswer>((resolve, reject) => {
        const older = waiting.get(key);
        if (older) {
          waiting.delete(key);
          older.resolve('dropped');
        }
        if (current?.key === key) current.superseded = true;
        waiting.set(key, { id: ++ids, key, state, question, resolve, reject, superseded: false });
        pump();
      });
    },
    mode: () => mode,
    dispose() {
      if (disposed) return;
      disposed = true;
      const open = [...(current ? [current] : []), ...waiting.values()];
      current = null;
      waiting.clear();
      unlimit();
      try {
        worker?.stop();
      } catch {
        // As in `fail`.
      }
      worker = null;
      for (const job of open) job.resolve('dropped');
    },
  };
}
