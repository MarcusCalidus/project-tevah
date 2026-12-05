import { describe, expect, it } from 'vitest';
import {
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
import { STAGE_DEFS } from '../../../src/sim/data/stages.ts';
import { axialQ, axialR, distance, hexesWithin, neighbours } from '../../../src/sim/hex.ts';
import { REGIONS } from '../../../src/sim/ids.ts';
import type { RegionId } from '../../../src/sim/ids.ts';
import { generateMap, getMap } from '../../../src/sim/mapgen.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { costField } from '../../../src/sim/paths.ts';
import { FOREST_REGROWTH_CAP } from '../../../src/sim/data/forest.ts';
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

  it('holds enough timber for the whole ark within reach through protected regions only', () => {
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
    expect(need).toBe(1730);
    // Decision 54: each hex can be felled once from full and then gives at most its regrowth, which
    // never takes it above half (FOREST_REGROWTH_CAP). The full amounts alone cover the ark, without
    // counting any regrowth (today 2170 logs on 34 hexes against 1730 beams).
    expect(FOREST_REGROWTH_CAP).toBeLessThan(1);
    expect(timber).toBeGreaterThanOrEqual(need);
  });

  it('section 2 fog: hexes within 3 steps of home are explored at the start, and no others', () => {
    const state = newGame(1);
    const near = new Set(hexesWithin(map.home, START_EXPLORED_RADIUS));
    state.explored.forEach((e, i) => expect(e).toBe(near.has(i) ? 1 : 0));
    expect(axialR(map.home)).toBe(map.hexes[map.home]!.row);
  });
});
