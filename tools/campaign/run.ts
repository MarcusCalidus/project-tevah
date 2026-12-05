import {
  FAILURES,
  MEMBERS,
  STAGES,
  changeDesign,
  checkOrder,
  endSeason,
  forecast,
  newCampaign,
  restartSeason,
  returnToYear,
  serializeCampaign,
  stageStatus,
  unityWord,
  yearOf,
} from '../../src/sim/index.ts';
import type { Campaign, FailureId, GameState, ReferenceTurn, SectionId, StageId, SeasonPlan } from '../../src/sim/index.ts';
import { recoveryAction } from './strategies.ts';
import type { Strategy } from './strategies.ts';
import { emptyTasks, toBands } from './stats.ts';
import type { FailureRecord, RefusalRecord, RunRecord, SeasonRecord, Stocks } from './types.ts';

export const DEFAULT_TURN_LIMIT = 400;

export interface RunResult {
  readonly record: RunRecord;
  /** The campaign at the end of the run, for the determinism check. */
  readonly campaign: Campaign;
  readonly serialized: string;
}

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

function emptyCounts(): Record<FailureId, number> {
  return Object.fromEntries(FAILURES.map((f) => [f, 0])) as Record<FailureId, number>;
}

/**
 * Plays one seeded campaign with a strategy. On a failure the season is restarted and played as
 * the reference would (with the failed design section as commanded); if that fails too, the run
 * returns to the start of the year once and plays the reference until it is past the failed
 * turn; if that fails, the run is stuck. A run also stops at the turn limit.
 */
export function playRun(strategy: Strategy, seed: number, turnLimit: number = DEFAULT_TURN_LIMIT): RunResult {
  let campaign = newCampaign(seed);
  let seasons: SeasonRecord[] = [];
  const failures: FailureRecord[] = [];
  const refusals: RefusalRecord[] = [];
  let correctedUntil = -1;
  let returnedAt = -1;
  let stuck: RunRecord['stuck'] = null;
  let attempts = 0;
  const maxAttempts = turnLimit * 8 + 100;

  while (!campaign.current.complete && campaign.current.turn < turnLimit && stuck === null) {
    if (++attempts > maxAttempts) {
      stuck = { kind: failures[failures.length - 1]?.kind ?? 'unity_lost', turn: campaign.current.turn };
      break;
    }
    const turn = campaign.current.turn;
    const corrected = turn <= correctedUntil;
    let played = playAction(campaign, corrected ? recoveryAction(campaign, null) : strategy.act(campaign));
    if (!played.ok && 'refusal' in played) {
      refusals.push({ turn, reason: played.refusal });
      break;
    }
    if (!played.ok) {
      failures.push({ turn, kind: played.kind, step: 'plan' });
      const restarted = restartSeason(campaign);
      played = playAction(restarted, recoveryAction(restarted, played));
      if (!played.ok && 'refusal' in played) {
        refusals.push({ turn, reason: played.refusal });
        break;
      }
      if (!played.ok) {
        failures.push({ turn, kind: played.kind, step: 'restart' });
        if (returnedAt === turn) {
          stuck = { kind: played.kind, turn };
        } else {
          const back = returnToYear(campaign, yearOf(turn));
          if (back === null) stuck = { kind: played.kind, turn };
          else {
            campaign = back;
            seasons = seasons.filter((s) => s.turn < back.current.turn);
            correctedUntil = turn;
            returnedAt = turn;
          }
        }
        continue;
      }
    }
    campaign = played.campaign;
    seasons.push(played.season);
  }

  const completed = campaign.current.complete;
  const finishTurn = campaign.current.turn;
  const stages: RunRecord['stages'] = {};
  for (const stage of STAGES) {
    const started = seasons.find((s) => s.started.includes(stage));
    const finished = seasons.find((s) => s.finished.includes(stage));
    if (started || finished) stages[stage] = { started: started?.turn ?? null, finished: finished?.turn ?? null };
  }
  const failureCounts = emptyCounts();
  for (const f of failures) failureCounts[f.kind] += 1;
  const record: RunRecord = {
    strategy: strategy.name,
    seed,
    completed,
    stopReason: completed ? 'complete' : refusals.length > 0 ? 'refused' : stuck ? 'stuck' : 'turn_limit',
    stuck,
    finishTurn,
    finishYear: yearOf(Math.max(0, finishTurn - 1)),
    failures,
    refusals,
    failureCounts,
    stages,
    skills: seasons.flatMap((s) => s.learned.map((skill) => ({ skill, turn: s.turn }))),
    larderShortTurns: seasons.filter((s) => s.larderShort).map((s) => s.turn),
    bands: toBands(seasons),
  };
  return { record, campaign, serialized: serializeCampaign(campaign) };
}
