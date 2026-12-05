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
}

/** The two records of the one save slot: the campaign, and the plan of the season being planned. */
export interface SaveStores {
  readonly campaign: SaveStore;
  readonly plan: SaveStore;
}

/** A store in memory: for the unit tests and for `?nosave=1`. Optionally starts with a text. */
export function memorySaveStore(initial: string | null = null): SaveStore {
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
  };
}

/** Both records in memory. */
export function memorySaveStores(campaign: string | null = null, plan: string | null = null): SaveStores {
  return { campaign: memorySaveStore(campaign), plan: memorySaveStore(plan) };
}
