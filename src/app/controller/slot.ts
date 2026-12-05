import type { SaveStores } from './store.ts';
import type { SavingStatus } from './types.ts';

/**
 * What the controller knows about the campaign record of the save slot:
 * - `unknown`: no read of it has succeeded yet. Nothing is written to it.
 * - `ours`: a read succeeded and found it empty, or found the campaign the controller holds, or
 *   the player said to replace what it found. Writes go to it.
 * - `foreign`: a read succeeded and found a text that is not the controller's to overwrite (an
 *   unreadable or newer save, or a stored campaign while another one is played in memory).
 *   Nothing is written to it until the player replaces or deletes it.
 */
export type SlotState = 'unknown' | 'ours' | 'foreign';

/** The result of reading the slot. The plan record is null when it is empty or could not be read. */
export type SlotRead =
  | { readonly kind: 'failed' }
  | { readonly kind: 'empty' }
  | { readonly kind: 'text'; readonly text: string; readonly plan: string | null };

type RecordName = 'campaign' | 'plan';

/**
 * The save slot as the controller uses it: reads, and one write at a time. Only the latest text of
 * each record is waiting to be written; a write that fails stays waiting and is tried again with
 * the next write of any kind, and when the slot is read successfully again. So a slow write is
 * never overtaken, the last state wins, and the stored campaign does not stay older than the one
 * in memory while writes succeed.
 */
export function createSlot(stores: SaveStores, onSaving: () => void) {
  let campaignState: SlotState = 'unknown';
  /** Whether a read of the plan record has succeeded (its record may then be written). */
  let planRead = false;
  const waiting: { campaign?: string | null; plan?: string | null } = {};
  let running: Promise<void> | null = null;
  let lastWriteFailed = false;
  /** The plan record waits for a read of it that succeeds. */
  let planBlocked = false;
  let saving: SavingStatus = 'unavailable';

  const update = (): void => {
    const blocked =
      campaignState === 'unknown' ||
      lastWriteFailed ||
      planBlocked ||
      (campaignState === 'foreign' && (waiting.campaign !== undefined || waiting.plan !== undefined));
    const next: SavingStatus = blocked ? 'unavailable' : 'ok';
    if (next === saving) return;
    saving = next;
    onSaving();
  };

  /** Before the campaign record is written: a record whose state is unknown is read first. */
  const campaignWritable = async (): Promise<boolean> => {
    if (campaignState === 'unknown') {
      try {
        const text = await stores.campaign.load();
        // A text found now is not the campaign played in memory: it is kept.
        campaignState = text === null ? 'ours' : 'foreign';
      } catch {
        return false;
      }
    }
    return campaignState === 'ours';
  };

  const planWritable = async (): Promise<boolean> => {
    if (!(await campaignWritable())) return false;
    if (!planRead) {
      try {
        await stores.plan.load();
        planRead = true;
      } catch {
        return false;
      }
    }
    return true;
  };

  /** Writes one waiting record. False if it could not be written (it then stays waiting). */
  const writeOne = async (record: RecordName): Promise<boolean> => {
    const text = waiting[record];
    if (text === undefined) return true;
    try {
      await (text === null ? stores[record].clear() : stores[record].save(text));
    } catch {
      lastWriteFailed = true;
      return false;
    }
    lastWriteFailed = false;
    if (waiting[record] === text) delete waiting[record];
    return true;
  };

  const run = async (): Promise<void> => {
    try {
      for (;;) {
        if (waiting.campaign !== undefined) {
          if (!(await campaignWritable()) || !(await writeOne('campaign'))) break;
        } else if (waiting.plan !== undefined) {
          planBlocked = !(await planWritable());
          if (planBlocked || !(await writeOne('plan'))) break;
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
    state: (): SlotState => campaignState,
    /** Sets what is known about the campaign record (after a read the controller has interpreted, or the player's explicit replace). */
    setState(state: SlotState): void {
      campaignState = state;
      update();
      if (state === 'ours') kick();
    },
    /** The player deletes the slot: the plan record may be cleared too. */
    allowPlan(): void {
      planRead = true;
    },
    /** Reads both records. A failed read of the plan record alone is reported as no plan. */
    async read(): Promise<SlotRead> {
      await flush();
      let text: string | null;
      try {
        text = await stores.campaign.load();
      } catch {
        update();
        return { kind: 'failed' };
      }
      let plan: string | null = null;
      try {
        plan = await stores.plan.load();
        planRead = true;
      } catch {
        // The plan record is read again before it is written.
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
      planBlocked = false;
      update();
    },
    /** Resolves once no write is running. */
    flush,
  };
}
