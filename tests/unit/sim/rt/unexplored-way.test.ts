import { describe, expect, it } from 'vitest';
import { SEASON_TICKS, THREAT_WINDOW_SEASONS } from '../../../../src/sim/data/rt.ts';
import { REGIONS } from '../../../../src/sim/ids.ts';
import type { RegionId, RegionStatus } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { mayComeUnderThreat } from '../../../../src/sim/rt/course.ts';
import { inDangerFrom } from '../../../../src/sim/rt/danger.ts';
import { buildNetwork, wayHome } from '../../../../src/sim/rt/network.ts';
import { endSeason } from '../../../../src/sim/rt/season.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { sightFrom } from '../../../../src/sim/rt/walk.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { acting, at, fedGame, isHome, lastTickOf, member, patchRt, run, withMembers } from './helpers.ts';
import { reachTime } from './late-recall.ts';
import { hasWayHome, statusesOf } from './way-home.ts';

/*
 * Decision 194 judges the ways home over the whole map, explored or not (rules sections 16 and 17: the
 * course tells nothing of land not explored), while members walk on explored land only (rules section 2).
 * So what is still possible: a member whose only explored way home is closed, while the map has another
 * through land not yet explored, waits cut off. The alert that closes that way lists the member (rules
 * section 11, "Whom it concerns"), so the player is told, and a recall in its tick brings them home in
 * time. Left unanswered, they wait cut off, in safety; and if their own land then comes under threat
 * while every explored way out is unsafe, they are lost: the smallest case in which a member is lost
 * under decision 194, and they were on the list of the alert that was not answered.
 */

const map = getMap();
const FAR = 20;
const SEASON = 6;
/** Decision 206: the ticks from the recall in the alert's tick until he is home, and the fewest ticks left with which a recall still brings him out of eastern_plain in time. */
const HOME_TICKS = 463;
const OUT_TICKS = 59;

/**
 * Seed 7, the routine set aside, at the last tick of season 6 at level 30 with the first named event
 * told: the second, on river_bend, is due. Explored: the land of a new game and the way from home to hex 20
 * (eastern_plain) through river_bend, and nothing else; so the only explored way to the far east leads
 * through river_bend, while the map has others, through upper_river and lower_river. Japheth stands at
 * hex 20, with no role.
 */
function start(): RtState {
  const g = fedGame(7, 1e6);
  const closedElsewhere = g.regions.map((r) => (r.id === 'upper_river' || r.id === 'lower_river' ? { ...r, status: 'unsafe' as const } : r));
  const way = wayHome(buildNetwork(g.explored.map(() => 1), closedElsewhere), FAR) ?? [];
  const explored = g.explored.map((x, h) => (x === 1 || way.includes(h) ? 1 : 0));
  return patchRt(withMembers(g, { japheth: { where: at(FAR), doing: 'idle', why: null } }), { tick: lastTickOf(SEASON), violence: 30, namedEvents: 1, explored });
}

const regionOf = (h: number): RegionId => map.hexes[h]?.region as RegionId;

describe('decision 194: a way home through land not yet explored (what is still possible)', () => {
  it('sets the case up: the explored way to hex 20 leads through river_bend alone, the map has others', () => {
    const s = start();
    const net = buildNetwork(s.explored, s.regions);
    const way = wayHome(net, FAR) ?? [];
    expect(way.map(regionOf)).toContain('river_bend');
    expect(way.map(regionOf).filter((r) => r === 'upper_river' || r === 'lower_river' || r === 'far_uplands')).toEqual([]);
    // With river_bend closed, no explored way leads home; over the map one does.
    const closed = s.regions.map((r) => (r.id === 'river_bend' ? { ...r, status: 'threatened' as const } : r));
    expect(buildNetwork(s.explored, closed).cost[FAR]).toBe(-1);
    expect(hasWayHome(statusesOf(closed))[FAR]).toBe(true);
    expect(mayComeUnderThreat(REGIONS.map((): RegionStatus => 'safe'), 'river_bend')).toBe(true);
  });

  it('lists the member on the alert that closes the way, so the player is told; a recall in its tick brings him home before the window ends', () => {
    const r = endSeason(start());
    if (!r.ok) throw new Error(JSON.stringify(r.failure));
    // The second named event brings river_bend under threat; its alert concerns Japheth, and the game pauses on it.
    expect(r.events).toContainEqual({ id: 'nephilim_event_2', params: { region: 'river_bend' } });
    expect(r.events).toContainEqual({ id: 'region_threatened', params: { region: 'river_bend', concerns: true } });
    expect(r.state.alerts.find((a) => a.region === 'river_bend')?.members).toEqual(['japheth']);
    const alerted = patchRt(r.state, { tick: lastTickOf(SEASON) + 1 });
    const windowEnd = (SEASON + 1 + THREAT_WINDOW_SEASONS) * SEASON_TICKS;
    let s = acting(alerted, { type: 'recall', region: 'river_bend' });
    let home = -1;
    while (s.tick < windowEnd) {
      const next = tick(s);
      if (!next.ok) throw new Error(`failed at tick ${s.tick}: ${JSON.stringify(next.failure)}`);
      s = next.state;
      if (home < 0 && isHome(s, 'japheth')) home = s.tick;
    }
    expect(home).toBeGreaterThan(0);
    expect(home).toBeLessThan(windowEnd);
    expect(s.regions.find((x) => x.id === 'river_bend')?.status).toBe('unsafe');
  });

  /** As `start`, with the land in sight of hex 20 explored. Left unanswered: at the window's end plus 10 ticks he waits cut off at hex 20; then eastern_plain comes under threat, with its alert. */
  function shutIn(): { readonly s: RtState; readonly season: number } {
    // He came to hex 20 walking, so the land in sight of it is explored (rules section 2).
    const g = start();
    const r = endSeason(patchRt(g, { explored: g.explored.map((e, h) => (sightFrom(FAR).includes(h) ? 1 : e)) }));
    if (!r.ok) throw new Error(JSON.stringify(r.failure));
    expect(r.state.alerts.find((a) => a.region === 'river_bend')?.members).toEqual(['japheth']);
    const windowEnd = (SEASON + 1 + THREAT_WINDOW_SEASONS) * SEASON_TICKS;
    let s = patchRt(r.state, { tick: lastTickOf(SEASON) + 1 });
    while (s.tick < windowEnd + 10) {
      const next = tick(s);
      if (!next.ok) throw new Error(`failed at tick ${s.tick}: ${JSON.stringify(next.failure)}`);
      s = next.state;
    }
    expect(s.regions.find((x) => x.id === 'river_bend')?.status).toBe('unsafe');
    expect(member(s, 'japheth')).toMatchObject({ where: { kind: 'place', hex: FAR }, why: 'cut_off' });
    expect(regionOf(hexOfMember(member(s, 'japheth')))).toBe('eastern_plain');
    // The rule lets eastern_plain come under threat now: over the map it has a way home through the far
    // uplands and lower_river. Japheth is listed (he is in it).
    const statuses = REGIONS.map((id) => s.regions.find((x) => x.id === id)?.status ?? 'safe');
    expect(mayComeUnderThreat(statuses, 'eastern_plain')).toBe(true);
    const season = Math.floor(s.tick / SEASON_TICKS);
    const threatened = patchRt(s, {
      regions: s.regions.map((x) => (x.id === 'eastern_plain' ? { ...x, status: 'threatened' as const, changeAt: season + THREAT_WINDOW_SEASONS - 1, named: false } : x)),
      alerts: [...s.alerts, { region: 'eastern_plain', members: [] }],
    });
    return { s: patchRt(threatened, { alerts: threatened.alerts.map((a) => (a.region === 'eastern_plain' ? { region: a.region, members: inDangerFrom(threatened, a.region) } : a)) }), season };
  }

  /** Plays to the end of eastern_plain's window: the failure, or null, the tick he is home (−1: not), and whether every hex he stood in was explored when he stood there. */
  function playOut(from: RtState, season: number): { readonly failure: string | null; readonly home: number; readonly seen: boolean } {
    let x = from;
    let home = -1;
    let seen = true;
    while (x.tick < (season + THREAT_WINDOW_SEASONS) * SEASON_TICKS) {
      const next = tick(x);
      if (!next.ok) return { failure: `${next.failure.id}:${String(next.failure.params.member)}:${String(next.failure.params.region)}`, home, seen };
      x = next.state;
      if (x.explored[hexOfMember(member(x, 'japheth'))] !== 1) seen = false;
      if (home < 0 && isHome(x, 'japheth')) home = x.tick;
    }
    return { failure: null, home, seen };
  }

  it('left unanswered, he waits cut off in safe land; when that land comes under threat and he is not recalled, he waits on and is lost, and he was on the list of both alerts', () => {
    const { s, season } = shutIn();
    expect(s.alerts.find((a) => a.region === 'eastern_plain')?.members).toEqual(['japheth']);
    // No explored way leads home, and nobody recalls him: he stays where he is, cut off.
    const after = run(s, 10);
    expect(member(after, 'japheth')).toMatchObject({ where: { kind: 'place', hex: FAR }, why: 'cut_off' });
    expect(playOut(s, season).failure).toBe('member_in_danger:japheth:eastern_plain');
  });

  it('decision 206: recalled in the tick of the alert, he walks home over land nobody has explored, exploring it as he goes, and is home before the window ends', () => {
    const { s, season } = shutIn();
    const unexplored = s.explored.filter((e) => e === 0).length;
    const x = acting(s, { type: 'recall', region: 'eastern_plain' });
    // Until decision 206 he found no explored way out and waited, cut off, and was lost.
    expect(member(x, 'japheth')).toMatchObject({ doing: 'hurry_home', why: 'recalled' });
    const played = playOut(x, season);
    expect(played.failure).toBeNull();
    expect(played.home).toBeGreaterThan(0);
    expect(played.home - x.tick).toBe(HOME_TICKS);
    // Every hex he stood in was explored by then: he explores by walking.
    expect(played.seen).toBe(true);
    expect(run(x, HOME_TICKS).explored.filter((e) => e === 0).length).toBeLessThan(unexplored);
  });

  it('decision 206: recalled late, he comes home where the time left is enough, and is lost only where it is not', () => {
    const { s, season } = shutIn();
    const end = (season + THREAT_WINDOW_SEASONS) * SEASON_TICKS;
    // The walk out of eastern_plain takes OUT_TICKS: recalled with that many ticks left he is out in time.
    expect(reachTime(s, { kind: 'place', hex: FAR }, true)).toBe(OUT_TICKS);
    const late = patchRt(s, { tick: end - OUT_TICKS });
    const x = acting(late, { type: 'recall', region: 'eastern_plain' });
    expect(playOut(x, season).failure).toBeNull();
    const later = acting(patchRt(s, { tick: end - OUT_TICKS + 1 }), { type: 'recall', region: 'eastern_plain' });
    expect(playOut(later, season).failure).toBe('member_in_danger:japheth:eastern_plain');
  });
});
