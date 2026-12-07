import {
  MEMBERS,
  changeDesign,
  checkOrder,
  endSeason,
  forecast,
  newCampaign,
  referenceTurn,
  restartSeason,
  returnToYear,
  serializeCampaign,
  stageStatus,
  unityWord,
  yearOf,
} from '../../src/sim/index.ts';
import type { Campaign, FailureId, GameState, ReferenceTurn, SectionId, SeasonPlan, StageId } from '../../src/sim/index.ts';
import type { CampaignDriver, RunDriver, RunSession, StepOutcome } from './driver.ts';
import { recoveryAction, STRATEGIES } from './strategies.ts';
import type { Strategy } from './strategies.ts';
import { emptyTasks } from './stats.ts';
import type { FailureRecord, RefusalRecord, SeasonRecord, Stocks } from './types.ts';

/*
 * The season engine's driver: the only implementation of the driver interface so far. Everything here that
 * is about orders, designs, the forecast, restarting a season and returning to a year belongs to this engine.
 */

interface Played {
  readonly ok: true;
  readonly campaign: Campaign;
  readonly season: SeasonRecord;
}
interface NotPlayed {
  readonly ok: false;
  readonly kind: FailureId;
  readonly section: SectionId | undefined;
}
/** The simulation refused the season without a failure: the campaign is complete. Recorded as what it is. */
interface Refused {
  readonly ok: false;
  readonly refusal: 'campaign_complete';
}

function stocksOf(state: GameState): Stocks {
  return {
    logsPiles: state.piles.reduce((sum, p) => sum + p.logs, 0),
    logsSite: state.stock.logs,
    beams: state.stock.beams,
    rawTarPiles: state.piles.reduce((sum, p) => sum + p.rawTar, 0),
    rawTarSite: state.stock.rawTar,
    pitch: state.stock.pitch,
    larder: state.stock.larder,
    stores: state.stock.stores,
  };
}

function stageSets(state: GameState): { started: StageId[]; finished: StageId[] } {
  const status = stageStatus(state);
  return {
    started: status.filter((s) => s.built > 0).map((s) => s.stage),
    finished: status.filter((s) => s.finished).map((s) => s.stage),
  };
}

/** Plays one season: the design changes, then the plan. Records the season when it resolves. */
export function playAction(campaign: Campaign, action: ReferenceTurn): Played | NotPlayed | Refused {
  let c = campaign;
  for (const change of action.design) {
    const result = changeDesign(c, change.section, change.values);
    if (result.ok) c = result.campaign;
  }
  const before = c.current;
  const plan: SeasonPlan = action.plan;
  const short = forecast(before, plan).foodSeasons < 2;
  const result = endSeason(c, plan);
  if (!result.ok) {
    if ('failure' in result) {
      const section = result.failure.params.section;
      return { ok: false, kind: result.failure.id, section: typeof section === 'string' ? (section as SectionId) : undefined };
    }
    return { ok: false, refusal: result.refusal };
  }
  const after = result.campaign.current;
  const refused = new Set(result.report.filter((r) => r.id === 'order_refused').map((r) => r.params.member));
  const tasks = emptyTasks();
  let maxHaulCost = 0;
  for (const member of MEMBERS) {
    const order = plan.orders[member];
    tasks[!order || refused.has(member) ? 'stay' : order.task] += 1;
    if (order?.task === 'haul' && !refused.has(member)) {
      const check = checkOrder(before, member, order);
      if (check.ok) maxHaulCost = Math.max(maxHaulCost, check.cost);
    }
  }
  const was = stageSets(before);
  const now = stageSets(after);
  const season: SeasonRecord = {
    turn: before.turn,
    tasks,
    stocks: stocksOf(after),
    unity: unityWord(after),
    regionsThreatened: after.regions.filter((r) => r.status === 'threatened').length,
    regionsUnsafe: after.regions.filter((r) => r.status === 'unsafe').length,
    maxHaulCost,
    larderShort: short,
    started: now.started.filter((s) => !was.started.includes(s)),
    finished: now.finished.filter((s) => !was.finished.includes(s)),
    learned: after.learned.filter((s) => !before.learned.includes(s)),
  };
  return { ok: true, campaign: result.campaign, season };
}

const PLAYING: StepOutcome = { status: 'playing', failures: [], unit: null, rollbackTo: null, refusal: null, stuck: null };

/**
 * One campaign of the season engine. On a failure the season is restarted and played as the reference would
 * (with the failed design section as commanded); if that fails too, the run returns to the start of the year
 * once and plays the reference until it is past the failed turn; if that fails, the run is stuck. A run also
 * stops at the turn limit.
 */
class SeasonSession implements RunSession {
  private campaign: Campaign;
  private correctedUntil = -1;
  private returnedAt = -1;
  private attempts = 0;
  private lastFailure: FailureId | null = null;
  private readonly maxAttempts: number;
  private readonly strategy: Strategy;
  private readonly turnLimit: number;

  constructor(strategy: Strategy, seed: number, turnLimit: number) {
    this.strategy = strategy;
    this.turnLimit = turnLimit;
    this.campaign = newCampaign(seed);
    this.maxAttempts = turnLimit * 8 + 100;
  }

  advance(): StepOutcome {
    const campaign = this.campaign;
    if (campaign.current.complete) return { ...PLAYING, status: 'complete' };
    if (campaign.current.turn >= this.turnLimit) return { ...PLAYING, status: 'limit' };
    const turn = campaign.current.turn;
    if (++this.attempts > this.maxAttempts) {
      return { ...PLAYING, status: 'stuck', stuck: { kind: this.lastFailure ?? 'unity_lost', turn } };
    }
    const corrected = turn <= this.correctedUntil;
    const failures: FailureRecord[] = [];
    let played = playAction(campaign, corrected ? recoveryAction(campaign, null) : this.strategy.act(campaign));
    if (!played.ok && 'refusal' in played) return this.refused(turn, failures, played.refusal);
    if (!played.ok) {
      failures.push({ turn, kind: played.kind, step: 'plan' });
      this.lastFailure = played.kind;
      const restarted = restartSeason(campaign);
      played = playAction(restarted, recoveryAction(restarted, played));
      if (!played.ok && 'refusal' in played) return this.refused(turn, failures, played.refusal);
      if (!played.ok) {
        failures.push({ turn, kind: played.kind, step: 'restart' });
        this.lastFailure = played.kind;
        if (this.returnedAt === turn) return { ...PLAYING, status: 'stuck', failures, stuck: { kind: played.kind, turn } };
        const back = returnToYear(campaign, yearOf(turn));
        if (back === null) return { ...PLAYING, status: 'stuck', failures, stuck: { kind: played.kind, turn } };
        this.campaign = back;
        this.correctedUntil = turn;
        this.returnedAt = turn;
        return { ...PLAYING, failures, rollbackTo: back.current.turn };
      }
    }
    this.campaign = played.campaign;
    return { ...PLAYING, failures, unit: played.season };
  }

  private refused(turn: number, failures: readonly FailureRecord[], reason: RefusalRecord['reason']): StepOutcome {
    return { ...PLAYING, status: 'refused', failures, refusal: { turn, reason } };
  }

  completed(): boolean {
    return this.campaign.current.complete;
  }

  position(): { turn: number; year: number } {
    const turn = this.campaign.current.turn;
    return { turn, year: yearOf(Math.max(0, turn - 1)) };
  }

  serialize(): string {
    return serializeCampaign(this.campaign);
  }
}

/** A season strategy as a driver. */
export function seasonRunDriver(strategy: Strategy): RunDriver {
  return {
    name: strategy.name,
    description: strategy.description,
    open: (seed, turnLimit) => new SeasonSession(strategy, seed, turnLimit),
  };
}

export const FARM_ORDERS_KEPT = 1;

/**
 * Too few farmers: the reference plan with all but one farm order turned into staying at home. The larder runs out
 * and the season fails with `food_out`. (One farmer fewer per field, `farmers: -1`, no longer starves a household on
 * the fixed seeds, and neglecting worship or rest ends in `unity_lost` before the larder is empty; hence this
 * plan edit.) Offered by name for the quick checks only, and not in the list of strategies, so that the reports keep their list.
 */
const tooFewFarmers: Strategy = {
  name: 'too_few_farmers',
  description: 'Only one farm order a season, the other farmers stay at home: the larder runs out (a check of the quick mode).',
  options: {},
  act(campaign) {
    const turn = referenceTurn(campaign.current);
    let farms = 0;
    const orders = Object.fromEntries(Object.entries(turn.plan.orders).filter(([, order]) => order?.task !== 'farm' || farms++ < FARM_ORDERS_KEPT));
    return { design: turn.design, plan: { ...turn.plan, orders } };
  },
};

const listed: readonly RunDriver[] = STRATEGIES.map(seasonRunDriver);
const quickOnly: readonly RunDriver[] = [seasonRunDriver(tooFewFarmers)];

export const SEASON_DRIVER: CampaignDriver = {
  engine: 'season',
  strategies: listed,
  byName: (name) => listed.find((s) => s.name === name) ?? quickOnly.find((s) => s.name === name),
};
