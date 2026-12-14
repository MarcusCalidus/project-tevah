import { describe, expect, it } from 'vitest';
import { FIELD_ZONE_REACH_MM, HAUL_ZONE_REACH_MM, TAR_ZONE_REACH_MM, WOOD_ZONE_REACH_MM } from '../../../../src/sim/data/rt.ts';
import type { RegionId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import type { Point } from '../../../../src/sim/rt/geometry.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { fittingLand, knownZoneLand, tarGroups, zoneLand } from '../../../../src/sim/rt/zones.ts';
import { allExplored, patchRt, withRegions } from './helpers.ts';

const map = getMap();
const regionOf = (h: number): RegionId => map.hexes[h]?.region as RegionId;
const east = (h: number, mm: number): Point => ({ x: centreOf(h).x + mm, y: centreOf(h).y });

describe('rules section 4: what a work zone takes in', () => {
  const s = allExplored(newRtGame(1));

  it('a wood: forest with standing timber or a pile, whose centre lies within 50 m, to the millimetre', () => {
    const wood = map.forests[20] as number;
    expect(fittingLand(s, 'wood', east(wood, WOOD_ZONE_REACH_MM))).toContain(wood);
    expect(fittingLand(s, 'wood', east(wood, WOOD_ZONE_REACH_MM + 1))).not.toContain(wood);
    for (const h of fittingLand(s, 'wood', centreOf(wood))) expect(map.hexes[h]?.terrain).toBe('forest');
    // Felled out it is left out, until it holds a pile.
    const felled = patchRt(s, { timber: s.timber.map((t, k) => (k === wood ? 0 : t)) });
    expect(fittingLand(felled, 'wood', centreOf(wood))).not.toContain(wood);
    expect(fittingLand(patchRt(felled, { piles: [{ hex: wood, logs: 3, rawTar: 0 }] }), 'wood', centreOf(wood))).toContain(wood);
  });

  it('a tar pit: its whole group, named by a pit within the reach', () => {
    const groups = tarGroups();
    expect(groups).toHaveLength(2);
    expect(groups.flat().sort((a, b) => a - b)).toEqual([...map.tarpits].sort((a, b) => a - b));
    for (const g of groups) {
      for (const pit of g) expect(fittingLand(s, 'tar', centreOf(pit))).toEqual(g);
      expect(fittingLand(s, 'tar', east(g[0] as number, -TAR_ZONE_REACH_MM))).toEqual(g);
    }
    expect(fittingLand(s, 'tar', centreOf(map.home))).toEqual([]);
  });

  it('fields: the household’s fields within 60 m, never a settlement’s', () => {
    const own = map.householdFields[0] as number;
    expect(fittingLand(s, 'fields', east(own, FIELD_ZONE_REACH_MM))).toContain(own);
    expect(fittingLand(s, 'fields', east(own, FIELD_ZONE_REACH_MM + 1))).not.toContain(own);
    for (const f of map.settlementFields) {
      const land = fittingLand(s, 'fields', centreOf(f));
      expect(land).not.toContain(f);
      for (const h of land) expect(map.householdFields).toContain(h);
    }
  });

  it('a hauler’s: forest, tar pits and any land with a pile within its reach', () => {
    const plain = map.hexes.find((h) => h.terrain === 'plain')?.index as number;
    expect(fittingLand(s, 'piles', centreOf(plain))).not.toContain(plain);
    const withPile = patchRt(s, { piles: [{ hex: plain, logs: 0, rawTar: 2 }] });
    expect(fittingLand(withPile, 'piles', centreOf(plain))).toContain(plain);
    expect(fittingLand(withPile, 'piles', east(plain, HAUL_ZONE_REACH_MM + 1))).not.toContain(plain);
  });

  it('leaves out unexplored land, an unsafe region, and a threatened one unless the member is in it', () => {
    const fresh = newRtGame(1);
    const wood = map.forests.find((h) => fresh.explored[h] === 1) as number;
    const near = zoneLand(fresh, 'wood', centreOf(wood), []);
    expect(near.land.length).toBeGreaterThan(0);
    for (const h of near.land) expect(fresh.explored[h]).toBe(1);
    expect(fittingLand(fresh, 'wood', centreOf(wood)).some((h) => fresh.explored[h] !== 1)).toBe(true);
    // A wood across two regions, one of which can become unsafe.
    const border = map.forests.find((h) => new Set(fittingLand(s, 'wood', centreOf(h)).map(regionOf)).size >= 2) as number;
    expect(border).toBeDefined();
    const all = fittingLand(s, 'wood', centreOf(border));
    const region = all.map(regionOf).find((r) => r !== 'home_valley' && r !== 'western_woods') as RegionId;
    expect(region).toBeDefined();
    const others = all.filter((h) => regionOf(h) !== region);
    expect(others.length).toBeGreaterThan(0);
    const check = (state: RtState, open: RegionId[]) => zoneLand(state, 'wood', centreOf(border), open).land;
    expect(check(s, [])).toEqual(all);
    expect(check(withRegions(s, { [region]: 'unsafe' }), [region])).toEqual(others);
    expect(check(withRegions(s, { [region]: 'threatened' }), [])).toEqual(others);
    expect(check(withRegions(s, { [region]: 'threatened' }), [region])).toEqual(all);
  });
});

describe('rules section 17: a zone without known land is `unexplored` for land not explored anywhere in its whole reach (the second look, N3)', () => {
  // A wood felled out everywhere with no pile: nothing of the kind lies anywhere, explored or not.
  const bare = patchRt(allExplored(newRtGame(1)), { timber: newRtGame(1).timber.map(() => 0), piles: [] });
  const point = centreOf(map.forests[20] as number);
  const away = (h: number): number => Math.hypot(centreOf(h).x - point.x, centreOf(h).y - point.y);
  // The land farthest from the point that is still within the reach, and the nearest beyond it.
  const hexes = map.hexes.map((_, h) => h);
  const edge = hexes.filter((h) => away(h) <= WOOD_ZONE_REACH_MM).reduce((a, b) => (away(b) > away(a) ? b : a));
  const beyond = hexes.filter((h) => away(h) > WOOD_ZONE_REACH_MM).reduce((a, b) => (away(b) < away(a) ? b : a));
  const hidden = (h: number): RtState => patchRt(bare, { explored: bare.explored.map((e, k) => (k === h ? 0 : e)) });

  it('land not explored between half and the whole of the reach makes it `unexplored`, never `zone_empty`', () => {
    expect(away(edge)).toBeGreaterThan(WOOD_ZONE_REACH_MM / 2);
    expect(knownZoneLand(hidden(edge), 'wood', point, [])).toEqual({ land: [], shortfall: 'unexplored' });
  });

  it('with that land explored, or with land not explored only beyond the reach, it is `zone_empty`', () => {
    expect(away(beyond)).toBeGreaterThan(WOOD_ZONE_REACH_MM);
    expect(knownZoneLand(bare, 'wood', point, [])).toEqual({ land: [], shortfall: 'zone_empty' });
    expect(knownZoneLand(hidden(beyond), 'wood', point, [])).toEqual({ land: [], shortfall: 'zone_empty' });
  });
});
