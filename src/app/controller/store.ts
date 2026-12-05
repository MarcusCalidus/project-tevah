/**
 * Where the controller keeps the one saved campaign of tier 1 and the plan in the making
 * (CONTRIBUTING section 5, "Saves are a promise"). Each record is one text. A store never reads
 * or changes what it holds: the controller writes `serializeCampaign(campaign)` and reads it back
 * through `deserializeCampaign`, which migrates and validates.
 */
export interface SaveStore {
  /** The stored text, or null when there is none. Rejects when the storage cannot be reached. */
  load(): Promise<string | null>;
  /** Replaces the stored text. Rejects when the storage cannot be written (private mode, quota). */
  save(text: string): Promise<void>;
  /** Removes the stored text. */
  clear(): Promise<void>;
  /**
   * Compare and swap, as one atomic step: if the stored text is `expected` (null: there is none),
   * it becomes `next` (null: it is removed) and the result is `written`. A stored text that is
   * already `next` is `written` too (two writers of the same text are no conflict). Otherwise
   * nothing is written and the result is `changed`, with the text found. Rejects like `save`, and
   * resolves only once the change is stored.
   */
  replace(expected: string | null, next: string | null): Promise<ReplaceResult>;
}

/** The outcome of `SaveStore.replace`. */
export type ReplaceResult = { readonly outcome: 'written' } | { readonly outcome: 'changed'; readonly current: string | null };

/** The two records of the one save slot: the campaign, and the plan of the season being planned. */
export interface SaveStores {
  readonly campaign: SaveStore;
  readonly plan: SaveStore;
  /**
   * One atomic step over both records: if the campaign record holds `campaign` (null: none), the
   * plan record becomes `plan` (null: removed) and the result is `written`; otherwise nothing is
   * written and the result is `changed`, with the campaign text found. So a plan is never written
   * beside a campaign that another writer has put there. Rejects like `save`.
   */
  replacePlan(campaign: string | null, plan: string | null): Promise<ReplaceResult>;
}

/** A store in memory, whose text can also be read and set in one synchronous step. */
export interface MemorySaveStore extends SaveStore {
  peek(): string | null;
  poke(text: string | null): void;
}

/** A store in memory: for the unit tests and for `?nosave=1`. Optionally starts with a text. */
export function memorySaveStore(initial: string | null = null): MemorySaveStore {
  let text = initial;
  return {
    load: () => Promise.resolve(text),
    save: (next: string) => {
      text = next;
      return Promise.resolve();
    },
    clear: () => {
      text = null;
      return Promise.resolve();
    },
    // The comparison and the change happen in one synchronous step: nothing can come between them.
    replace: (expected: string | null, next: string | null): Promise<ReplaceResult> => {
      if (text !== expected && text !== next) return Promise.resolve({ outcome: 'changed', current: text });
      text = next;
      return Promise.resolve({ outcome: 'written' });
    },
    peek: () => text,
    poke: (next: string | null) => {
      text = next;
    },
  };
}

/** Two memory records as one slot; the plan write compares and writes in one synchronous step. */
export function memoryPair(campaign: MemorySaveStore, plan: MemorySaveStore): SaveStores {
  return {
    campaign,
    plan,
    replacePlan: (expected: string | null, next: string | null): Promise<ReplaceResult> => {
      const current = campaign.peek();
      if (current !== expected) return Promise.resolve({ outcome: 'changed', current });
      plan.poke(next);
      return Promise.resolve({ outcome: 'written' });
    },
  };
}

/** Both records in memory. */
export function memorySaveStores(campaign: string | null = null, plan: string | null = null): SaveStores {
  return memoryPair(memorySaveStore(campaign), memorySaveStore(plan));
}
