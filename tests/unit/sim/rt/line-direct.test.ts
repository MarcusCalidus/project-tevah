import { describe, expect, it } from 'vitest';
import { stateAt } from '../../../../src/sim/rt/clock.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { escape } from '../../../../src/sim/rt/escape.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { cutOff } from '../../../../src/sim/rt/walk.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { acting, allExplored, fedGame, isHome, member, patchRt, run, runUntil, withMembers } from './helpers.ts';
import { caseState, END, map } from './late-recall.ts';

/*
 * The second review of step 22b, point 4: two rules on a line that only a long sweep held, or nothing.
 */

const regionOf = (h: number) => map.hexes[h]?.region;

/**
 * Seed 7, Shem a feller on the line from hex 43 to hex 18 at 20,000 mm, in hex 19 (eastern_plain, safe).
 * Every region eastern_plain borders (upper_river, river_bend, far_uplands) is unsafe: from where he
 * stands no land leads home. Recalled.
 */
function shutInOnLine(): RtState {
  const base = allExplored(fedGame(7, 1e6));
  const closed = ['upper_river', 'river_bend', 'far_uplands'];
  const s = patchRt(withMembers(base, { shem: { where: { kind: 'line', from: 43, to: 18, mm: 20000 }, route: [], role: 'feller', zone: centreOf(18), doing: 'walk_to_work', why: null } }), {
    tick: END + 10,
    violence: 0,
    regions: base.regions.map((r) => (closed.includes(r.id) ? { ...r, status: 'unsafe' as const, changeAt: 12, named: false } : { ...r, status: 'safe' as const, changeAt: -1, named: false })),
  });
  return acting(s, { type: 'recall', members: ['shem'] });
}

describe('the second review of step 22b, point 4: a rule on a line, each with a direct test', () => {
  it('counts a recalled member on a line who has no way home as cut off, puts a talk off while he is, and calls it again once a way opens', () => {
    // Rules section 7: while a member is cut off from home a coming home (and a talk) is put off. Shem and
    // Japheth disagree; the talk is called.
    const s0 = shutInOnLine();
    expect(regionOf(hexOfMember(member(s0, 'shem')))).toBe('eastern_plain');
    const w = working(s0);
    const shem = w.members.find((m) => m.id === 'shem') as WorkingMember;
    // The nearest safe land is where he stands: he waits there.
    expect(escape(w, shem)).toMatchObject({ home: false, off: false, stop: 20000 });
    expect(cutOff(w, shem)).toBe(true);
    const s = acting(patchRt(s0, { disagreement: { a: 'shem', b: 'japheth', variant: 0 } }), { type: 'talk' });
    expect(s.talk?.stage).toBe('called');
    const off = run(s, 1);
    expect(off.talk).toEqual({ stage: 'put_off', ends: -1 });
    const later = run(off, 100);
    expect(later.talk?.stage).toBe('put_off');
    expect(member(later, 'shem')).toMatchObject({ where: { kind: 'line', from: 43, to: 18, mm: 20000 }, why: 'cut_off', recall: { from: [] } });
    // upper_river is safe again: he has a way home over the land under him, and the talk is called again.
    const open = patchRt(later, { regions: later.regions.map((r) => (r.id === 'upper_river' ? { ...r, status: 'safe' as const, changeAt: -1 } : r)) });
    const again = run(open, 1);
    expect(again.talk?.stage).toBe('called');
    expect(isHome(runUntil(again, (x) => isHome(x, 'shem'), 2000), 'shem')).toBe(true);
  });

  it('counts a line’s end as reached within its tick, and the ways on from there with what is left of that tick', () => {
    // Seed 7, Shem on the line 18 to 21 at 9999 mm, upper_river under threat, 1 tick left: his way home
    // leaves the line at hex 21. Counted at the end of the tick in which the end is reached, he would
    // be planned home one tick later than he comes.
    const c = { seed: 7, share: null, where: { kind: 'line' as const, from: 18, to: 21, mm: 9999 }, role: 'feller' as const, zone: centreOf(18), load: null, field: -1, threatened: 'upper_river' as const, unsafe: null, left: 1 };
    const s = acting(caseState(c), { type: 'recall', members: ['shem'] });
    const w = working(s);
    const plan = escape(w, w.members.find((m) => m.id === 'shem') as WorkingMember);
    expect(plan).toMatchObject({ home: true, off: false });
    expect(plan?.way[0]).toBe(21);
    let x = s;
    while (!isHome(x, 'shem')) {
      const r = tick(x);
      if (!r.ok) throw new Error(JSON.stringify(r.failure));
      x = r.state;
    }
    expect(x.tick).toBe(5987);
    expect(stateAt(plan?.arrives as number)).toBe(x.tick);
  });
});
