import { STAGES, getMap, rt, rtEngine } from '../../src/sim/index.ts';
import type {
  Failure,
  MaterialId,
  MemberId,
  RtAction,
  RtActRefusal,
  RtEvent,
  RtOrder,
  RtOrderCheck,
  RtState,
  RtView,
  StageId,
} from '../../src/sim/index.ts';
import type { CampaignDriver, RunDriver, RunSession, StepOutcome } from './driver.ts';
import { RULES } from './rt-rules.ts';
import { POLICIES } from './rt-policy.ts';
import type { Policy, PolicyDef, PolicyInput, Trigger } from './rt-policy.ts';
import { UnitRecorder, stocksOf } from './tick-record.ts';
import type { ActionRefusalRecord, TickRecord, TickRunRecord } from './types.ts';

/*
 * The driver of the engine in ticks (docs/rtwp-rules.md). One recording unit is one season of 300 ticks. A session
 * plays a campaign tick by tick, asks its policy at each season's start and when something happened, carries out the
 * policy's actions, and records every tick.
 */

/** What the session needs of the engine. Step 21's campaign with restore points replaces `PlainEngine` here, and only here. */
interface Engine {
  /** The state now (the harness's; the policy never sees it). */
  readonly state: RtState;
  /** Advances one tick: the events it told, or the failure (and the state stays where it was). */
  tick(): { readonly ok: true; readonly events: readonly RtEvent[] } | { readonly ok: false; readonly failure: Failure };
  act(action: RtAction): { readonly ok: true } | { readonly ok: false; readonly reason: RtActRefusal };
  view(): RtView;
  checkOrder(member: MemberId, order: RtOrder): RtOrderCheck;
  serialize(): string;
}

/**
 * The engine as step 20 leaves it: a state that `tick` and `act` advance. A failure ends the run (`food_out`,
 * `unity_lost`, `design_mismatch`). Step 21 adds `newRtCampaign`, `tickCampaign`, `actCampaign` and `returnTo`: an engine
 * built on them goes back to the restore point instead, and `TickSession.failed` decides whether the run goes on.
 */
class PlainEngine implements Engine {
  state: RtState;

  constructor(seed: number) {
    this.state = rtEngine.newRtGame(seed);
  }

  tick() {
    const result = rtEngine.tick(this.state);
    if (!result.ok) return result;
    this.state = result.state;
    return { ok: true as const, events: result.events };
  }

  act(action: RtAction) {
    const result = rtEngine.act(this.state, action);
    if (!result.ok) return result;
    this.state = result.state;
    return { ok: true as const };
  }

  view(): RtView {
    return rtEngine.view(this.state);
  }

  checkOrder(member: MemberId, order: RtOrder): RtOrderCheck {
    return rtEngine.checkOrder(this.state, member, order);
  }

  serialize(): string {
    return JSON.stringify(this.state);
  }
}

const SEASON_TICKS = rt.SEASON_TICKS;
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

/** One campaign of the engine in ticks under one policy. */
class TickSession implements RunSession {
  private readonly engine: Engine;
  private readonly policy: Policy;
  private readonly observer: TickObserver | null;
  private readonly tickLimit: number;
  private pending: Trigger[] = ['start'];
  private events: RtEvent[] = [];
  private readonly refused: ActionRefusalRecord[] = [];
  private readonly idle: { tick: number; member: MemberId }[] = [];
  private idleCount = 0;
  private readonly stageTicks = new Map<StageId, number>();
  private readonly materialOf: (stage: StageId) => MaterialId;
  /** The view at the end of the last season (or at the start): what a unit compares its stages and skills with. */
  private sample: RtView;
  private readonly places = { home: getMap().home, site: getMap().ark };

  constructor(policy: PolicyDef, seed: number, turnLimit: number, observer: TickObserver | null = null) {
    this.engine = new PlainEngine(seed);
    this.observer = observer;
    this.policy = policy.make();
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
      if (tick % SEASON_TICKS === 0 && !this.pending.includes('start')) this.pending.push('season');
      if (this.pending.length > 0) this.decide();
      const before = this.engine.state;
      const result = this.engine.tick();
      if (!result.ok) {
        const unit = this.unit(turn, recorder, atStart);
        const failure = { turn, kind: result.failure.id, step: 'plan' as const };
        return { ...none, status: 'stuck', failures: [failure], unit, stuck: { kind: result.failure.id, turn } };
      }
      const after = this.engine.state;
      const ends = rt.endsSeason(before.tick);
      recorder.record(before, after, result.events, ends);
      this.observer?.tick?.(before, after, result.events);
      this.notice(before, after, result.events);
      if (after.complete || ends) return { ...none, unit: this.unit(turn, recorder, atStart) };
    }
  }

  /** Asks the policy (with the view, the events since it was last asked and why), carries out its actions, and asks again while they changed something. */
  private decide(): void {
    const triggers = this.pending;
    let events = this.events;
    this.pending = [];
    this.events = [];
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const input: PolicyInput = {
        view: this.engine.view(),
        events,
        triggers,
        checkOrder: (member, order) => this.engine.checkOrder(member, order),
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
    return { ticks: this.engine.state.tick, stageYears, refusedActions: [...this.refused], idleWithoutReason: [...this.idle], idleWithoutReasonTicks: this.idleCount };
  }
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
