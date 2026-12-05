import type { RegionId, TerrainId } from '../ids.ts';

/** Section 2: the fixed seed from which the one map is generated. The same map in every game. */
export const MAP_SEED = 61522;

/** Section 2: the map is a rectangle of this many columns … */
export const MAP_COLS = 24;
/** Section 2: … and rows of pointy-top hexes. */
export const MAP_ROWS = 16;

/** Section 2: movement cost per hex entered; `null` is blocked. */
export const TERRAIN_COST: Readonly<Record<TerrainId, number | null>> = {
  plain: 1,
  field: 1,
  forest: 2,
  hill: 3,
  water: null,
  ford: 2,
  tarpit: 1,
  settlement: 1,
  home: 1,
  ark: 1,
};

/** Section 2: `home` (column, row): next to the `ark` hex, west of the centre. */
export const HOME_CELL = { col: 11, row: 8 } as const;
/**
 * Section 2 (decision 79): the ark's row, `length` hexes from `firstCol` eastwards in `row`. The ark
 * stands on it at the people's scale (the largest design, 350 by 60 cubits, is about 156 by 27 m;
 * a hex is 20 m across). The rows above and below, in the same columns, are its building ground.
 * The end of the row next to `home` is the `ark` hex, the build site from which path costs `d` are
 * measured.
 */
export const ARK_ROW = { row: 8, firstCol: 3, length: 8 } as const;

/** Section 2: hexes within this many steps of `home` are explored at the start. */
export const START_EXPLORED_RADIUS = 3;
/** Section 2: at each season's end, hexes within this many steps of every member are explored. */
export const SEASON_EXPLORED_RADIUS = 2;
/** Section 5: `explore` explores all hexes within this many steps of its target. */
export const EXPLORE_RADIUS = 4;

/** Section 2: at least this many `field` hexes lie within FIELD_NEAR_RADIUS steps of `home`. */
export const FIELD_MIN_NEAR_HOME = 6;
/** Section 2: radius for the field constraint. */
export const FIELD_NEAR_RADIUS = 3;
/** Map generation: number of fields placed near `home` (at least FIELD_MIN_NEAR_HOME). */
export const FIELDS_NEAR_HOME = 8;
/** Map generation: fields placed next to each settlement. */
export const FIELDS_PER_SETTLEMENT = 2;
/** Section 2: fertility of a field, fixed per hex, at least … */
export const FERTILITY_MIN = 0.8;
/** Section 2: … and at most. */
export const FERTILITY_MAX = 1.2;
/** Section 2: logs a forest hex holds at full growth, at least … */
export const TIMBER_MIN = 40;
/** Section 2: … and at most. */
export const TIMBER_MAX = 90;

/** Section 2: a placement of forest hexes by path cost from the site (a belt or part of one). */
export interface ForestPlacement {
  readonly belt: 'near' | 'middle' | 'far';
  readonly minCost: number;
  readonly maxCost: number;
  readonly count: number;
  readonly regions: readonly RegionId[];
}

/**
 * Section 2: forest in three belts by path cost: near (3 to 6, about 8 hexes), middle (7 to 12,
 * about 20) and far (13 to 20, about 40). Split by region so that the protected far forest
 * region holds enough timber for the whole ark.
 */
export const FOREST_PLACEMENTS: readonly ForestPlacement[] = [
  { belt: 'near', minCost: 3, maxCost: 6, count: 8, regions: ['home_valley'] },
  { belt: 'middle', minCost: 7, maxCost: 12, count: 6, regions: ['western_woods', 'home_valley'] },
  {
    belt: 'middle',
    minCost: 7,
    maxCost: 12,
    count: 14,
    regions: ['northern_hills', 'southern_hills', 'upper_river', 'lower_river', 'river_bend'],
  },
  { belt: 'far', minCost: 13, maxCost: 20, count: 20, regions: ['western_woods'] },
  {
    belt: 'far',
    minCost: 13,
    maxCost: 20,
    count: 20,
    regions: ['eastern_plain', 'far_uplands', 'upper_river', 'lower_river', 'northern_hills', 'southern_hills'],
  },
];

/** Section 2: belt limits used by the map test. */
export const FOREST_BELTS = {
  near: { minCost: 3, maxCost: 6, about: 8 },
  middle: { minCost: 7, maxCost: 12, about: 20 },
  far: { minCost: 13, maxCost: 20, about: 40 },
} as const;

/** Section 2: two groups of tar pits at path cost of about 8 and about 14. */
export const TAR_GROUPS: readonly { readonly targetCost: number; readonly size: number; readonly region: RegionId }[] = [
  { targetCost: 8, size: 3, region: 'southern_hills' },
  { targetCost: 14, size: 3, region: 'far_uplands' },
];
/** Section 2: how far "about" reaches for the tar pit groups (in path cost). */
export const TAR_COST_TOLERANCE = 2;

/** Section 2: three settlements at path cost 9 to 16, each in its own region. */
export const SETTLEMENT_COST_MIN = 9;
/** Section 2: upper limit of a settlement's path cost. */
export const SETTLEMENT_COST_MAX = 16;
/**
 * Map generation: the settlements, each with the path cost the generator aims for.
 * Sections 2 and 22 (decisions 40 and 41): `smith` marks a settlement with a smith (one or two of
 * the three), `tents` one that is a tent camp or has tents beside its houses (one or two).
 * The nearest settlement (`river_bend`) has a smith, so that a smith lies outside `eastern_plain`,
 * the most dangerous settlement region (the first named event, section 11). `far_uplands` has the
 * second smith, for the seasons in which `river_bend` cannot be reached.
 */
export const SETTLEMENT_PLACEMENTS: readonly {
  readonly region: RegionId;
  readonly targetCost: number;
  readonly smith: boolean;
  readonly tents: boolean;
}[] = [
  { region: 'river_bend', targetCost: 10, smith: true, tents: false },
  { region: 'eastern_plain', targetCost: 13, smith: false, tents: true },
  { region: 'far_uplands', targetCost: 15, smith: true, tents: true },
];

/** Section 2: one river crosses the map from the top edge to the bottom edge, east of the site. */
export const RIVER = {
  startCol: 17,
  minCol: 16,
  maxCol: 19,
  /** Two or three fords; one is placed in each of these row ranges (inclusive). */
  fordRows: [
    [2, 4],
    [7, 9],
    [12, 13],
  ],
} as const;

export interface RegionDef {
  /** Map generation: every hex belongs to the region with the nearest centre (column, row); the ark's footprint belongs to the home region. */
  readonly centre: { readonly col: number; readonly row: number };
  /** Section 2: danger weight 1 to 3 (0 for a protected region). A region with a settlement has 3. */
  readonly weight: number;
  /** Section 2: a protected region never becomes unsafe. */
  readonly protected: boolean;
  /** Map generation: share of plain hexes that become hills. */
  readonly hills: number;
}

/**
 * Section 2: the nine regions. `home_valley` and the far forest region `western_woods` are protected.
 * Round 2f (decision 79) moved the centres of the two hill regions two columns east, so that the
 * western woods reach round the west end of the ark's footprint into the far corners.
 */
export const REGION_DEFS: Readonly<Record<RegionId, RegionDef>> = {
  home_valley: { centre: { col: 10, row: 8 }, weight: 0, protected: true, hills: 0 },
  western_woods: { centre: { col: 2, row: 8 }, weight: 0, protected: true, hills: 0.35 },
  northern_hills: { centre: { col: 8, row: 1 }, weight: 1, protected: false, hills: 0.35 },
  southern_hills: { centre: { col: 8, row: 15 }, weight: 1, protected: false, hills: 0.35 },
  upper_river: { centre: { col: 15, row: 2 }, weight: 2, protected: false, hills: 0.1 },
  lower_river: { centre: { col: 15, row: 13 }, weight: 2, protected: false, hills: 0.1 },
  river_bend: { centre: { col: 16, row: 8 }, weight: 3, protected: false, hills: 0.05 },
  eastern_plain: { centre: { col: 21, row: 3 }, weight: 3, protected: false, hills: 0.1 },
  far_uplands: { centre: { col: 21, row: 12 }, weight: 3, protected: false, hills: 0.25 },
};

/** Section 11: the region each named violence event makes unsafe, in order. */
export const NAMED_EVENT_REGIONS: readonly RegionId[] = ['eastern_plain', 'river_bend', 'northern_hills', 'far_uplands'];
