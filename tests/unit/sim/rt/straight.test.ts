import { describe, expect, it } from 'vitest';
import { LINE_MAX_MM, SEASON_TICKS, WOOD_ZONE_REACH_MM } from '../../../../src/sim/data/rt.ts';
import { neighbours } from '../../../../src/sim/hex.ts';
import type { RegionId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { tickCampaign, rtCampaignFromState } from '../../../../src/sim/rt/campaign.ts';
import { inDangerFrom } from '../../../../src/sim/rt/danger.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { lineHexAt, lineHexes, lineLength } from '../../../../src/sim/rt/line.ts';
import { straightTicks } from '../../../../src/sim/rt/loops.ts';
import { buildNetwork, wayBetween } from '../../../../src/sim/rt/network.ts';
import { loadRtCampaign, serializeRtCampaign } from '../../../../src/sim/rt/saves.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { invalidRtStateField } from '../../../../src/sim/rt/validate.ts';
import { view } from '../../../../src/sim/rt/view.ts';
import { lineWalk, ticksAlong } from '../../../../src/sim/rt/walk.ts';
import { hexOfMember, withinReach } from '../../../../src/sim/rt/zones.ts';
import { acting, allExplored, asInPlay, fedGame, member, patchRt, run, withMembers } from './helpers.ts';

/*
 * Decision 193 (rules sections 3 and 5): straight across inside the zone. A member at a piece of their
 * zone's land whom the loop sends to another piece of the same zone walks the straight line, where
 * every hex it touches is land they could walk now and the line is quicker than the way.
 */

const map = getMap();
const regionOf = (h: number): RegionId => map.hexes[h]?.region as RegionId;
const forest = (h: number): boolean => map.hexes[h]?.terrain === 'forest';
const water = (h: number): boolean => map.hexes[h]?.terrain === 'water';

/** Everything explored, regions all safe, food enough: the map as the lines see it. */
function open(): RtState {
  const s = allExplored(fedGame(1, 1e6));
  return patchRt(s, { regions: s.regions.map((r) => ({ ...r, status: 'safe', changeAt: -1, named: false })) });
}

const OPEN = open();
const NET = buildNetwork(OPEN.explored, OPEN.regions);
const wayTicksOf = (a: number, b: number): number => ticksAlong(wayBetween(NET, a, b) as number[], 0, false);

/** Pairs of forest hexes (with `anyLand`, of land hexes) a feller with the zone point at the first can walk between: both in its reach. */
function forestPairs(test: (a: number, b: number) => boolean, anyLand = false): [number, number][] {
  const out: [number, number][] = [];
  const hexes = anyLand ? map.hexes.filter((h) => h.terrain !== 'water').map((h) => h.index) : map.forests;
  for (const a of hexes) {
    for (const b of hexes) {
      if (a === b || !withinReach(b, centreOf(a), WOOD_ZONE_REACH_MM)) continue;
      if (test(a, b)) out.push([a, b]);
    }
  }
  return out;
}

/** A feller standing at `a`, the zone's point at its centre, with timber only at `b` in the zone. */
function fellerAt(s: RtState, a: number, b: number): RtState {
  const timber = s.timber.map((t, h) => (h === b ? 100 : withinReach(h, centreOf(a), WOOD_ZONE_REACH_MM) ? 0 : t));
  const placed = withMembers(patchRt(s, { timber }), { shem: { where: { kind: 'place', hex: a }, route: [] } });
  return acting(placed, { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(a) });
}

/** The working copy's member and the zone's land, for `straightTicks`. */
function straight(s: RtState, a: number, b: number, land = [a, b]): number | null {
  const w = working(s);
  const m = w.members.find((x) => x.id === 'shem') as WorkingMember;
  return straightTicks(w, m, a, b, land);
}

describe('decision 193: a feller walks straight across the zone', () => {
  // Two neighbouring pieces of one wood (20 m apart) that the network, a tree from home, joins only by
  // a long way round: 26 to 46 seconds by way.
  const [a, b] = forestPairs((x, y) => neighbours(x).includes(y) && lineHexes(x, y).every(forest) && wayTicksOf(x, y) >= 260 && wayTicksOf(x, y) <= 460)[0] as [number, number];

  it('walks two pieces of one wood that are far apart by way in a few seconds', () => {
    const way = wayTicksOf(a, b);
    const line = lineWalk(a, b, 0, false).ticks;
    expect(way).toBeGreaterThanOrEqual(260);
    expect(line).toBeLessThan(80);
    let s = fellerAt(OPEN, a, b);
    expect(member(s, 'shem')).toMatchObject({ where: { kind: 'line', from: a, to: b, mm: 0 }, doing: 'walk_to_work', route: [] });
    let ticks = 0;
    while (member(s, 'shem').where.kind === 'line') {
      // On the line the member is in the hex the point lies in, and the view shows the point and the heading.
      const m = member(s, 'shem');
      if (m.where.kind === 'line') expect(hexOfMember(m)).toBe(lineHexAt(a, b, m.where.mm));
      expect(view(s).members.find((x) => x.id === 'shem')?.heading).toEqual({ from: a, to: b });
      s = run(s, 1);
      ticks++;
    }
    expect(ticks).toBe(line);
    expect(member(s, 'shem').where).toEqual({ kind: 'place', hex: b });
    expect(member(s, 'shem').doing).toBe('fell');
  });

  it('walks the way where the line is not quicker, and from home to the zone and back', () => {
    // From home to the wood: the trip to the zone stays on the ways.
    const s = acting(withMembers(OPEN, { shem: { where: { kind: 'place', hex: map.home }, route: [] } }), { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(a) });
    expect(member(s, 'shem').where.kind).toBe('way');
    // A pair whose way is as quick as the line: no line.
    const [c, d] = forestPairs((x, y) => neighbours(x).includes(y) && lineHexes(x, y).every(forest) && wayBetween(NET, x, y)?.length === 2)[0] as [number, number];
    expect(straight(fellerAt(OPEN, c, d), c, d)).toBeNull();
    expect(member(fellerAt(OPEN, c, d), 'shem').where.kind).toBe('way');
  });

  it('never crosses water, unexplored land, unsafe land, or threatened land not opened for the member', () => {
    expect(straight(fellerAt(OPEN, a, b), a, b)).toBe(lineWalk(a, b, 0, false).ticks);
    // Over water: two pieces of land of one zone whose line touches a river hex.
    const [p, q] = forestPairs((x, y) => lineHexes(x, y).some(water) && wayBetween(NET, x, y) !== null, true)[0] as [number, number];
    expect(straight(fellerAt(OPEN, p, q), p, q)).toBeNull();
    // A pair whose line runs through a hex of another region between them (land, not water).
    const [e, f] = forestPairs((x, y) => {
      const between = lineHexes(x, y).filter((h) => h !== x && h !== y);
      return regionOf(x) === regionOf(y) && between.length > 0 && !lineHexes(x, y).some(water) && between.some((h) => regionOf(h) !== regionOf(x)) && wayTicksOf(x, y) > lineWalk(x, y, 0, false).ticks;
    }, true)[0] as [number, number];
    const other = lineHexes(e, f).find((h) => regionOf(h) !== regionOf(e)) as number;
    const base = fellerAt(OPEN, e, f);
    expect(straight(base, e, f)).not.toBeNull();
    const withStatus = (status: 'threatened' | 'unsafe'): RtState => patchRt(base, { regions: base.regions.map((r) => (r.id === regionOf(other) ? { ...r, status, changeAt: 1000 } : r)) });
    expect(straight(withStatus('unsafe'), e, f)).toBeNull();
    expect(straight(withStatus('threatened'), e, f)).toBeNull();
    // Opened by the player's yes, threatened land may be crossed.
    expect(straight(withMembers(withStatus('threatened'), { shem: { consent: [regionOf(other)] } }), e, f)).not.toBeNull();
    // Unexplored: one hex of the line not yet seen.
    const unseen = patchRt(base, { explored: base.explored.map((x, h) => (h === other ? 0 : x)) });
    expect(straight(unseen, e, f)).toBeNull();
    // Never for a hauler, a recalled member or one on an errand under way.
    const hauler = withMembers(base, { shem: { role: 'hauler' } });
    expect(straight(hauler, e, f)).toBeNull();
    expect(straight(withMembers(base, { shem: { recall: { from: [] } } }), e, f)).toBeNull();
    // Nor where an end is not land of the zone.
    expect(straight(base, e, f, [e])).toBeNull();
  });
});

describe('decision 193: on a line a member is at a point between two places, as on a way', () => {
  const [e, f] = forestPairs((x, y) => {
    const ahead = lineHexes(x, y).filter((h) => h !== x);
    return !lineHexes(x, y).some(water) && regionOf(x) !== regionOf(y) && ahead.length > 1 && lineLength(x, y) > 30000;
  })[0] as [number, number];
  const onLine = (s: RtState, mm: number): RtState => withMembers(s, { shem: { where: { kind: 'line', from: e, to: f, mm }, route: [], role: 'feller', zone: centreOf(e), doing: 'walk_to_work' } });

  it('is listed by an alert for a region its line leads into', () => {
    const s = onLine(OPEN, 10);
    expect(regionOf(hexOfMember(member(s, 'shem')))).toBe(regionOf(e));
    expect(inDangerFrom(s, regionOf(f))).toContain('shem');
    // At a place in its own region, not.
    expect(inDangerFrom(withMembers(s, { shem: { where: { kind: 'place', hex: e } } }), regionOf(f))).not.toContain('shem');
  });

  it('is listed for the land under its point and the land still ahead, never for land behind it (rules section 3; the review of step 22b, mutation P)', () => {
    // On the line from 18 (upper_river) to 21 (eastern_plain), 10 mm short of its end: the point lies in
    // eastern_plain, and upper_river lies behind.
    const length = lineLength(18, 21);
    const s = withMembers(OPEN, { shem: { where: { kind: 'line', from: 18, to: 21, mm: length - 10 }, route: [], role: 'feller', zone: centreOf(21), doing: 'walk_to_work' } });
    expect([regionOf(18), regionOf(hexOfMember(member(s, 'shem')))]).toEqual(['upper_river', 'eastern_plain']);
    expect(lineHexes(18, 21).map(regionOf)).toContain('upper_river');
    expect(inDangerFrom(s, 'upper_river')).not.toContain('shem');
    expect(inDangerFrom(s, 'eastern_plain')).toContain('shem');
    // Facing the other way at the same point, upper_river lies ahead.
    const back = withMembers(s, { shem: { where: { kind: 'line', from: 21, to: 18, mm: 10 } } });
    expect(inDangerFrom(back, 'upper_river')).toContain('shem');
    expect(inDangerFrom(back, 'eastern_plain')).toContain('shem');
  });

  it('waits where it stands at a recall when no safe land is reached in time (the review of step 22b)', () => {
    // The far end's region is unsafe and the near end's threatened with its window already ended: no way
    // out and no safe land in reach. On a line the land under the point counts, as at a place (rules
    // section 11: "only where even that does not exist do they wait where they are"); until the review
    // of step 22b the member turned towards the end whose land was only threatened.
    const season = Math.floor(OPEN.tick / SEASON_TICKS);
    const regions = OPEN.regions.map((r) => (r.id === regionOf(f) ? { ...r, status: 'unsafe' as const, changeAt: 1000 } : r.id === regionOf(e) ? { ...r, status: 'threatened' as const, changeAt: season - 1 } : r));
    const s = patchRt(onLine(OPEN, 10), { regions, alerts: [{ region: regionOf(e), members: ['shem'] }] });
    const recalled = acting(s, { type: 'recall', members: ['shem'] });
    expect(member(recalled, 'shem').where).toEqual({ kind: 'line', from: e, to: f, mm: 10 });
    expect(member(recalled, 'shem').doing).toBe('hurry_home');
    const r = tick(recalled);
    if (!r.ok) throw new Error(JSON.stringify(r.failure));
    expect(member(r.state, 'shem')).toMatchObject({ where: { kind: 'line', from: e, to: f, mm: 10 }, why: 'cut_off' });
  });

  it('takes a new role or order at the end of the line it is nearer to, or walks on', () => {
    const s = acting(onLine(OPEN, 10), { type: 'set_role', member: 'shem', role: 'hewer' });
    const where = member(s, 'shem').where;
    expect(where.kind).toBe('line');
    expect(member(s, 'shem').doing).toBe('walk_to_work');
    const later = run(s, 2 * SEASON_TICKS);
    expect(member(later, 'shem').where).toEqual({ kind: 'place', hex: map.ark });
  });
});

describe('decision 193: a state with a member on a line', () => {
  /** A campaign of a feller who walks lines, and the first state with one on a line. */
  function onALine(ticks = 20): RtState {
    const [a, b] = forestPairs((x, y) => neighbours(x).includes(y) && lineHexes(x, y).every(forest) && wayTicksOf(x, y) >= 260)[0] as [number, number];
    const s = run(fellerAt(asInPlay(OPEN), a, b), ticks);
    expect(member(s, 'shem').where.kind).toBe('line');
    return s;
  }

  it('is saved and loaded as it was, and plays on', () => {
    let c = rtCampaignFromState(onALine(0));
    for (let k = 0; k < 20; k++) {
      const r = tickCampaign(c);
      if (!r.ok) throw new Error(JSON.stringify(r));
      c = r.campaign;
    }
    expect(member(c.current, 'shem').where.kind).toBe('line');
    const text = serializeRtCampaign(c);
    const read = loadRtCampaign(text);
    expect(read).toEqual({ ok: true, campaign: c, carriedOver: false });
    if (!read.ok) return;
    expect(read.campaign).toEqual(c);
    let played = read.campaign;
    for (let k = 0; k < SEASON_TICKS; k++) {
      const r = tickCampaign(played);
      if (!r.ok) throw new Error(JSON.stringify(r));
      played = r.campaign;
    }
    expect(member(played.current, 'shem').where.kind).toBe('place');
  });

  it('refuses a line that is malformed: one hex, too long, over water, past its end, over unexplored land, or between ends no zone takes in together, and a member who carries on it', () => {
    const s = onALine();
    const where = member(s, 'shem').where;
    if (where.kind !== 'line') throw new Error('not on a line');
    const check = (w: unknown, state = s): string | null => invalidRtStateField(withMembers(state, { shem: { where: w as never } }));
    expect(check(where)).toBeNull();
    // Nobody carries on a line (line-load.test.ts): the same member with a load is refused.
    expect(invalidRtStateField(withMembers(s, { shem: { load: { cargo: 'food', amount: 10 } } }))).toBe('state.members[2].load');
    expect(check({ ...where, to: where.from })).toBe('state.members[2].where.to');
    const far = map.hexes.findIndex((h, k) => h.terrain !== 'water' && lineLength(where.from, k) > LINE_MAX_MM);
    expect(check({ ...where, to: far })).toBe('state.members[2].where.to');
    const [p, q] = forestPairs((x, y) => lineHexes(x, y).some(water), true)[0] as [number, number];
    expect(check({ kind: 'line', from: p, to: q, mm: 0 })).toBe('state.members[2].where.to');
    expect(check({ ...where, mm: lineLength(where.from, where.to) })).toBe('state.members[2].where.mm');
    expect(check({ ...where, kind: 'lines' })).toBe('state.members[2].where.kind');
    const between = lineHexes(where.from, where.to)[0] as number;
    expect(check(where, patchRt(s, { explored: s.explored.map((x, h) => (h === between ? 0 : x)) }))).toBe('state.members[2].where');
    // The review of step 22b (point 5): a line joins two pieces of land of one zone's kind (wood, tar
    // pits, the household's fields), never home or the building ground, and in a wood no farther apart
    // than a zone reaches across.
    const overLand = (a: number, b: number): boolean => a !== b && lineLength(a, b) <= LINE_MAX_MM && lineHexes(a, b).every((h) => !water(h));
    const nearHome = map.hexes.find((h) => overLand(map.home, h.index) && forest(h.index)) as (typeof map.hexes)[number];
    expect(check({ kind: 'line', from: nearHome.index, to: map.home, mm: 0 })).toBe('state.members[2].where.to');
    expect(check({ kind: 'line', from: map.home, to: nearHome.index, mm: 0 })).toBe('state.members[2].where.to');
    const nearArk = map.hexes.find((h) => overLand(map.ark, h.index) && forest(h.index)) as (typeof map.hexes)[number];
    expect(check({ kind: 'line', from: nearArk.index, to: map.ark, mm: 0 })).toBe('state.members[2].where.to');
    const [g, plain] = forestPairs((x, y) => overLand(x, y) && map.hexes[y]?.terrain === 'plain', true).find(([x]) => forest(x)) as [number, number];
    expect(check({ kind: 'line', from: g, to: plain, mm: 0 })).toBe('state.members[2].where.to');
    const wide = map.forests.flatMap((x) => map.forests.filter((y) => overLand(x, y) && lineLength(x, y) > 2 * WOOD_ZONE_REACH_MM).map((y) => [x, y] as const))[0] as readonly [number, number];
    expect(check({ kind: 'line', from: wide[0], to: wide[1], mm: 0 })).toBe('state.members[2].where.to');
    // Two pieces of one wood within a zone's reach across, two tar pits, two of the household's fields: a line.
    const pits = map.tarpits.flatMap((x) => map.tarpits.filter((y) => overLand(x, y)).map((y) => [x, y] as const))[0] as readonly [number, number];
    expect(check({ kind: 'line', from: pits[0], to: pits[1], mm: 0 })).toBeNull();
    const fields = map.householdFields.flatMap((x) => map.householdFields.filter((y) => overLand(x, y)).map((y) => [x, y] as const))[0] as readonly [number, number];
    expect(check({ kind: 'line', from: fields[0], to: fields[1], mm: 0 })).toBeNull();
  });

  it('gives the same states for the same start, also through a JSON round trip midway', () => {
    const start = onALine();
    const one = run(start, SEASON_TICKS);
    const mid = JSON.parse(JSON.stringify(run(start, 7))) as RtState;
    expect(member(mid, 'shem').where.kind).toBe('line');
    const two = run(mid, SEASON_TICKS - 7);
    expect(JSON.stringify(two)).toBe(JSON.stringify(one));
    expect(JSON.parse(JSON.stringify(one))).toEqual(one);
    expect(tick(start)).toEqual(tick(JSON.parse(JSON.stringify(start)) as RtState));
  });
});
