import { describe, expect, it } from 'vitest';
import { stateAt } from '../../../../src/sim/rt/clock.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { escape } from '../../../../src/sim/rt/escape.ts';
import type { Escape } from '../../../../src/sim/rt/escape.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { MemberId } from '../../../../src/sim/ids.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { sightFrom } from '../../../../src/sim/rt/walk.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { acting, allExplored, fedGame, isHome, member, patchRt, withMembers } from './helpers.ts';
import { caseState, map } from './late-recall.ts';

/*
 * Decision 206 and the lead's reading of its order (step 22e, the review's mutations M3 and M4): a way over
 * explored land that is in time is taken before a quicker one across land nobody has explored, and `safe`
 * land reached over explored land before nearer `safe` land across unexplored land; only where explored
 * land offers none in time is unexplored land walked.
 */

/** The plan a member recalled in `s` gets, made where they stand before the recall sets them off. */
function planOf(s: RtState, id: MemberId): Escape | null {
  const w = working(withMembers(s, { [id]: { recall: { from: [] } } }));
  return escape(w, w.members.find((m) => m.id === id) as WorkingMember);
}

/** Plays until `until` holds or `limit` ticks: the state, and the hexes the member stood in, in order, each once. */
function walk(s: RtState, id: MemberId, until: (x: RtState) => boolean, limit: number): { readonly state: RtState; readonly hexes: number[] } {
  let x = s;
  const hexes = [hexOfMember(member(x, id))];
  for (let i = 0; i < limit && !until(x); i++) {
    const r = tick(x);
    if (!r.ok) throw new Error(JSON.stringify(r.failure));
    x = r.state;
    const h = hexOfMember(member(x, id));
    if (hexes[hexes.length - 1] !== h) hexes.push(h);
  }
  return { state: x, hexes };
}

describe('decision 206: explored land first', () => {
  it('takes a way home over explored land that is in time before a quicker one across land nobody has explored (fails under M3)', () => {
    // Seed 1, three quarters of the land explored, river_bend under threat with its whole window left;
    // Shem at the ford 113 (upper_river). Over explored land the way home is ten stretches; across one hex
    // nobody has explored it would be eight, and sooner.
    const before = caseState({ seed: 1, share: 0.75, where: { kind: 'place', hex: 113 }, role: null, zone: null, load: null, field: -1, threatened: 'river_bend', unsafe: null, left: 1200 });
    const plan = planOf(before, 'shem');
    const s = acting(before, { type: 'recall', members: ['shem'] });
    expect(plan?.home).toBe(true);
    expect(plan?.way).toHaveLength(11);
    expect(plan?.way.every((h) => before.explored[h] === 1)).toBe(true);
    const { state, hexes } = walk(s, 'shem', (x) => isHome(x, 'shem'), 2000);
    expect(isHome(state, 'shem')).toBe(true);
    // He walks it: every hex he stood in on the way was explored at the recall, and he is home when planned.
    expect(hexes.every((h) => before.explored[h] === 1)).toBe(true);
    expect(hexes).toEqual(plan?.way);
    expect(state.tick).toBe(stateAt(plan?.arrives as number));
  });

  /**
   * Seed 3, Japheth recalled at hex 259 in far_uplands, which is under threat with 1,000 ticks of its window
   * left; upper_river, river_bend and lower_river unsafe. No land leads home: the nearest `safe` land is
   * eastern_plain. Explored: the land of a new game, what is in sight of 259, and the hexes of `corridor`.
   */
  function pocket(corridor: readonly number[]): RtState {
    const base = allExplored(fedGame(3, 1e6));
    const fresh = fedGame(3, 1e6).explored;
    const closed = ['upper_river', 'river_bend', 'lower_river'];
    const regions = base.regions.map((r) => (closed.includes(r.id) ? { ...r, status: 'unsafe' as const, changeAt: 30, named: false } : r.id === 'far_uplands' ? { ...r, status: 'threatened' as const, changeAt: 9, named: false } : { ...r, status: 'safe' as const, changeAt: -1, named: false }));
    const explored = fresh.map((e, k) => (e === 1 || sightFrom(259).includes(k) || corridor.includes(k) ? 1 : 0));
    const s = patchRt(withMembers(base, { japheth: { where: { kind: 'place', hex: 259 }, route: [], doing: 'idle', why: null } }), { tick: 5000, violence: 0, regions, explored, alerts: [{ region: 'far_uplands', members: [] }] });
    return s;
  }
  const recalled = (s: RtState): RtState => acting(s, { type: 'recall', members: ['japheth'] });

  it('makes for safe land reached over explored land before nearer safe land across land nobody has explored (fails under M4)', () => {
    // Explored too: the hexes 260, 236, 213 and 189 (eastern_plain). Across 188 (eastern_plain, not
    // explored) safe land is a few ticks nearer.
    expect([188, 189].map((h) => map.hexes[h]?.region)).toEqual(['eastern_plain', 'eastern_plain']);
    const s = pocket([260, 236, 213, 189]);
    expect(s.explored[188]).toBe(0);
    const plan = planOf(s, 'japheth');
    expect(plan).toMatchObject({ home: false, way: [259, 260, 236, 213, 189] });
    const { state } = walk(recalled(s), 'japheth', (x) => x.tick >= 6010, 2000);
    expect(member(state, 'japheth')).toMatchObject({ where: { kind: 'place', hex: 189 }, why: 'cut_off' });
  });

  it('makes for safe land across land nobody has explored where explored land reaches none in time', () => {
    // Only what is in sight of 259 is explored round him: no safe land over explored land.
    const s = pocket([]);
    const plan = planOf(s, 'japheth');
    expect(plan?.home).toBe(false);
    expect(plan?.way.some((h) => s.explored[h] !== 1)).toBe(true);
    const target = plan?.way[plan.way.length - 1] as number;
    expect(map.hexes[target]?.region).toBe('eastern_plain');
    // He walks there before far_uplands turns unsafe (tick 6000), exploring as he goes, and waits.
    const { state, hexes } = walk(recalled(s), 'japheth', (x) => x.tick >= 6010, 2000);
    expect(member(state, 'japheth')).toMatchObject({ where: { kind: 'place', hex: target }, why: 'cut_off' });
    expect(hexes).toEqual(plan?.way);
  });
});
