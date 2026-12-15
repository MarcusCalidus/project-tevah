import type { MemberId } from '../../../../src/sim/ids.ts';
import { forecast } from '../../../../src/sim/queries.ts';
import { doWork, resolveSeason } from '../../../../src/sim/resolve.ts';
import type { GameState, Order, SeasonPlan } from '../../../../src/sim/types.ts';
import type { ForecastAnswer, SeasonAnswer, WarnAnswer, WorkAnswer } from './oracle.ts';

/*
 * Step 32a: the season engine's own answers to the questions of the parity tests (`oracle.ts`), worked
 * out today and held to the record. STEP 32d deletes this file with the season engine, and with it the
 * comparison in `oracle.ts`; the record stays and answers alone.
 */

/** Tier 1's work step (`doWork`, rules section 9) for these orders, with no worship, rest or focus: what each member's order gave. */
export function liveWork(game: GameState, plan: SeasonPlan): WorkAnswer {
  const result = doWork(game, plan);
  return Object.entries(plan.orders).map(([m, o]) => {
    const member = m as MemberId;
    const order = o as Order;
    const e = result.effective[member];
    const out = result.outputs.find((x) => x.member === member && x.task === order.task);
    const refused = e.order.task === order.task ? null : (result.report.find((r) => r.id === 'order_refused' && r.params['member'] === member) ?? result.report.find((r) => r.id === 'order_refused') ?? null);
    return { member, task: e.order.task, amount: out?.amount ?? 0, cost: e.cost, refused };
  });
}

/** Tier 1's season (`resolveSeason`): what rules section 14's parity test reads of the next state. */
export function liveSeason(game: GameState, plan: SeasonPlan): SeasonAnswer {
  const r = resolveSeason(game, plan);
  if (!r.ok) return { ok: false, failure: r.failure.id };
  const s = r.state;
  return {
    ok: true,
    stock: s.stock,
    fields: s.fields,
    violence: s.violence,
    timber: s.timber,
    disagreement: s.disagreement,
    namedEvents: s.namedEvents,
    regions: s.regions.map((x) => x.status),
    unity: s.unity,
    worshipNeglect: s.worshipNeglect,
    restNeglect: s.restNeglect,
  };
}

/** Tier 1's season (`resolveSeason`): the events it tells (a warning's response among them). */
export function liveWarn(game: GameState, plan: SeasonPlan): WarnAnswer {
  const r = resolveSeason(game, plan);
  return r.ok ? { ok: true, events: r.events } : { ok: false, failure: r.failure.id };
}

/** Tier 1's food forecast (`forecast` in queries.ts) for a plan. */
export function liveForecast(game: GameState, plan: SeasonPlan): ForecastAnswer {
  const f = forecast(game, plan);
  return {
    foodSeasons: f.foodSeasons,
    seasonsToHarvest: f.seasonsToHarvest,
    foodLastsToHarvest: f.foodLastsToHarvest,
    expectedCrop: f.expectedCrop,
    foodSeasonsWithCrop: f.foodSeasonsWithCrop,
  };
}
