import { describe, expect, it } from 'vitest';
import { LINE_MAX_MM } from '../../../../src/sim/data/rt.ts';
import type { RegionId } from '../../../../src/sim/ids.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { stateAt } from '../../../../src/sim/rt/clock.ts';
import { escape } from '../../../../src/sim/rt/escape.ts';
import { lineHexes, lineLength } from '../../../../src/sim/rt/line.ts';
import { entryCost } from '../../../../src/sim/rt/network.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { lineWalk } from '../../../../src/sim/rt/walk.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { acting, member, patchRt, withMembers } from './helpers.ts';
import { admitted, base, CHANGEABLE, map, PINNED, regionsOf, START, WINDOW } from './escape-cases.ts';

/*
 * The lead's task after decisions 193 and 194: a member on a line when the alert comes. The exhaustive
 * check (escape-cases.ts) recalls a member standing at the centre of every piece of land on the ways;
 * since decision 193 a member can be between two pieces of a zone's land instead, on a line. This file
 * shows that such a member is covered in every state of the regions the course admits, by a bound:
 *
 * - A recalled member on a line walks on to one of its two ends (escape.ts, `lineSource`: both ends are
 *   sources) and from there along the ways. Hurrying, no line the game allows takes longer than LONGEST
 *   ticks from one end to the other (every line between two hexes of land whose length is within
 *   LINE_MAX_MM, the longest a zone's land allows and `validate` accepts, and whose every hex can be
 *   walked: a superset of the lines `straightTicks` lets a member walk).
 * - From the centre of an end, in every admitted state, the exhaustive check finds a way out of every
 *   threatened region within OUT ticks (its pinned worst, `PINNED`). An end is land the member stood on
 *   with a way home before the alert, so it is one of the check's cases; a walk takes the same ticks
 *   whenever it starts on a tick, and the windows' deadlines stay where they are.
 * - So a way out exists within LONGEST + OUT ticks, which stays under four fifths of the window (as
 *   network.test.ts (b) holds for one region alone), and the planner, which tries both ends, finds one.
 * - Both counts are at the unloaded pace, as the exhaustive check's: nobody carries on a line
 *   (line-load.test.ts: a member with a load never begins one, a load is taken up only at a place, and
 *   a save with a loaded member on a line is refused).
 *
 * The planner and the engine are held to it: every allowed line at its middle, in both directions, in
 * the state where every changeable region it touches is threatened (where the course admits that), and
 * the slowest lines played tick by tick from the recall to the window's end.
 */

/** Every line a member could walk across a zone (both directions): within LINE_MAX_MM, every hex it touches walkable, home and the ark not an end. */
const LINES: readonly (readonly [number, number])[] = (() => {
  const land = map.hexes.filter((h) => h.terrain !== 'water' && h.index !== map.home && h.index !== map.ark).map((h) => h.index);
  const out: [number, number][] = [];
  for (const a of land) {
    for (const b of land) {
      if (a === b || lineLength(a, b) > LINE_MAX_MM) continue;
      if (lineHexes(a, b).some((h) => entryCost(h) === null)) continue;
      out.push([a, b]);
    }
  }
  return out;
})();

const hurried = (a: number, b: number): number => lineWalk(a, b, 0, false, true).ticks;
const LONGEST = Math.max(...LINES.map(([a, b]) => hurried(a, b)));
const OUT = Math.max(...PINNED.map((t) => t.worstOut));

/** The changeable regions a line touches. */
const touchedRegions = (a: number, b: number): RegionId[] => [...new Set(lineHexes(a, b).map((h) => map.hexes[h]?.region as RegionId))].filter((r) => CHANGEABLE.includes(r)).sort();

/** The state of the regions with every changeable region the line touches threatened and the others safe, if the course admits it. */
function threatenedAlong(a: number, b: number): RegionId[] | null {
  const regions = touchedRegions(a, b);
  if (regions.length === 0) return null;
  const sub = CHANGEABLE.reduce((n, r, i) => (regions.includes(r) ? n | (1 << i) : n), 0);
  return admitted({ mask: 0, sub }) ? regions : null;
}

/** Japheth on the line from `a` to `b`, half way, at the start of season 7 with `threatened` under threat (window to the end of season 8). */
function onTheLine(a: number, b: number, threatened: readonly RegionId[]): RtState {
  return withMembers(patchRt(base, { tick: START, violence: 0, regions: regionsOf([], threatened) }), {
    japheth: { where: { kind: 'line', from: a, to: b, mm: Math.floor(lineLength(a, b) / 2) }, route: [], doing: 'walk_to_work', why: null },
  });
}

describe('decisions 193 and 194: a member on a line when the alert comes is out of every threatened region before its window ends', () => {
  it(`bounds it: the longest line, hurried, plus the slowest way out from any piece of land, stays under four fifths of the window`, () => {
    // Measured 2026-12-08: 14,393 lines between two hexes (28,786 in both directions); the longest takes
    // 254 ticks hurried (from hex 120 to hex 126, 120 m, across the hills); the slowest way out from the
    // centre of any piece of land in an admitted state 334 ticks: 588 of the window's 1200, under 960.
    expect(LINES).toHaveLength(28786);
    expect(LONGEST).toBe(254);
    expect(OUT).toBe(334);
    expect(WINDOW).toBe(1200);
    expect(LONGEST + OUT).toBeLessThanOrEqual((4 / 5) * WINDOW);
  });

  it('is what the planner finds: from the middle of every line, in both directions, with every region the line touches threatened, a way out in time', () => {
    let planned = 0;
    let worst = 0;
    for (const [a, b] of LINES) {
      const threatened = threatenedAlong(a, b);
      if (threatened === null) continue;
      const s = withMembers(onTheLine(a, b, threatened), { japheth: { recall: { from: [] } } });
      const w = working(s);
      const plan = escape(w, w.members.find((x) => x.id === 'japheth') as WorkingMember);
      expect(plan, `${a}-${b}`).not.toBeNull();
      if (plan === null) continue;
      const out = stateAt(plan.out) - START;
      expect(out, `${a}-${b}`).toBeLessThanOrEqual(LONGEST + OUT);
      worst = Math.max(worst, out);
      planned++;
    }
    // Measured: 21,044 of the lines in both directions touch a changeable region whose threat the course
    // admits (those that touch only protected land are never under threat). The slowest is counted out of
    // every threatened region in the state of tick 516 after the recall, within the bound of 588 (measured
    // as 532 until step 22e, when `out` was the moment the centre beyond the border was reached, on a clock
    // rounded up).
    expect(planned).toBe(21044);
    expect(worst).toBe(516);
  });

  it('is what the engine does: the twelve slowest lines, recalled half way, played tick by tick to the window’s end', () => {
    const slowest = LINES.filter(([a, b]) => threatenedAlong(a, b) !== null)
      .map(([a, b]) => ({ a, b, t: hurried(a, b) }))
      .sort((x, y) => y.t - x.t || x.a - y.a || x.b - y.b)
      .slice(0, 12);
    expect(slowest).toHaveLength(12);
    for (const { a, b } of slowest) {
      const threatened = threatenedAlong(a, b) as RegionId[];
      let s = acting(onTheLine(a, b, threatened), { type: 'recall', members: ['japheth'] });
      expect(member(s, 'japheth').recall, `${a}-${b}`).not.toBeNull();
      while (s.tick < START + WINDOW) {
        const r = tick(s);
        expect(r.ok, `${a}-${b} at ${s.tick}`).toBe(true);
        if (!r.ok) break;
        s = r.state;
      }
      expect(threatened, `${a}-${b}`).not.toContain(map.hexes[hexOfMember(member(s, 'japheth'))]?.region);
    }
  });
});
