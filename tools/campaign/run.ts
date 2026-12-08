import { FAILURES, STAGES } from '../../src/sim/index.ts';
import type { FailureId } from '../../src/sim/index.ts';
import type { RunDriver, RunResult } from './driver.ts';
import { seasonRunDriver } from './season-driver.ts';
import type { Strategy } from './strategies.ts';
import { toBands } from './stats.ts';
import type { AnyUnitRecord, FailureRecord, RefusalRecord, RunRecord } from './types.ts';

export const DEFAULT_TURN_LIMIT = 400;

// The functions that play one unit of the season engine live in the season driver; the tests import this one from here.
export { playAction } from './season-driver.ts';
export type { RunResult } from './driver.ts';

function emptyCounts(): Record<FailureId, number> {
  return Object.fromEntries(FAILURES.map((f) => [f, 0])) as Record<FailureId, number>;
}

/**
 * Plays one seeded campaign through a driver and records it: the failures, the refusals, the stages, the skills and the
 * five-year bands. Names no engine. A season `Strategy` is accepted as it always was and is wrapped in the season driver.
 */
export function playRun(driver: RunDriver | Strategy, seed: number, turnLimit: number = DEFAULT_TURN_LIMIT): RunResult {
  const run = 'open' in driver ? driver : seasonRunDriver(driver);
  const session = run.open(seed, turnLimit);
  let units: AnyUnitRecord[] = [];
  const failures: FailureRecord[] = [];
  const refusals: RefusalRecord[] = [];
  let stuck: RunRecord['stuck'] = null;
  for (;;) {
    const step = session.advance();
    failures.push(...step.failures);
    const rollbackTo = step.rollbackTo;
    if (rollbackTo !== null) units = units.filter((u) => u.turn < rollbackTo);
    if (step.unit) units.push(step.unit);
    if (step.refusal) refusals.push(step.refusal);
    if (step.stuck) stuck = step.stuck;
    if (step.status !== 'playing') break;
  }

  const completed = session.completed();
  const finish = session.position();
  const stages: RunRecord['stages'] = {};
  for (const stage of STAGES) {
    const started = units.find((s) => s.started.includes(stage));
    const finished = units.find((s) => s.finished.includes(stage));
    if (started || finished) stages[stage] = { started: started?.turn ?? null, finished: finished?.turn ?? null };
  }
  const failureCounts = emptyCounts();
  for (const f of failures) failureCounts[f.kind] += 1;
  const record: RunRecord = {
    strategy: run.name,
    seed,
    completed,
    stopReason: completed ? 'complete' : refusals.length > 0 ? 'refused' : stuck ? 'stuck' : 'turn_limit',
    stuck,
    finishTurn: finish.turn,
    finishYear: finish.year,
    failures,
    refusals,
    failureCounts,
    stages,
    skills: units.flatMap((s) => s.learned.map((skill) => ({ skill, turn: s.turn }))),
    larderShortTurns: units.filter((s) => s.larderShort).map((s) => s.turn),
    bands: toBands(units),
  };
  // An engine's own part of the run follows the shared record (the season engine has none: its records keep their bytes).
  const own = session.own?.();
  if (own) return { record: { ...record, rt: own }, serialized: session.serialize() };
  return { record, serialized: session.serialize() };
}
