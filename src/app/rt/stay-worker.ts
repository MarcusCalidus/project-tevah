import { stayHandler } from './stay-work.ts';
import type { StayAsk, StayReply } from './stay-work.ts';

/*
 * Step 22k: the worker of the three answers of decision 204. The page of the game in real time makes it once, when it starts (`page.ts`),
 * so that this file arrives with the game's own files and nothing is fetched later (CONTRIBUTING section 5). Its program is
 * `stay-work.ts`, which imports from `src/sim` only: no DOM, no clock (tests/unit/app/rt/stay-worker.test.ts holds its imports to that).
 */

/** What this file uses of the worker's global scope (the project's types are the page's, not a worker's). */
interface WorkerScope {
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  postMessage(message: StayReply): void;
}

const scope = globalThis as unknown as WorkerScope;
const handle = stayHandler();
scope.onmessage = (event) => scope.postMessage(handle(event.data as StayAsk));
scope.postMessage({ kind: 'ready' });
