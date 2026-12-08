import { STAGES, getMap, rt, rtEngine, rtSaves } from '../../src/sim/index.ts';
import type {
  Failure,
  MaterialId,
  MemberId,
  RtAction,
  RtActRefusal,
  RtCampaign,
  RtEvent,
  RtOrder,
  RtOrderCheck,
  RtRestorePoint,
  RtState,
  RtView,
  StageId,
} from '../../src/sim/index.ts';
import type { CampaignDriver, RunDriver, RunSession, StepOutcome } from './driver.ts';
import { RULES } from './rt-rules.ts';
import { POLICIES } from './rt-policy.ts';
import type { Policy, PolicyDef, PolicyInput, Trigger } from './rt-policy.ts';
import { UnitRecorder, stocksOf } from './tick-record.ts';
import type { ActionRefusalRecord, FailureRecord, TickRecord, TickRunRecord } from './types.ts';

/*
 * The driver of the engine in ticks (docs/rtwp-rules.md). One recording unit is one season (rt.SEASON_TICKS ticks). A
 * session plays a campaign with its restore points (rules section 13) tick by tick, asks its policy at each season's
 * start and when something happened, carries out the policy's actions, and records every tick. A failure returns the
 * campaign to a restore point and the run goes on from there (`TickSession.failed`).
 */

/** A failure of a tick, with the campaign as the failure left it (at the restore point it names) and the points the panel offers besides. */
interface Failed {
  readonly ok: false;
  readonly failure: Failure;
  readonly campaign: RtCampaign;
  readonly offers: readonly RtRestorePoint[];
}

/**
 * The engine as step 21 leaves it: a campaign with its restore points (`newRtCampaign`, `tickCampaign`, `actCampaign`,
 * `returnTo`), saved as the game saves it (`rtSaves`). A failure leaves the campaign at the restore point it names.
 */
class CampaignEngine {
  campaign: RtCampaign;

  constructor(seed: number) {
    this.campaign = rtEngine.newRtCampaign(seed);
  }

  /** The state now (the harness's; the policy never sees it). */
  get state(): RtState {
    return this.campaign.current;
  }

  /** Advances one tick: the events it told; or the failure, with the campaign at its restore point. */
  tick(): { readonly ok: true; readonly events: readonly RtEvent[] } | Failed {
    const result = rtEngine.tickCampaign(this.campaign);
    if (result.ok) {
      this.campaign = result.campaign;
      return { ok: true, events: result.events };
    }
    if (!('failure' in result)) throw new Error('tickCampaign refused a tick of a campaign that is not complete');
    this.campaign = result.campaign;
    return { ok: false, failure: result.failure, campaign: result.campaign, offers: result.offers };
  }

  act(action: RtAction): { readonly ok: true } | { readonly ok: false; readonly reason: RtActRefusal } {
    const result = rtEngine.actCampaign(this.campaign, action);
    if (!result.ok) return result;
    this.campaign = result.campaign;
    return { ok: true };
  }

  /** Back to a restore point the panel offered; false when there is no such point. */
  returnTo(point: RtRestorePoint): boolean {
    const back = rtEngine.returnTo(this.campaign, point);
    if (back === null) return false;
    this.campaign = back;
    return true;
  }

  view(): RtView {
    return rtEngine.view(this.state);
  }

  checkOrder(member: MemberId, order: RtOrder): RtOrderCheck {
    return rtEngine.checkOrder(this.state, member, order);
  }

  /** The campaign as the game saves it: the current state and every restore point. */
  serialize(): string {
    return rtSaves.serializeRtCampaign(this.campaign);
  }
}

const SEASON_TICKS = rt.SEASON_TICKS;
/** The ticks of a year: four seasons (tier 1 section 3). */
const YEAR_TICKS = 4 * SEASON_TICKS;
/** Rounds of asking the policy again after its actions were carried out, so that a decision can rest on the one before (a role once a skill is set …). */
const MAX_ROUNDS = 3;
/** Idle-without-reason ticks kept with their member and tick in the run record (all are counted). */
const IDLE_KEPT = 20;

/** What each stage is built of, as the view tells it (the coating is pitch; every other stage beams). */
function materials(view: RtView): (stage: StageId) => MaterialId {
  const known = new Map(view.stages.map((s) => [s.stage, s.material]));
  return (stage) => known.get(stage) ?? (stage === 'coating' ? 'pitch' : 'beams');
}

/**
 * Who watches a session from outside, for measuring (rt-audit.ts): every tick with the states before and after, and
 * every action carried out. It sees the whole state; it never acts and never reaches the policy.
 */
export interface TickObserver {
  tick?(before: RtState, after: RtState, events: readonly RtEvent[]): void;
  acted?(before: RtState, after: RtState, action: RtAction): void;
}

/** Failures after which a run counts as stuck whatever is offered: a run that fails this often is not playing on. */
const MAX_FAILURES = 60;

/** One campaign of the engine in ticks under one policy. */
class TickSession implements RunSession {
  private readonly engine: CampaignEngine;
  private readonly policy: Policy;
  /** The failure the policy is built to reach (a careless policy), if any. */
  private readonly expects: PolicyDef['expects'];
  private readonly observer: TickObserver | null;
  private readonly tickLimit: number;
  private pending: Trigger[] = ['start'];
  private events: RtEvent[] = [];
  /** The failure to show the policy at its next decision (the panel of rules section 13), then null. */
  private failure: Failure | null = null;
  private readonly refused: ActionRefusalRecord[] = [];
  private readonly idle: { tick: number; member: MemberId }[] = [];
  private idleCount = 0;
  private ticksPlayed = 0;
  private failureCount = 0;
  /** The tick of the last failure, and whether the policy has met the failure it is built for. */
  private lastFailureAt = -1;
  private ownSeen = false;
  /** The last tick of the year of the careless policy's own failure: until the run is past it, a failure is part of the way back from it. */
  private recoverUntil = -1;
  /** For each tick a failure came at, the restore points taken for it (`year:<n>`). */
  private readonly tried = new Map<number, Set<string>>();
  private readonly stageTicks = new Map<StageId, number>();
  private readonly materialOf: (stage: StageId) => MaterialId;
  /** The view at the end of the last season (or at the start): what a unit compares its stages and skills with. */
  private sample: RtView;
  private readonly places = { home: getMap().home, site: getMap().ark };

  constructor(policy: PolicyDef, seed: number, turnLimit: number, observer: TickObserver | null = null) {
    this.engine = new CampaignEngine(seed);
    this.observer = observer;
    this.policy = policy.make();
    this.expects = policy.expects;
    this.tickLimit = turnLimit * SEASON_TICKS;
    this.sample = this.engine.view();
    this.materialOf = materials(this.sample);
  }

  advance(): StepOutcome {
    const none: StepOutcome = { status: 'playing', failures: [], unit: null, rollbackTo: null, refusal: null, stuck: null };
    const start = this.engine.state;
    if (start.complete) return { ...none, status: 'complete' };
    if (start.tick >= this.tickLimit) return { ...none, status: 'limit' };
    const turn = rt.seasonIndexOf(start.tick);
    const recorder = new UnitRecorder(this.materialOf, this.places);
    const atStart = stocksOf(start);
    for (;;) {
      const tick = this.engine.state.tick;
      if (tick % SEASON_TICKS === 0 && !this.pending.includes('start') && !this.pending.includes('failure')) this.pending.push('season');
      if (this.pending.length > 0) this.decide();
      const before = this.engine.state;
      const result = this.engine.tick();
      this.ticksPlayed += 1;
      if (!result.ok) return this.failed(result, before.tick);
      const after = this.engine.state;
      const ends = rt.endsSeason(before.tick);
      recorder.record(before, after, result.events, ends);
      this.observer?.tick?.(before, after, result.events);
      this.notice(before, after, result.events);
      if (after.complete || ends) return { ...none, unit: this.unit(turn, recorder, atStart) };
    }
  }

  /**
   * A failure (rules section 13). The campaign is back at the restore point the failure names, and the season played
   * so far is dropped from the record (`rollbackTo`). Where the run goes on from:
   * - the failure a careless policy is built to reach, the first time: from that restore point; the policy, told of
   *   the failure, plays as the careful player from there;
   * - any other failure, and the same failure met again at its tick: from the earliest point the panel offers that was
   *   not taken for that tick yet, as a player who goes back further; once every point the panel offers was taken, from
   *   the start of the latest kept year before them (`earlierYear`); where none is left, from the restore point itself
   *   the first time (the policy changes what it does after a failure), and otherwise the run is stuck.
   * A failure is unexpected (the careful player should never fail) unless it is the careless policy's own, the same
   * failure met again at its tick, or one met on the way back from the careless policy's own failure, before the run
   * is past the end of the year of that failure (the careful player inherits what the careless one left: a worship
   * evening arranged late calls the family home at once, in the middle of the farming year).
   */
  private failed(result: Failed, at: number): StepOutcome {
    const none: StepOutcome = { status: 'playing', failures: [], unit: null, rollbackTo: null, refusal: null, stuck: null };
    const failure = result.failure;
    const turn = rt.seasonIndexOf(at);
    const repeat = at === this.lastFailureAt;
    const own = !repeat && !this.ownSeen && this.expects === failure.id;
    if (own) {
      this.ownSeen = true;
      this.recoverUntil = rt.yearOfTick(at) * YEAR_TICKS - 1;
    }
    this.lastFailureAt = at;
    this.failureCount += 1;
    const record = (back: number | null): FailureRecord => ({
      turn,
      kind: failure.id,
      step: repeat ? 'restart' : 'plan',
      tick: at,
      ...(back === null ? {} : { back }),
      unexpected: !own && !repeat && at > this.recoverUntil,
    });
    if (!own) {
      const tried = this.tried.get(at) ?? new Set<string>();
      this.tried.set(at, tried);
      const earliest = [...result.offers].reverse().find((p) => !tried.has(key(p))) ?? earlierYear(result.offers, tried, rtEngine.returnYears(this.engine.campaign), rt.yearOfTick(this.engine.state.tick));
      if (earliest !== undefined && this.engine.returnTo(earliest)) tried.add(key(earliest));
      else if (repeat || this.failureCount > MAX_FAILURES) return { ...none, status: 'stuck', failures: [record(null)], stuck: { kind: failure.id, turn } };
    }
    if (this.failureCount > MAX_FAILURES) return { ...none, status: 'stuck', failures: [record(null)], stuck: { kind: failure.id, turn } };
    const back = this.engine.state.tick;
    for (const [stage, t] of this.stageTicks) if (t >= back) this.stageTicks.delete(stage);
    this.sample = this.engine.view();
    this.pending = ['failure'];
    this.events = [];
    this.failure = failure;
    return { ...none, failures: [record(back)], rollbackTo: rt.seasonIndexOf(back) };
  }

  /** Asks the policy (with the view, the events since it was last asked and why), carries out its actions, and asks again while they changed something. */
  private decide(): void {
    const triggers = this.pending;
    let events = this.events;
    let failure = this.failure;
    this.pending = [];
    this.events = [];
    this.failure = null;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const input: PolicyInput = {
        view: this.engine.view(),
        events,
        triggers,
        checkOrder: (member, order) => this.engine.checkOrder(member, order),
        failure,
      };
      const actions = this.policy(input);
      let changed = false;
      for (const action of actions) {
        const before = this.engine.state;
        const done = this.engine.act(action);
        if (!done.ok) this.refused.push({ tick: before.tick, action, reason: done.reason });
        else if (this.engine.state !== before) {
          changed = true;
          this.observer?.acted?.(before, this.engine.state, action);
        }
      }
      if (!changed) return;
      events = [];
      failure = null;
    }
  }

  /** What calls the policy at the next tick: any event, a member who became idle or idle for another reason, an errand that ended. */
  private notice(before: RtState, after: RtState, events: readonly RtEvent[]): void {
    if (events.length > 0) {
      this.events.push(...events);
      if (!this.pending.includes('event')) this.pending.push('event');
      for (const e of events) {
        if (e.id === 'stage_finished' && typeof e.params.stage === 'string') this.stageTicks.set(e.params.stage as StageId, before.tick);
      }
    }
    after.members.forEach((m, k) => {
      const was = before.members[k];
      if (!was) return;
      if (m.doing === 'idle' && (was.doing !== 'idle' || was.why !== m.why) && !this.pending.includes('idle')) this.pending.push('idle');
      if (was.order !== null && m.order === null && !this.pending.includes('errand_done')) this.pending.push('errand_done');
      if (m.doing === 'idle' && m.why === null) {
        this.idleCount += 1;
        if (this.idle.length < IDLE_KEPT) this.idle.push({ tick: before.tick, member: m.id });
      }
    });
  }

  /** The record of the season played (or of the part of it played when the run ended). */
  private unit(turn: number, recorder: UnitRecorder, atStart: ReturnType<typeof stocksOf>): TickRecord {
    const view = this.engine.view();
    const was = this.sample;
    this.sample = view;
    const { unit, tasks } = recorder.finish(SEASON_TICKS);
    const started = (v: RtView) => v.stages.filter((s) => s.built > 0).map((s) => s.stage);
    const finished = (v: RtView) => v.stages.filter((s) => s.finished).map((s) => s.stage);
    const learned = (v: RtView) => v.skills.filter((s) => s.learned).map((s) => s.skill);
    return {
      turn,
      tasks,
      stocks: stocksOf(this.engine.state),
      unity: view.unity,
      regionsThreatened: view.regions.filter((r) => r.status === 'threatened').length,
      regionsUnsafe: view.regions.filter((r) => r.status === 'unsafe').length,
      // The season engine's forecast is not part of the engine in ticks: the larder and stores at the season's start
      // hold less than two seasons' meals (FOOD_PER_SEASON each).
      larderShort: atStart.larder + atStart.stores < 2 * RULES.FOOD_PER_SEASON,
      started: started(view).filter((s) => !started(was).includes(s)),
      finished: finished(view).filter((s) => !finished(was).includes(s)),
      learned: learned(view).filter((s) => !learned(was).includes(s)),
      rt: unit,
    };
  }

  completed(): boolean {
    return this.engine.state.complete;
  }

  /** The turn is the number of seasons begun; the year that of the last tick played. */
  position(): { turn: number; year: number } {
    const tick = this.engine.state.tick;
    return { turn: Math.ceil(tick / SEASON_TICKS), year: rt.yearOfTick(Math.max(0, tick - 1)) };
  }

  serialize(): string {
    return this.engine.serialize();
  }

  own(): TickRunRecord {
    const stageYears = Object.fromEntries(STAGES.map((s) => [s, this.stageTicks.has(s) ? rt.yearOfTick(this.stageTicks.get(s) as number) : null])) as Record<StageId, number | null>;
    return {
      ticks: this.engine.state.tick,
      ticksPlayed: this.ticksPlayed,
      stageYears,
      refusedActions: [...this.refused],
      idleWithoutReason: [...this.idle],
      idleWithoutReasonTicks: this.idleCount,
    };
  }
}

/** A restore point offered, as a key. */
const key = (p: RtRestorePoint): string => (p.kind === 'year' ? `year:${p.year}` : 'season');

/**
 * Rules section 13: the player can return to the start of this season or of any earlier year at any time, and the
 * game keeps every year's start for good (`returnYears`). A player whose failure comes back from every point the
 * panel offers (a choice made earlier than those points caused it: measured, seed 18 with the factors of candidate
 * A, comfort taken in year 35 swallowed that harvest and the next sowing, and `food_out` came in year 37, after both
 * points offered) goes back one more year each time: the latest kept year before the earliest point offered that
 * was not tried for this failure yet (`kept`: the years the campaign can return to; `year`: the year of the point the
 * failure returned to). Undefined when there is none.
 */
export function earlierYear(offers: readonly RtRestorePoint[], tried: ReadonlySet<string>, kept: readonly number[], year: number): RtRestorePoint | undefined {
  const offered = offers.flatMap((p) => (p.kind === 'year' ? [p.year] : []));
  const before = offered.length > 0 ? Math.min(...offered) : year;
  const back = kept.filter((y) => y < before && !tried.has(key({ kind: 'year', year: y }))).sort((a, b) => b - a)[0];
  return back === undefined ? undefined : { kind: 'year', year: back };
}

/** A policy as a driver; with `observe`, each session is watched by the observer it makes for its seed. */
export function tickRunDriver(policy: PolicyDef, observe?: (seed: number) => TickObserver): RunDriver {
  return { name: policy.name, description: policy.description, open: (seed, turnLimit) => new TickSession(policy, seed, turnLimit, observe?.(seed) ?? null) };
}

const listed: readonly RunDriver[] = POLICIES.map((p) => tickRunDriver(p));

export const TICK_DRIVER: CampaignDriver = {
  engine: 'rt',
  strategies: listed,
  byName: (name) => listed.find((s) => s.name === name),
};
