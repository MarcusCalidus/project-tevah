import { describe, expect, it } from 'vitest';
import {
  ARK_ROW,
  FERTILITY_MAX,
  FERTILITY_MIN,
  FIELD_MIN_NEAR_HOME,
  FIELD_NEAR_RADIUS,
  FOREST_BELTS,
  MAP_COLS,
  MAP_ROWS,
  MAP_SEED,
  NAMED_EVENT_REGIONS,
  REGION_DEFS,
  SETTLEMENT_COST_MAX,
  SETTLEMENT_COST_MIN,
  START_EXPLORED_RADIUS,
  TAR_COST_TOLERANCE,
  TAR_GROUPS,
  TERRAIN_COST,
  TIMBER_MAX,
  TIMBER_MIN,
} from '../../../src/sim/data/map.ts';
import { commandedDesign, stageAmount, stageList } from '../../../src/sim/design.ts';
import { FOREST_REGROWTH, FOREST_REGROWTH_CAP } from '../../../src/sim/data/forest.ts';
import { STAGE_DEFS } from '../../../src/sim/data/stages.ts';
import { axialQ, axialR, distance, hexesWithin, neighbours } from '../../../src/sim/hex.ts';
import { REGIONS } from '../../../src/sim/ids.ts';
import type { RegionId } from '../../../src/sim/ids.ts';
import { generateMap, getMap } from '../../../src/sim/mapgen.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { costField } from '../../../src/sim/paths.ts';
import * as sim from '../../../src/sim/index.ts';
import { map } from './helpers.ts';

const free = costField(map.ark, (i) => TERRAIN_COST[map.hexes[i]!.terrain]);
const cost = (hex: number) => free.cost[hex]!;

/** Groups hexes into connected groups (by neighbourhood). */
function groups(hexes: readonly number[]): number[][] {
  const left = new Set(hexes);
  const out: number[][] = [];
  for (const start of hexes) {
    if (!left.has(start)) continue;
    const group = [start];
    left.delete(start);
    for (let k = 0; k < group.length; k++) {
      for (const n of neighbours(group[k]!)) {
        if (left.has(n)) {
          left.delete(n);
          group.push(n);
        }
      }
    }
    out.push(group);
  }
  return out;
}

describe('section 2: map', () => {
  it('is a rectangle of 24 × 16 pointy-top hexes in axial coordinates', () => {
    expect(map.cols).toBe(24);
    expect(map.rows).toBe(16);
    expect(map.hexes).toHaveLength(MAP_COLS * MAP_ROWS);
    for (const h of map.hexes) {
      expect(h.q).toBe(axialQ(h.index));
      expect(h.r).toBe(h.row);
      expect(h.col).toBe(h.q + (h.r - (h.r & 1)) / 2);
    }
    // Axial neighbours differ by one of the six directions.
    for (const n of neighbours(map.ark)) expect(distance(n, map.ark)).toBe(1);
    expect(neighbours(map.ark)).toHaveLength(6);
  });

  it('is the same in every game: generated from the fixed map seed', () => {
    expect(JSON.parse(JSON.stringify(generateMap(MAP_SEED)))).toEqual(JSON.parse(JSON.stringify(getMap())));
    expect(newGame(1).timber).toEqual(newGame(99).timber);
  });

  it('puts home and ark next to each other, west of the centre', () => {
    expect(map.hexes[map.home]!.terrain).toBe('home');
    expect(map.hexes[map.ark]!.terrain).toBe('ark');
    expect(distance(map.home, map.ark)).toBe(1);
    expect(map.hexes[map.home]!.col).toBeLessThan((MAP_COLS - 1) / 2);
    expect(map.hexes[map.ark]!.col).toBeLessThan((MAP_COLS - 1) / 2);
  });

  it('has at least 6 fields within 3 steps of home, with fertility 0.8 to 1.2', () => {
    const near = map.fields.filter((f) => distance(f, map.home) <= FIELD_NEAR_RADIUS);
    expect(near.length).toBeGreaterThanOrEqual(FIELD_MIN_NEAR_HOME);
    for (const f of map.fields) {
      expect(map.hexes[f]!.fertility).toBeGreaterThanOrEqual(FERTILITY_MIN);
      expect(map.hexes[f]!.fertility).toBeLessThanOrEqual(FERTILITY_MAX);
    }
    for (const h of map.hexes) if (h.terrain !== 'field') expect(h.fertility).toBe(0);
  });

  it('lays forest in three belts by path cost: near (3–6, ~8), middle (7–12, ~20), far (13–20, ~40)', () => {
    const count = { near: 0, middle: 0, far: 0 };
    for (const f of map.forests) {
      const c = cost(f);
      const belt = (Object.keys(FOREST_BELTS) as (keyof typeof FOREST_BELTS)[]).find(
        (b) => c >= FOREST_BELTS[b].minCost && c <= FOREST_BELTS[b].maxCost,
      );
      expect(belt, `forest ${f} at cost ${c}`).toBeDefined();
      if (belt) count[belt]++;
      expect(map.hexes[f]!.fullTimber).toBeGreaterThanOrEqual(TIMBER_MIN);
      expect(map.hexes[f]!.fullTimber).toBeLessThanOrEqual(TIMBER_MAX);
    }
    for (const belt of Object.keys(FOREST_BELTS) as (keyof typeof FOREST_BELTS)[]) {
      const about = FOREST_BELTS[belt].about;
      expect(count[belt]).toBeGreaterThanOrEqual(Math.round(about * 0.75));
      expect(count[belt]).toBeLessThanOrEqual(Math.round(about * 1.25));
    }
  });

  it('has two groups of tar pits at path cost of about 8 and about 14', () => {
    const found = groups(map.tarpits);
    expect(found).toHaveLength(TAR_GROUPS.length);
    const minCosts = found.map((g) => Math.min(...g.map(cost))).sort((a, b) => a - b);
    TAR_GROUPS.forEach((group, k) => {
      expect(Math.abs(minCosts[k]! - group.targetCost)).toBeLessThanOrEqual(TAR_COST_TOLERANCE);
    });
  });

  it('has three settlements at path cost 9 to 16', () => {
    expect(map.settlements).toHaveLength(3);
    for (const s of map.settlements) {
      expect(cost(s)).toBeGreaterThanOrEqual(SETTLEMENT_COST_MIN);
      expect(cost(s)).toBeLessThanOrEqual(SETTLEMENT_COST_MAX);
    }
  });

  it('has one river from edge to edge with two or three fords', () => {
    const river = map.hexes.filter((h) => h.terrain === 'water' || h.terrain === 'ford').map((h) => h.index);
    const found = groups(river);
    expect(found).toHaveLength(1);
    const rows = found[0]!.map((h) => map.hexes[h]!.row);
    expect(Math.min(...rows)).toBe(0);
    expect(Math.max(...rows)).toBe(MAP_ROWS - 1);
    const fords = river.filter((h) => map.hexes[h]!.terrain === 'ford');
    expect(fords.length).toBeGreaterThanOrEqual(2);
    expect(fords.length).toBeLessThanOrEqual(3);
    // Without its fords the river cuts the map in two: the east cannot be reached.
    const noFords = costField(map.ark, (i) => (map.hexes[i]!.terrain === 'ford' ? null : TERRAIN_COST[map.hexes[i]!.terrain]));
    const east = map.hexes.filter((h) => h.col === MAP_COLS - 1);
    expect(east.every((h) => !Number.isFinite(noFords.cost[h.index]))).toBe(true);
  });

  it('has nine regions; home and one far forest region are protected; the others weigh 1 to 3, with a settlement 3', () => {
    const present = new Set(map.hexes.map((h) => h.region));
    expect(present.size).toBe(9);
    expect(REGIONS).toHaveLength(9);
    const home = map.hexes[map.home]!.region;
    expect(map.hexes[map.ark]!.region).toBe(home);
    expect(REGION_DEFS[home].protected).toBe(true);
    const nearestFields = map.fields.filter((f) => distance(f, map.home) <= FIELD_NEAR_RADIUS);
    for (const f of nearestFields) expect(map.hexes[f]!.region).toBe(home);
    const protectedRegions = REGIONS.filter((r) => REGION_DEFS[r].protected);
    expect(protectedRegions).toHaveLength(2);
    const forestRegion = protectedRegions.find((r) => r !== home)!;
    const farForest = map.forests.filter((f) => map.hexes[f]!.region === forestRegion && cost(f) >= FOREST_BELTS.far.minCost);
    expect(farForest.length).toBeGreaterThan(0);
    for (const r of REGIONS) {
      if (REGION_DEFS[r].protected) continue;
      expect([1, 2, 3]).toContain(REGION_DEFS[r].weight);
    }
    for (const s of map.settlements) expect(REGION_DEFS[map.hexes[s]!.region].weight).toBe(3);
    for (const r of NAMED_EVENT_REGIONS) expect(REGION_DEFS[r].protected).toBe(false);
  });

  it('can reach every forest, tar pit, field and settlement from the site when no region is unsafe', () => {
    for (const h of [...map.forests, ...map.tarpits, ...map.fields, ...map.settlements]) {
      expect(Number.isFinite(cost(h)), `hex ${h}`).toBe(true);
    }
  });

  it('holds enough timber for the whole ark within reach through protected regions only, with one regrowth', () => {
    const protectedOnly = costField(map.ark, (i) => {
      const h = map.hexes[i]!;
      return REGION_DEFS[h.region as RegionId].protected ? TERRAIN_COST[h.terrain] : null;
    });
    const reachable = map.forests.filter((f) => Number.isFinite(protectedOnly.cost[f]));
    const timber = reachable.reduce((sum, f) => sum + map.hexes[f]!.fullTimber, 0);
    const design = commandedDesign();
    const need = stageList(design)
      .filter((s) => STAGE_DEFS[s].material === 'beams')
      .reduce((sum, s) => sum + (stageAmount(design, s) ?? 0), 0);
    expect(need).toBe(2076);
    // Decision 54: each hex can be felled once from full and then gives at most its regrowth, which
    // never takes it above half (tested in food.test.ts). Since decision 90 (every amount times 1.2)
    // the full amounts alone no longer cover the ark (1915 logs on 32 hexes against 2076 beams, as
    // the balance report of 2026-12-06 measured); with each hex grown back once to half after it was
    // felled (34 seasons at 1.5% a season) they do, with room to spare.
    expect(timber).toBeLessThan(need);
    expect(timber * (1 + FOREST_REGROWTH_CAP)).toBeGreaterThanOrEqual(need);
    expect(Math.ceil(FOREST_REGROWTH_CAP / FOREST_REGROWTH)).toBe(34);
  });

  it('section 2 fog: hexes within 3 steps of home and the ark footprint are explored at the start, and no others', () => {
    const state = newGame(1);
    const near = new Set([...hexesWithin(map.home, START_EXPLORED_RADIUS), ...map.arkFootprint]);
    state.explored.forEach((e, i) => expect(e).toBe(near.has(i) ? 1 : 0));
    expect(axialR(map.home)).toBe(map.hexes[map.home]!.row);
    // The footprint reaches beyond the radius round home: its far end is explored only because it is footprint.
    expect(distance(map.home, map.arkRow[0]!)).toBeGreaterThan(START_EXPLORED_RADIUS);
  });
});

describe('section 2 (decision 79): the ark footprint', () => {
  const at = (i: number) => map.hexes[i]!;

  it('is a row of 8 hexes from west to east, with the rows above and below in the same columns: 24 hexes', () => {
    expect(map.arkRow).toHaveLength(ARK_ROW.length);
    expect(ARK_ROW.length).toBe(8);
    const row = at(map.arkRow[0]!).row;
    map.arkRow.forEach((h, k) => {
      expect(at(h).row).toBe(row);
      expect(at(h).col).toBe(at(map.arkRow[0]!).col + k);
      if (k > 0) expect(distance(h, map.arkRow[k - 1]!)).toBe(1);
    });
    const expected = [row - 1, row, row + 1].flatMap((r) => map.arkRow.map((h) => at(h).col + r * MAP_COLS)).sort((a, b) => a - b);
    expect(map.arkFootprint).toEqual(expected);
    expect(map.arkFootprint).toHaveLength(24);
    expect(new Set(map.arkFootprint).size).toBe(24);
  });

  it('lies east to west and at least two hexes from every edge of the map', () => {
    const cols = map.arkFootprint.map((h) => at(h).col);
    const rows = map.arkFootprint.map((h) => at(h).row);
    expect(Math.max(...cols) - Math.min(...cols) + 1).toBe(8);
    expect(Math.max(...rows) - Math.min(...rows) + 1).toBe(3);
    expect(Math.min(...cols)).toBeGreaterThanOrEqual(2);
    expect(Math.max(...cols)).toBeLessThanOrEqual(MAP_COLS - 3);
    expect(Math.min(...rows)).toBeGreaterThanOrEqual(2);
    expect(Math.max(...rows)).toBeLessThanOrEqual(MAP_ROWS - 3);
  });

  it('has the build site at the end of its row next to home; home is not on it', () => {
    expect(map.arkRow).toContain(map.ark);
    expect([map.arkRow[0], map.arkRow[map.arkRow.length - 1]]).toContain(map.ark);
    expect(distance(map.home, map.ark)).toBe(1);
    const otherEnd = map.ark === map.arkRow[0] ? map.arkRow[map.arkRow.length - 1]! : map.arkRow[0]!;
    expect(distance(map.home, otherEnd)).toBeGreaterThan(distance(map.home, map.ark));
    expect(map.arkFootprint).not.toContain(map.home);
  });

  it('is reserved: every footprint hex is terrain ark (cost 1) in the home region, and no other hex is', () => {
    const home = at(map.home).region;
    for (const h of map.hexes) {
      const inside = map.arkFootprint.includes(h.index);
      expect(h.terrain === 'ark', `hex ${h.index}`).toBe(inside);
      if (!inside) continue;
      expect(h.region).toBe(home);
      expect(h.fertility).toBe(0);
      expect(h.fullTimber).toBe(0);
    }
    expect(TERRAIN_COST.ark).toBe(1);
    for (const list of [map.fields, map.forests, map.tarpits, map.settlements]) {
      expect(list.filter((h) => map.arkFootprint.includes(h))).toEqual([]);
    }
    expect(map.arkFootprint.every((h) => cost(h) <= ARK_ROW.length)).toBe(true);
  });

  it('lies whole in the home region, and every region is one connected piece', () => {
    for (const r of REGIONS) {
      const hexes = map.hexes.filter((h) => h.region === r).map((h) => h.index);
      expect(groups(hexes), r).toHaveLength(1);
    }
  });

  it('is given to the interface and the renderer through getMap, frozen', () => {
    const shown = sim.getMap();
    expect(shown.arkFootprint).toEqual(map.arkFootprint);
    expect(shown.arkRow).toEqual(map.arkRow);
    expect(Object.isFrozen(shown.arkFootprint)).toBe(true);
    expect(Object.isFrozen(shown.arkRow)).toBe(true);
  });
});
