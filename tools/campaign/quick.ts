import { referenceTurn } from '../../src/sim/index.ts';
import { playRun } from './run.ts';
import { strategyByName } from './strategies.ts';
import type { Strategy } from './strategies.ts';
import type { RunRecord } from './types.ts';

export interface QuickCheck {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

export interface QuickOptions {
  readonly seeds: readonly number[];
  /** Sanity bound for the reference strategy, in years. Not a balance target. */
  readonly maxYear: number;
  readonly turnLimit: number;
  readonly play: typeof playRun;
}

export const QUICK_DEFAULTS: QuickOptions = { seeds: [1, 2, 3], maxYear: 60, turnLimit: 400, play: playRun };

function strategy(name: string) {
  const s = strategyByName(name);
  if (!s) throw new Error(`unknown strategy ${name}`);
  return s;
}

/**
 * Too few farmers: the reference plan with all but one farm order turned into staying at home. The larder runs out
 * and the season fails with `food_out`. (One farmer fewer per field, `farmers: -1`, no longer starves a household on
 * the fixed seeds, and neglecting worship or rest ends in `unity_lost` before the larder is empty; hence this
 * plan edit.) Defined here and not in the list of strategies, so that the reports keep their list.
 */
export const FARM_ORDERS_KEPT = 1;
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

const count = (runs: readonly RunRecord[], kind: 'member_in_danger' | 'design_mismatch' | 'food_out'): number => runs.reduce((sum, r) => sum + r.failureCounts[kind], 0);

/** The checks of `--quick`: one result per check. */
export function quickChecks(options: Partial<QuickOptions> = {}): QuickCheck[] {
  const o = { ...QUICK_DEFAULTS, ...options };
  const play = (name: string) => o.seeds.map((seed) => o.play(strategy(name), seed, o.turnLimit));
  const reference = play('reference');
  const careless = play('careless_design');
  const ignore = play('ignore_threat');
  const noWorship = play('no_worship');
  const neverSmith = play('never_smith');
  const checks: QuickCheck[] = [];

  const refRecords = reference.map((r) => r.record);
  const refBad = refRecords.filter((r) => !r.completed || r.finishYear > o.maxYear || r.failures.length > 0);
  checks.push({
    name: `reference completes on seeds ${o.seeds.join(', ')} with no failure, within ${o.maxYear} years`,
    ok: refBad.length === 0,
    detail: refRecords.map((r) => `seed ${r.seed}: ${r.completed ? `year ${r.finishYear}` : r.stopReason}, ${r.failures.length} failures`).join('; '),
  });

  const again = o.play(strategy('reference'), o.seeds[0] ?? 1, o.turnLimit);
  const first = reference[0];
  checks.push({
    name: 'the same seed played twice gives byte-identical campaigns',
    ok: first !== undefined && first.serialized === again.serialized && first.serialized.length > 0,
    detail: `${again.serialized.length} bytes`,
  });

  const carelessRecords = careless.map((r) => r.record);
  checks.push({
    name: 'careless_design produces a design_mismatch and still completes',
    ok: count(carelessRecords, 'design_mismatch') > 0 && carelessRecords.every((r) => r.completed),
    detail: `${count(carelessRecords, 'design_mismatch')} design_mismatch, ${carelessRecords.filter((r) => r.completed).length} of ${carelessRecords.length} completed`,
  });

  const ignoreRecords = ignore.map((r) => r.record);
  checks.push({
    name: 'ignore_threat produces a member_in_danger and still completes',
    ok: count(ignoreRecords, 'member_in_danger') > 0 && ignoreRecords.every((r) => r.completed),
    detail: `${count(ignoreRecords, 'member_in_danger')} member_in_danger, ${ignoreRecords.filter((r) => r.completed).length} of ${ignoreRecords.length} completed`,
  });

  const noWorshipRecords = noWorship.map((r) => r.record);
  const lost = noWorshipRecords.reduce((sum, r) => sum + r.failureCounts.unity_lost, 0);
  checks.push({
    name: 'no_worship produces a unity_lost',
    ok: lost > 0,
    detail: `${lost} unity_lost, ${noWorshipRecords.filter((r) => r.completed).length} of ${noWorshipRecords.length} completed`,
  });

  const smithVisits = (r: RunRecord): number => r.bands.reduce((sum, b) => sum + b.memberSeasons.visit_smith, 0);
  const visits = refRecords.map(smithVisits);
  const slower = neverSmith.map((r, i) => r.record.completed && refRecords[i] !== undefined && r.record.finishTurn > (refRecords[i] as RunRecord).finishTurn);
  checks.push({
    name: 'the reference visits a smith, and never_smith finishes later than the reference',
    ok: visits.length > 0 && visits.every((v) => v > 0) && slower.every(Boolean),
    detail: o.seeds.map((seed, i) => `seed ${seed}: ${visits[i]} visits, never_smith turn ${neverSmith[i]?.record.finishTurn} against ${refRecords[i]?.finishTurn}`).join('; '),
  });

  const farmers = o.seeds.map((seed) => o.play(tooFewFarmers, seed, o.turnLimit).record);
  checks.push({
    name: 'too few farmers produce a food_out',
    ok: count(farmers, 'food_out') > 0,
    detail: `${count(farmers, 'food_out')} food_out on seeds ${o.seeds.join(', ')}`,
  });

  const all = [...refRecords, ...carelessRecords, ...ignoreRecords];
  const bad = all.filter((r) => r.stopReason === 'stuck' || r.stopReason === 'turn_limit' || r.stopReason === 'refused');
  checks.push({
    name: 'no run is stuck and none reaches the turn limit',
    ok: bad.length === 0,
    detail: bad.length === 0 ? `${all.length} runs` : bad.map((r) => `${r.strategy} seed ${r.seed}: ${r.stopReason}`).join('; '),
  });
  return checks;
}

export function formatChecks(checks: readonly QuickCheck[]): string {
  return checks.map((c) => `${c.ok ? 'ok  ' : 'FAIL'} ${c.name} (${c.detail})`).join('\n');
}
