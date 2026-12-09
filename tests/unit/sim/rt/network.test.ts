import { describe, expect, it } from 'vitest';
import { REGION_DEFS } from '../../../../src/sim/data/map.ts';
import { HURRY_PACE, SEASON_TICKS, THREAT_WINDOW_SEASONS } from '../../../../src/sim/data/rt.ts';
import { HEX_COUNT, neighbours } from '../../../../src/sim/hex.ts';
import { REGIONS } from '../../../../src/sim/ids.ts';
import type { RegionId, RegionStatus } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { buildNetwork, computeNetwork, entryCost, wayBetween, wayHome, wayTicks } from '../../../../src/sim/rt/network.ts';
import type { Network } from '../../../../src/sim/rt/network.ts';
import { mayComeUnderThreat } from '../../../../src/sim/rt/course.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { hasWayHome, statusesOf } from './way-home.ts';

const map = getMap();
const ALL = Array.from({ length: HEX_COUNT }, (_, i) => i);
const everything = ALL.map(() => 1);
const walkable = (h: number) => entryCost(h) !== null;
const regionOf = (h: number): RegionId => map.hexes[h]?.region as RegionId;
const unprotected = REGIONS.filter((r) => !REGION_DEFS[r].protected);
const statuses = (set: Partial<Record<RegionId, RegionStatus>> = {}) => REGIONS.map((id) => ({ id, status: set[id] ?? ('safe' as RegionStatus) }));
const reachable = (net: Network) => ALL.filter((h) => (net.cost[h] as number) >= 0);

/** Every hex that is not home has a `prev` that is a reachable neighbour, and the costs add up along it. */
function expectTree(net: Network) {
  expect(net.cost[map.home]).toBe(0);
  expect(net.prev[map.home]).toBe(-1);
  for (const h of ALL) {
    const c = net.cost[h] as number;
    const p = net.prev[h] as number;
    if (c < 0) {
      expect(p, `${h}`).toBe(-1);
      continue;
    }
    if (h === map.home) continue;
    expect(neighbours(h), `${h}`).toContain(p);
    expect(net.cost[p] as number).toBeGreaterThanOrEqual(0);
    expect(c).toBe((net.cost[p] as number) + (entryCost(h) as number));
    const way = wayHome(net, h);
    expect(way?.[0]).toBe(h);
    expect(way?.at(-1)).toBe(map.home);
    expect(new Set(way).size).toBe(way?.length);
  }
}

describe('rules sections 3 and 5: the network of ways', () => {
  it('costs the 20 m of a hex at its pace, in thousandths of a tick', () => {
    const byTerrain = (t: string) => map.hexes.find((h) => h.terrain === t)?.index as number;
    expect(entryCost(byTerrain('plain'))).toBe(50000);
    expect(entryCost(byTerrain('forest'))).toBe(58824);
    expect(entryCost(byTerrain('hill'))).toBe(66667);
    expect(entryCost(byTerrain('ford'))).toBe(66667);
    expect(entryCost(byTerrain('water'))).toBeNull();
  });

  it('is a tree from home over the land explored at the start', () => {
    const state = newRtGame(1);
    const net = buildNetwork(state.explored, state.regions);
    expectTree(net);
    const reached = reachable(net);
    expect(reached.length).toBeGreaterThan(30);
    for (const h of reached) expect(state.explored[h], `${h}`).toBe(1);
    // Unexplored land is left out.
    expect(ALL.filter((h) => state.explored[h] !== 1 && (net.cost[h] as number) >= 0)).toEqual([]);
  });

  it('is a tree over the whole map explored, and enters no water', () => {
    const net = buildNetwork(everything, statuses());
    expectTree(net);
    for (const h of reachable(net)) expect(map.hexes[h]?.terrain).not.toBe('water');
    // Every hex that can be walked is reached.
    expect(ALL.filter((h) => walkable(h) && (net.cost[h] as number) < 0)).toEqual([]);
  });

  it('crosses the river only at a ford', () => {
    const net = buildNetwork(everything, statuses());
    const riverCol = new Map<number, number>();
    for (const h of map.hexes) if (h.terrain === 'water' || h.terrain === 'ford') riverCol.set(h.row, h.col);
    const east = ALL.filter((h) => walkable(h) && (map.hexes[h]?.col as number) > (riverCol.get(map.hexes[h]?.row as number) as number));
    expect(east.length).toBeGreaterThan(50);
    for (const h of east) {
      const way = wayHome(net, h) ?? [];
      const crossings = way.filter((x) => riverCol.get(map.hexes[x]?.row as number) === map.hexes[x]?.col);
      expect(crossings.length, `${h}`).toBeGreaterThan(0);
      for (const x of crossings) expect(map.hexes[x]?.terrain).toBe('ford');
    }
  });

  it('leaves out an unsafe and a threatened region, and opens a threatened one for one walker', () => {
    const unsafe = buildNetwork(everything, statuses({ river_bend: 'unsafe' }));
    expect(reachable(unsafe).filter((h) => regionOf(h) === 'river_bend')).toEqual([]);
    const threatened = buildNetwork(everything, statuses({ far_uplands: 'threatened' }));
    expect(reachable(threatened).filter((h) => regionOf(h) === 'far_uplands')).toEqual([]);
    const opened = buildNetwork(everything, statuses({ far_uplands: 'threatened' }), ['far_uplands']);
    const inside = ALL.filter((h) => regionOf(h) === 'far_uplands' && walkable(h));
    expect(inside.every((h) => (opened.cost[h] as number) >= 0)).toBe(true);
    expectTree(opened);
    // An unsafe region is never opened.
    const notOpened = buildNetwork(everything, statuses({ river_bend: 'unsafe' }), ['river_bend']);
    expect(reachable(notOpened).filter((h) => regionOf(h) === 'river_bend')).toEqual([]);
  });

  it('gives the same tree for the same input, made anew or from the cache', () => {
    const regions = statuses({ upper_river: 'threatened', lower_river: 'unsafe' });
    const a = computeNetwork(everything, regions);
    const b = computeNetwork([...everything], regions.map((r) => ({ ...r })));
    expect(b).toEqual(a);
    expect(buildNetwork(everything, regions)).toEqual(a);
    expect(buildNetwork([...everything], regions.map((r) => ({ ...r })))).toEqual(a);
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    // A different input is never answered from the cache of another.
    expect(buildNetwork(everything, statuses())).not.toEqual(a);
    expect(Object.isFrozen(a) && Object.isFrozen(a.prev) && Object.isFrozen(a.cost)).toBe(true);
  });

  it('breaks ties by the lower hex index', () => {
    const net = computeNetwork(everything, statuses());
    let ties = 0;
    for (const h of ALL) {
      if (h === map.home || (net.cost[h] as number) < 0) continue;
      const step = entryCost(h) as number;
      const best = neighbours(h).filter((n) => (net.cost[n] as number) >= 0 && (net.cost[n] as number) + step === net.cost[h]);
      if (best.length > 1) ties++;
      expect(net.prev[h], `${h}`).toBe(Math.min(...best));
    }
    expect(ties).toBeGreaterThan(5);
  });

  it('leads between two hexes on different branches through the hex their ways share, visiting no hex twice', () => {
    const net = buildNetwork(everything, statuses());
    let checked = 0;
    for (const a of [0, 23, 200, 360, 383]) {
      for (const b of [17, 100, 250, 370]) {
        if (!walkable(a) || !walkable(b)) continue;
        const up = wayHome(net, a) ?? [];
        const down = wayHome(net, b) ?? [];
        const shared = up.find((h) => down.includes(h)) as number;
        const way = wayBetween(net, a, b);
        expect(way?.[0]).toBe(a);
        expect(way?.at(-1)).toBe(b);
        expect(way).toContain(shared);
        expect(new Set(way).size).toBe(way?.length);
        for (let k = 1; k < (way?.length ?? 0); k++) expect(neighbours(way?.[k - 1] as number)).toContain(way?.[k]);
        if (shared !== a && shared !== b) checked++;
      }
    }
    expect(checked).toBeGreaterThan(5);
    expect(wayBetween(net, 0, 0)).toEqual([0]);
    expect(wayBetween(buildNetwork(newRtGame(1).explored, statuses()), 0, map.home)).toBeNull();
  });

  it('measures a way in whole ticks, rounded up, at a pace factor', () => {
    const net = buildNetwork(everything, statuses());
    expect(wayTicks([map.home])).toBe(0);
    const plainNeighbour = neighbours(map.home).find((n) => map.hexes[n]?.terrain === 'plain' || map.hexes[n]?.terrain === 'field') as number;
    expect(wayTicks([map.home, plainNeighbour])).toBe(50);
    expect(wayTicks([map.home, plainNeighbour], 1.5)).toBe(34);
    const far = wayHome(net, 383) ?? [];
    expect(wayTicks(far)).toBe(Math.ceil((net.cost[383] as number) / 1000));
  });

  // The two invariants of the rules on the game's map, with everything explored. If one fails, the map
  // or a rule value has to change, never this test (rules sections 3 and 11).
  describe('invariants of the rules on the game map', () => {
    it('(a) no one or two regions that are threatened or unsafe cut any other land off from home (section 11, "Cut off")', () => {
      const sets: RegionId[][] = unprotected.map((r) => [r]);
      for (let i = 0; i < unprotected.length; i++) for (let j = i + 1; j < unprotected.length; j++) sets.push([unprotected[i] as RegionId, unprotected[j] as RegionId]);
      expect(sets).toHaveLength(7 + 21);
      for (const set of sets) {
        for (const status of ['unsafe', 'threatened'] as const) {
          const net = buildNetwork(everything, statuses(Object.fromEntries(set.map((r) => [r, status]))));
          const cut = ALL.filter((h) => walkable(h) && !set.includes(regionOf(h)) && (net.cost[h] as number) < 0);
          expect(cut, `${set.join(' + ')} ${status}`).toEqual([]);
        }
      }
    });

    it('(b) a hurrying member is out of every region within four fifths of the threat window (section 11, "The recall")', () => {
      const limit = (4 / 5) * THREAT_WINDOW_SEASONS * SEASON_TICKS;
      // 960 ticks since decision 192 (a season of 600 ticks); 480 with a season of 300, which held too.
      expect(limit).toBe(960);
      for (const region of unprotected) {
        const net = buildNetwork(everything, statuses({ [region]: 'threatened' }), [region]);
        let worst = 0;
        for (const h of ALL.filter((x) => walkable(x) && regionOf(x) === region)) {
          const way = wayHome(net, h) ?? [];
          expect(way.length, `${h}`).toBeGreaterThan(0);
          // A way home may leave the region and come back into it: the member is out only after the
          // last hex of the way that lies in the region, on the hex after it.
          const last = way.findLastIndex((x) => regionOf(x) === region);
          expect(last + 1, `${h}`).toBeLessThan(way.length);
          worst = Math.max(worst, wayTicks(way.slice(0, last + 2), HURRY_PACE));
        }
        expect(worst, region).toBeLessThanOrEqual(limit);
      }
    });

    it('(c) with three and more regions threatened or unsafe, decision 194 keeps every piece of land a member can stand on with a way home (section 11, "Cut off"): each change of a region, checked on all 2187 states', () => {
      // Three closed regions can cut land off on this map (the river regions and the far east). The rule
      // keeps the course out of it: land that has a way home keeps one through every change a season's
      // end can make, one region at a time (several at once are made one after another, as the course
      // judges them). A region comes under threat only where the rule lets it; a threatened region turning
      // unsafe takes away only its own land; an unsafe one turning safe takes nothing away. So, from a new
      // game's state, where all land has a way home, land a member can stand on never loses it: land
      // without one is only land that turned safe while every way to it was closed, where nobody can be.
      let states = 0;
      let threeOrMore = 0;
      let held = 0;
      for (let code = 0; code < 3 ** unprotected.length; code++) {
        const set: Partial<Record<RegionId, RegionStatus>> = {};
        let c = code;
        for (const r of unprotected) {
          set[r] = (['safe', 'threatened', 'unsafe'] as const)[c % 3] as RegionStatus;
          c = Math.floor(c / 3);
        }
        const status = statusesOf(statuses(set));
        const before = hasWayHome(status);
        states++;
        if (unprotected.filter((r) => status[r] !== 'safe').length >= 3) threeOrMore++;
        for (const r of unprotected) {
          const next: RegionStatus = status[r] === 'safe' ? 'threatened' : status[r] === 'threatened' ? 'unsafe' : 'safe';
          if (next === 'threatened' && !mayComeUnderThreat(REGIONS.map((id) => status[id]), r)) {
            held++;
            continue;
          }
          const after = hasWayHome({ ...status, [r]: next });
          const lost = ALL.filter((h) => before[h] && !after[h] && !(next === 'unsafe' && regionOf(h) === r));
          expect(lost, `${code}: ${r} → ${next}`).toEqual([]);
        }
      }
      expect(states).toBe(2187);
      expect(threeOrMore).toBeGreaterThan(1000);
      expect(held).toBeGreaterThan(100);
      // From a new game's state every piece of land has a way home.
      const start = newRtGame(1);
      const all = hasWayHome(statusesOf(start.regions));
      expect(ALL.filter((h) => walkable(h) && !all[h])).toEqual([]);
    });
  });
});
