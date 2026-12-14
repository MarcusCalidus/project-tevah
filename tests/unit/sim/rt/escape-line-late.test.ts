import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import type { RegionId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { escape } from '../../../../src/sim/rt/escape.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { lineHexAt, lineLength, offLength } from '../../../../src/sim/rt/line.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { invalidRtStateField } from '../../../../src/sim/rt/validate.ts';
import { speedInto } from '../../../../src/sim/rt/walk.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { acting, allExplored, asInPlay, fedGame, member, patchRt, run, withMembers } from './helpers.ts';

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

  it('leaves the line where he stands and goes home over the land under him when no way through either end is in time, and is not lost (step 22e)', () => {
    // Until step 22e he waited where he stood (the review of step 22b), for as long as eastern_plain was
    // unsafe: three seasons in the second review's run (its point 3). Hex 42 has ways home through
    // upper_river, which is safe.
    for (const { from, to, mm } of CASES) {
      for (const left of [1, 3, 6, 10, 20, 30]) {
        const s = acting(onLine(from, to, mm, 'eastern_plain', left), { type: 'recall', members: ['shem'] });
        const name = `${from}-${to}, ${left} ticks left`;
        // The recall sets him on the walk off the line; from there the way home leads through 42.
        expect(member(s, 'shem').where, name).toEqual({ kind: 'off_line', lineFrom: from, lineTo: to, at: mm, gone: 0 });
        const w = working(s);
        expect(escape(w, w.members.find((x) => x.id === 'shem') as WorkingMember), name).toMatchObject({ home: true, stop: null });
        expect(escape(w, w.members.find((x) => x.id === 'shem') as WorkingMember)?.way[0], name).toBe(42);
        const played = playTo(s, END);
        expect(played.failed, name).toBeNull();
        expect(regionOf(hexOfMember(member(played.state, 'shem'))), name).not.toBe('eastern_plain');
        expect(member(played.state, 'shem').where.kind, name).not.toBe('line');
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
    // (eastern_plain). With upper_river threatened, 20 ticks left, and the other land beside eastern_plain
    // unsafe (river_bend and far_uplands), Shem in 42 at 20,000 mm has no way home in time, over any land
    // (decision 206: until it, nothing was explored here but the line's own land); the nearest safe land
    // is a point of the line in eastern_plain, a few metres off (2,679 mm back, 3,094 mm on).
    expect([18, 19, 42, 43].map(regionOf)).toEqual(['upper_river', 'eastern_plain', 'upper_river', 'eastern_plain']);
    const closed = (s: RtState): RtState => patchRt(s, { regions: s.regions.map((r) => (r.id === 'river_bend' || r.id === 'far_uplands' ? { ...r, status: 'unsafe' as const, changeAt: 12 } : r)) });
    const s = acting(closed(onLine(18, 43, 20000, 'upper_river', 20)), { type: 'recall', members: ['shem'] });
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
    // turns and steps into it. Until step 22e he waited there; since then he leaves the line at that
    // point, at the next tick, and walks home over the land under it (19).
    expect(lineHexAt(18, 43, 17400)).toBe(42);
    expect(lineHexAt(18, 43, 17320)).toBe(19);
    const before = onLine(18, 43, 17400, 'upper_river', 5);
    const w = working(withMembers(before, { shem: { recall: { from: [] } } }));
    const plan = escape(w, w.members.find((x) => x.id === 'shem') as WorkingMember);
    expect(plan).toMatchObject({ home: true, turn: true, off: true, stop: 17321 });
    expect(plan?.way[0]).toBe(19);
    const s = acting(before, { type: 'recall', members: ['shem'] });
    expect(member(s, 'shem').where).toEqual({ kind: 'line', from: 43, to: 18, mm: lineLength(18, 43) - 17400 });
    const played = playTo(s, END);
    expect(played.failed).toBeNull();
    expect(member(played.state, 'shem').where).toMatchObject({ kind: 'off_line', lineFrom: 43, lineTo: 18, at: 17321 });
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

  it('the long wait (the second review of step 22b, point 3, its scenario A): recalled with 10 ticks left he is home 406 ticks later, while eastern_plain is unsafe', () => {
    // Until step 22e he stood on the line, cut off, for as long as eastern_plain was unsafe (three seasons
    // in the reviewer's run). The bound: the walk off the line to the middle of hex 42 (510 mm hurried a
    // tick in the wood) and the ways home from there, 406 ticks, well inside the first season after.
    const { from, to, mm } = CASES[0] as (typeof CASES)[number];
    let s = acting(onLine(from, to, mm, 'eastern_plain', 10), { type: 'recall', members: ['shem'] });
    const recalledAt = s.tick;
    let homeAt = -1;
    while (homeAt < 0 && s.tick < recalledAt + SEASON_TICKS) {
      s = run(s, 1);
      const m = member(s, 'shem');
      if (m.where.kind === 'place' && m.where.hex === map.home) homeAt = s.tick;
      if (s.tick === END) expect(s.regions.find((r) => r.id === 'eastern_plain')?.status).toBe('unsafe');
    }
    expect(homeAt - recalledAt).toBe(406);
    expect(member(s, 'shem')).toMatchObject({ doing: 'idle', why: 'recalled', recall: { from: ['eastern_plain'] } });
  });

  it('holds a member who is not recalled on the line while the land ahead and behind is closed, and lets a role given then wait for the line’s end', () => {
    // Not recalled, he is held where he stands, in safe land, until the land ahead is open (the rules'
    // "an order or a change of role waits for the line's end"); only a recalled member leaves a line.
    const { from, to, mm } = CASES[0] as (typeof CASES)[number];
    let s = run(onLine(from, to, mm, 'eastern_plain', 10), 10);
    expect(s.regions.find((r) => r.id === 'eastern_plain')?.status).toBe('unsafe');
    s = acting(s, { type: 'set_role', member: 'shem', role: 'hewer' });
    s = run(s, 5);
    expect(member(s, 'shem')).toMatchObject({ where: { kind: 'line', from, to, mm }, why: 'cut_off' });
    while (s.regions.find((r) => r.id === 'eastern_plain')?.status !== 'safe') {
      s = run(s, SEASON_TICKS);
      if (s.regions.find((r) => r.id === 'eastern_plain')?.status !== 'safe') expect(member(s, 'shem').where).toEqual({ kind: 'line', from, to, mm });
    }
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

describe('step 22e: a recalled member leaves a line where he stands', () => {
  const [from, to, mm] = [19, 67, 12001];
  const length = offLength(from, to, mm);
  /** Recalled with 10 ticks left: no way through the line's ends is out in time. */
  const recalled = (): RtState => acting(onLine(from, to, mm, 'eastern_plain', 10), { type: 'recall', members: ['shem'] });

  it('walks straight to the middle of hex 42 at the wood’s pace, and the safety check counts him in hex 42 at every tick of it', () => {
    let s = recalled();
    const speed = speedInto(42, false, true);
    expect(length).toBeGreaterThan(speed);
    let walked = 0;
    while (member(s, 'shem').where.kind === 'off_line') {
      const m = member(s, 'shem');
      expect(m.where).toEqual({ kind: 'off_line', lineFrom: from, lineTo: to, at: mm, gone: walked });
      // The safety check's count of where he is (zones.ts `hexOfMember`): hex 42, upper_river, safe.
      expect(hexOfMember(m)).toBe(42);
      expect(m).toMatchObject({ doing: 'hurry_home', why: 'recalled', load: null });
      const r = tick(s);
      if (!r.ok) throw new Error(JSON.stringify(r.failure));
      s = r.state;
      walked += speed;
      // Every state of the walk is a valid save.
      expect(invalidRtStateField(JSON.parse(JSON.stringify(asInPlay(s))) as unknown)).toBeNull();
    }
    // At the middle he takes the ways, from 42 on with what is left of the tick.
    expect(walked).toBeGreaterThanOrEqual(length);
    expect(member(s, 'shem').where).toMatchObject({ kind: 'way', from: 42 });
  });

  it('reaches the middle in the very tick the rest of the walk off the line runs out, where it is an exact multiple of the pace (fails under M8)', () => {
    const speed = speedInto(42, false, true);
    // Three paces short of the middle: two ticks on the walk, and in the third he is at the middle and on.
    const start = recalled();
    const shem = member(start, 'shem');
    let s = withMembers(start, { shem: { where: { kind: 'off_line', lineFrom: from, lineTo: to, at: mm, gone: length - 3 * speed }, route: shem.route } });
    const valid = (x: RtState): void => expect(invalidRtStateField(JSON.parse(JSON.stringify(asInPlay(x))) as unknown), `tick ${x.tick}`).toBeNull();
    valid(s);
    for (const gone of [length - 2 * speed, length - speed]) {
      s = run(s, 1);
      valid(s);
      expect(member(s, 'shem').where).toEqual({ kind: 'off_line', lineFrom: from, lineTo: to, at: mm, gone });
    }
    s = run(s, 1);
    valid(s);
    // With nothing of the tick left he stands at the start of the way on from 42.
    expect(member(s, 'shem').where).toMatchObject({ kind: 'way', from: 42, mm: 0 });
    expect(member(s, 'shem').route.length).toBe(shem.route.length - 1);
  });

  it('gives the same states through a JSON round trip in the middle of the walk off the line', () => {
    const start = recalled();
    const mid = run(start, 3);
    expect(member(mid, 'shem').where.kind).toBe('off_line');
    const back = JSON.parse(JSON.stringify(mid)) as RtState;
    expect(back).toEqual(mid);
    expect(JSON.stringify(run(back, 400))).toBe(JSON.stringify(run(start, 403)));
  });

  it('is a valid save in the middle of the walk off the line, and its malformed forms are refused', () => {
    const mid = asInPlay(run(recalled(), 3));
    expect(invalidRtStateField(JSON.parse(JSON.stringify(mid)) as unknown)).toBeNull();
    const shem = mid.members.findIndex((m) => m.id === 'shem');
    const where = mid.members[shem]?.where as Extract<RtState['members'][number]['where'], { kind: 'off_line' }>;
    const withWhere = (w: unknown, more: object = {}): unknown => JSON.parse(JSON.stringify({ ...mid, members: mid.members.map((m, k) => (k === shem ? { ...m, where: w, ...more } : m)) })) as unknown;
    const refused = (w: unknown, more: object = {}): string | null => invalidRtStateField(withWhere(w, more));
    // Not a line of a zone: the ends too far apart, the same hex, or over water.
    expect(refused({ ...where, lineTo: 200 })).toMatch(/where/);
    expect(refused({ ...where, lineTo: from })).toMatch(/where/);
    // The point beyond the line, or not a whole number.
    expect(refused({ ...where, at: lineLength(from, to) })).toMatch(/where\.at/);
    expect(refused({ ...where, at: -1 })).toMatch(/where\.at/);
    expect(refused({ ...where, at: 12001.5 })).toMatch(/where/);
    // Already at the middle or beyond it, or walked back.
    expect(refused({ ...where, gone: length })).toMatch(/where\.gone/);
    expect(refused({ ...where, gone: -1 })).toMatch(/where\.gone/);
    // A field missing, or one too many.
    expect(refused({ kind: 'off_line', lineFrom: from, lineTo: to, at: mm })).toMatch(/where/);
    expect(refused({ ...where, mm: 0 })).toMatch(/where/);
    // With a load: nobody carries off a line.
    expect(refused(where, { load: { cargo: 'timber', amount: 1, from: 42 } })).not.toBeNull();
    // A route that does not begin beside hex 42.
    expect(refused(where, { route: [203] })).not.toBeNull();
  });

  it('tells by `doing` what he does once the recall has ended: an order given on the walk home (the second review’s scenario D)', () => {
    let s = run(recalled(), 10);
    expect(member(s, 'shem')).toMatchObject({ doing: 'hurry_home', recall: { from: ['eastern_plain'] } });
    expect(member(s, 'shem').where.kind).not.toBe('place');
    s = acting(s, { type: 'order', member: 'shem', order: { kind: 'explore', x: centreOf(42).x, y: centreOf(42).y } });
    expect(member(s, 'shem').recall).toBeNull();
    s = run(s, 1);
    // Until step 22e he kept `hurry_home` for 1,200 ticks after the order.
    expect(member(s, 'shem').doing).toBe('walk_to_errand');
  });

  it('tells by `doing` what he does once the recall has ended: the region safe again at a season’s end while he walks', () => {
    let s = run(recalled(), 40);
    expect(member(s, 'shem')).toMatchObject({ doing: 'hurry_home', where: { kind: 'way' } });
    // eastern_plain safe again at the end of the season: the recall ends there (rules section 6).
    s = patchRt(s, { tick: 10 * SEASON_TICKS - 1, regions: s.regions.map((r) => (r.id === 'eastern_plain' ? { ...r, status: 'unsafe' as const, changeAt: 9 } : r)) });
    s = run(s, 1);
    expect(s.regions.find((r) => r.id === 'eastern_plain')?.status).toBe('safe');
    expect(member(s, 'shem').recall).toBeNull();
    s = run(s, 1);
    // He takes his role up again from where he walks (until step 22e he kept `hurry_home` to the stretch's end and on).
    expect(member(s, 'shem').doing).toBe('walk_to_work');
  });
});
