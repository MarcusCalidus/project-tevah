import type { Engine, RecordedState } from './engine.ts';

/**
 * The seam for recorded instruments (decisions 112, 113 and 115). Today no recording is in the repository, so
 * nothing is fetched and no switch is drawn: this is the place that the next step fills in.
 *
 * What it will do: fetch the bank's files in the background from the start, through a loader's `load` with a
 * relative address (the lint rule `tevah/no-network`), and when they have arrived whole make the object with
 * `createRecordings(index, read, decoder)` and hand it to `audio.useRecorded(it)`; it may do so before the unlock.
 * `read(file)` gives the bytes of one file, a buffer of its own for every call. A phone (decision 113), a player who
 * has switched recorded instruments off, and a visit after a forced reload while recordings were in use never hand
 * anything in, or hand in `undefined`.
 */
export interface Seam {
  /** Starts the background fetch of the bank. A no-op until there is one. */
  start(): void;
  /** Names what the buttons of the screen lead to (the title: the intro), `[]` on leaving. One or two ids at most. */
  prepare(ids: readonly string[]): void;
  /** Whether recorded instruments are in use: read where a switch for them is drawn. */
  state(): RecordedState;
}

export function createSeam(audio: Pick<Engine, 'prepare' | 'recorded'>): Seam {
  return {
    start() {
      // No recordings yet: nothing is fetched and nothing is handed to `audio.useRecorded`.
    },
    prepare: (ids) => audio.prepare(ids),
    state: () => audio.recorded(),
  };
}
