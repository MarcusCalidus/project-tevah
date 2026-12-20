import { fixtureText, rt, rtEngine, rtSaves } from '../../sim/index.ts';
import type { FixtureName, RtAction, RtCampaign, RtEvent, RtRestorePoint, RtView, SectionId } from '../../sim/index.ts';
import { STORAGE_TIMEOUT_MS, createSlot, tokenOf } from '../controller/slot.ts';
import { memorySaveStores } from '../controller/store.ts';
import type { SaveStores } from '../controller/store.ts';
import type { RaisedNotice } from '../controller/types.ts';
import { pausesAtSeasonEnd, pausesOnAlert } from '../options.ts';
import type { Options } from '../options.ts';
import { STOPPED, clockFrame, isSpeed } from './clock.ts';
import type { ClockState, Speed } from './clock.ts';
import { formatOf, keepingStores, limitedKeptStore, memoryKeptStore } from './kept.ts';
import type { KeptStore } from './kept.ts';
import { eventPauses, pauseRuleOf } from './pauses.ts';
import { createStayAsker } from './stay-asker.ts';
import type { StayAsker } from './stay-asker.ts';
import { questionKey } from './stay-work.ts';
import type { StayQuestion } from './stay-work.ts';
import { CONTROLLER_ACTION_TYPES, RT_OPTIONS, SIM_ACTION_TYPES } from './types.ts';
import type {
  ClockView,
  HeldFailure,
  KeptGame,
  Pause,
  PauseCause,
  RtActionResult,
  RtController,
  RtControllerAction,
  RtNotice,
  RtOption,
  RtRefusal,
  RtSavingStatus,
  RtStayAnswer,
  RtStatus,
  RtStored,
  SeasonEvents,
  StepResult,
  TickedEvent,
} from './types.ts';

/*
 * The controller of the game in real time (docs/rtwp-plan.md section 6, step 28). It holds the campaign
 * of `rtEngine` with its restore points, asks for ticks by the clock (`clock.ts`), pauses by the table of
 * rules section 15 (`pauses.ts`), and saves at the moments of rules section 18 through the turn-based
 * controller's save slot, unchanged (`slot.ts`, with the copy of an old text in front, `kept.ts`).
 *
 * Nothing here reads a clock, a page or a store of its own: the time, the frames, the page's visibility,
 * the stores, the options and the seed are injected. Actions run through one queue, as in the
 * turn-based controller; ticks run from the frames (or the test hook's `step`) between actions.
 */

/** Calls back every animation frame until the function it returns is called. */
export type FrameScheduler = (frame: () => void) => () => void;
/** Tells whether the page is hidden each time that changes; returns the function that stops telling. */
export type VisibilitySource = (listener: (hidden: boolean) => void) => () => void;

/** Where the player's options are stored (`src/app/options.ts`, apart from saved games). */
export interface OptionsPort {
  read(): Options;
  write(change: Options): void;
}

export interface RtControllerDeps {
  /** The save slot: IndexedDB in the game, memory in the tests and with `?nosave=1`. */
  readonly stores: SaveStores;
  /** Where a text of the turn-based version is kept before it is first written over (`kept.ts`). Memory when not given. */
  readonly kept?: KeptStore;
  readonly options: OptionsPort;
  /** Real time in milliseconds (`performance.now()` in the page). */
  readonly now: () => number;
  readonly frames: FrameScheduler;
  readonly visibility: VisibilitySource;
  /** A seed for a new campaign that names none (the platform's random source in the page). */
  readonly newSeed: () => number;
  /** `?seed=`: the seed of the next new campaign that names none, once. */
  readonly seed?: number;
  /**
   * `?fixture=`: a fixture's recorded campaign of the season engine (`fixtureText`, step 32a) carried over, on a slot in memory of its
   * own; the player's save is neither read nor written. Its record is loaded as the controller starts.
   */
  readonly fixture?: FixtureName;
  /**
   * Tests only, never the page: starts from this campaign, paused (`start`), and licenses whatever text is
   * stored to be written over without the player's token, as if the player had consented. That is why it
   * says so in its name.
   */
  readonly testCampaignOverStoredText?: RtCampaign;
  /** How long one storage operation may take (as in the turn-based controller). */
  readonly storageTimeoutMs?: number;
  /**
   * Step 22k: where the answers of decision 204 are worked out (`stay-asker.ts`): the page hands in one with the worker it made when it
   * started. Default: on the main thread, each in a task of its own. The controller owns it from here on (`dispose` stops it).
   */
  readonly stay?: StayAsker;
  /** Gets the error of a listener that throws. Default: thrown again in a microtask. */
  readonly onListenerError?: (error: unknown) => void;
}

/** The format the engine in real time writes (format 6), read from a new campaign once: the simulation does not export the number. */
let rtFormat: number | null = null;
function rtFormatVersion(): number {
  rtFormat ??= rtEngine.newRtCampaign(0).formatVersion;
  return rtFormat;
}

type Outcome = { readonly changed: boolean; readonly result: RtActionResult };
const OK: RtActionResult = Object.freeze({ ok: true });
const done = (changed: boolean): Outcome => ({ changed, result: OK });
const no = (reason: RtRefusal, changed = false): Outcome => ({ changed, result: { ok: false, reason } });

/** The notice for a stored text that `loadRtCampaign` refused: a newer format, or a text that cannot be read. */
function noticeOf(text: string, reason: string): 'save_unreadable' | 'save_newer' {
  if (reason !== 'unknown_version') return 'save_unreadable';
  const version = formatOf(text);
  // `loadRtCampaign` refuses a format above its own, and one below 1, as unknown.
  return version !== null && version >= 1 ? 'save_newer' : 'save_unreadable';
}

const SIM_TYPES: readonly string[] = SIM_ACTION_TYPES;
const OWN_TYPES: readonly string[] = CONTROLLER_ACTION_TYPES;
const isSimAction = (action: RtControllerAction): action is RtAction => SIM_TYPES.includes(action.type);

/** Makes the controller and reads the save slot (or starts the campaign of `fixture` or `campaign`). */
export async function createRtController(deps: RtControllerDeps): Promise<RtController> {
  const changeListeners = new Set<() => void>();
  const timeListeners = new Set<() => void>();
  const eventListeners = new Set<(events: readonly TickedEvent[]) => void>();
  const onListenerError =
    deps.onListenerError ??
    ((error: unknown) =>
      queueMicrotask(() => {
        throw error;
      }));
  const call = <A extends unknown[]>(listeners: Iterable<(...args: A) => void>, ...args: A): void => {
    for (const listener of [...listeners]) {
      try {
        listener(...args);
      } catch (error) {
        try {
          onListenerError(error);
        } catch {
          // An error handler that throws may not stop the game either.
        }
      }
    }
  };
  const notify = (): void => call(changeListeners);

  // ---- What the controller holds ----
  let campaign: RtCampaign | null = null;
  let failure: HeldFailure | null = null;
  let running = false;
  let speed: Speed = 1;
  let pausedBy: Pause[] = [];
  let rtNotice: RtNotice | null = null;
  let seasonRunning: TickedEvent[] = [];
  let seasonEnded: TickedEvent[] = [];
  let clockState: ClockState = STOPPED;
  let stopFrames: (() => void) | null = null;
  let inAction = false;
  let options: Options = deps.options.read();
  /** Whether the last write failed because the copy of a turn-based text failed (N8: only then is it `keep_failed`). */
  let keepFailed = false;
  let kept: readonly string[] | null = null;
  let hookSeed: number | undefined = deps.seed;

  // ---- The save slot (the turn-based controller's, unchanged), with the copy of an old text in front ----
  const fixtureRun = deps.fixture !== undefined;
  const keptStore = limitedKeptStore(fixtureRun ? memoryKeptStore() : (deps.kept ?? memoryKeptStore()), deps.storageTimeoutMs ?? STORAGE_TIMEOUT_MS);
  const stores = keepingStores(fixtureRun ? memorySaveStores() : deps.stores, keptStore, rtFormatVersion(), (outcome) => {
    // Any write that gets past the copy (none was needed, or it was made) clears the name: a later failure is storage's own.
    keepFailed = outcome === 'failed';
    // A copy that was made is listed: the player may delete it. A list that could not be read (it ran out of its time limit, as on a
    // slow device whose main thread is busy while the map is built) is read again at the next write, so that the menu comes to list the
    // kept games without a reload (step 32c).
    if (outcome === 'copied' || kept === null) void readKept();
  });
  let disposed = false;
  const slot = createSlot(
    stores,
    () => {
      if (inAction) return;
      if (observe().changed) notify();
    },
    deps.storageTimeoutMs ?? STORAGE_TIMEOUT_MS,
    () => {
      // A write answered or failed after its time limit: the game held is saved again (the write reads first); not once the
      // controller is disposed (step 28b).
      if (disposed) return;
      if (campaign) slot.schedule({ campaign: rtSaves.serializeRtCampaign(campaign) });
      else slot.settle();
    },
  );

  const readKept = async (): Promise<void> => {
    try {
      const list = await keptStore.list();
      if (JSON.stringify(list.map(tokenOf)) !== JSON.stringify(kept?.map(tokenOf) ?? null)) {
        kept = list;
        if (!inAction) notify();
      }
    } catch {
      kept = null;
    }
  };

  /** A token per text, worked out once for the last text asked about (a text is long, and the interface asks often). */
  let tokenCache: { text: string; token: string } | null = null;
  const tokenFor = (text: string): string => {
    if (tokenCache?.text !== text) tokenCache = { text, token: tokenOf(text) };
    return tokenCache.token;
  };

  /** What a stored text is that the controller does not play. */
  type Described = { readonly kind: 'readable' | 'unreadable' | 'newer'; readonly tick?: number; readonly turnBased?: boolean };
  const describeText = (text: string): Described => {
    const loaded = rtSaves.loadRtCampaign(text);
    return loaded.ok
      ? { kind: 'readable', tick: loaded.campaign.current.tick, turnBased: loaded.carriedOver }
      : { kind: noticeOf(text, loaded.reason) === 'save_newer' ? 'newer' : 'unreadable' };
  };
  /** The slot's text, read once per text. */
  let described: (Described & { readonly text: string }) | null = null;
  const describe = (text: string): Described => {
    if (described?.text !== text) described = { text, ...describeText(text) };
    return described;
  };
  /** The kept texts, each read once (a text is never changed once kept). */
  const keptDescribed = new Map<string, KeptGame>();
  const describeKept = (text: string): KeptGame => {
    let found = keptDescribed.get(text);
    if (!found) {
      const { kind, tick } = describeText(text);
      found = Object.freeze(tick === undefined ? { token: tokenOf(text), kind } : { token: tokenOf(text), kind, tick, year: rt.yearOfTick(tick), season: rt.seasonOfTick(tick) });
      keptDescribed.set(text, found);
    }
    return found;
  };

  const storedNow = (): RtStored => {
    if (!slot.known()) return { state: 'unknown' };
    const text = slot.text();
    if (text === null) return { state: 'empty' };
    const token = tokenFor(text);
    if (slot.own() && campaign) {
      // The game held: where it stands is known without reading the text again.
      const tick = campaign.current.tick;
      return { state: 'present', token, kind: 'ours', tick, year: rt.yearOfTick(tick), turnBased: formatOf(text) !== rtFormatVersion() };
    }
    const { kind, tick, turnBased } = describe(text);
    if (tick === undefined) return { state: 'present', token, kind };
    return { state: 'present', token, kind, tick, year: rt.yearOfTick(tick), turnBased: turnBased === true };
  };

  /** The notice about a stored text that is not the game held and not yet consented to (as in the turn-based controller). */
  const noticeNow = (): { readonly id: RaisedNotice['id']; readonly token: string } | null => {
    const text = slot.known() ? slot.text() : null;
    if (text === null || slot.own() || slot.licensed()) return null;
    const { kind } = describe(text);
    const token = tokenFor(text);
    if (kind === 'readable') return campaign ? { id: 'save_conflict', token } : null;
    return { id: kind === 'newer' ? 'save_newer' : 'save_unreadable', token };
  };

  const savingNow = (): RtSavingStatus => {
    if (!slot.known() || slot.failed()) return keepFailed && slot.known() ? 'keep_failed' : 'unavailable';
    if (campaign && !slot.writable()) return 'conflict';
    return 'ok';
  };

  let notice: RaisedNotice | null = null;
  let serial = 0;
  let lastSaving: RtSavingStatus = 'unavailable';
  /** Brings the saving status and the notice up to date; whether either changed, and whether a new notice began. */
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

  /** A save moment (rules section 18): the text is taken now and written behind; a newer text replaces one still waiting. The clock never waits for it. */
  const save = (): void => {
    if (campaign) slot.schedule({ campaign: rtSaves.serializeRtCampaign(campaign) });
  };

  // ---- The season's events ----

  /**
   * The lists of the season's events, made anew from a state that replaces the one played (a new or loaded
   * game, a return, a failure): the state's `lastEvents` are the events of the tick that led to it (at tick 0,
   * the commission), and belong to the season that tick lay in. Nothing else of the seasons is saved.
   */
  const eventsFromState = (): void => {
    seasonRunning = [];
    seasonEnded = [];
    if (!campaign) return;
    const state = campaign.current;
    const at = Math.max(0, state.tick - 1);
    const told = state.lastEvents.map((event) => ({ tick: at, event }));
    if (state.tick > 0 && rt.ticksIntoSeason(state.tick) === 0) seasonEnded = told;
    else seasonRunning = told;
  };

  // ---- Running and paused ----

  const startFrames = (): void => {
    stopFrames ??= deps.frames(frame);
  };
  const stopTheFrames = (): void => {
    stopFrames?.();
    stopFrames = null;
  };

  /** Stops the clock and empties it. */
  const halt = (): void => {
    running = false;
    clockState = STOPPED;
    stopTheFrames();
  };

  /** What pauses the game: the entries join `pausedBy` and the clock stops. Returns whether anything changed. */
  const pauseWith = (entries: readonly Pause[]): boolean => {
    if (entries.length === 0) return false;
    pausedBy = [...pausedBy, ...entries];
    halt();
    return true;
  };

  /** A pause that stops a running game only (the player, the page hidden); while paused it adds nothing. */
  const stopRunning = (cause: PauseCause): boolean => {
    if (!running || !campaign) return false;
    return pauseWith([{ cause, tick: campaign.current.tick, event: null }]);
  };

  /** A campaign to play from now on, paused by `cause`: a new, loaded, carried-over or returned game. */
  const play = (next: RtCampaign, cause: PauseCause, event: RtEvent | null = null): void => {
    campaign = next;
    failure = null;
    halt();
    pausedBy = [{ cause, tick: next.current.tick, event }];
    eventsFromState();
  };

  /**
   * The pauses one tick makes, from the tick `before` to the state `next` with the events it told, with the switches as they stand now
   * (rules section 15): each event that pauses, in order, the ark complete, and a season's end with its switch on. The clock's path takes
   * them here after every tick, and a load takes them here from the state as saved (`pausesStanding`).
   */
  const pausesOfTick = (before: number, next: RtCampaign['current'], events: readonly RtEvent[]): Pause[] => {
    const after = next.tick;
    const pauses: Pause[] = [];
    for (const event of events) {
      if (!eventPauses(event, pausesOnAlert(options))) continue;
      const cause: PauseCause = event.id === 'complete' ? 'complete' : pauseRuleOf(event) === 'alert' ? 'alert' : 'event';
      pauses.push({ cause, tick: after, event });
    }
    if (next.complete && !pauses.some((p) => p.cause === 'complete')) pauses.push({ cause: 'complete', tick: after, event: null });
    if (rt.endsSeason(before) && !next.complete && pausesAtSeasonEnd(options)) pauses.push({ cause: 'season_end', tick: after, event: null });
    return pauses;
  };

  /**
   * The pauses a loaded state still calls for (rules sections 15 and 18). A game is saved at every pause, and its state keeps the events
   * of the tick that led to it (`lastEvents`), so the pauses of that tick are made again from them by the clock's own function; at tick 0
   * the state is a new game's, and stands at its start, with the commission, as a new game does. A design section that has been set
   * since (a design change is a save moment of its own) is no longer called for, as the view says (`designMissing`). A failure is never
   * saved (rules section 18): what loads is the game saved before it, and no failure is held.
   */
  const pausesStanding = (state: RtCampaign['current']): Pause[] => {
    if (state.tick === 0) {
      const commission = state.lastEvents.find((e) => e.id === 'commission');
      return commission ? [{ cause: 'start', tick: 0, event: commission }] : [];
    }
    const missing = rtEngine.view(state).designMissing;
    const called = state.lastEvents.filter((e) => e.id !== 'design_needed' || missing.includes(e.params['section'] as SectionId));
    return pausesOfTick(state.tick - 1, state, called);
  };

  /**
   * Runs up to `n` ticks: the path of the clock and of the test hook's `step`. Each tick's events are
   * told and kept; an event that pauses (with the switches as they stand now), the ark complete and a
   * season's end with its switch on stop it after that tick, all of that tick's causes in `pausedBy` in
   * order, with one save. A season's start is a save moment. A failure returns the game to its restore
   * point and stops it, and nothing is written (rules section 18).
   */
  const runTicks = (n: number): { readonly ran: number; readonly stoppedBy: readonly Pause[]; readonly told: readonly TickedEvent[] } => {
    let ran = 0;
    const told: TickedEvent[] = [];
    while (ran < n && campaign && !campaign.current.complete) {
      const before = campaign.current.tick;
      const result = rtEngine.tickCampaign(campaign);
      ran += 1;
      if (!result.ok) {
        if (!('failure' in result)) break;
        campaign = result.campaign;
        failure = { failure: result.failure, offers: result.offers };
        eventsFromState();
        const entry: Pause = { cause: 'failure', tick: campaign.current.tick, event: null };
        pauseWith([entry]);
        return { ran, stoppedBy: [entry], told };
      }
      campaign = result.campaign;
      const after = campaign.current.tick;
      for (const event of result.events) {
        const ticked = { tick: before, event };
        told.push(ticked);
        seasonRunning.push(ticked);
      }
      const pauses = pausesOfTick(before, campaign.current, result.events);
      if (rt.endsSeason(before) && !campaign.current.complete) {
        // The season's end belongs to the season that ends.
        seasonEnded = seasonRunning;
        seasonRunning = [];
      }
      if (pauses.length > 0) {
        pauseWith(pauses);
        // One save for the pause, which covers a season's start in the same tick.
        save();
        return { ran, stoppedBy: pauses, told };
      }
      if (rt.ticksIntoSeason(after) === 0) save();
    }
    return { ran, stoppedBy: [], told };
  };

  /** After ticks ran: the events first, then one call for the whole batch (a change, or time alone). */
  const afterTicks = (outcome: { readonly ran: number; readonly stoppedBy: readonly Pause[]; readonly told: readonly TickedEvent[] }): void => {
    if (outcome.told.length > 0) call(eventListeners, Object.freeze([...outcome.told]));
    const seen = observe();
    if (outcome.stoppedBy.length > 0 || seen.changed) notify();
    else if (outcome.ran > 0) call(timeListeners);
  };

  /** One animation frame: the ticks the clock says are due, unless an action holds the game at this moment. */
  function frame(): void {
    if (!running || inAction || !campaign) return;
    const next = clockFrame(clockState, deps.now(), speed);
    clockState = next.clock;
    if (next.ticks === 0) return;
    afterTicks(runTicks(next.ticks));
  }

  // ---- Actions ----

  const inConflict = (): boolean => campaign !== null && slot.known() && !slot.writable();

  /** Plays the game stored in the slot (it becomes the controller's own), paused: `loaded` or `carried_over`. */
  const loadStored = (): Outcome => {
    const text = slot.text();
    if (text === null) return no('no_save');
    const loaded = rtSaves.loadRtCampaign(text);
    if (!loaded.ok) return no(noticeOf(text, loaded.reason));
    slot.discard();
    play(loaded.campaign, loaded.carriedOver ? 'carried_over' : 'loaded');
    // A game of this version stands at the pauses it was saved at, before the load (a game carried over was never paused by this one).
    if (!loaded.carriedOver) pausedBy = [...pausesStanding(loaded.campaign.current), ...pausedBy];
    rtNotice = loaded.carriedOver ? 'carried_over' : null;
    slot.adopt();
    return done(true);
  };

  const outcomeOfWrites = async (expected: string | null, changed: boolean): Promise<Outcome> => {
    await slot.flush();
    if (slot.failed() || !slot.known()) return no('save_unreachable', changed);
    if (slot.text() !== expected) return no('save_conflict', changed);
    return done(changed);
  };

  const setOption = (option: RtOption, on: boolean): void => {
    const change: Options = option === 'pause_on_alert' ? { pauseOnAlert: on } : { pauseAtSeasonEnd: on };
    options = { ...options, ...change };
    deps.options.write(change);
  };

  const apply = async (action: RtControllerAction): Promise<Outcome> => {
    const type = (action as { type?: unknown }).type;
    if (typeof type !== 'string' || !(OWN_TYPES.includes(type) || SIM_TYPES.includes(type))) return no('unknown_action');

    switch (action.type) {
      case 'set_option':
        if (!(RT_OPTIONS as readonly string[]).includes(action.option) || typeof action.on !== 'boolean') return no('invalid_option');
        setOption(action.option, action.on);
        return done(true);
      case 'dismiss':
        if (action.notice !== 'carried_over' || rtNotice !== 'carried_over') return no('nothing_to_dismiss');
        rtNotice = null;
        return done(true);
      case 'delete_kept': {
        await readKept();
        const text = kept?.find((t) => tokenOf(t) === action.token);
        if (text === undefined) return no('no_kept');
        try {
          await keptStore.remove(text);
        } catch {
          return no('save_unreachable');
        }
        await readKept();
        // A record is free now: when the last write failed at the copy (every record taken), it is tried again at once.
        if (keepFailed && campaign) save();
        return done(true);
      }
      case 'new_campaign': {
        const seed = action.seed ?? hookSeed ?? deps.newSeed();
        if (typeof seed !== 'number' || !Number.isFinite(seed)) return no('invalid_seed');
        // The game held is dropped only on the player's word.
        if (campaign && action.replace !== true) return no('replace_needed');
        if (!slot.known()) await slot.read();
        // The stored text is written over only if the token names it; otherwise the new game is played in memory.
        slot.disown();
        slot.license(action.token);
        slot.discard();
        if (action.seed === undefined) hookSeed = undefined;
        const next = rtEngine.newRtCampaign(seed);
        play(next, 'start', next.current.lastEvents.find((e) => e.id === 'commission') ?? null);
        rtNotice = null;
        save();
        slot.settle();
        await slot.flush();
        return done(true);
      }
      case 'load_save': {
        if (campaign && action.replace !== true) return no('replace_needed');
        const read = await slot.read();
        slot.settle();
        if (!read.ok) return no('save_unreachable');
        const outcome = loadStored();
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
        if (!slot.license(action.token)) return no('save_conflict');
        slot.discard();
        // The plan record of the turn-based game is left alone, and so is a kept text (rules section 18).
        slot.schedule({ campaign: null });
        const outcome = await outcomeOfWrites(null, false);
        if (!outcome.result.ok) {
          if (campaign) save();
          return outcome;
        }
        if (wasOwn || !campaign) {
          campaign = null;
          failure = null;
          halt();
          pausedBy = [];
          rtNotice = null;
          eventsFromState();
          return done(true);
        }
        const text = rtSaves.serializeRtCampaign(campaign);
        slot.schedule({ campaign: text });
        return outcomeOfWrites(text, false);
      }
      case 'keep_this_game': {
        if (!campaign) return no('no_campaign');
        if (!inConflict()) return no('no_conflict');
        if (!slot.license(action.token)) return no('save_conflict');
        const text = rtSaves.serializeRtCampaign(campaign);
        slot.discard();
        slot.schedule({ campaign: text });
        return outcomeOfWrites(text, false);
      }
    }

    if (!campaign) return no('no_campaign');
    const held = campaign;

    if (isSimAction(action)) {
      // Rules section 4: carried out at once, also while paused; no time passes for it.
      const result = rtEngine.actCampaign(held, action);
      if (!result.ok) return no(result.reason);
      campaign = result.campaign;
      // Rules section 18: a design change is a save moment.
      if (action.type === 'set_design') save();
      return done(true);
    }

    switch (action.type) {
      case 'set_speed':
        if (!isSpeed(action.speed)) return no('invalid_speed');
        if (action.speed === speed) return done(false);
        speed = action.speed;
        // A change of speed empties the clock: counting starts anew now.
        if (running) clockState = { anchor: deps.now(), taken: 0 };
        return done(true);
      case 'pause': {
        if (!stopRunning('player')) return done(false);
        save();
        return done(true);
      }
      case 'resume':
        if (held.current.complete) return no('campaign_complete');
        if (running) return done(false);
        running = true;
        pausedBy = [];
        failure = null;
        clockState = { anchor: deps.now(), taken: 0 };
        startFrames();
        return done(true);
      case 'return_to': {
        const point: RtRestorePoint = action.point;
        const back = point && typeof point === 'object' ? rtEngine.returnTo(held, point) : null;
        if (!back) return no('no_restore_point');
        // From the completed campaign the return writes over the completed game: the token says so.
        if (held.current.complete && slot.known() && slot.text() !== null && !slot.license(action.token)) return no('save_conflict');
        // What stopped the state left behind does not belong to the state returned to: the game stands paused by the player.
        play(back, 'player');
        save();
        return done(true);
      }
    }
    return no('unknown_action');
  };

  let queue: Promise<unknown> = Promise.resolve();

  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work);
    queue = run.catch(() => undefined);
    return run;
  };

  const dispatch = (action: RtControllerAction): Promise<RtActionResult> =>
    enqueue(async () => {
      inAction = true;
      let outcome: Outcome;
      try {
        outcome = await apply(action);
      } finally {
        inAction = false;
      }
      const seen = observe();
      if (outcome.changed || seen.changed) notify();
      if (outcome.result.ok && (seen.raised || action.type === 'new_campaign') && notice) return { ok: true, notice: notice.id } as const;
      return outcome.result;
    });

  const step = (n: number): Promise<StepResult> =>
    enqueue(async () => {
      const count = Number.isInteger(n) && n > 0 ? n : 0;
      const outcome = runTicks(count);
      afterTicks(outcome);
      return { ran: outcome.ran, tick: campaign?.current.tick ?? 0, stoppedBy: outcome.stoppedBy };
    });

  // ---- Start: read the slot and play a readable game stored there; a fixture or a test's campaign instead ----
  inAction = true;
  try {
    // The kept texts are read beside the slot, so that storage that does not answer costs one time limit, not two.
    const keptRead = readKept();
    const read = await slot.read();
    if (read.ok) loadStored();
    let start: RtCampaign | undefined = deps.testCampaignOverStoredText;
    if (deps.fixture !== undefined) {
      const loaded = rtSaves.loadRtCampaign(await fixtureText(deps.fixture));
      if (loaded.ok) start = loaded.campaign;
    }
    if (start) {
      slot.disown();
      const text = slot.known() ? slot.text() : null;
      if (deps.testCampaignOverStoredText && text !== null) slot.license(tokenOf(text));
      slot.discard();
      const carried = deps.fixture !== undefined;
      play(start, carried ? 'carried_over' : 'start', carried ? null : (start.current.lastEvents.find((e) => e.id === 'commission') ?? null));
      rtNotice = carried ? 'carried_over' : null;
      save();
    }
    slot.settle();
    await keptRead;
  } finally {
    inAction = false;
  }
  observe();

  const stopVisibility = deps.visibility((hidden) => {
    // A hidden page pauses the game and is a save moment; on return it stays paused (rules sections 15 and 18).
    clockState = STOPPED;
    if (!hidden || !campaign) return;
    stopRunning('hidden');
    save();
    observe();
    notify();
  });

  let viewCache: { readonly state: RtCampaign['current']; readonly view: RtView } | null = null;
  /**
   * Decision 204: the answers of what a stay costs, kept for the state they were asked on (each takes some tenths of a second; step 22k:
   * worked out by `stay`, off the main thread where it can). An ask of the same question on the same state gets the same promise; the
   * answers of a state that is no longer current go with it. An answer `dropped` (a newer ask of the question came first) is not kept.
   */
  const stay = deps.stay ?? createStayAsker();
  let stayCache: { readonly state: RtCampaign['current']; readonly answers: Map<string, Promise<RtStayAnswer>> } | null = null;
  const stayCost = (question: StayQuestion): Promise<RtStayAnswer> => {
    if (!campaign) return Promise.resolve(null);
    const state = campaign.current;
    if (stayCache?.state !== state) stayCache = { state, answers: new Map() };
    const answers = stayCache.answers;
    const key = questionKey(question);
    const known = answers.get(key);
    if (known !== undefined) return known;
    const answer = stay.ask(state, question);
    answers.set(key, answer);
    void answer.then(
      (given) => {
        if (given === 'dropped' && answers.get(key) === answer) answers.delete(key);
      },
      () => {
        if (answers.get(key) === answer) answers.delete(key);
      },
    );
    return answer;
  };

  const controller: RtController = {
    view(): RtView | null {
      if (!campaign) return null;
      if (viewCache?.state !== campaign.current) viewCache = { state: campaign.current, view: rtEngine.view(campaign.current) };
      return viewCache.view;
    },
    clock: (): ClockView => Object.freeze({ running, speed, pausedBy: Object.freeze([...pausedBy]), tick: campaign ? campaign.current.tick : null }),
    status(): RtStatus {
      if (!campaign) {
        const n = noticeNow();
        return { kind: 'no_campaign', notice: n && n.id !== 'save_conflict' ? n.id : null };
      }
      if (failure) return { kind: 'failed', failure: failure.failure.id };
      if (campaign.current.complete) return { kind: 'complete' };
      return { kind: 'playing' };
    },
    failure: () => failure,
    seasonEvents: (): SeasonEvents => Object.freeze({ running: Object.freeze([...seasonRunning]), ended: Object.freeze([...seasonEnded]) }),
    options: () => Object.freeze({ pause_on_alert: pausesOnAlert(options), pause_at_season_end: pausesAtSeasonEnd(options) }),
    rtNotice: () => rtNotice,
    saving: () => savingNow(),
    stored: () => storedNow(),
    notice: () => notice,
    kept: () => (kept ? kept.map(describeKept) : null),
    returnYears: () => (campaign ? rtEngine.returnYears(campaign) : null),
    checkOrder: (member, order) => (campaign ? rtEngine.checkOrder(campaign.current, member, order) : null),
    checkRole: (member, role, zone) => (campaign ? rtEngine.checkRole(campaign.current, member, role, zone) : null),
    outlook: (member, role, zone) => (campaign ? rtEngine.outlook(campaign.current, member, role, zone) : null),
    eveningCost: (rotation) => stayCost({ kind: 'evening', rotation }),
    comfortCost: () => stayCost({ kind: 'comfort' }),
    restCost: () => stayCost({ kind: 'rest' }),
    subscribe(listener) {
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    },
    subscribeTime(listener) {
      timeListeners.add(listener);
      return () => timeListeners.delete(listener);
    },
    subscribeEvents(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },
    dispatch,
    flush: () => slot.flush(),
    dispose() {
      disposed = true;
      halt();
      stopVisibility();
      stay.dispose();
    },
    step,
  };
  return controller;
}
