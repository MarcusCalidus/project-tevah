import {
  FIXTURES,
  FORMAT_VERSION,
  MEMBERS,
  PREPARE_TOPICS,
  WORSHIP_FORMATS,
  changeDesign,
  checkOrder,
  comfortPossible,
  deserializeCampaign,
  designNeeded,
  emptyPlan,
  endSeason,
  fixtureCampaign,
  forecast,
  isThreatened,
  newCampaign,
  ordersAt,
  pathTo,
  playerView,
  restartSeason,
  restoreYears,
  returnToYear,
  serializeCampaign,
  skillStatus,
  stageStatus,
  talkPossible,
  unityWord,
} from '../../sim/index.ts';
import type { Campaign, Failure, FixtureName, PlayerView, SeasonPlan } from '../../sim/index.ts';
import { canFocus, fitPlan, normalizeOrder, readPlan, serializePlan, withOrders } from './plan.ts';
import { createSlot } from './slot.ts';
import type { SlotRead } from './slot.ts';
import { memorySaveStores } from './store.ts';
import type { SaveStores } from './store.ts';
import { ACTION_TYPES } from './types.ts';
import type { Action, ActionResult, ActionType, Controller, ControllerStatus, LoadNotice, RaisedNotice, Refusal, SavingStatus, SeasonReport } from './types.ts';

export interface ControllerOptions {
  /** Where the save slot lives: IndexedDB in the game, memory in the tests and with `?nosave=1`. */
  readonly stores: SaveStores;
  /**
   * `?seed=`: the seed of the next new campaign that is started without a seed of its own. It
   * never starts a campaign by itself and never replaces one.
   */
  readonly seed?: number;
  /**
   * `?fixture=`: starts from a prepared campaign. It runs on a save slot in memory of its own and
   * neither reads nor writes `stores`.
   */
  readonly fixture?: FixtureName;
  /** Tests only: starts from this campaign as if the player had chosen to replace the slot. */
  readonly campaign?: Campaign;
  /** Gets the error of a listener that throws. Default: thrown again in a microtask, so that it is seen. */
  readonly onListenerError?: (error: unknown) => void;
}

/** Whether a name is one of the simulation's fixtures (for `?fixture=`). */
export function isFixtureName(name: string): name is FixtureName {
  return (FIXTURES as readonly string[]).includes(name);
}

/** What the controller holds. Replaced as a whole by each action that changes something. */
interface Model {
  readonly campaign: Campaign | null;
  readonly plan: SeasonPlan;
  /** The plan of the last season resolved in this session. */
  readonly lastPlan: SeasonPlan | null;
  /** The failure of the last season ended, until the player restarts or returns. */
  readonly failure: Failure | null;
  /** Why a stored save was not loaded. */
  readonly notice: LoadNotice | null;
}

const EMPTY_MODEL: Model = { campaign: null, plan: emptyPlan(), lastPlan: null, failure: null, notice: null };

const EMPTY_REPORT: SeasonReport = Object.freeze({ entries: Object.freeze([]), events: Object.freeze([]), failure: null });

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

type Outcome = { readonly changed: boolean; readonly result: ActionResult };
const OK: ActionResult = Object.freeze({ ok: true });
const done = (changed: boolean): Outcome => ({ changed, result: OK });
const no = (refusal: Refusal, changed = false): Outcome => ({ changed, result: { ok: false, refusal } });

/** Actions that need no campaign. The plan actions, the design and the end of the season need a campaign being played. */
const SLOT_ACTIONS: readonly ActionType[] = Object.freeze(['new_campaign', 'load_save', 'delete_save'] as const);
/** After a failure (section 15). */
const FAILED_ACTIONS: readonly ActionType[] = Object.freeze(['restart_season', 'return_to_year', ...SLOT_ACTIONS]);
/** Once the campaign is complete (section 19). */
const COMPLETE_ACTIONS: readonly ActionType[] = Object.freeze(['return_to_year', ...SLOT_ACTIONS]);

function statusOf(model: Model): ControllerStatus {
  if (!model.campaign) return { kind: 'no_campaign', notice: model.notice };
  if (model.failure) return { kind: 'failed', failure: model.failure.id };
  if (model.campaign.current.complete) return { kind: 'complete' };
  return { kind: 'playing' };
}

/** Whether two models differ in anything a caller can see. */
function differs(a: Model, b: Model): boolean {
  return (
    a.campaign !== b.campaign ||
    a.failure !== b.failure ||
    a.notice !== b.notice ||
    a.lastPlan !== b.lastPlan ||
    JSON.stringify(a.plan) !== JSON.stringify(b.plan)
  );
}

/** The notice for a stored text that `deserializeCampaign` refused. */
function noticeOf(text: string, reason: string): LoadNotice {
  if (reason !== 'unknown_version') return 'save_unreadable';
  try {
    const data: unknown = JSON.parse(text);
    const version = typeof data === 'object' && data !== null ? (data as { formatVersion?: unknown }).formatVersion : undefined;
    return typeof version === 'number' && version > FORMAT_VERSION ? 'save_newer' : 'save_unreadable';
  } catch {
    return 'save_unreadable';
  }
}

/**
 * Makes the controller and reads the save slot (or starts the campaign of `fixture` or
 * `campaign`). Has no DOM: the store is passed in. Adds no randomness and reads no clock.
 */
export async function createController(options: ControllerOptions): Promise<Controller> {
  const listeners = new Set<() => void>();
  const onListenerError =
    options.onListenerError ??
    ((error: unknown) =>
      queueMicrotask(() => {
        throw error;
      }));
  /** Calls every listener; one that throws affects neither the others nor the caller. */
  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        try {
          onListenerError(error);
        } catch {
          // An error handler that throws is not allowed to stop the game either.
        }
      }
    }
  };

  let inAction = false;
  let model: Model = EMPTY_MODEL;
  /** The last notice raised, with a number that grows each time one is raised. */
  let raised: RaisedNotice | null = null;
  // `?fixture=` never touches the player's save.
  const stores = options.fixture !== undefined ? memorySaveStores() : options.stores;
  let lastSaving: SavingStatus = 'unavailable';
  const slot = createSlot(
    stores,
    () => model.campaign !== null,
    () => {
      // A change of the saving status during an action is told once the action is done.
      if (inAction) return;
      noteSaving();
      notify();
    },
  );

  /**
   * The stored text the player has been told about: through the load notice (an unreadable or
   * newer save) or through `save_conflict`. A `replace`, `delete_save` or `keep_this_game` consents
   * to writing over or deleting this text only, never to a text the controller has not told of.
   */
  let announced: string | null | undefined;

  /** Whether the player has been told about what the record holds, so that an explicit action may go over it. */
  const consented = (): boolean => slot.state() !== 'foreign' || slot.known() === announced;

  /**
   * Brings the saving status up to date for the listeners. `save_conflict` is raised each time the
   * slot is found to hold another game the player has not been told about; a state an action passes
   * through on its way is not counted. Returns whether anything changed, and whether a notice was raised.
   */
  function noteSaving(): { changed: boolean; raised: boolean } {
    const saving = slot.saving();
    let told = false;
    if (saving === 'conflict' && slot.known() !== announced) {
      announced = slot.known();
      raised = { id: 'save_conflict', serial: (raised?.serial ?? 0) + 1 };
      told = true;
    }
    const changed = saving !== lastSaving || told;
    lastSaving = saving;
    return { changed, raised: told };
  }

  let hookSeed: number | undefined = options.seed;
  let viewCache: { campaign: Campaign; view: PlayerView } | null = null;

  /** Takes a new model and writes what it asks for. Returns whether anything visible changed. */
  const commit = (next: Model, writes: { campaign?: string | null; plan?: string | null } = {}): boolean => {
    const changed = differs(model, next);
    model = { ...next, plan: deepFreeze(next.plan) };
    slot.refresh();
    if (writes.campaign !== undefined || writes.plan !== undefined) slot.schedule(writes);
    return changed;
  };

  /** A campaign to play from now on, with a plan that fits it; both are written. */
  const play = (campaign: Campaign, plan: SeasonPlan = emptyPlan(), lastPlan: SeasonPlan | null = model.lastPlan): boolean => {
    const fitted = fitPlan(campaign, plan);
    return commit(
      { campaign, plan: fitted, lastPlan, failure: null, notice: null },
      { campaign: serializeCampaign(campaign), plan: serializePlan(campaign, fitted) },
    );
  };

  /** A new plan for the held campaign; only the plan record is written. */
  const setPlan = (campaign: Campaign, plan: SeasonPlan): boolean => commit({ ...model, plan }, { plan: serializePlan(campaign, plan) });

  /**
   * Takes in what a successful read found. A readable campaign is loaded when `load` is true;
   * otherwise, and for a text that cannot be read, the slot holds a save that is not written over.
   * Returns the refusal, if any, and whether the model changed.
   */
  const takeIn = (read: Exclude<SlotRead, { kind: 'failed' }>, load: boolean): Outcome => {
    if (read.kind === 'empty') {
      // No other game is there: a campaign in memory is saved now.
      slot.setState('ours');
      if (model.campaign) return no('no_save');
      return no('no_save', commit({ ...EMPTY_MODEL }));
    }
    const loaded = deserializeCampaign(read.text);
    if (!loaded.ok) {
      const notice = noticeOf(read.text, loaded.reason);
      slot.setState('foreign');
      // An unreadable or newer save never replaces a campaign that is held (the conflict notice tells of it).
      if (model.campaign) return no(notice);
      // Without a campaign, the load notice tells of it.
      announced = read.text;
      return no(notice, commit({ ...EMPTY_MODEL, notice }));
    }
    if (!load) {
      // A save found while another game is played: it is kept, and the player decides (conflict).
      slot.setState('foreign');
      return no('replace_needed');
    }
    // The slot already holds this campaign: nothing is written until it changes.
    slot.discard();
    slot.setState('ours');
    return done(commit({ ...EMPTY_MODEL, campaign: loaded.campaign, plan: readPlan(read.plan, loaded.campaign) }));
  };

  /**
   * Waits for the writes of an action that needs their outcome: ok, `save_conflict` when another
   * writer changed the record first, `save_unreachable` when storage did not answer.
   */
  const outcomeOfWrites = async (changed: boolean): Promise<Outcome> => {
    await slot.flush();
    if (slot.state() === 'foreign') return no('save_conflict', changed);
    if (slot.failed() || slot.state() === 'unknown') return no('save_unreachable', changed);
    return done(changed);
  };

  /** While the campaign record's state is unknown, tries to read it; with no campaign held, a save found is loaded. */
  const learnSlot = async (): Promise<Outcome | null> => {
    if (slot.state() !== 'unknown') return null;
    const read = await slot.read();
    if (read.kind === 'failed') {
      slot.settle();
      return null;
    }
    return takeIn(read, !model.campaign);
  };

  /** Whether the slot holds another game than the one being played (`saving()` is `conflict`). */
  const inConflict = (): boolean => model.campaign !== null && slot.state() === 'foreign';

  const available = (): readonly ActionType[] => {
    const status = statusOf(model);
    let list: readonly ActionType[];
    switch (status.kind) {
      case 'no_campaign':
        return SLOT_ACTIONS;
      case 'failed':
        list = FAILED_ACTIONS;
        break;
      case 'complete':
        list = COMPLETE_ACTIONS;
        break;
      case 'playing':
        list = ACTION_TYPES.filter((type) => type !== 'keep_this_game');
        break;
    }
    // Keeping this game is offered only while the slot holds another one.
    return inConflict() ? [...list, 'keep_this_game'] : list;
  };

  const apply = async (action: Action): Promise<Outcome> => {
    if (!ACTION_TYPES.includes(action.type)) return no('invalid_setting');
    if (action.type === 'keep_this_game' && model.campaign && !inConflict()) return no('no_conflict');
    if (!available().includes(action.type)) {
      const status = statusOf(model);
      if (status.kind === 'no_campaign') return no('no_campaign');
      if (status.kind === 'failed') return no('season_failed');
      return no('campaign_complete');
    }

    switch (action.type) {
      case 'new_campaign': {
        const seed = action.seed ?? hookSeed;
        if (typeof seed !== 'number' || !Number.isFinite(seed)) return no('invalid_seed');
        const learned = await learnSlot();
        const changed = learned?.changed ?? false;
        // A save found and loaded just now was not shown to the player before: `replace` does not cover it.
        if (learned?.result.ok) return no('replace_needed', changed);
        // Nothing needs replacing while the slot is unknown: nothing is written to it then.
        const occupied = model.campaign !== null || slot.state() === 'foreign';
        if (occupied && action.replace !== true) return no('replace_needed', changed);
        // `replace` goes over the stored text only if the player was told of it. Otherwise the new game
        // starts in memory, the record stays another game's, and the conflict is told.
        if (slot.state() === 'foreign' && consented()) slot.setState('ours');
        slot.discard();
        if (action.seed === undefined) hookSeed = undefined;
        return done(play(newCampaign(seed), emptyPlan(), null) || changed);
      }
      case 'load_save': {
        if (model.campaign && action.replace !== true) return no('replace_needed');
        const read = await slot.read();
        if (read.kind === 'failed') {
          slot.settle();
          return no('save_unreachable');
        }
        return takeIn(read, true);
      }
      case 'delete_save': {
        if (slot.state() === 'unknown') {
          const read = await slot.read();
          if (read.kind === 'failed') {
            slot.settle();
            return no('save_unreachable');
          }
          // A save found just now is shown (loaded, or told of) and is not deleted by this action.
          if (read.kind === 'text') return no('save_conflict', takeIn(read, !model.campaign).changed);
          slot.settle();
        }
        // Only a stored text the player was told of is deleted.
        if (!consented()) return no('save_conflict');
        if (slot.state() === 'foreign' && model.campaign) {
          // Another game is stored: it is deleted, and the game in memory is kept and saved in its place.
          const held = model.campaign;
          const plan = model.plan;
          slot.discard();
          slot.setState('ours');
          slot.schedule({ campaign: null });
          await slot.flush();
          if (slot.state() !== 'ours' || slot.failed()) return outcomeOfWrites(false);
          slot.schedule({ campaign: serializeCampaign(held), plan: serializePlan(held, plan) });
          return outcomeOfWrites(false);
        }
        // The stored game is deleted and the campaign ends (a text kept as unreadable is deleted too).
        slot.discard();
        slot.setState('ours');
        slot.schedule({ campaign: null, plan: null });
        const result = await outcomeOfWrites(false);
        if (!result.result.ok) {
          // Not deleted: a game in memory stays, and waits to be saved again.
          const held = model.campaign;
          slot.discard();
          if (held) slot.schedule({ campaign: serializeCampaign(held), plan: serializePlan(held, model.plan) });
          return result;
        }
        return done(commit({ ...EMPTY_MODEL }));
      }
      case 'keep_this_game': {
        const held = model.campaign;
        if (!held) return no('no_campaign');
        if (slot.state() !== 'foreign') return no('no_conflict');
        if (!consented()) return no('save_conflict');
        // The player's word: the game in memory goes over the stored one, compared against the text last read.
        slot.discard();
        slot.setState('ours');
        slot.schedule({ campaign: serializeCampaign(held), plan: serializePlan(held, model.plan) });
        return outcomeOfWrites(false);
      }
    }

    const campaign = model.campaign;
    if (!campaign) return no('no_campaign');
    const plan = model.plan;

    switch (action.type) {
      case 'set_order': {
        if (!MEMBERS.includes(action.member)) return no('unknown_member');
        const order = normalizeOrder(action.order);
        if (!order) return no('invalid_order');
        const check = checkOrder(campaign, action.member, order);
        if (!check.ok) return no(check.reason);
        return done(setPlan(campaign, withOrders(plan, { ...plan.orders, [action.member]: order })));
      }
      case 'clear_order': {
        if (!MEMBERS.includes(action.member)) return no('unknown_member');
        const orders = { ...plan.orders };
        delete orders[action.member];
        return done(setPlan(campaign, withOrders(plan, orders)));
      }
      case 'set_worship': {
        const format = action.format;
        if (format !== 'none' && !WORSHIP_FORMATS.includes(format)) return no('invalid_setting');
        if (action.topic !== null && !PREPARE_TOPICS.includes(action.topic)) return no('invalid_setting');
        return done(setPlan(campaign, { ...plan, worship: format, prepareTopic: format === 'prepare' ? action.topic : null }));
      }
      case 'set_rest':
        if (typeof action.on !== 'boolean') return no('invalid_setting');
        return done(setPlan(campaign, { ...plan, rest: action.on }));
      case 'set_talk':
        if (typeof action.on !== 'boolean') return no('invalid_setting');
        if (action.on && !talkPossible(campaign)) return no('talk_not_possible');
        return done(setPlan(campaign, { ...plan, talk: action.on }));
      case 'set_comfort':
        if (typeof action.on !== 'boolean') return no('invalid_setting');
        if (action.on && !comfortPossible(campaign)) return no('comfort_not_possible');
        return done(setPlan(campaign, { ...plan, comfort: action.on }));
      case 'set_focus':
        if (action.skill !== null && !canFocus(campaign, action.skill)) return no('skill_not_focusable');
        return done(setPlan(campaign, { ...plan, focusSkill: action.skill }));
      case 'set_design': {
        const result = changeDesign(campaign, action.section, action.values);
        if (!result.ok) return no(result.reason);
        // Design changes are saved at once (section 8: they take effect at once).
        return done(play(result.campaign, plan));
      }
      case 'end_season': {
        const result = endSeason(campaign, plan);
        // After a resolved season the plan is cleared; the one just played stays readable as lastPlan().
        if (result.ok) return done(play(result.campaign, emptyPlan(), plan));
        // Section 15: the campaign stays as it was, design changes of this season included. A failure is not saved.
        if ('failure' in result) return done(commit({ ...model, failure: result.failure }));
        return no(result.refusal);
      }
      case 'restart_season': {
        // After a failure: on from the start of the failed season, with its design changes (section 15).
        if (model.failure) return done(play(campaign, plan));
        // By hand: back to the start of the season; design changes made since are discarded. The plan is kept.
        if (campaign.current === campaign.seasonStart) return done(false);
        return done(play(restartSeason(campaign), plan));
      }
      case 'return_to_year': {
        // Returning from the completed campaign discards it: the player says so.
        if (campaign.current.complete && action.replace !== true) return no('replace_needed');
        const back = typeof action.year === 'number' ? returnToYear(campaign, action.year) : null;
        if (!back) return no('no_restore_point');
        return done(play(back));
      }
    }
    return no('invalid_setting');
  };

  let queue: Promise<unknown> = Promise.resolve();

  const dispatch = (action: Action): Promise<ActionResult> => {
    const run = queue.then(async () => {
      inAction = true;
      let outcome: Outcome;
      try {
        outcome = await apply(action);
      } finally {
        inAction = false;
      }
      const saving = noteSaving();
      if (outcome.changed || saving.changed) notify();
      // A game that started while the slot was found to hold another one: ok, and the conflict is told.
      if (outcome.result.ok && saving.raised) return { ok: true, notice: 'save_conflict' } as const;
      return outcome.result;
    });
    queue = run.catch(() => undefined);
    return run;
  };

  // Start: read the slot. A campaign of `fixture` (on its own slot in memory) or `campaign`
  // (tests) is then played; `seed` waits for the next new campaign.
  inAction = true;
  try {
    const read = await slot.read();
    if (read.kind !== 'failed') takeIn(read, true);
    else slot.settle();
    const start = options.fixture !== undefined ? fixtureCampaign(options.fixture) : options.campaign;
    if (start) {
      if (slot.state() === 'foreign') slot.setState('ours');
      slot.discard();
      play(start, emptyPlan(), null);
    }
  } finally {
    inAction = false;
  }
  noteSaving();

  const held = (): Campaign | null => model.campaign;

  return {
    view(): PlayerView | null {
      const campaign = held();
      if (!campaign) return null;
      if (viewCache?.campaign !== campaign) viewCache = { campaign, view: playerView(campaign) };
      return viewCache.view;
    },
    plan: () => model.plan,
    lastPlan: () => (model.lastPlan ? deepFreeze(model.lastPlan) : null),
    report(): SeasonReport {
      if (model.failure) return deepFreeze({ entries: [], events: [], failure: model.failure });
      const campaign = held();
      if (!campaign) return EMPTY_REPORT;
      return deepFreeze({ entries: campaign.current.lastReport, events: campaign.current.lastEvents, failure: null });
    },
    status: () => deepFreeze(statusOf(model)),
    saving: () => slot.saving(),
    lastNotice: () => raised,
    available,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch,
    flush: () => slot.flush(),

    checkOrder: (member, order) => {
      const c = held();
      return c ? checkOrder(c, member, order) : null;
    },
    ordersAt: (member, hex) => {
      const c = held();
      return c ? ordersAt(c, member, hex) : null;
    },
    forecast: () => {
      const c = held();
      return c ? forecast(c, model.plan) : null;
    },
    skillStatus: () => {
      const c = held();
      return c ? skillStatus(c) : null;
    },
    stageStatus: () => {
      const c = held();
      return c ? stageStatus(c) : null;
    },
    designNeeded: () => {
      const c = held();
      return c ? designNeeded(c) : null;
    },
    comfortPossible: () => {
      const c = held();
      return c ? comfortPossible(c) : null;
    },
    talkPossible: () => {
      const c = held();
      return c ? talkPossible(c) : null;
    },
    unityWord: () => {
      const c = held();
      return c ? unityWord(c) : null;
    },
    restoreYears: () => {
      const c = held();
      return c ? restoreYears(c) : null;
    },
    pathTo: (hex) => {
      const c = held();
      return c ? pathTo(c, hex) : null;
    },
    isThreatened: (hex) => {
      const c = held();
      return c ? isThreatened(c, hex) : null;
    },
  };
}
