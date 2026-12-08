import { describe, expect, it } from 'vitest';
import { rt, rtEngine } from '../../../src/sim/index.ts';
import { auditMarkdown, auditRun } from '../../../tools/campaign/rt-audit.ts';
import { CAREFUL, internals, newMemory } from '../../../tools/campaign/rt-policy.ts';
import { benchCases, benchMarkdown, bestCase, bestCaseMarkdown, runBench } from '../../../tools/campaign/rt-bench.ts';
import { LINE_SHARE, RULES, seasonWork } from '../../../tools/campaign/rt-rules.ts';

/*
 * The bench without a policy (tools/campaign/rt-bench.ts) and the audit of the careful player against it
 * (tools/campaign/rt-audit.ts): they run, they measure what they say, and they stay out of the game's state (the
 * bench holds its own state; the audit only watches). Short runs: the full bench is `node tools/campaign/bench.ts`.
 */

const cases = benchCases({ farming: 4, timber: 8 });
const named = (prefix: string) => {
  const c = cases.find((k) => k.name.startsWith(prefix));
  if (!c) throw new Error(prefix);
  return c;
};

describe('the bench', () => {
  it('a farmer alone on the nearest field sows, tends, reaps and carries a year’s crop home', () => {
    const r = runBench(named('farming: 1 on the nearest field'));
    expect(r.ticks).toBe(4 * rt.SEASON_TICKS);
    expect(r.years.length).toBe(1);
    const y = r.years[0];
    expect(y?.sown).toBeGreaterThan(0);
    expect(y?.tended).toBeGreaterThan(0);
    expect(r.made.reaped).toBeGreaterThan(0);
    expect(r.made.foodHome).toBeGreaterThan(0);
    expect(r.made.foodHome).toBeLessThanOrEqual(r.made.reaped + 1e-6);
    expect(r.tier1Food).toBeGreaterThan(0);
  });

  it('the near wood’s chain fells, hauls and hews, and nothing else', () => {
    const r = runBench(named('timber: feller, hauler, hewer, near wood'));
    expect(r.made.felled).toBeGreaterThan(0);
    expect(r.trips.logs.trips).toBeGreaterThan(0);
    expect(r.made.hewn).toBeGreaterThan(0);
    expect(r.made.reaped).toBe(0);
    expect(r.made.coated).toBe(0);
  });

  it('is deterministic, and writes its tables and the best case', () => {
    const c = named('joining: a joiner alone');
    expect(JSON.stringify(runBench(c))).toBe(JSON.stringify(runBench(c)));
    const results = [named('farming: 1 on the nearest field'), named('timber: a hewer alone'), c].map((k) => runBench(k));
    expect(benchMarkdown(results)).toContain('| joining: a joiner alone');
    expect(bestCaseMarkdown(bestCase(results))).toContain('2076');
  });
});

describe('the careful player’s farming plan', () => {
  it('at the start puts one farmer on each field it takes, every field a zone of its own', () => {
    const state = rtEngine.newRtGame(1);
    const plan = internals.planFarming(new internals.Sight(rtEngine.view(state)), newMemory(), true);
    expect(plan.length).toBeGreaterThan(0);
    for (const p of plan) expect(p.farmers).toBe(1);
    expect(new Set(plan.map((p) => p.hex)).size).toBe(plan.length);
  });
});

describe('the audit', () => {
  it('watches a run without changing it, and reports it', () => {
    const a = auditRun(CAREFUL, 1, 8);
    expect(a.bands.length).toBeGreaterThan(0);
    expect(a.bands[0]?.memberTicks).toBe(8 * 8 * rt.SEASON_TICKS);
    expect(a.years.length).toBe(2);
    const md = auditMarkdown([a], { feller: 7, hauler: 30, hewer: 9, joiner: 7, tar_gatherer: 4, pitch_worker: 7, farmer: 4.7 }, 'Audit');
    expect(md).toContain('## Fields year by year, seed 1');
  });
});

describe('the careful player’s share of a season’s work for each line is what the bench measures', () => {
  // The bench's own cases and length (16 seasons): `node tools/campaign/bench.ts` gives the same numbers.
  const full = benchCases();
  const caseOf = (prefix: string) => {
    const c = full.find((k) => k.name.startsWith(prefix));
    if (!c) throw new Error(prefix);
    return c;
  };
  const rows = [
    { role: 'feller', prefix: 'timber: feller, hauler, hewer, near wood', made: 'felled', base: seasonWork('fell') * RULES.FELL_FACTOR },
    { role: 'hewer', prefix: 'timber: a hewer alone', made: 'hewn', base: seasonWork('hew') * RULES.HEW_FACTOR },
    { role: 'joiner', prefix: 'joining: a joiner alone', made: 'joined', base: seasonWork('join') * RULES.JOIN_FACTOR },
    { role: 'tar_gatherer', prefix: 'tar: gatherer, hauler, pitch worker', made: 'gathered', base: seasonWork('gather_tar') * RULES.GATHER_FACTOR },
    { role: 'pitch_worker', prefix: 'tar: a pitch worker alone', made: 'boiled', base: seasonWork('boil_tar') * RULES.BOIL_FACTOR },
  ] as const;
  for (const row of rows) {
    it(`${row.role}: LINE_SHARE ${LINE_SHARE[row.role]}`, { timeout: 120_000 }, () => {
      const r = runBench(caseOf(row.prefix));
      const perSeason = r.made[row.made] / (r.ticks / rt.SEASON_TICKS);
      expect(Math.abs(perSeason / row.base - LINE_SHARE[row.role])).toBeLessThanOrEqual(0.01);
    });
  }
});
