import { rt } from '../../src/sim/index.ts';
import type { StepOutcome } from './driver.ts';
import type { QuickCheck } from './quick.ts';
import { CAREFUL, CARELESS } from './rt-policy.ts';
import type { PolicyDef } from './rt-policy.ts';
import { playRun } from './run.ts';
import { tickRunDriver } from './tick-driver.ts';
import type { FailureRecord, RunRecord } from './types.ts';

/*
 * The quick checks of the engine in ticks, part of `npm run campaign -- --quick` (the gate) and alone with
 * `--engine rt --quick` (docs/rtwp-rules.md section 19):
 * - the same seed twice gives the same saved text, byte for byte (the campaign as `rtSaves` writes it);
 * - the careful player plays ten years on each seed with every action accepted and no failure;
 * - each careless policy reaches its failure, and the campaign goes on after it from its restore point, without that
 *   failure again, for some years.
 * Rules section 19 also asks that the careful player completes and that each careless campaign can still be completed
 * after its failure. With the values of the balance pass (candidate A, 2026-12-08) both hold: 60 of 60 careful
 * campaigns complete, in years 37 to 43, and every careless one of seeds 1 to 10 completes after its failure
 * (docs/balance/2026-12-08-fifth-pass.md). Playing whole campaigns here for three seeds and four policies would make
 * the gate's quick check long, so it checks the first years and the years after each failure; one whole careful
 * campaign and one whole careless campaign to the finished ark are played by tests/unit/campaign/rt-complete.test.ts.
 */

const SEASON_TICKS = rt.SEASON_TICKS;
const SEASONS_PER_YEAR = 4;

export interface RtQuickOptions {
  readonly seeds: readonly number[];
  /** Years the careful player plays on each seed. */
  readonly carefulYears: number;
  /** Seasons of the determinism check. */
  readonly sameSeasons: number;
  /** Years each careless campaign must play on after its failure, without that failure again. */
  readonly yearsAfter: number;
  /** Years within which a careless policy is looked at for its failure. */
  readonly yearLimit: number;
}

export const RT_QUICK_DEFAULTS: RtQuickOptions = { seeds: [1, 2, 3], carefulYears: 10, sameSeasons: 8, yearsAfter: 5, yearLimit: 30 };

/** A careless campaign played past its failure. */
export interface Past {
  readonly policy: string;
  readonly seed: number;
  /** The policy's own failure, or null when it did not come within the limit. */
  readonly failure: FailureRecord | null;
  /** The restore point the run went on from after it (after the replays at its tick, the earliest point taken). */
  readonly from: number | null;
  /** Ticks played from that point on (the state's tick at the end, less `from`). */
  readonly ticksAfter: number;
  /** Failures of the same kind at a later tick than the policy's own. */
  readonly again: readonly FailureRecord[];
  /** Every failure of the run, and how it ended (`playing` when it was stopped after its years). */
  readonly failures: readonly FailureRecord[];
  readonly status: StepOutcome['status'];
}

/**
 * Plays a careless policy on a seed until `yearsAfter` years after the restore point its own failure returned it to,
 * or for `yearLimit` years when the failure does not come; says where the failure came and what came after it.
 */
export function playPast(policy: PolicyDef, seed: number, yearsAfter: number, yearLimit: number): Past {
  const session = tickRunDriver(policy).open(seed, yearLimit * SEASONS_PER_YEAR);
  const failures: FailureRecord[] = [];
  let own: FailureRecord | null = null;
  let from: number | null = null;
  let status: StepOutcome['status'];
  const tickNow = () => session.position().turn * SEASON_TICKS;
  for (;;) {
    const step = session.advance();
    for (const f of step.failures) {
      failures.push(f);
      if (own === null && f.kind === policy.expects && f.step === 'plan' && f.unexpected === false) own = f;
      // The replays at the failure's tick may take the run back further: it goes on from the last point taken.
      if (own !== null && f.tick === own.tick && f.back !== undefined) from = f.back;
    }
    status = step.status;
    if (status !== 'playing') break;
    if (from !== null && tickNow() >= from + yearsAfter * SEASONS_PER_YEAR * SEASON_TICKS) break;
  }
  const again = own === null ? [] : failures.filter((f) => f.kind === policy.expects && (f.tick ?? 0) > (own.tick ?? 0));
  return { policy: policy.name, seed, failure: own, from, ticksAfter: from === null ? 0 : tickNow() - from, again, failures, status };
}

/**
 * The failures of other kinds that a careless run met besides its own, for the check's detail line: the check asks
 * only that the careless player's own failure does not come again, and a reader of the gate's output should still
 * see what else happened on the way back (a late evening, for one, calls the family home in the farming year).
 */
function others(p: Past): string {
  const rest = p.failures.filter((f) => p.failure !== null && f.kind !== p.failure.kind);
  return rest.length === 0 ? '' : `, also ${rest.map((f) => `${f.kind} at ${f.tick}`).join(' and ')}`;
}

/** The determinism check: the careful player on a seed, twice, gives the same saved campaign. */
export function sameTwice(seed: number, seasons: number): { readonly same: boolean; readonly bytes: number } {
  const a = playRun(tickRunDriver(CAREFUL), seed, seasons).serialized;
  const b = playRun(tickRunDriver(CAREFUL), seed, seasons).serialized;
  return { same: a.length > 0 && a === b, bytes: a.length };
}

/** The careful player's runs: ten years each, every action accepted, no failure, no member idle without a reason. */
export function carefulRuns(seeds: readonly number[], years: number): RunRecord[] {
  return seeds.map((seed) => playRun(tickRunDriver(CAREFUL), seed, years * SEASONS_PER_YEAR).record);
}

/** The checks of the engine in ticks for `--quick`: one result per check. */
export function rtQuickChecks(options: Partial<RtQuickOptions> = {}): QuickCheck[] {
  const o = { ...RT_QUICK_DEFAULTS, ...options };
  const checks: QuickCheck[] = [];
  const first = o.seeds[0] ?? 1;

  const twice = sameTwice(first, o.sameSeasons);
  checks.push({
    name: `rt: the same seed played twice gives the same saved campaign, byte for byte (seed ${first}, ${o.sameSeasons} seasons)`,
    ok: twice.same,
    detail: `${twice.bytes} bytes`,
  });

  const careful = carefulRuns(o.seeds, o.carefulYears);
  const ticks = o.carefulYears * SEASONS_PER_YEAR * SEASON_TICKS;
  const bad = careful.filter((r) => r.failures.length > 0 || (r.rt?.refusedActions.length ?? 0) > 0 || (r.rt?.ticks ?? 0) !== ticks || (r.rt?.idleWithoutReasonTicks ?? 0) > 0);
  checks.push({
    name: `rt: the careful player plays ${o.carefulYears} years on seeds ${o.seeds.join(', ')} with every action accepted and no failure`,
    ok: bad.length === 0,
    detail: careful
      .map((r) => `seed ${r.seed}: ${r.rt?.ticks} ticks, ${r.failures.map((f) => `${f.kind} at ${f.tick}`).join(' ') || 'no failure'}, ${r.rt?.refusedActions.length} refused, ${r.rt?.idleWithoutReasonTicks} idle without reason`)
      .join('; '),
  });

  for (const policy of CARELESS) {
    const runs = o.seeds.map((seed) => playPast(policy, seed, o.yearsAfter, o.yearLimit));
    const reached = runs.filter((p) => p.failure !== null);
    const after = o.yearsAfter * SEASONS_PER_YEAR * SEASON_TICKS;
    const goesOn = reached.every((p) => p.ticksAfter >= after && p.again.length === 0 && (p.status === 'playing' || p.status === 'limit' || p.status === 'complete'));
    checks.push({
      name: `rt: ${policy.name} reaches ${policy.expects} and the campaign goes on ${o.yearsAfter} years after it without it again`,
      ok: reached.length > 0 && goesOn,
      detail: runs
        .map((p) =>
          p.failure === null
            ? `seed ${p.seed}: not within ${o.yearLimit} years`
            : `seed ${p.seed}: at tick ${p.failure.tick}, on from ${p.from}, ${p.ticksAfter} ticks after, ${p.again.length} again${others(p)}${p.status === 'stuck' ? ', stuck' : ''}`,
        )
        .join('; '),
    });
  }
  return checks;
}
