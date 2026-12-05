import {
  ARK_ROW,
  FERTILITY_MAX,
  FERTILITY_MIN,
  FIELD_NEAR_RADIUS,
  FIELDS_NEAR_HOME,
  FIELDS_PER_SETTLEMENT,
  FOREST_PLACEMENTS,
  HOME_CELL,
  MAP_COLS,
  MAP_ROWS,
  MAP_SEED,
  REGION_DEFS,
  RIVER,
  SETTLEMENT_COST_MAX,
  SETTLEMENT_COST_MIN,
  SETTLEMENT_PLACEMENTS,
  TAR_COST_TOLERANCE,
  TAR_GROUPS,
  TERRAIN_COST,
  TIMBER_MAX,
  TIMBER_MIN,
} from './data/map.ts';
import { REGIONS } from './ids.ts';
import type { RegionId, TerrainId } from './ids.ts';
import { axialQ, axialR, colOf, distance, HEX_COUNT, hexIndex, neighbours, rowOf } from './hex.ts';
import { costField } from './paths.ts';
import { draw, drawInt } from './random.ts';

/** One hex of the fixed map. */
export interface MapHex {
  readonly index: number;
  readonly col: number;
  readonly row: number;
  /** Axial coordinates. */
  readonly q: number;
  readonly r: number;
  readonly terrain: TerrainId;
  readonly region: RegionId;
  /** Fertility of a `field` (0.8 to 1.2), 0 elsewhere. */
  readonly fertility: number;
  /** Logs of a `forest` at full growth, 0 elsewhere. */
  readonly fullTimber: number;
}

/** The fixed map (section 2). The same in every game; not part of the saved state. */
export interface GameMap {
  readonly cols: number;
  readonly rows: number;
  readonly hexes: readonly MapHex[];
  readonly home: number;
  /** Section 2: the build site, the end of `arkRow` next to `home`. Every order at the site names it; path costs `d` are measured from it. */
  readonly ark: number;
  /**
   * Section 2 (decision 79): the hexes the ark and its building ground occupy, by index: `arkRow`
   * and the rows above and below it in the same columns. All are terrain `ark`, explored from the
   * start and in the home region.
   */
  readonly arkFootprint: readonly number[];
  /** Section 2 (decision 79): the row the ark stands on, from west to east. */
  readonly arkRow: readonly number[];
  readonly fields: readonly number[];
  /** Section 2: fields the household may farm (not next to a settlement). */
  readonly householdFields: readonly number[];
  /** Section 2: fields next to a settlement; they belong to it and are not farmed by the household. */
  readonly settlementFields: readonly number[];
  readonly forests: readonly number[];
  readonly tarpits: readonly number[];
  readonly settlements: readonly number[];
  /** Section 22: the settlements that have a smith (`visit_smith` is possible only there). */
  readonly smiths: readonly number[];
  /** Sections 2 and 22 (decision 40): the settlements that are tent camps or have tents beside their houses. */
  readonly tents: readonly number[];
  /** Section 2: the regions that never become unsafe. */
  readonly protectedRegions: readonly RegionId[];
  /** Regions that share a border with each region. */
  readonly regionNeighbours: Readonly<Record<RegionId, readonly RegionId[]>>;
}

const round2 = (x: number): number => Math.round(x * 100) / 100;

function generate(seed: number): GameMap {
  const terrain: TerrainId[] = new Array<TerrainId>(HEX_COUNT).fill('plain');
  const reserved = new Array<boolean>(HEX_COUNT).fill(false);
  const fertility = new Array<number>(HEX_COUNT).fill(0);
  const timber = new Array<number>(HEX_COUNT).fill(0);

  // The ark's footprint (decision 79): its row and the rows above and below, in the same columns.
  const columns = Array.from({ length: ARK_ROW.length }, (_, k) => ARK_ROW.firstCol + k);
  const arkRow = columns.map((c) => hexIndex(c, ARK_ROW.row));
  const footprint = [ARK_ROW.row - 1, ARK_ROW.row, ARK_ROW.row + 1].flatMap((r) => columns.map((c) => hexIndex(c, r))).sort((a, b) => a - b);
  const home = hexIndex(HOME_CELL.col, HOME_CELL.row);
  const ark = [arkRow[0], arkRow[arkRow.length - 1]].find((end) => end !== undefined && distance(end, home) === 1);
  if (ark === undefined || footprint.includes(home)) throw new Error('map data: home must touch one end of the ark row');

  // Regions: nearest centre, ties to the earlier region. The footprint belongs to the home region.
  const centres = REGIONS.map((id) => hexIndex(REGION_DEFS[id].centre.col, REGION_DEFS[id].centre.row));
  const region: RegionId[] = Array.from({ length: HEX_COUNT }, (_, i) => {
    let best = 0;
    let bestDist = Infinity;
    centres.forEach((c, k) => {
      const d = distance(i, c);
      if (d < bestDist) {
        bestDist = d;
        best = k;
      }
    });
    return REGIONS[best] as RegionId;
  });
  for (const i of footprint) region[i] = region[home] as RegionId;

  terrain[home] = 'home';
  reserved[home] = true;
  for (const i of footprint) {
    terrain[i] = 'ark';
    reserved[i] = true;
  }

  // The river: a chain of water hexes from the top edge to the bottom edge, with fords.
  const river: number[] = [];
  let col: number = RIVER.startCol;
  for (let row = 0; row < MAP_ROWS; row++) {
    const i = hexIndex(col, row);
    if (reserved[i]) throw new Error('map data: the river must not run through home or the ark footprint');
    river.push(i);
    terrain[i] = 'water';
    reserved[i] = true;
    const left = row % 2 === 0 ? col - 1 : col;
    const right = left + 1;
    let next = draw(seed, 0, 'river', row) < 0.5 ? left : right;
    if (next < RIVER.minCol) next = right;
    if (next > RIVER.maxCol) next = left;
    col = next;
  }
  RIVER.fordRows.forEach(([from, to], k) => {
    const row = drawInt(seed, 0, 'ford', k, from, to);
    const i = river[row];
    if (i !== undefined) terrain[i] = 'ford';
  });

  // Fields near home.
  const nearHome = Array.from({ length: HEX_COUNT }, (_, i) => i).filter(
    (i) => !reserved[i] && region[i] === region[home] && distance(i, home) <= FIELD_NEAR_RADIUS,
  );
  nearHome.sort((a, b) => draw(seed, 0, 'field', a) - draw(seed, 0, 'field', b));
  for (const i of nearHome.slice(0, FIELDS_NEAR_HOME)) {
    terrain[i] = 'field';
    reserved[i] = true;
  }

  // Hills, kept away from home.
  for (let i = 0; i < HEX_COUNT; i++) {
    if (reserved[i] || terrain[i] !== 'plain' || distance(i, home) <= FIELD_NEAR_RADIUS) continue;
    if (draw(seed, 0, 'hill', i) < REGION_DEFS[region[i] as RegionId].hills) terrain[i] = 'hill';
  }

  const costs = () => costField(ark, (i) => TERRAIN_COST[terrain[i] as TerrainId]).cost;
  const keep: { hex: number; min: number; max: number }[] = [];
  const smiths: number[] = [];
  const tents: number[] = [];

  // Settlements, each with a few fields.
  SETTLEMENT_PLACEMENTS.forEach((placement, k) => {
    const cost = costs();
    const candidates = Array.from({ length: HEX_COUNT }, (_, i) => i).filter(
      (i) =>
        terrain[i] === 'plain' &&
        !reserved[i] &&
        region[i] === placement.region &&
        (cost[i] as number) >= SETTLEMENT_COST_MIN &&
        (cost[i] as number) <= SETTLEMENT_COST_MAX &&
        neighbours(i).every((n) => terrain[n] !== 'water'),
    );
    const score = (i: number) => Math.abs((cost[i] as number) - placement.targetCost) + draw(seed, k, 'settlement', i);
    candidates.sort((a, b) => score(a) - score(b));
    const s = candidates[0];
    if (s === undefined) return;
    terrain[s] = 'settlement';
    reserved[s] = true;
    if (placement.smith) smiths.push(s);
    if (placement.tents) tents.push(s);
    keep.push({ hex: s, min: SETTLEMENT_COST_MIN, max: SETTLEMENT_COST_MAX });
    const around = neighbours(s).filter((n) => terrain[n] === 'plain' && !reserved[n]);
    around.sort((a, b) => draw(seed, k, 'settlement_field', a) - draw(seed, k, 'settlement_field', b));
    for (const n of around.slice(0, FIELDS_PER_SETTLEMENT)) {
      terrain[n] = 'field';
      reserved[n] = true;
    }
  });

  // Tar pits in two groups.
  TAR_GROUPS.forEach((group, k) => {
    const cost = costs();
    const min = group.targetCost - TAR_COST_TOLERANCE;
    const max = group.targetCost + TAR_COST_TOLERANCE;
    const fits = (i: number) =>
      terrain[i] === 'plain' && !reserved[i] && region[i] === group.region && (cost[i] as number) >= min && (cost[i] as number) <= max;
    const candidates = Array.from({ length: HEX_COUNT }, (_, i) => i).filter(fits);
    const score = (i: number) => Math.abs((cost[i] as number) - group.targetCost) + draw(seed, k, 'tar', i);
    candidates.sort((a, b) => score(a) - score(b));
    const first = candidates[0];
    if (first === undefined) return;
    const members = [first];
    while (members.length < group.size) {
      const around = members.flatMap((m) => neighbours(m)).filter((n) => fits(n) && !members.includes(n));
      around.sort((a, b) => draw(seed, k, 'tar_group', a) - draw(seed, k, 'tar_group', b));
      const n = around[0];
      if (n === undefined) break;
      members.push(n);
    }
    for (const m of members) {
      terrain[m] = 'tarpit';
      reserved[m] = true;
      keep.push({ hex: m, min, max });
    }
  });

  // Forest, belt by belt. A placement is kept only if every kept hex stays within its limits.
  FOREST_PLACEMENTS.forEach((placement, k) => {
    let placed = 0;
    const rejected = new Set<number>();
    while (placed < placement.count) {
      const cost = costs();
      const candidates = Array.from({ length: HEX_COUNT }, (_, i) => i).filter((i) => {
        if (terrain[i] !== 'plain' || reserved[i] || rejected.has(i)) return false;
        if (!placement.regions.includes(region[i] as RegionId)) return false;
        const asForest = (cost[i] as number) + 1;
        return asForest >= placement.minCost && asForest <= placement.maxCost;
      });
      const woods = (i: number) => neighbours(i).filter((n) => terrain[n] === 'forest').length;
      const score = (i: number) => draw(seed, k, 'forest', i) - 0.35 * woods(i);
      candidates.sort((a, b) => score(a) - score(b) || a - b);
      let accepted = false;
      for (const c of candidates) {
        terrain[c] = 'forest';
        const after = costs();
        const ok =
          (after[c] as number) >= placement.minCost &&
          (after[c] as number) <= placement.maxCost &&
          keep.every((kp) => (after[kp.hex] as number) >= kp.min && (after[kp.hex] as number) <= kp.max);
        if (ok) {
          keep.push({ hex: c, min: placement.minCost, max: placement.maxCost });
          reserved[c] = true;
          timber[c] = drawInt(seed, 0, 'timber', c, TIMBER_MIN, TIMBER_MAX);
          accepted = true;
          placed++;
          break;
        }
        terrain[c] = 'plain';
        rejected.add(c);
      }
      if (!accepted) break;
    }
  });

  for (let i = 0; i < HEX_COUNT; i++) {
    if (terrain[i] === 'field') fertility[i] = round2(FERTILITY_MIN + draw(seed, 0, 'fertility', i) * (FERTILITY_MAX - FERTILITY_MIN));
  }

  const hexes: MapHex[] = Array.from({ length: HEX_COUNT }, (_, i) => ({
    index: i,
    col: colOf(i),
    row: rowOf(i),
    q: axialQ(i),
    r: axialR(i),
    terrain: terrain[i] as TerrainId,
    region: region[i] as RegionId,
    fertility: fertility[i] as number,
    fullTimber: timber[i] as number,
  }));

  const regionNeighbours = Object.fromEntries(REGIONS.map((id) => [id, [] as RegionId[]])) as Record<RegionId, RegionId[]>;
  for (let i = 0; i < HEX_COUNT; i++) {
    const a = region[i] as RegionId;
    for (const n of neighbours(i)) {
      const b = region[n] as RegionId;
      if (a !== b && !regionNeighbours[a].includes(b)) regionNeighbours[a].push(b);
    }
  }
  for (const id of REGIONS) regionNeighbours[id].sort((a, b) => REGIONS.indexOf(a) - REGIONS.indexOf(b));

  const byTerrain = (t: TerrainId) => hexes.filter((h) => h.terrain === t).map((h) => h.index);
  return {
    cols: MAP_COLS,
    rows: MAP_ROWS,
    hexes,
    home,
    ark,
    arkFootprint: footprint,
    arkRow,
    fields: byTerrain('field'),
    householdFields: byTerrain('field').filter((f) => !neighbours(f).some((n) => terrain[n] === 'settlement')),
    settlementFields: byTerrain('field').filter((f) => neighbours(f).some((n) => terrain[n] === 'settlement')),
    forests: byTerrain('forest'),
    tarpits: byTerrain('tarpit'),
    settlements: byTerrain('settlement'),
    smiths: smiths.sort((a, b) => a - b),
    tents: tents.sort((a, b) => a - b),
    protectedRegions: REGIONS.filter((id) => REGION_DEFS[id].protected),
    regionNeighbours,
  };
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

let cached: GameMap | null = null;

/** The one map of tier 1, generated from the fixed map seed (computed once). */
export function getMap(): GameMap {
  cached ??= deepFreeze(generate(MAP_SEED));
  return cached;
}

/** Generates the map from another seed. For tests of the generator only. */
export function generateMap(seed: number): GameMap {
  return generate(seed);
}
