import { referenceTurn } from '../../src/sim/index.ts';
import type { ReferenceOptions } from '../../src/sim/index.ts';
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
 * Too few farmers: one farmer fewer than the reference per field, and no worship evening (the reference options
 * `farmers: -1, worship: false`). Alone, either of the two still gets through on the fixed seeds; together the larder
 * runs out. Defined here and not in the list of strategies, so that the reports keep their list.
 */
export const TOO_FEW_FARMERS: Partial<ReferenceOptions> = { farmers: -1, worship: false };
const tooFewFarmers: Strategy = {
  name: 'too_few_farmers',
  description: 'One farmer fewer and no worship: the larder runs out (a check of the quick mode).',
  options: TOO_FEW_FARMERS,
  act: (campaign) => referenceTurn(campaign.current, TOO_FEW_FARMERS),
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
