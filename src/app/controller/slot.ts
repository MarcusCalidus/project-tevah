import type { SaveStores } from './store.ts';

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

/**
 * Reads, and one write at a time. Only the latest text of each record waits to be written; a write
 * that fails stays waiting and is tried again with the next write of any kind, and after a read
 * (the controller's `settle` follows every read). The plan record is written only beside the
 * campaign text that is the controller's own, in one step with a look at the campaign record.
 *
 * `onChange` is called whenever what the slot knows, or the outcome of a write, changes.
 */
export function createSlot(stores: SaveStores, onChange: () => void) {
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

  /**
   * What a successful read means. A text that differs from the one last known is nobody's licence
   * and not ours. The very text last known keeps what it was, also after a read that failed in
   * between: if this controller wrote or loaded exactly that text, it is still its own.
   */
  const learn = (found: string | null): void => {
    if (found !== text) {
      own = false;
      licence = undefined;
    }
    known = true;
    text = found;
  };

  const writable = (): boolean => known && (text === null || own || licence === text);

  const ensureKnown = async (): Promise<boolean> => {
    if (known) return true;
    try {
      learn(await stores.campaign.load());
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
      try {
        result = await stores.campaign.replace(text, next);
      } catch {
        lastWriteFailed = true;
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
      result = await stores.replacePlan(ours, next);
    } catch {
      lastWriteFailed = true;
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
        learn(await stores.campaign.load());
      } catch {
        known = false;
        return { ok: false };
      }
      lastWriteFailed = false;
      let plan: string | null = null;
      try {
        plan = await stores.plan.load();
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
