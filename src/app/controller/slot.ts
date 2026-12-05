import type { SaveStores } from './store.ts';
import type { SavingStatus } from './types.ts';

/**
 * What the controller knows about the campaign record of the save slot:
 * - `unknown`: no read of it has succeeded yet. Nothing is written to it.
 * - `ours`: it holds `known`, the text this controller last read or wrote (null: empty), and that
 *   text is the controller's to replace. Every write is a compare and swap against `known`.
 * - `foreign`: it holds `known`, a text that is not the controller's to overwrite: an unreadable or
 *   newer save, a save found while another game is played in memory, or what another tab wrote.
 *   Nothing is written to it until the player decides.
 */
export type SlotState = 'unknown' | 'ours' | 'foreign';

/** The result of reading the slot. The plan record is null when it is empty or could not be read. */
export type SlotRead =
  | { readonly kind: 'failed' }
  | { readonly kind: 'empty' }
  | { readonly kind: 'text'; readonly text: string; readonly plan: string | null };

/** How many times a write tries again when it finds the record emptied under it (another tab deleted it). */
const EMPTIED_RETRIES = 2;

/**
 * The save slot as the controller uses it: reads, and one write at a time. Only the latest text of
 * each record waits to be written. A campaign write is a compare and swap: when another writer has
 * changed the record, nothing is written and the record becomes `foreign`. A write that fails stays
 * waiting and is tried again with the next write of any kind, and after a read that finds the
 * record as this controller left it (or empty): `read` learns the record's state, and the
 * controller's `settle` or `setState('ours')` that follows every read sends what waits. The plan
 * record follows the campaign record: it is written only while that is `ours` and has no write
 * waiting.
 *
 * `hasGame` tells whether a campaign is being played; `onSaving` is called when `saving()` changes.
 */
export function createSlot(stores: SaveStores, hasGame: () => boolean, onSaving: () => void) {
  let state: SlotState = 'unknown';
  let known: string | null = null;
  const waiting: { campaign?: string | null; plan?: string | null } = {};
  let running: Promise<void> | null = null;
  let lastWriteFailed = false;
  let saving: SavingStatus = 'unavailable';
  /** The other game's text while in conflict: a new one found is told like a new conflict. */
  let conflictText: string | null | undefined;

  const update = (): void => {
    let next: SavingStatus = 'ok';
    if (state === 'unknown' || lastWriteFailed) next = 'unavailable';
    else if (state === 'foreign' && hasGame()) next = 'conflict';
    const text = next === 'conflict' ? known : undefined;
    if (next === saving && text === conflictText) return;
    saving = next;
    conflictText = text;
    onSaving();
  };

  /** What a successful read of the campaign record means for its state. */
  const learn = (text: string | null): void => {
    if (text === null) state = 'ours';
    else if (!(state === 'ours' && text === known)) state = 'foreign';
    known = text;
  };

  /** Before the campaign record is written: a record whose state is unknown is read first. */
  const campaignWritable = async (): Promise<boolean> => {
    if (state === 'unknown') {
      try {
        learn(await stores.campaign.load());
        lastWriteFailed = false;
      } catch {
        lastWriteFailed = true;
        return false;
      }
    }
    return state === 'ours';
  };

  const writeCampaign = async (): Promise<boolean> => {
    for (let attempt = 0; attempt <= EMPTIED_RETRIES; attempt++) {
      const text = waiting.campaign;
      if (text === undefined) return true;
      let result;
      try {
        result = await stores.campaign.replace(known, text);
      } catch {
        lastWriteFailed = true;
        return false;
      }
      lastWriteFailed = false;
      if (result.outcome === 'written') {
        known = text;
        if (waiting.campaign === text) delete waiting.campaign;
        return true;
      }
      known = result.current;
      // Emptied under us: no other game is there, so the write is tried against the empty record.
      if (result.current === null) continue;
      state = 'foreign';
      return false;
    }
    state = 'foreign';
    return false;
  };

  /**
   * The plan is written in one step with a look at the campaign record: only beside the campaign
   * text this controller holds as `ours`. Another writer's campaign makes the record `foreign`, as a
   * campaign write would.
   */
  const writePlan = async (): Promise<boolean> => {
    const text = waiting.plan;
    if (text === undefined) return true;
    let result;
    try {
      result = await stores.replacePlan(known, text);
    } catch {
      lastWriteFailed = true;
      return false;
    }
    lastWriteFailed = false;
    if (result.outcome === 'written') {
      if (waiting.plan === text) delete waiting.plan;
      return true;
    }
    if (result.current === null) {
      // Emptied under us (another tab deleted it): no other game is there, so ours is written again first.
      if (waiting.campaign === undefined && known !== null) waiting.campaign = known;
      known = null;
      return true;
    }
    known = result.current;
    state = 'foreign';
    return false;
  };

  const run = async (): Promise<void> => {
    try {
      for (;;) {
        if (waiting.campaign !== undefined) {
          if (!(await campaignWritable()) || !(await writeCampaign())) break;
        } else if (waiting.plan !== undefined) {
          // A plan is written only beside the campaign record this controller holds as its own.
          if (!(await campaignWritable()) || !(await writePlan())) break;
        } else {
          break;
        }
        update();
      }
    } finally {
      running = null;
      update();
    }
  };

  const flush = async (): Promise<void> => {
    while (running) await running;
  };

  const kick = (): void => {
    if (!running && (waiting.campaign !== undefined || waiting.plan !== undefined)) running = run();
  };

  return {
    saving: (): SavingStatus => saving,
    state: (): SlotState => state,
    /** The campaign text last read or written (the other game's while `foreign`). */
    known: (): string | null => known,
    /**
     * Sets the state after the controller has interpreted a read, or on the player's explicit word.
     * `ours` keeps `known`: a replace the player asked for is still a compare and swap against the
     * text that was last read, so that a third writer is noticed.
     */
    setState(next: SlotState): void {
      state = next;
      update();
      if (next === 'ours') kick();
    },
    /** After a read: the saving status is brought up to date and waiting writes go out if the record is ours. */
    settle(): void {
      update();
      if (state === 'ours') kick();
    },
    /** Tells the slot that the game in memory may have started or ended (it changes `conflict`). */
    refresh: update,
    /**
     * Reads both records, after any running write. Updates what is known about the campaign record
     * but starts nothing: the controller interprets the read and then calls `settle` or `setState`.
     */
    async read(): Promise<SlotRead> {
      await flush();
      let text: string | null;
      try {
        text = await stores.campaign.load();
      } catch {
        return { kind: 'failed' };
      }
      // Storage answers: whether a write is still held back is decided when it is tried again (settle).
      lastWriteFailed = false;
      learn(text);
      let plan: string | null = null;
      try {
        plan = await stores.plan.load();
      } catch {
        // No plan: the season is planned again.
      }
      return text === null ? { kind: 'empty' } : { kind: 'text', text, plan };
    },
    /** Asks for writes: a text, or null to remove the record. */
    schedule(writes: { campaign?: string | null; plan?: string | null }): void {
      if (writes.campaign !== undefined) waiting.campaign = writes.campaign;
      if (writes.plan !== undefined) waiting.plan = writes.plan;
      update();
      kick();
    },
    /** Drops the writes that wait (they belong to a campaign that is being replaced). */
    discard(): void {
      delete waiting.campaign;
      delete waiting.plan;
      lastWriteFailed = false;
      update();
    },
    /** Whether the last write failed (storage did not answer). */
    failed: (): boolean => lastWriteFailed,
    /** Resolves once no write is running. */
    flush,
  };
}
