import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import type { RegionId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { escape } from '../../../../src/sim/rt/escape.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { lineHexAt, lineLength } from '../../../../src/sim/rt/line.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { acting, allExplored, fedGame, member, patchRt, run, withMembers } from './helpers.ts';

/*
 * The review of step 22b, the blocker: a late recall walked a member who stood on a straight line inside
 * a work zone (decision 193) out of safe land into land under threat, and the game failed. The planner
 * offered only the line's two ends as places to make for, and where no way out was in time the member
 * turned towards the "safer" end, never looking at the land under their point. Rules section 11: "Where no
 * such way leads home, they hurry to the nearest `safe` land they can reach in time and wait there; only
 * where even that does not exist do they wait where they are", and "Nobody walks on from `safe` land into
 * land under threat"; section 3: on a line, the land they are on is the land under their point.
 *
 * The reproduced case: seed 7, everything explored, Shem a feller on the line from hex 19 to hex 67 at
 * 12,001 mm. Hexes 19, 43 and 67 lie in eastern_plain, hex 42 in upper_river, and the point lies in 42.
 * eastern_plain is threatened, its window ending at tick 5400. Not recalled, he is held at the point and
 * is safe. Recalled with 3 to 60 ticks left he walked into eastern_plain and the game failed with
 * `member_in_danger` at tick 5399; with 100 or more he got out. The line from 19 to 90 did the same.
 */

const map = getMap();
const regionOf = (h: number): RegionId => map.hexes[h]?.region as RegionId;
/** The window of the threatened region ends at the end of season 8. */
const END = 9 * SEASON_TICKS;
const BASE = allExplored(fedGame(7, 1e6));

/** Shem, a feller with the zone at `from`, on the line from `from` to `to` at `mm`, with `threatened` threatened and `left` ticks of its window left. */
function onLine(from: number, to: number, mm: number, threatened: RegionId, left: number): RtState {
  return patchRt(withMembers(BASE, { shem: { where: { kind: 'line', from, to, mm }, route: [], role: 'feller', zone: centreOf(from), doing: 'walk_to_work', why: null } }), {
    tick: END - left,
    violence: 0,
    regions: BASE.regions.map((r) => (r.id === threatened ? { ...r, status: 'threatened' as const, changeAt: 8 } : r)),
    alerts: [{ region: threatened, members: ['shem'] }],
  });
}

/** Plays to tick `until`: the failure (id and tick) or null, and the last state. */
function playTo(s: RtState, until: number): { readonly failed: string | null; readonly state: RtState } {
  let x = s;
  while (x.tick < until) {
    const r = tick(x);
    if (!r.ok) return { failed: `${r.failure.id}@${x.tick}`, state: x };
    x = r.state;
  }
  return { failed: null, state: x };
}

describe('the review of step 22b, the blocker: a member recalled late on a line', () => {
  const CASES = [
    { from: 19, to: 67, mm: 12001 },
    { from: 19, to: 90, mm: 11001 },
  ];

  it('is the case as reproduced: the point lies in upper_river, both ends in eastern_plain', () => {
    for (const { from, to, mm } of CASES) {
      expect(regionOf(from)).toBe('eastern_plain');
      expect(regionOf(to)).toBe('eastern_plain');
      expect(lineHexAt(from, to, mm)).toBe(42);
      expect(regionOf(42)).toBe('upper_river');
      // Not recalled, he is held where he stands, and safe.
      expect(playTo(onLine(from, to, mm, 'eastern_plain', 30), END).failed).toBeNull();
    }
  });

  it('waits where he stands in safe land when no way home is in time, and is not lost', () => {
    for (const { from, to, mm } of CASES) {
      for (const left of [1, 3, 6, 10, 20, 30]) {
        const s = acting(onLine(from, to, mm, 'eastern_plain', left), { type: 'recall', members: ['shem'] });
        const name = `${from}-${to}, ${left} ticks left`;
        // No way home in time: the nearest safe land is where he stands.
        const w = working(s);
        expect(escape(w, w.members.find((x) => x.id === 'shem') as WorkingMember), name).toMatchObject({ home: false, stop: mm, way: [42] });
        const played = playTo(s, END);
        expect(played.failed, name).toBeNull();
        expect(member(played.state, 'shem'), name).toMatchObject({ where: { kind: 'line', mm }, doing: 'hurry_home', why: 'cut_off' });
        expect(hexOfMember(member(played.state, 'shem')), name).toBe(42);
      }
    }
  });

  it('takes the way home through the threatened land where it is out in time, as before', () => {
    for (const { from, to, mm } of CASES) {
      // Since the review of step 22b a member is out of a region once past a stretch's middle (escape.ts),
      // so with 60 ticks left the way home is out in time too.
      for (const left of [60, 100, 300, 1200]) {
        const s = acting(onLine(from, to, mm, 'eastern_plain', left), { type: 'recall', members: ['shem'] });
        const w = working(s);
        expect(escape(w, w.members.find((x) => x.id === 'shem') as WorkingMember)?.home, `${from}-${to}, ${left}`).toBe(true);
        const played = playTo(s, END);
        expect(played.failed, `${from}-${to}, ${left}`).toBeNull();
        expect(regionOf(hexOfMember(member(played.state, 'shem')))).not.toBe('eastern_plain');
      }
    }
  });

  it('makes for the nearest safe point of the line when the land under him is under threat, and waits there', () => {
    // The line from 18 to 43 runs through 18 (upper_river), 19 (eastern_plain), 42 (upper_river) and 43
    // (eastern_plain). With upper_river threatened, 20 ticks left and nothing explored but the line's own
    // land, Shem in 42 at 20,000 mm has no way home; the nearest safe land is a point of the line in
    // eastern_plain, a few metres off (2,679 mm back, 3,094 mm on).
    expect([18, 19, 42, 43].map(regionOf)).toEqual(['upper_river', 'eastern_plain', 'upper_river', 'eastern_plain']);
    const only = (s: RtState): RtState => patchRt(s, { explored: s.explored.map((_, h) => ([18, 19, 42, 43].includes(h) ? 1 : 0)) });
    const s = acting(only(onLine(18, 43, 20000, 'upper_river', 20)), { type: 'recall', members: ['shem'] });
    expect(hexOfMember(member(s, 'shem'))).toBe(42);
    const w = working(s);
    const plan = escape(w, w.members.find((x) => x.id === 'shem') as WorkingMember);
    expect(plan?.home).toBe(false);
    expect(plan?.stop).not.toBeNull();
    const played = playTo(s, END);
    expect(played.failed).toBeNull();
    const m = member(played.state, 'shem');
    if (m.where.kind !== 'line') throw new Error('not on the line');
    // Standing at the first point of the line in eastern_plain, where the walk stopped.
    expect(regionOf(hexOfMember(m))).toBe('eastern_plain');
    expect(m.where.mm).toBe(plan?.turn ? lineLength(18, 43) - (plan.stop as number) : plan?.stop);
    expect(m.why).toBe('cut_off');
  });

  it('takes no line’s end as a way out where the threatened land on the line to it is not left before the window ends (the reviewer’s mutation I)', () => {
    // Shem in 42 (upper_river, threatened) 79 mm past where it begins, facing 43 (eastern_plain, safe,
    // with ways home). The line leaves upper_river 5,694 mm on, 12 ticks away, and the window has 5
    // left: the end ahead is no way out. Back, the line is in eastern_plain (19) within a tick: he
    // turns, steps into it and waits there.
    expect(lineHexAt(18, 43, 17400)).toBe(42);
    expect(lineHexAt(18, 43, 17320)).toBe(19);
    const before = onLine(18, 43, 17400, 'upper_river', 5);
    const w = working(withMembers(before, { shem: { recall: { from: [] } } }));
    expect(escape(w, w.members.find((x) => x.id === 'shem') as WorkingMember)).toMatchObject({ home: false, turn: true, way: [19] });
    const s = acting(before, { type: 'recall', members: ['shem'] });
    expect(member(s, 'shem').where).toEqual({ kind: 'line', from: 43, to: 18, mm: lineLength(18, 43) - 17400 });
    const played = playTo(s, END);
    expect(played.failed).toBeNull();
    expect(hexOfMember(member(played.state, 'shem'))).toBe(19);
  });

  it('waits where he stands when no safe land is reached in time, and is lost only then', () => {
    // In 42 with one tick left: the nearest safe land, 3 m off, cannot be reached in a tick.
    const s = acting(onLine(18, 43, 20000, 'upper_river', 1), { type: 'recall', members: ['shem'] });
    const w = working(s);
    expect(escape(w, w.members.find((x) => x.id === 'shem') as WorkingMember)).toBeNull();
    const r = tick(s);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure).toMatchObject({ id: 'member_in_danger', params: { member: 'shem', region: 'upper_river' } });
  });

  it('goes on after the threat: waits through the unsafe time, cut off, and when the region is safe again walks on to the line’s end and works', () => {
    const { from, to, mm } = CASES[0] as (typeof CASES)[number];
    let s = acting(onLine(from, to, mm, 'eastern_plain', 10), { type: 'recall', members: ['shem'] });
    s = run(s, 10);
    expect(s.regions.find((r) => r.id === 'eastern_plain')?.status).toBe('unsafe');
    expect(member(s, 'shem')).toMatchObject({ where: { kind: 'line', from, to, mm }, why: 'cut_off', recall: { from: ['eastern_plain'] } });
    // While it is unsafe he stands where he is; the season it is safe again the recall ends.
    let seasons = 0;
    while (s.regions.find((r) => r.id === 'eastern_plain')?.status !== 'safe') {
      s = run(s, SEASON_TICKS);
      seasons++;
      if (s.regions.find((r) => r.id === 'eastern_plain')?.status !== 'safe') expect(member(s, 'shem').where).toEqual({ kind: 'line', from, to, mm });
    }
    expect(seasons).toBeGreaterThan(0);
    expect(member(s, 'shem').recall).toBeNull();
    // He walks on to the line's end and takes up his role there.
    s = run(s, 200);
    expect(member(s, 'shem').where.kind).toBe('place');
    expect(member(s, 'shem').role).toBe('feller');
    expect(member(s, 'shem').doing).not.toBe('hurry_home');
  });

  it('goes on after the threat with a role given while it is unsafe: waits, cut off, until the land ahead is open, then works', () => {
    const { from, to, mm } = CASES[0] as (typeof CASES)[number];
    let s = run(acting(onLine(from, to, mm, 'eastern_plain', 10), { type: 'recall', members: ['shem'] }), 10);
    s = acting(s, { type: 'set_role', member: 'shem', role: 'hewer' });
    expect(member(s, 'shem').recall).toBeNull();
    s = run(s, 5);
    expect(member(s, 'shem')).toMatchObject({ where: { kind: 'line', from, to, mm }, why: 'cut_off' });
    while (s.regions.find((r) => r.id === 'eastern_plain')?.status !== 'safe') s = run(s, SEASON_TICKS);
    s = run(s, 2 * SEASON_TICKS);
    expect(member(s, 'shem').where).toEqual({ kind: 'place', hex: map.ark });
  });

  it('gives the same states for the same start and recall, also through a JSON round trip midway', () => {
    const { from, to, mm } = CASES[0] as (typeof CASES)[number];
    const start = acting(onLine(from, to, mm, 'eastern_plain', 30), { type: 'recall', members: ['shem'] });
    const one = run(start, 2 * SEASON_TICKS);
    const mid = JSON.parse(JSON.stringify(run(start, 12))) as RtState;
    expect(mid).toEqual(run(start, 12));
    const two = run(mid, 2 * SEASON_TICKS - 12);
    expect(JSON.stringify(two)).toBe(JSON.stringify(one));
    expect(JSON.parse(JSON.stringify(one))).toEqual(one);
  });
});
