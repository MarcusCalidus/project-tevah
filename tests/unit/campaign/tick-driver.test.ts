import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { MEMBERS, rt, rtSaves } from '../../../src/sim/index.ts';
import { playBatch } from '../../../tools/campaign/batch.ts';
import { playRun } from '../../../tools/campaign/run.ts';
import { summarize } from '../../../tools/campaign/report.ts';
import { earlierYear, tickRunDriver, TICK_DRIVER } from '../../../tools/campaign/tick-driver.ts';
import { CAREFUL } from '../../../tools/campaign/rt-policy.ts';
import type { RunDriver } from '../../../tools/campaign/driver.ts';
import type { RunRecord } from '../../../tools/campaign/types.ts';
import { TIME_KEYS } from '../../../tools/campaign/types.ts';
import { readFileSync } from 'node:fs';
import { expectTypeOf } from 'vitest';
import type { RtState } from '../../../src/sim/index.ts';
import type { PolicyInput } from '../../../tools/campaign/rt-policy.ts';
import { HOLDERS } from '../../../tools/eslint-rules/hidden.ts';

const SEASON = rt.SEASON_TICKS;

function reference(): RunDriver {
  const d = TICK_DRIVER.byName('reference');
  if (!d) throw new Error('reference');
  return d;
}

const sha = (text: string): string => createHash('sha256').update(text).digest('hex');

describe('the engine in ticks is deterministic in the harness', () => {
  it('the same seed and policy give the same saved campaign, byte for byte, at a fixed season (pinned)', () => {
    const a = playRun(reference(), 1, 8);
    const b = playRun(reference(), 1, 8);
    expect(a.serialized).toBe(b.serialized);
    expect(JSON.stringify(a.record)).toBe(JSON.stringify(b.record));
    expect(a.record.rt?.ticks).toBe(8 * SEASON);
    // The text is the campaign as the game saves it (rtSaves), restore points included, and it loads again.
    const loaded = rtSaves.loadRtCampaign(a.serialized);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) expect(rtSaves.serializeRtCampaign(loaded.campaign)).toBe(a.serialized);
    // Pinned: the campaign of seed 1 after eight seasons under the careful player. It changes when the engine or the
    // policy changes what happens; then look at why, and pin the new hash in the same change.
    expect(sha(a.serialized)).toBe('17fea53bc7495eec6be125f4904e6c4ac8542c8e14924f60682098651c9f7c88');
  });

  it('another seed gives another state', () => {
    expect(playRun(reference(), 2, 4).serialized).not.toBe(playRun(reference(), 1, 4).serialized);
  });
});

describe('a run of the engine in ticks', () => {
  // Three seeds, at least twenty years each unless the run ended earlier with a failure.
  const SEEDS = [1, 2, 3];
  const LIMIT = 80;
  let runs: RunRecord[] = [];
  // Three whole runs of twenty years: under the load of the whole suite they take longer than a hook's default time
  // (ten seconds). No test here measures time.
  beforeAll(() => {
    runs = SEEDS.map((seed) => playRun(reference(), seed, LIMIT).record);
  }, 120_000);

  it('plays twenty years on each seed to the limit, with no failure', () => {
    // A failure no longer ends a run (the campaign goes back to its restore point), so every run reaches the limit; the
    // careful player answers every alert and should never fail (rules section 19).
    for (const r of runs) expect({ seed: r.seed, stop: r.stopReason, ticks: r.rt?.ticks, failures: r.failures }).toEqual({ seed: r.seed, stop: 'turn_limit', ticks: LIMIT * SEASON, failures: [] });
    // The checks below must see at least twenty years of play on every seed, or they prove little.
    for (const r of runs) expect({ seed: r.seed, years: r.finishYear >= 20 }).toEqual({ seed: r.seed, years: true });
  });

  it('every action the careful player sends is accepted', () => {
    for (const r of runs) expect({ seed: r.seed, refused: r.rt?.refusedActions }).toEqual({ seed: r.seed, refused: [] });
  });

  it('no member is ever idle without a reason', () => {
    for (const r of runs) expect({ seed: r.seed, idle: r.rt?.idleWithoutReasonTicks }).toEqual({ seed: r.seed, idle: 0 });
  });

  it('time by what members were doing sums to eight times the ticks played, in every band and over the run', () => {
    for (const r of runs) {
      let ticks = 0;
      for (const b of r.bands) {
        const own = b.rt;
        expect(own).toBeDefined();
        if (!own) continue;
        const time = TIME_KEYS.reduce((sum, k) => sum + own.time[k], 0);
        expect(time).toBe(MEMBERS.length * own.ticks);
        const roles = Object.values(own.roleTicks).reduce((sum, n) => sum + n, 0);
        expect(roles).toBe(MEMBERS.length * own.ticks);
        ticks += own.ticks;
      }
      expect(ticks).toBe(r.rt?.ticks);
    }
  });

  it('the bands add up to the run: seasons, ticks, and five-year spans', () => {
    for (const r of runs) {
      expect(r.bands.reduce((sum, b) => sum + b.seasons, 0)).toBe(r.finishTurn);
      expect(r.bands.reduce((sum, b) => sum + (b.rt?.ticks ?? 0), 0)).toBe(r.rt?.ticks);
      r.bands.forEach((b, i) => {
        expect(b.band).toBe(i);
        expect(b.firstYear).toBe(i * 5 + 1);
        if (i < r.bands.length - 1) expect(b.seasons).toBe(20);
      });
    }
  });

  it('records the stage years, the low stocks and unity as words', () => {
    for (const r of runs) {
      expect(Object.keys(r.rt?.stageYears ?? {})).toContain('frame');
      for (const b of r.bands) {
        expect(b.rt?.low.larder).toBeGreaterThanOrEqual(0);
        expect(Object.values(b.unityWords).reduce((sum, n) => sum + n, 0)).toBe(b.seasons);
      }
    }
  });

  it('records what was produced, by the role of who did it: logs hauled to the site, food carried home', () => {
    for (const r of runs) {
      const sum = (role: 'hauler' | 'farmer', product: 'logs_hauled' | 'food_carried') => r.bands.reduce((n, b) => n + (b.rt?.produced[role][product] ?? 0), 0);
      expect({ seed: r.seed, hauled: sum('hauler', 'logs_hauled') > 0, carried: sum('farmer', 'food_carried') > 0 }).toEqual({ seed: r.seed, hauled: true, carried: true });
    }
  });

  it('plays no tick twice: with no failure there is no return to a restore point', () => {
    for (const r of runs) expect({ seed: r.seed, played: r.rt?.ticksPlayed }).toEqual({ seed: r.seed, played: r.rt?.ticks });
  });
});

describe('the record of the engine in ticks keeps no count of evenings or warning visits', () => {
  // Keys that would be a count of worship evenings, prayers or warning visits. The task `warn` (member-seasons, a share
  // of time, as in the season engine) and the idle reasons of a member called home are time, not counts.
  const COUNT = /evening|worship|prayer|warning|warned|warns|warn_?count|visits?_?warn/i;
  const keys = (value: unknown, out: Set<string>): Set<string> => {
    if (Array.isArray(value)) for (const v of value) keys(v, out);
    else if (value !== null && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        out.add(k);
        keys(v, out);
      }
    }
    return out;
  };

  it('in a run in which evenings are held, neither the record nor the summary nor the report has such a key', () => {
    const batch = playBatch({ seeds: 1, firstSeed: 1, strategies: [], turnLimit: 16 }, playRun, TICK_DRIVER);
    const run = batch.runs[0];
    expect(run).toBeDefined();
    // Evenings were held: the family was at home together for a share of the time.
    expect(run?.bands.reduce((sum, b) => sum + (b.rt?.time.at_home ?? 0), 0)).toBeGreaterThan(0);
    const found = [...keys(batch, new Set())].filter((k) => COUNT.test(k));
    expect(found).toEqual([]);
    const summary = summarize('reference', batch.runs);
    expect([...keys(summary, new Set())].filter((k) => COUNT.test(k))).toEqual([]);
  });
});

describe('the policy is a player: it sees the view and acts through the engine', () => {
  it('gets exactly the view, the events, the triggers and the order check; the view is frozen and holds no hidden value', () => {
    const seen: unknown[] = [];
    const watching = {
      ...CAREFUL,
      make() {
        const inner = CAREFUL.make();
        return (input: Parameters<typeof inner>[0]) => {
          seen.push(input);
          return inner(input);
        };
      },
    };
    playRun(tickRunDriver(watching), 1, 2);
    expect(seen.length).toBeGreaterThan(1);
    // Names of hidden values of the state. `prepared.violence` is the yes or no the interface shows (a boolean), and
    // `unity` is the word; a number under either name would be the hidden level.
    const HIDDEN = /^(seed|rng|unityValue|changeAt|safeAfter|preparedUntil|lastWarnSeason|lastWarnTurn|worshipNeglect|restNeglect|nearSettlement)$/;
    const deepFrozen = (value: unknown, path: string, out: string[]): void => {
      if (value === null || typeof value !== 'object') return;
      if (!Object.isFrozen(value)) out.push(path);
      for (const [k, v] of Object.entries(value)) {
        if (HIDDEN.test(k)) out.push(`${path}.${k} (hidden)`);
        if ((k === 'violence' || k === 'unity') && typeof v === 'number') out.push(`${path}.${k} (a number)`);
        deepFrozen(v, `${path}.${k}`, out);
      }
    };
    for (const input of seen.slice(0, 5)) {
      expect(Object.keys(input as object).sort()).toEqual(['checkOrder', 'events', 'failure', 'triggers', 'view']);
      // The failure the panel shows only after a return to a restore point: none in a run without one.
      expect((input as { failure: unknown }).failure).toBeNull();
      const problems: string[] = [];
      deepFrozen((input as { view: unknown }).view, 'view', problems);
      expect(problems).toEqual([]);
      expect(typeof (input as { view: { unity: unknown } }).view.unity).toBe('string');
    }
  });
});

describe('the policy cannot reach a state', () => {
  it('its input has no member that is or holds a state (type guard)', () => {
    type Values = PolicyInput[keyof PolicyInput];
    expectTypeOf<Extract<Values, RtState>>().toEqualTypeOf<never>();
    expectTypeOf<PolicyInput>().not.toHaveProperty('state');
    expectTypeOf<Parameters<PolicyInput['checkOrder']>>().toEqualTypeOf<Parameters<PolicyInput['checkOrder']>>();
  });

  it.each(['tools/campaign/rt-policy.ts', 'tools/campaign/rt-rules.ts'])('%s imports none of the holders and nothing but the sim index and its own rules', (file) => {
    const text = readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
    const imports = [...text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'([^']+)'/g)];
    expect(imports.length).toBeGreaterThan(0);
    for (const [, names, from] of imports) {
      expect(['../../src/sim/index.ts', './rt-rules.ts']).toContain(from);
      const imported = (names ?? '').split(',').map((n) => n.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]).filter(Boolean);
      for (const name of imported) expect(HOLDERS, `${file} imports ${name}`).not.toContain(name);
    }
    // No other way in: no dynamic import, no require, no namespace import.
    expect(text).not.toMatch(/\bimport\s*\(|\brequire\s*\(|import\s+\*\s+as/);
  });
});

describe('a failure that comes back from every point the panel offers is met from an earlier year', () => {
  const offers = [{ kind: 'year', year: 37 }, { kind: 'year', year: 36 }] as const;
  const kept = [1, 2, 33, 34, 35, 36, 37];

  it('is the latest kept year before the earliest year the panel offers (the driver asks only once those are all taken)', () => {
    expect(earlierYear(offers, new Set(), kept, 37)).toEqual({ kind: 'year', year: 35 });
  });

  it('goes back one more year each time, and none past the first kept year', () => {
    expect(earlierYear(offers, new Set(['season', 'year:37', 'year:36']), kept, 37)).toEqual({ kind: 'year', year: 35 });
    expect(earlierYear(offers, new Set(['season', 'year:37', 'year:36', 'year:35']), kept, 37)).toEqual({ kind: 'year', year: 34 });
    expect(earlierYear(offers, new Set(['year:35', 'year:34', 'year:33', 'year:2', 'year:1']), kept, 37)).toBeUndefined();
  });

  it('with no year offered (a failure in the first year), the years before the point returned to', () => {
    expect(earlierYear([], new Set(['season']), [1], 1)).toBeUndefined();
    expect(earlierYear([], new Set(['season']), [1, 2, 3], 3)).toEqual({ kind: 'year', year: 2 });
  });
});
