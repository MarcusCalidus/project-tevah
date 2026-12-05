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
import type { SaveStores } from './store.ts';
import { ACTION_TYPES } from './types.ts';
import type { Action, ActionResult, ActionType, Controller, ControllerStatus, LoadNotice, Refusal, SavingStatus, SeasonReport } from './types.ts';

export interface ControllerOptions {
  /** Where the save slot lives: IndexedDB in the game, memory in the tests and with `?nosave=1`. */
  readonly stores: SaveStores;
  /** `?seed=`: starts a new campaign with this seed instead of the saved one. */
  readonly seed?: number;
  /** `?fixture=`: starts from a prepared campaign instead of the saved one. */
  readonly fixture?: FixtureName;
  /** Starts from this campaign instead of the saved one (tests). */
  readonly campaign?: Campaign;
}

/** Whether a name is one of the simulation's fixtures (for `?fixture=`). */
export function isFixtureName(name: string): name is FixtureName {
  return (FIXTURES as readonly string[]).includes(name);
}

/** What the controller holds. Replaced as a whole by each action that changes something. */
interface Model {
  readonly campaign: Campaign | null;
  readonly plan: SeasonPlan;
  /** The failure of the last season ended, until the player restarts or returns. */
  readonly failure: Failure | null;
  /** Why a stored save was not loaded. */
  readonly notice: LoadNotice | null;
  /** True while the save slot holds a text that could not be read: it is not written until the player says to replace it. */
  readonly kept: boolean;
}

/** Which records to write after an action: a text, or null to remove the record. */
interface Writes {
  campaign?: string | null;
  plan?: string | null;
}

const EMPTY_REPORT: SeasonReport = Object.freeze({ entries: Object.freeze([]), events: Object.freeze([]), failure: null });

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

const refuse = (refusal: Refusal): ActionResult => ({ ok: false, refusal });
const OK: ActionResult = Object.freeze({ ok: true });

/**
 * Writes the save slot one write at a time. A write that is asked for while another runs waits for
 * it, and only the latest text of each record is written: a slow write is never overtaken, and the
 * last state wins.
 */
function createWriter(stores: SaveStores, onSaving: (status: SavingStatus) => void) {
  let wanted: Writes = {};
  let running: Promise<void> | null = null;
  /** Whether the last attempt on each record failed. Saving is `ok` only when neither did. */
  const failed = { campaign: false, plan: false };
  let saving: SavingStatus = 'ok';

  const mark = (record: 'campaign' | 'plan', failure: boolean): void => {
    failed[record] = failure;
    const status: SavingStatus = failed.campaign || failed.plan ? 'unavailable' : 'ok';
    if (status === saving) return;
    saving = status;
    onSaving(status);
  };

  const writeOne = async (record: 'campaign' | 'plan', text: string | null): Promise<void> => {
    try {
      await (text === null ? stores[record].clear() : stores[record].save(text));
      mark(record, false);
    } catch {
      mark(record, true);
    }
  };

  const run = async (): Promise<void> => {
    while (wanted.campaign !== undefined || wanted.plan !== undefined) {
      const batch = wanted;
      wanted = {};
      if (batch.campaign !== undefined) await writeOne('campaign', batch.campaign);
      if (batch.plan !== undefined) await writeOne('plan', batch.plan);
    }
    running = null;
  };

  return {
    saving: (): SavingStatus => saving,
    /** The slot could not be read: neither record is known to be writable until a write succeeds. */
    markUnavailable: (): void => {
      mark('plan', true);
      mark('campaign', true);
    },
    schedule(writes: Writes): void {
      if (writes.campaign !== undefined) wanted.campaign = writes.campaign;
      if (writes.plan !== undefined) wanted.plan = writes.plan;
      if (!running) running = run();
    },
    flush: (): Promise<void> => running ?? Promise.resolve(),
  };
}

/** Actions that need no campaign. The plan actions, the design and the end of the season need a campaign being played. */
const SLOT_ACTIONS: readonly ActionType[] = Object.freeze(['new_campaign', 'load_save', 'delete_save'] as const);
/** After a failure (section 15) and once the campaign is complete (section 19). */
const STOPPED_ACTIONS: readonly ActionType[] = Object.freeze(['restart_season', 'return_to_year', ...SLOT_ACTIONS]);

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
    a.kept !== b.kept ||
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
 * Makes the controller and loads the save slot (or starts the campaign of `seed`, `fixture` or
 * `campaign`). Has no DOM: the store is passed in. Adds no randomness and reads no clock.
 */
export async function createController(options: ControllerOptions): Promise<Controller> {
  const listeners = new Set<() => void>();
  const notify = (): void => {
    let first: unknown = null;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        first ??= error;
      }
    }
    if (first !== null) throw first;
  };

  let inAction = false;
  let savingChanged = false;
  const writer = createWriter(options.stores, () => {
    // A change of the saving status during an action is told with the action's notice.
    if (inAction) savingChanged = true;
    else notify();
  });

  let model: Model = { campaign: null, plan: emptyPlan(), failure: null, notice: null, kept: false };
  let viewCache: { campaign: Campaign; view: PlayerView } | null = null;

  /** Takes a new model, writes what it asks for, and tells the listeners once if anything changed. */
  const commit = (next: Model, writes: Writes = {}): boolean => {
    const changed = differs(model, next);
    model = { ...next, plan: deepFreeze(next.plan) };
    if (!model.kept && (writes.campaign !== undefined || writes.plan !== undefined)) writer.schedule(writes);
    return changed;
  };

  const campaignWrites = (campaign: Campaign, plan: SeasonPlan): Writes => ({
    campaign: serializeCampaign(campaign),
    plan: serializePlan(campaign, plan),
  });

  /** A campaign to play from now on, with a plan that fits it. */
  const play = (campaign: Campaign, plan: SeasonPlan = emptyPlan()): boolean => {
    const fitted = fitPlan(campaign, plan);
    return commit({ campaign, plan: fitted, failure: null, notice: null, kept: false }, campaignWrites(campaign, fitted));
  };

  /** A new plan for the held campaign; only the plan record is written. */
  const setPlan = (plan: SeasonPlan): boolean => {
    const campaign = model.campaign;
    if (!campaign) return false;
    return commit({ ...model, plan }, { plan: serializePlan(campaign, plan) });
  };

  /**
   * Reads the save slot. When it cannot be reached or is empty, a campaign that is being played
   * stays (play goes on in memory); without one, a text kept as unreadable is no longer there.
   */
  const load = async (): Promise<{ changed: boolean; result: ActionResult }> => {
    await writer.flush();
    let campaignText: string | null;
    let planText: string | null;
    try {
      campaignText = await options.stores.campaign.load();
      planText = await options.stores.plan.load();
    } catch {
      writer.markUnavailable();
      return { changed: false, result: refuse('no_save') };
    }
    if (campaignText === null) {
      const changed = model.campaign ? false : commit({ campaign: null, plan: emptyPlan(), failure: null, notice: null, kept: false });
      return { changed, result: refuse('no_save') };
    }
    const loaded = deserializeCampaign(campaignText);
    if (!loaded.ok) {
      const notice = noticeOf(campaignText, loaded.reason);
      const changed = commit({ campaign: null, plan: emptyPlan(), failure: null, notice, kept: true });
      return { changed, result: refuse(notice) };
    }
    const plan = readPlan(planText, loaded.campaign);
    // Nothing is written: the slot already holds this campaign.
    const changed = commit({ campaign: loaded.campaign, plan, failure: null, notice: null, kept: false });
    return { changed, result: OK };
  };

  const available = (): readonly ActionType[] => {
    const status = statusOf(model);
    switch (status.kind) {
      case 'no_campaign':
        return SLOT_ACTIONS;
      case 'failed':
      case 'complete':
        return STOPPED_ACTIONS;
      case 'playing':
        return ACTION_TYPES;
    }
  };

  /** Applies one action. Returns whether anything changed, and the result. */
  const apply = async (action: Action): Promise<{ changed: boolean; result: ActionResult }> => {
    const done = (changed: boolean): { changed: boolean; result: ActionResult } => ({ changed, result: OK });
    const no = (refusal: Refusal): { changed: boolean; result: ActionResult } => ({ changed: false, result: refuse(refusal) });

    if (!ACTION_TYPES.includes(action.type)) return no('invalid_setting');
    if (!available().includes(action.type)) {
      const status = statusOf(model);
      if (status.kind === 'no_campaign') return no('no_campaign');
      if (status.kind === 'failed') return no('season_failed');
      return no('campaign_complete');
    }

    switch (action.type) {
      case 'new_campaign': {
        if (typeof action.seed !== 'number' || !Number.isFinite(action.seed)) return no('invalid_seed');
        if ((model.campaign || model.kept) && action.replace !== true) return no('replace_needed');
        return done(play(newCampaign(action.seed)));
      }
      case 'load_save':
        return load();
      case 'delete_save': {
        const changed = commit({ campaign: null, plan: emptyPlan(), failure: null, notice: null, kept: false }, { campaign: null, plan: null });
        return done(changed);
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
        return done(setPlan(withOrders(plan, { ...plan.orders, [action.member]: order })));
      }
      case 'clear_order': {
        if (!MEMBERS.includes(action.member)) return no('unknown_member');
        const orders = { ...plan.orders };
        delete orders[action.member];
        return done(setPlan(withOrders(plan, orders)));
      }
      case 'set_worship': {
        const format = action.format;
        if (format !== 'none' && !WORSHIP_FORMATS.includes(format)) return no('invalid_setting');
        if (action.topic !== null && !PREPARE_TOPICS.includes(action.topic)) return no('invalid_setting');
        return done(setPlan({ ...plan, worship: format, prepareTopic: format === 'prepare' ? action.topic : null }));
      }
      case 'set_rest':
        if (typeof action.on !== 'boolean') return no('invalid_setting');
        return done(setPlan({ ...plan, rest: action.on }));
      case 'set_talk':
        if (typeof action.on !== 'boolean') return no('invalid_setting');
        if (action.on && !talkPossible(campaign)) return no('talk_not_possible');
        return done(setPlan({ ...plan, talk: action.on }));
      case 'set_comfort':
        if (typeof action.on !== 'boolean') return no('invalid_setting');
        if (action.on && !comfortPossible(campaign)) return no('comfort_not_possible');
        return done(setPlan({ ...plan, comfort: action.on }));
      case 'set_focus':
        if (action.skill !== null && !canFocus(campaign, action.skill)) return no('skill_not_focusable');
        return done(setPlan({ ...plan, focusSkill: action.skill }));
      case 'set_design': {
        const result = changeDesign(campaign, action.section, action.values);
        if (!result.ok) return no(result.reason);
        const next = result.campaign;
        const fitted = fitPlan(next, plan);
        return done(commit({ ...model, campaign: next, plan: fitted }, campaignWrites(next, fitted)));
      }
      case 'end_season': {
        const result = endSeason(campaign, plan);
        if (result.ok) return done(play(result.campaign));
        if ('failure' in result) {
          // Section 15: the campaign stays as it was, design changes of this season included.
          return done(commit({ ...model, failure: result.failure }));
        }
        return no(result.refusal);
      }
      case 'restart_season': {
        if (model.failure) {
          // After a failure: on from the start of the failed season, with its design changes (section 15).
          return done(play(campaign, plan));
        }
        // By hand: back to the start of the season; design changes made since are discarded.
        if (campaign.current === campaign.seasonStart) return done(play(campaign, plan));
        return done(play(restartSeason(campaign), plan));
      }
      case 'return_to_year': {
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
      savingChanged = false;
      let outcome: { changed: boolean; result: ActionResult };
      try {
        outcome = await apply(action);
      } finally {
        inAction = false;
      }
      if (outcome.changed || savingChanged) notify();
      return outcome.result;
    });
    queue = run.catch(() => undefined);
    return run;
  };

  // Start: read the slot, then start the campaign the hooks ask for, unless the slot holds a save
  // that cannot be read: that is kept, and the player decides.
  inAction = true;
  try {
    await load();
    const start = options.campaign ?? (options.fixture !== undefined ? fixtureCampaign(options.fixture) : undefined);
    if (!model.kept) {
      if (start) play(start);
      else if (options.seed !== undefined && Number.isFinite(options.seed)) play(newCampaign(options.seed));
    }
  } finally {
    inAction = false;
  }

  const held = (): Campaign | null => model.campaign;

  return {
    view(): PlayerView | null {
      const campaign = held();
      if (!campaign) return null;
      if (viewCache?.campaign !== campaign) viewCache = { campaign, view: playerView(campaign) };
      return viewCache.view;
    },
    plan: () => model.plan,
    report(): SeasonReport {
      if (model.failure) return deepFreeze({ entries: [], events: [], failure: model.failure });
      const campaign = held();
      if (!campaign) return EMPTY_REPORT;
      return deepFreeze({ entries: campaign.current.lastReport, events: campaign.current.lastEvents, failure: null });
    },
    status: () => deepFreeze(statusOf(model)),
    saving: () => writer.saving(),
    available,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch,
    flush: () => writer.flush(),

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
