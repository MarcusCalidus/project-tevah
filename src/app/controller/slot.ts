import type { ReplaceResult, SaveStores } from './store.ts';

/*
 * The save slot as the controller uses it. The invariant it keeps: a stored campaign text T is
 * replaced or deleted only if this controller wrote T itself or adopted it as the game it plays
 * (`own`), or the player's action carried T's token (`licence`). Every write is a compare and swap
 * against the text the slot knows to be stored, so a text it has not seen is never written over.
 */

/** A short fingerprint of an exact stored text, handed to the player's actions as consent. Not a secret. */
export function tokenOf(text: string): string {
  // Two 32-bit FNV-1a hashes with different offsets, and the length.
  let a = 0x811c9dc5;
  let b = 0x01234567;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x01000193) >>> 0;
  }
  return `${text.length.toString(36)}-${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`;
}

/** How many times a write tries again when it finds the record emptied under it (another tab deleted it). */
const EMPTIED_RETRIES = 2;

/** How long a storage operation may take before it counts as failed (milliseconds). */
export const STORAGE_TIMEOUT_MS = 4000;

/**
 * How many times one save moment's writes are tried again after a write that ran out of time was later rejected (step 28b). One:
 * enough for storage that was slow once (a main thread held up past the limit), and a store that always fails stops there.
 */
const LATE_REJECTED_RETRIES = 1;

/** An operation that did not answer within its time limit: whether it landed is not known. */
class StorageTimeout extends Error {}

/** What an operation answered after its time limit: its value, or that it failed after all (step 28b). */
type LateAnswer<T> = { readonly rejected: false; readonly value: T } | { readonly rejected: true };

/** The operation, or a `StorageTimeout` after `ms`. An answer that comes later, a value or a failure, calls `onLate`. */
function limited<T>(operation: () => Promise<T>, ms: number, onLate?: (answer: LateAnswer<T>) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      reject(new StorageTimeout('storage_timeout'));
    }, ms);
    let pending: Promise<T>;
    try {
      pending = operation();
    } catch (error) {
      clearTimeout(timer);
      reject(error instanceof Error ? error : new Error('storage_failed'));
      return;
    }
    pending.then(
      (value) => {
        clearTimeout(timer);
        if (late) onLate?.({ rejected: false, value });
        else resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        if (late) onLate?.({ rejected: true });
        else reject(error instanceof Error ? error : new Error('storage_failed'));
      },
    );
  });
}

/**
 * Reads, and one write at a time. Only the latest text of each record waits to be written; a write
 * that fails stays waiting and is tried again with the next write of any kind, and after a read
 * (the controller's `settle` follows every read). The plan record is written only beside the
 * campaign text that is the controller's own, in one step with a look at the campaign record.
 *
 * Every operation has a time limit (`timeoutMs`). One that runs out counts as failed, and the record
 * becomes unknown: a write may still land late, so the next operation reads first. A read that then
 * finds the text this controller tried to write, or the text it had before, recognises it as what it
 * was.
 *
 * `onChange` is called whenever what the slot knows, or the outcome of a write, changes.
 */
export function createSlot(stores: SaveStores, onChange: () => void, timeoutMs: number = STORAGE_TIMEOUT_MS, onLate: () => void = () => undefined) {
  /** Whether the last read of the campaign record succeeded (or a write has shown what is stored). */
  let known = false;
  /** The campaign text known to be stored (null: empty). Kept when a read fails, to recognise it later. */
  let text: string | null = null;
  /** The stored text is this controller's own game: it wrote it or adopted it, and may write over it. */
  let own = false;
  /** A stored text that the player's action allowed to be replaced, by its token. */
  let licence: string | null | undefined;
  const waiting: { campaign?: string | null; plan?: string | null } = {};
  let running: Promise<void> | null = null;
  let lastWriteFailed = false;
  /** After a campaign write that ran out of time: the text and its standing from before it (the write may not have landed). */
  let before: { readonly text: string | null; readonly own: boolean; readonly licence: string | null | undefined } | undefined;
  const limit = <T>(operation: () => Promise<T>): Promise<T> => limited(operation, timeoutMs);
  /**
   * The save moments so far (each `schedule` that `onLate` did not ask for: a save, or an action of
   * the player), the retries in this one after a write that was rejected late, and whether `onLate`
   * is being told (step 28b). `onLate`'s own `schedule` is no save moment: it asks again for the game
   * held, in the moment the late write belongs to. Counted, it would make the late answer of another
   * write of that moment still out (one sent by a run that `settle` started between the timeout and the
   * late answer) look as if a newer moment had come: that answer would kick the text already waiting
   * instead of asking for the game held now. Both send the game held, at most a few ticks apart; no
   * test reaches that path.
   */
  let moment = 0;
  let lateRetries = 0;
  let tellingLate = false;
  /**
   * A write with a time limit (step 28b for all but the first sentence). If it answers after the
   * limit that it was written, it may have changed the record after this controller looked again:
   * the record is unknown once more. A late answer that nothing was written (another text was found),
   * or a late failure, leaves `known` as it is: false since the timeout. A late failure may have
   * landed even so: IndexedDB's own limit rejects first and then aborts, and a commit already under
   * way gets past the abort (idb.ts `deadline`). That is safe: no read can succeed between the
   * timeout and the commit, as the transactions on one store run one after the other, so the record
   * stays unknown until a read after the commit, and the retry reads first and finds the text it
   * tried to write, recognised as its own (`learn`).
   *
   * Then the controller is told (it asks to save its game again, which reads first): after a late
   * failure up to LATE_REJECTED_RETRIES times for one save moment. Not where a save moment came after
   * the write began: what the player asked for since (a later save, a delete, a new game, a return to
   * an earlier year) wins, and the late answer schedules nothing over it. What that moment asked for
   * may be waiting with no run to send it (it came while this write ran, and the run ended on this
   * write's timeout, or its own read ran out of time behind this slow write): the late answer starts
   * it (`kick`), reading first where the record is unknown. A run does not start itself again when it
   * ends on a failure: against a store that fails, that would never end.
   */
  const limitWrite = (operation: () => Promise<ReplaceResult>): Promise<ReplaceResult> => {
    const asked = moment;
    return limited(operation, timeoutMs, (answer) => {
      if (!answer.rejected && answer.value.outcome === 'written') known = false;
      if (asked !== moment) {
        onChange();
        kick();
        return;
      }
      if (answer.rejected) {
        if (lateRetries >= LATE_REJECTED_RETRIES) return;
        lateRetries += 1;
      }
      tellingLate = true;
      try {
        onLate();
      } finally {
        tellingLate = false;
      }
    });
  };

  /**
   * What a successful read means. A text that differs from the one last known is nobody's licence
   * and not ours. The very text last known keeps what it was, also after a read that failed in
   * between: if this controller wrote or loaded exactly that text, it is still its own.
   */
  const learn = (found: string | null): void => {
    if (found === text) {
      // As it was (also the text of a write that ran out of time and landed).
    } else if (before && found === before.text) {
      // A write that ran out of time did not land: the text from before it is what it was.
      own = before.own;
      licence = before.licence;
    } else {
      own = false;
      licence = undefined;
    }
    before = undefined;
    known = true;
    text = found;
  };

  /** An operation ran out of time: nothing is known until the next read. */
  const timedOut = (): void => {
    known = false;
    lastWriteFailed = true;
  };

  const writable = (): boolean => known && (text === null || own || licence === text);

  const ensureKnown = async (): Promise<boolean> => {
    if (known) return true;
    try {
      learn(await limit(() => stores.campaign.load()));
      // Storage answers again: whether a write is held back is decided when it is tried.
      lastWriteFailed = false;
      return true;
    } catch {
      return false;
    }
  };

  const writeCampaign = async (): Promise<boolean> => {
    for (let attempt = 0; attempt <= EMPTIED_RETRIES; attempt++) {
      const next = waiting.campaign;
      if (next === undefined) return true;
      if (!writable()) return false;
      let result;
      const expected = text;
      try {
        result = await limitWrite(() => stores.campaign.replace(expected, next));
      } catch (error) {
        if (error instanceof StorageTimeout) {
          // It may land late: if a read then finds `next`, this controller wrote it; if it finds `expected`, nothing changed.
          before = { text: expected, own, licence };
          text = next;
          own = next !== null;
          licence = undefined;
          timedOut();
        } else {
          lastWriteFailed = true;
        }
        return false;
      }
      lastWriteFailed = false;
      licence = undefined;
      if (result.outcome === 'written') {
        text = next;
        own = next !== null;
        if (waiting.campaign === next) delete waiting.campaign;
        return true;
      }
      // Another writer got there first: what it stored is not ours.
      text = result.current;
      own = false;
      if (result.current !== null) return false;
    }
    return false;
  };

  const writePlan = async (): Promise<boolean> => {
    const next = waiting.plan;
    if (next === undefined) return true;
    // Beside the campaign text that is ours, or beside an empty record (the plan of a deleted game is cleared).
    if (!known || !(own || text === null)) return false;
    const ours = text;
    let result;
    try {
      result = await limitWrite(() => stores.replacePlan(ours, next));
    } catch (error) {
      if (error instanceof StorageTimeout) timedOut();
      else lastWriteFailed = true;
      return false;
    }
    lastWriteFailed = false;
    if (result.outcome === 'written') {
      if (waiting.plan === next) delete waiting.plan;
      return true;
    }
    text = result.current;
    own = false;
    licence = undefined;
    if (result.current === null && ours !== null) {
      // Emptied under us (another tab deleted it): our game is written again first.
      if (waiting.campaign === undefined) waiting.campaign = ours;
      return true;
    }
    return false;
  };

  const run = async (): Promise<void> => {
    try {
      for (;;) {
        if (waiting.campaign !== undefined) {
          if (!(await ensureKnown()) || !(await writeCampaign())) break;
        } else if (waiting.plan !== undefined) {
          if (!(await ensureKnown()) || !(await writePlan())) break;
        } else {
          break;
        }
        onChange();
      }
    } finally {
      running = null;
      onChange();
    }
  };

  const flush = async (): Promise<void> => {
    while (running) await running;
  };

  const kick = (): void => {
    if (!running && (waiting.campaign !== undefined || waiting.plan !== undefined)) running = run();
  };

  return {
    /** Whether the record's content is known; the stored text (null: empty); whether it is this controller's own. */
    known: (): boolean => known,
    text: (): string | null => text,
    own: (): boolean => own,
    /** Whether the stored text may be written over now (empty, own, or licensed). */
    writable,
    /** Whether a write is held back because storage did not answer. */
    failed: (): boolean => lastWriteFailed,
    /** The stored text has been licensed by the player's token (a write over it is on its way). */
    licensed: (): boolean => known && text !== null && licence === text,
    /** The controller now plays the stored text as its own game (it was loaded). */
    adopt(): void {
      own = known && text !== null;
    },
    /** The game being played is no longer the stored one (a new game started, or another was loaded). */
    disown(): void {
      own = false;
      licence = undefined;
      before = undefined;
    },
    /** The player's action carried a token: it licenses the stored text if the token names exactly it. */
    license(token: string | undefined): boolean {
      if (!known || text === null || token === undefined || token !== tokenOf(text)) return false;
      licence = text;
      return true;
    },
    /**
     * Reads both records, after any running write. Updates what is known but starts nothing: the
     * controller interprets the read and then calls `settle`.
     */
    async read(): Promise<{ readonly ok: true; readonly plan: string | null } | { readonly ok: false }> {
      await flush();
      try {
        learn(await limit(() => stores.campaign.load()));
      } catch {
        known = false;
        return { ok: false };
      }
      lastWriteFailed = false;
      let plan: string | null = null;
      try {
        plan = await limit(() => stores.plan.load());
      } catch {
        // No plan: the season is planned again.
      }
      return { ok: true, plan };
    },
    /** After a read or a change of consent: what waits is sent if it may be. */
    settle(): void {
      onChange();
      kick();
    },
    /** Asks for writes: a text, or null to remove the record. */
    schedule(writes: { campaign?: string | null; plan?: string | null }): void {
      // A save moment: a write rejected late may be tried again once more.
      if (!tellingLate) {
        moment += 1;
        lateRetries = 0;
      }
      if (writes.campaign !== undefined) waiting.campaign = writes.campaign;
      if (writes.plan !== undefined) waiting.plan = writes.plan;
      kick();
    },
    /** Drops the writes that wait (they belong to a game that is being replaced). */
    discard(): void {
      delete waiting.campaign;
      delete waiting.plan;
      lastWriteFailed = false;
    },
    /** Resolves once no write is running. */
    flush,
  };
}
