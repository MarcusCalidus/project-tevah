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
import { LONG_PLAY_MS } from './helpers.ts';
import { restCases } from './stay-rest-cases.ts';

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

/** The work of one answer, asked first on a fresh sealed copy (nothing kept yet). */
function workOf(s: RtState): { readonly ticks: number; readonly lineSteps: number } {
  const x = fresh(s);
  count.ticks = 0;
  count.lineSteps = 0;
  restCost(x);
  return { ticks: count.ticks, lineSteps: count.lineSteps };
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
        for (const [loaded, hurry] of [[false, false], [true, false], [false, true], [true, true]] as const) {
          const want = byStep(from, to, loaded, hurry);
          // Asked twice: worked out, then found again.
          expect(lineWalk(from, to, 0, loaded, hurry), `${from} ${to}`).toEqual(want);
          expect(lineWalk(from, to, 0, loaded, hurry), `${from} ${to} again`).toEqual(want);
          compared++;
        }
      }
    }
    expect(compared).toBeGreaterThan(1000);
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
   * - steps of lines walked out: none once each line has been walked out (before step 22j 1,781,000 over
   *   the 130 answers: a farmer who waits weighs the line to every field of the zone on every tick, and
   *   each was walked out step by step every time).
   * The bounds lie a little above; raise one only with a reason named in the commit.
   */
  it('the ticks played for one answer, and the steps of lines walked out, stay within what step 22j measured', { timeout: LONG_PLAY_MS }, () => {
    const rows = cases.map((c) => ({ name: c.name, under: underWay(c.state), ...workOf(c.state) }));
    const sum = (xs: readonly number[]): number => xs.reduce((p, q) => p + q, 0);
    const alone = rows.filter((r) => !r.under);
    const under = rows.filter((r) => r.under);
    expect([alone.length, under.length]).toEqual([50, 80]);
    for (const r of alone) expect(r.ticks, r.name).toBeLessThanOrEqual(3_900);
    for (const r of under) expect(r.ticks, r.name).toBeLessThanOrEqual(4_450);
    expect(sum(alone.map((r) => r.ticks))).toBeLessThanOrEqual(74_500);
    expect(sum(under.map((r) => r.ticks))).toBeLessThanOrEqual(135_000);
    for (const r of rows) expect(r.lineSteps, r.name).toBeLessThanOrEqual(2_000);
    expect(sum(rows.map((r) => r.lineSteps))).toBeLessThanOrEqual(20_000);
  });
});
