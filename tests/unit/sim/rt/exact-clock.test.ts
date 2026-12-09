import { describe, expect, it } from 'vitest';
import { neighbours } from '../../../../src/sim/hex.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { stateAt, UNIT, walkOn } from '../../../../src/sim/rt/clock.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { escape } from '../../../../src/sim/rt/escape.ts';
import { entryCost } from '../../../../src/sim/rt/network.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { speedInto, ticksAlong } from '../../../../src/sim/rt/walk.ts';
import { stretchLength } from '../../../../src/sim/rt/zones.ts';
import { member } from './helpers.ts';
import { caseState, END, map, reachTime } from './late-recall.ts';
import type { LateCase } from './late-recall.ts';

/*
 * The second review of step 22b, point 1: the planner was a few thousandths of a tick stricter than the
 * safety check (every stretch rounded up to a thousandth of a tick, and one millimetre's time more), so it
 * gave up a member whom the check would count out in the very tick the window ends. Since step 22e the
 * planner counts on the walk's own clock (clock.ts), exactly as the tick loop walks.
 *
 * The reviewer's case: seed 3, the far uplands under threat, Shem at the tar pit (hex 237). Walking out
 * takes exactly 50 ticks to be counted outside. With 50 ticks left the planner gave up and he was lost at
 * tick 5399; with 51 he came home.
 */

const atTarPit = (left: number): LateCase => ({ seed: 3, share: null, where: { kind: 'place', hex: 237 }, role: null, zone: null, load: null, field: -1, threatened: 'far_uplands', unsafe: null, left });

/** Plays from the recall to the window's end: the failure's tick, or null. */
function lostAt(s: RtState): number | null {
  let x = s;
  while (x.tick < END) {
    const r = tick(x);
    if (!r.ok) return x.tick;
    x = r.state;
  }
  return null;
}

describe('the second review of step 22b, point 1: the planner counts a walk exactly as the tick loop walks it', () => {
  it('brings the member at the tar pit out with exactly the 50 ticks he needs, and gives him up with 49', () => {
    expect(map.hexes[237]?.region).toBe('far_uplands');
    expect(reachTime(caseState(atTarPit(50)), { kind: 'place', hex: 237 })).toBe(50);
    for (const left of [50, 51]) {
      const s = act(caseState(atTarPit(left)), { type: 'recall', members: ['shem'] });
      if (!s.ok) throw new Error(s.reason);
      const w = working(s.state);
      expect(escape(w, w.members.find((m) => m.id === 'shem') as WorkingMember), `${left}`).not.toBeNull();
      expect(lostAt(s.state), `${left}`).toBeNull();
    }
    const s = act(caseState(atTarPit(49)), { type: 'recall', members: ['shem'] });
    if (!s.ok) throw new Error(s.reason);
    const w = working(s.state);
    expect(escape(w, w.members.find((m) => m.id === 'shem') as WorkingMember)).toBeNull();
    expect(lostAt(s.state)).toBe(END - 1);
    expect(member(s.state, 'shem').where).toEqual({ kind: 'place', hex: 237 });
  });

  it('agrees with the tick loop’s count of every walk home from a place (`ticksAlong`), to the tick', () => {
    // From every piece of land outside the threatened region, on the planner's way home in the middle
    // of a season (331 of them): the clock's arrival is the tick loop's.
    const s = caseState(atTarPit(1200));
    const w = working(s);
    const m = w.members.find((x) => x.id === 'shem') as WorkingMember;
    let checked = 0;
    for (const h of map.hexes) {
      if (h.terrain === 'water' || h.region === 'far_uplands' || h.index === map.home) continue;
      m.where = { kind: 'place', hex: h.index };
      const plan = escape(w, m);
      if (!plan?.home) continue;
      expect(stateAt(plan.arrives) - s.tick, `${h.index}`).toBe(ticksAlong(plan.way, 0, false, true));
      checked++;
    }
    expect(checked).toBe(331);
  });

  it('carries what is left of a tick into the next stretch, rounded down, as `walkWays` does', () => {
    // From a tick's start a walk of a whole number of ticks ends on the tick; part of a tick carries on.
    const hex = map.hexes.find((h) => h.terrain === 'plain' && neighbours(h.index).some((n) => entryCost(n) !== null))?.index as number;
    const next = neighbours(hex).find((n) => entryCost(n) !== null) as number;
    const speed = speedInto(next, false, true);
    expect(walkOn(10 * UNIT, speed, 3 * speed)).toBe(13 * UNIT);
    const mid = walkOn(10 * UNIT, speed, speed + 1);
    expect(stateAt(mid)).toBe(12);
    // What is left of tick 12, at another pace: (speed − 1) mm at `speed`, so ⌊(speed − 1) × 459 ÷ speed⌋ at 459.
    const length = stretchLength(hex, next);
    expect(walkOn(mid, 459, length)).toBe(12 * UNIT + (length - Math.floor(((speed - 1) * 459) / speed)) * (UNIT / 459));
  });
});
