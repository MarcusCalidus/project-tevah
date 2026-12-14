/**
 * Work that is done a little in each frame (step 29d). What a season of a role would bring is asked of the controller (`outlook`) for each
 * row of a list; a list of places can hold fifteen rows and each answer costs a millisecond or more, on a phone several times that. A list
 * is worked through row by row, from the top: the first rows at once, as far as a small budget of time reaches (and always at least one),
 * the rest in the frames that follow, so that opening a panel never holds a frame for long. A new batch for the same owner takes the place of
 * the one before it, and a job whose row is gone is not run. Never on hover alone: it begins when the list is built and goes on by itself.
 */

/** How the batches are timed; a test changes it (a budget of 0 runs one job a slice, `later` can be held and released by hand). */
export const schedule: {
  /** Milliseconds of jobs run in one slice, after the first job. */
  budgetMs: number;
  now: () => number;
  /** Runs `slice` in a later frame. */
  later: (slice: () => void) => void;
} = {
  budgetMs: 4,
  now: () => globalThis.performance.now(),
  later: (slice) => {
    const frame = (globalThis as { requestAnimationFrame?: (callback: () => void) => number }).requestAnimationFrame;
    if (frame) frame(slice);
    else setTimeout(slice, 0);
  },
};

/** A job and whether its row is still there to be written to. */
export interface Job {
  readonly alive: () => boolean;
  readonly run: () => void;
}

const batches = new WeakMap<object, { cancelled: boolean }>();

/** Works through `jobs` in order for `owner` (a new batch for the owner cancels its running one): a slice now, the rest in later frames. */
export function inFrames(owner: object, jobs: readonly Job[]): void {
  const before = batches.get(owner);
  if (before) before.cancelled = true;
  const batch = { cancelled: false };
  batches.set(owner, batch);
  let next = 0;
  const slice = (): void => {
    if (batch.cancelled) return;
    const began = schedule.now();
    while (next < jobs.length) {
      const job = jobs[next++];
      if (job?.alive()) job.run();
      if (next < jobs.length && schedule.now() - began >= schedule.budgetMs) break;
    }
    if (next < jobs.length) schedule.later(slice);
  };
  slice();
}
