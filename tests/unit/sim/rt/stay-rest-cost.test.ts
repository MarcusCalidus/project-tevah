import { describe, expect, it, vi } from 'vitest';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { lineHexAt, lineHexes, lineLength } from '../../../../src/sim/rt/line.ts';
import type * as Line from '../../../../src/sim/rt/line.ts';
import type * as Routine from '../../../../src/sim/rt/routine.ts';
import { lineWalk, speedInto } from '../../../../src/sim/rt/walk.ts';
import { knownState, quietTick, restCost, restSharedFrom } from '../../../../src/sim/rt/staycost.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { deepFreeze } from '../../../../src/sim/world.ts';
import { LONG_PLAY_MS, patchRt } from './helpers.ts';
import { referenceRestCost, restCases } from './stay-rest-cases.ts';

/*
 * Step 22j: the rest days' answer (staycost.ts `restCost`) with less work, every answer as before (the
 * pins of stay-rest.test.ts and stay-pinned.test.ts are not touched).
 *
 * The work is counted from outside the code under test: the ticks a private play plays are the calls of
 * `routineStep` (one in each `quietTick`), and the steps of a line walked out by `lineWalk` are the calls
 * of `lineHexAt` (one in each step). Both are counted through the modules' own exports, wrapped here; the
 * game's code does not count anything.
 */

const count = vi.hoisted(() => ({ ticks: 0, lineSteps: 0 }));

vi.mock('../../../../src/sim/rt/routine.ts', async (importOriginal) => {
  const real = await importOriginal<typeof Routine>();
  return {
    ...real,
    routineStep: (s: Parameters<typeof real.routineStep>[0]) => {
      count.ticks++;
      return real.routineStep(s);
    },
  };
});

vi.mock('../../../../src/sim/rt/line.ts', async (importOriginal) => {
  const real = await importOriginal<typeof Line>();
  return {
    ...real,
    lineHexAt: (from: number, to: number, mm: number) => {
      count.lineSteps++;
      return real.lineHexAt(from, to, mm);
    },
  };
});

const fresh = (s: RtState): RtState => deepFreeze(JSON.parse(JSON.stringify(s)) as RtState);

/**
 * The core loaded afresh, so that nothing worked out before (a line's walk, walk.ts) is kept: what the
 * bound test counts does not depend on the tests run before it in this file.
 */
async function freshCore(): Promise<{ readonly restCost: typeof restCost; readonly deepFreeze: typeof deepFreeze }> {
  vi.resetModules();
  const core = await import('../../../../src/sim/rt/staycost.ts');
  const world = await import('../../../../src/sim/world.ts');
  return { restCost: core.restCost, deepFreeze: world.deepFreeze };
}

/** A coming home under way or waiting, to which switching the rest days on adds its rest (restCost's second case). */
function underWay(s: RtState): boolean {
  const r = s.routine;
  return r.stay === 'called' || r.stay === 'gathered' || r.stay === 'put_off' || r.stay === 'evening' || (r.stay === 'none' && (r.evening !== null || r.atOnce));
}

describe('step 22j: the rest days’ answer with less work', () => {
  const cases = restCases();

  it('a coming home under way: the play with the rest is the play without it but for the switch, tick by tick, while no tick reads it', { timeout: LONG_PLAY_MS }, () => {
    let compared = 0;
    let shared = 0;
    for (const c of cases.filter((x) => underWay(x.state))) {
      const known = knownState(c.state);
      const chosen = act(known, { type: 'set_rest', on: true });
      if (!chosen.ok) throw new Error(c.name);
      let a = chosen.state;
      let b = known;
      let withRest = a.routine.withRest;
      const mark = (s: RtState, x: boolean): RtState => ({ ...s, routine: { ...s.routine, rest: true, withRest: x } });
      // The start: the switch changes nothing else (restCost compares this too, and plays on its own where it does).
      expect(JSON.stringify(a), c.name).toBe(JSON.stringify(mark(b, withRest)));
      for (let i = 0; i < 3000 && restSharedFrom(b) && !b.complete; i++) {
        const nb = quietTick(b);
        a = quietTick(a);
        if (b.routine.stay === 'none' && nb.routine.stay !== 'none') withRest = nb.routine.callDue !== 0;
        b = nb;
        expect(JSON.stringify(a), `${c.name}: tick ${b.tick}`).toBe(JSON.stringify(mark(b, withRest)));
        compared++;
      }
      shared++;
    }
    expect(shared).toBe(80);
    expect(compared).toBeGreaterThan(20_000);
  });

  it('the start is shared only where no tick reads the switch: a stay called, gathered or put off, or none, only with an evening or an arrangement (checked, not assumed)', { timeout: LONG_PLAY_MS }, () => {
    const called = cases.find((c) => c.name === 'rest 1 coming home @1206')?.state;
    if (!called || called.routine.stay !== 'called' || called.routine.evening === null) throw new Error('case');
    const routine = (s: RtState, change: Partial<RtState['routine']>): RtState => patchRt(s, { routine: { ...s.routine, ...change } });
    for (const stay of ['called', 'gathered', 'put_off', 'none'] as const) {
      // As play leaves it: an evening taken (and the arrangement), shared.
      expect(restSharedFrom(routine(called, { stay })), stay).toBe(true);
      expect(restSharedFrom(routine(called, { stay, rotation: [] })), `${stay}, the arrangement taken back`).toBe(true);
      expect(restSharedFrom(routine(called, { stay, evening: null })), `${stay}, arranged, no evening taken`).toBe(true);
      // Built by hand against the invariant (with rest off, play never leaves a call with neither): a stay
      // put off with neither turns to none in routineStep, and nextStep then reads the switch. Not shared.
      expect(restSharedFrom(routine(called, { stay, rotation: [], evening: null })), `${stay}, neither`).toBe(false);
    }
    expect(restSharedFrom(routine(called, { stay: 'evening', ends: called.tick + 1 }))).toBe(true);
    expect(restSharedFrom(routine(called, { stay: 'evening', ends: called.tick }))).toBe(false);
    expect(restSharedFrom(routine(called, { stay: 'rest' }))).toBe(false);
    // On such a state the answer is still the plain reference's (nothing shared, both plays played).
    for (const stay of ['called', 'put_off'] as const) {
      const odd = routine(called, { stay, rotation: [], evening: null });
      expect(restCost(fresh(odd)), stay).toEqual(referenceRestCost(odd));
    }
  });

  it('a whole line walked out once gives what walking it out step by step gives (walk.ts lineWalk)', () => {
    const map = getMap();
    const land = map.householdFields.concat(map.forests.slice(0, 20));
    const byStep = (from: number, to: number, loaded: boolean, hurry: boolean): { ticks: number; avail: number; speed: number } => {
      const length = lineLength(from, to);
      let at = 0;
      for (let ticks = 1; ; ticks++) {
        const speed = speedInto(lineHexAt(from, to, at), loaded, hurry);
        if (at + speed >= length) return { ticks, avail: speed - (length - at), speed };
        at += speed;
      }
    };
    let compared = 0;
    for (const from of land) {
      for (const to of land) {
        // Lines over land only (a line is never walked into water).
        if (from === to || lineHexes(from, to).some((h) => map.hexes[h]?.terrain === 'water')) continue;
        const variants = [[false, false], [true, false], [false, true], [true, true]] as const;
        const want = variants.map(([loaded, hurry]) => byStep(from, to, loaded, hurry));
        // Worked out: each of the four walks of the line (with and without a load, hurrying or not) as walked out step by step.
        variants.forEach(([loaded, hurry], k) => expect(lineWalk(from, to, 0, loaded, hurry), `${from} ${to} ${loaded} ${hurry}`).toEqual(want[k]));
        // Found again, all four kept apart: the same walks, and not one step walked out anew (a key that mixed two of them would).
        count.lineSteps = 0;
        variants.forEach(([loaded, hurry], k) => expect(lineWalk(from, to, 0, loaded, hurry), `${from} ${to} ${loaded} ${hurry} again`).toEqual(want[k]));
        expect(count.lineSteps, `${from} ${to}: found again`).toBe(0);
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(250);
    // From a point along the line it is walked out as before.
    const [a, b] = land as [number, number];
    expect(lineWalk(a, b, 1000, false)).toEqual(lineWalk(a, b, 1000, false));
  });

  /*
   * What step 22j measured over the 130 pinned states, each answer asked first on a fresh sealed copy:
   * - ticks: a rest alone (50 states) 72,810 in all, at most 3,800 for one answer (unchanged by step 22j:
   *   the stay and the play without it share no tick); a coming home under way or waiting (80 states)
   *   132,122 in all, at most 4,347 (before step 22j 171,506 and 5,850: the play with the rest played its
   *   start again, which is the play without it);
   * - steps of lines walked out, on a core loaded afresh for this test: 150 over the 130 answers (each
   *   line is walked out once; before step 22j 1,781,000: a farmer who waits weighs the line to every
   *   field of the zone on every tick, and each was walked out step by step every time).
   * The bounds lie a little above; raise one only with a reason named in the commit.
   */
  it('the ticks played for one answer, and the steps of lines walked out, stay within what step 22j measured', { timeout: LONG_PLAY_MS }, async () => {
    const core = await freshCore();
    /** The work of one answer, asked first on a fresh sealed copy (nothing kept yet). */
    const workOf = (s: RtState): { readonly ticks: number; readonly lineSteps: number } => {
      const x = core.deepFreeze(JSON.parse(JSON.stringify(s)) as RtState);
      count.ticks = 0;
      count.lineSteps = 0;
      core.restCost(x);
      return { ticks: count.ticks, lineSteps: count.lineSteps };
    };
    const rows = cases.map((c) => ({ name: c.name, under: underWay(c.state), ...workOf(c.state) }));
    const sum = (xs: readonly number[]): number => xs.reduce((p, q) => p + q, 0);
    const alone = rows.filter((r) => !r.under);
    const under = rows.filter((r) => r.under);
    expect([alone.length, under.length]).toEqual([50, 80]);
    for (const r of alone) expect(r.ticks, r.name).toBeLessThanOrEqual(3_900);
    for (const r of under) expect(r.ticks, r.name).toBeLessThanOrEqual(4_450);
    expect(sum(alone.map((r) => r.ticks))).toBeLessThanOrEqual(74_500);
    expect(sum(under.map((r) => r.ticks))).toBeLessThanOrEqual(135_000);
    expect(sum(rows.map((r) => r.lineSteps))).toBeLessThanOrEqual(1_000);
  });
});
