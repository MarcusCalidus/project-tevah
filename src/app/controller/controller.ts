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
  seasonPlan,
  endSeason,
  fixtureCampaign,
  fixturePlan,
  forecast,
  isThreatened,
  newCampaign,
  orderOutlook,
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
  yearOf,
} from '../../sim/index.ts';
import type { Campaign, Failure, FixtureName, PlayerView, SeasonPlan } from '../../sim/index.ts';
import { canFocus, fitPlan, normalizeOrder, readPlan, serializePlan, withOrders } from './plan.ts';
import { STORAGE_TIMEOUT_MS, createSlot, tokenOf } from './slot.ts';
import { memorySaveStores } from './store.ts';
import type { SaveStores } from './store.ts';
import { ACTION_TYPES } from './types.ts';
import type { Action, ActionResult, ActionType, Controller, ControllerStatus, LoadNotice, RaisedNotice, Refusal, SavingStatus, SeasonReport, Stored, StoredKind } from './types.ts';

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
  /**
   * How long one storage operation (a read, a compare and swap, a plan write, a delete) may take
   * before it counts as failed and play goes on in memory. Default STORAGE_TIMEOUT_MS (4 seconds).
   */
  readonly storageTimeoutMs?: number;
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
}

const EMPTY_MODEL: Model = { campaign: null, plan: emptyPlan(), lastPlan: null, failure: null };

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

/** Whether two models differ in anything a caller can see. */
function differs(a: Model, b: Model): boolean {
  return (
    a.campaign !== b.campaign ||
    a.failure !== b.failure ||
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
  // `?fixture=` never touches the player's save.
  const stores = options.fixture !== undefined ? memorySaveStores() : options.stores;
  const slot = createSlot(
    stores,
    () => {
      // A change during an action is told once the action is done.
      if (inAction) return;
      if (observe().changed) notify();
    },
    options.storageTimeoutMs ?? STORAGE_TIMEOUT_MS,
    () => {
      // A write answered, or failed (step 28b), after its time limit: the game being played is saved again (the write reads first).
      const held = model.campaign;
      if (held) slot.schedule({ campaign: serializeCampaign(held), plan: serializePlan(held, model.plan) });
      else slot.settle();
    },
  );

  /** What a stored text is: read once per text. */
  let described: { readonly text: string; readonly kind: Exclude<StoredKind, 'ours'>; readonly turn?: number } | null = null;
  const describe = (text: string): { readonly kind: Exclude<StoredKind, 'ours'>; readonly turn?: number } => {
    if (described?.text !== text) {
      const loaded = deserializeCampaign(text);
      described = loaded.ok
        ? { text, kind: 'readable', turn: loaded.campaign.current.turn }
        : { text, kind: noticeOf(text, loaded.reason) === 'save_newer' ? 'newer' : 'unreadable' };
    }
    return described;
  };

  const storedNow = (): Stored => {
    if (!slot.known()) return { state: 'unknown' };
    const text = slot.text();
    if (text === null) return { state: 'empty' };
    const token = tokenOf(text);
    const { kind, turn } = describe(text);
    const shown: StoredKind = slot.own() ? 'ours' : kind;
    return turn === undefined ? { state: 'present', token, kind: shown } : { state: 'present', token, kind: shown, turn, year: yearOf(turn) };
  };

  /** The notice that holds now: about a stored text that is not the game being played and not yet consented to. */
  const noticeNow = (): { readonly id: RaisedNotice['id']; readonly token: string } | null => {
    const text = slot.known() ? slot.text() : null;
    if (text === null || slot.own() || slot.licensed()) return null;
    const { kind } = describe(text);
    const token = tokenOf(text);
    if (kind === 'readable') return model.campaign ? { id: 'save_conflict', token } : null;
    return { id: kind === 'newer' ? 'save_newer' : 'save_unreadable', token };
  };

  const savingNow = (): SavingStatus => {
    if (!slot.known() || slot.failed()) return 'unavailable';
    if (model.campaign && !slot.writable()) return 'conflict';
    return 'ok';
  };

  let notice: RaisedNotice | null = null;
  let serial = 0;
  let lastSaving: SavingStatus = 'unavailable';
  /** Brings the saving status and the notice up to date. Returns whether either changed, and whether a new notice began. */
  function observe(): { changed: boolean; raised: boolean } {
    const saving = savingNow();
    const next = noticeNow();
    let changed = saving !== lastSaving;
    let raised = false;
    if (next === null) {
      if (notice !== null) changed = true;
      notice = null;
    } else if (notice === null || notice.id !== next.id || notice.token !== next.token) {
      serial += 1;
      notice = { ...next, serial };
      changed = true;
      raised = true;
    }
    lastSaving = saving;
    return { changed, raised };
  }

  let hookSeed: number | undefined = options.seed;
  let viewCache: { campaign: Campaign; view: PlayerView } | null = null;

  /** Takes a new model and writes what it asks for. Returns whether anything visible changed. */
  const commit = (next: Model, writes: { campaign?: string | null; plan?: string | null } = {}): boolean => {
    const changed = differs(model, next);
    model = { ...next, plan: deepFreeze(next.plan) };
    if (writes.campaign !== undefined || writes.plan !== undefined) slot.schedule(writes);
    return changed;
  };

  /** A campaign to play from now on, with a plan that fits it; both are written (if the slot allows). */
  const play = (campaign: Campaign, plan: SeasonPlan = emptyPlan(), lastPlan: SeasonPlan | null = model.lastPlan): boolean => {
    const fitted = fitPlan(campaign, plan);
    return commit(
      { campaign, plan: fitted, lastPlan, failure: null },
      { campaign: serializeCampaign(campaign), plan: serializePlan(campaign, fitted) },
    );
  };

  /** A new plan for the held campaign; only the plan record is written. */
  const setPlan = (campaign: Campaign, plan: SeasonPlan): boolean => commit({ ...model, plan }, { plan: serializePlan(campaign, plan) });

  /** Plays the game stored in the slot (it becomes the controller's own). A refusal if it cannot be read. */
  const loadStored = (planText: string | null): Outcome => {
    const text = slot.text();
    if (text === null) return no('no_save');
    const loaded = deserializeCampaign(text);
    if (!loaded.ok) return no(noticeOf(text, loaded.reason));
    slot.discard();
    const changed = commit({ ...EMPTY_MODEL, campaign: loaded.campaign, plan: readPlan(planText, loaded.campaign) });
    slot.adopt();
    return done(changed);
  };

  /** Waits for the writes of an action and says how they ended: the stored text is `expected`, another one, or storage did not answer. */
  const outcomeOfWrites = async (expected: string | null, changed: boolean): Promise<Outcome> => {
    await slot.flush();
    if (slot.failed() || !slot.known()) return no('save_unreachable', changed);
    if (slot.text() !== expected) return no('save_conflict', changed);
    return done(changed);
  };

  /** While a game is played, the slot holds another text that the player has not consented to replace. */
  const inConflict = (): boolean => model.campaign !== null && slot.known() && !slot.writable();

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
    // Keeping this game is offered only while the slot holds another text.
    return inConflict() ? [...list, 'keep_this_game'] : list;
  };

  const statusOf = (m: Model): ControllerStatus => {
    if (!m.campaign) {
      const n = noticeNow();
      return { kind: 'no_campaign', notice: n && n.id !== 'save_conflict' ? n.id : null };
    }
    if (m.failure) return { kind: 'failed', failure: m.failure.id };
    if (m.campaign.current.complete) return { kind: 'complete' };
    return { kind: 'playing' };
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
        // The game being played is dropped only on the player's word.
        if (model.campaign && action.replace !== true) return no('replace_needed');
        if (!slot.known()) await slot.read();
        // The stored text is written over only if the token names it; otherwise the new game is played
        // in memory, the stored text stays, and the notice tells of it.
        slot.disown();
        slot.license(action.token);
        slot.discard();
        if (action.seed === undefined) hookSeed = undefined;
        play(newCampaign(seed), emptyPlan(), null);
        slot.settle();
        // The result says whether the new game was saved or found another text (a third writer, a stale token).
        await slot.flush();
        return done(true);
      }
      case 'load_save': {
        if (model.campaign && action.replace !== true) return no('replace_needed');
        const read = await slot.read();
        slot.settle();
        if (!read.ok) return no('save_unreachable');
        const outcome = loadStored(read.plan);
        slot.settle();
        return outcome;
      }
      case 'delete_save': {
        if (!slot.known()) {
          const read = await slot.read();
          slot.settle();
          if (!read.ok) return no('save_unreachable');
        }
        if (slot.text() === null) return no('no_save');
        const wasOwn = slot.own();
        // Only the stored text that the token names is deleted.
        if (!slot.license(action.token)) return no('save_conflict');
        slot.discard();
        slot.schedule({ campaign: null, plan: null });
        const outcome = await outcomeOfWrites(null, false);
        const held = model.campaign;
        if (!outcome.result.ok) {
          // Not deleted: the game being played waits to be saved again.
          if (held) slot.schedule({ campaign: serializeCampaign(held), plan: serializePlan(held, model.plan) });
          return outcome;
        }
        // The game being played was the stored one: it ends. Another game was stored: the one being played is saved in its place.
        if (wasOwn || !held) return done(commit({ ...EMPTY_MODEL }));
        slot.schedule({ campaign: serializeCampaign(held), plan: serializePlan(held, model.plan) });
        return outcomeOfWrites(serializeCampaign(held), false);
      }
      case 'keep_this_game': {
        const held = model.campaign;
        if (!held) return no('no_campaign');
        if (!slot.license(action.token)) return no('save_conflict');
        const text = serializeCampaign(held);
        slot.discard();
        slot.schedule({ campaign: text, plan: serializePlan(held, model.plan) });
        return outcomeOfWrites(text, false);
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
        // After a resolved season a new plan begins (section 4): rest kept, and the skill in focus kept
        // until it is learned (decision 123). The one just played stays readable as lastPlan().
        if (result.ok) return done(play(result.campaign, seasonPlan(result.campaign, plan), plan));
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
        const back = typeof action.year === 'number' ? returnToYear(campaign, action.year) : null;
        if (!back) return no('no_restore_point');
        // Returning from the completed campaign writes over the completed game: the token says so.
        if (campaign.current.complete && slot.known() && slot.text() !== null && !slot.license(action.token)) return no('save_conflict');
        // Decision 123 (the lead's reading): the skill in focus now stays, where it can be the focus in that year.
        return done(play(back, seasonPlan(back, plan)));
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
      const seen = observe();
      if (outcome.changed || seen.changed) notify();
      // A new game that started in memory because the stored text was not named by its token: ok, with the notice.
      if (outcome.result.ok && (seen.raised || action.type === 'new_campaign') && notice) return { ok: true, notice: notice.id } as const;
      return outcome.result;
    });
    queue = run.catch(() => undefined);
    return run;
  };

  // Start: read the slot and play a readable game stored there. A campaign of `fixture` (on its own
  // slot in memory) or `campaign` (tests) is then played; `seed` waits for the next new campaign.
  inAction = true;
  try {
    const read = await slot.read();
    if (read.ok) loadStored(read.plan);
    const start = options.fixture !== undefined ? fixtureCampaign(options.fixture) : options.campaign;
    if (start) {
      slot.disown();
      // Tests only: `campaign` starts as if the player had consented to replace what is stored.
      const text = slot.known() ? slot.text() : null;
      if (options.campaign && text !== null) slot.license(tokenOf(text));
      slot.discard();
      // A fixture that comes with a plan for its season opens with it (`stage_end`, `lamech`); every other starts with an empty plan.
      play(start, (options.fixture !== undefined ? fixturePlan(options.fixture) : null) ?? emptyPlan(), null);
    }
    slot.settle();
  } finally {
    inAction = false;
  }
  observe();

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
    saving: () => savingNow(),
    stored: () => deepFreeze(storedNow()),
    notice: () => notice,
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
    outlookAt: (member, order) => {
      const c = held();
      return c ? orderOutlook(c, model.plan, member, order) : null;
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
