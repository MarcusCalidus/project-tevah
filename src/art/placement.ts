/**
 * Where things stand, for the 3D scene and any 2D view alike. Pure functions of the map, a hex and
 * its state, from hashes of hex positions only: the same input gives the same places every time.
 * Nothing is drawn here.
 *
 * Positions are world units (one hex width; x east, y south, on the ground; see hex.ts). Heights
 * and sizes are world units too; the ground height under a place is `heightAt(map, x, y)`
 * (ground.ts). Rotations are radians about the vertical axis, 0 facing south (towards the viewer of
 * the planning view). `variation` is a value 0–1 the scene may use for tint, shape or sway.
 *
 * The figures' rule: nothing round and nothing tall is placed at a hex's middle, where a figure
 * stands (a clearing in a wood, the open middle of a yard).
 */

import type { GameMap } from '../sim/index.ts';
import { features, landTold, nearest, neighbourAt, newNear, toldFeatures } from './features.ts';
import type { Features } from './features.ts';
import type { Point } from './hex.ts';
import { buildingGround, groundModel, heightAt, hexEdgeDistance, MAT, newSample, onBuildingGround, PATH_WIDTH, PATH_WOBBLE, riverHalfWidth, sampleGround, WOOD_FLOOR } from './ground.ts';
import { BOUND_OUTER, BOUND_SHARED, boundWidth, newPlotPoint, onSoil, pieceOutline, piecesAround, plotAt, plotClearance, ROWS_EASE, ROWS_FROM, shownToPlots } from './plots.ts';

/** Things on open ground keep this far from field land (its pieces and their bounds), world units. */
const FIELD_CLEAR = 0.06;
import { arkExtent } from './ark.ts';
import { hashInts, SALT, Variation } from './hash.ts';
import { hexAtWorld, worldCentre } from './hex.ts';
import { fbm, valueNoise } from './noise.ts';

// ----- Trees -----

/** Timber is shown at five levels; the scene keeps one stand per level. */
export const TIMBER_LEVELS = 5;

/**
 * The level (0 = cleared, TIMBER_LEVELS − 1 = full) for a share of full timber, 0 to 1. A wood with
 * any timber left keeps at least the first level's trees: it is cleared only when nothing is left to
 * fell, so a feller always has a tree while felling still brings logs.
 */
export function timberLevel(share: number): number {
  const s = Math.min(1, Math.max(0, share));
  return s > 0 ? Math.max(1, Math.round(s * (TIMBER_LEVELS - 1))) : 0;
}

/**
 * How a conifer grows: a pine-like tree with its crown high on a bare trunk, or a narrow,
 * cypress-like one whose boughs reach lower. Either way the crown is built of uneven, ragged clumps
 * set unevenly to the sides, never a stack of triangles or a symmetric cone in tiers.
 */
export type Habit = 'pine' | 'cypress';

export interface TreePlace {
  readonly x: number;
  readonly y: number;
  /** Full height and the crown's radius (world units). */
  readonly height: number;
  readonly crown: number;
  /** How far the trunk leans from upright (radians) and towards which side (radians, 0 = south). */
  readonly lean: number;
  readonly leanToward: number;
  readonly habit: Habit;
  readonly variation: number;
  /** A seed for the scene's own irregular shape of this one tree. */
  readonly seed: number;
}

export interface StumpPlace {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly height: number;
  readonly variation: number;
}

/** Planting grid of a wood (world units) and its jitter. */
export const STAND_STEP = 0.13;
const STAND_JITTER = 0.045;
/** A full-grown conifer is about half a hex tall. */
const TREE_HEIGHT = [0.42, 0.6] as const;
/** Crown radius as a share of the height. */
const CROWN_SHARE = [0.16, 0.24] as const;
/** The clearing in the middle of a wood, where a figure stands. */
const CLEARING = 0.13;
/** Along an edge that faces open land, this share of the outermost spots stays empty: a ragged canopy line. */
const EDGE_GAPS = 0.5;
/** Felled trees leave a stump this often. */
const STUMP_SHARE = 0.85;

interface Spot {
  readonly x: number;
  readonly y: number;
  readonly felling: number;
  readonly seed: number;
}

/**
 * The planting of a forest hex: every spot a tree may stand on, with its place in the felling order.
 * `known` says which hexes the player has explored: a neighbour that is not known counts as wood, so
 * the edge's gaps never tell what lies beyond it (decision 124); without it, every neighbour counts as it is.
 */
function spots(map: GameMap, index: number, known?: (hex: number) => boolean): Spot[] {
  const hex = map.hexes[index];
  if (!hex || hex.terrain !== 'forest') return [];
  const c = worldCentre(hex.col, hex.row);
  const v = new Variation(hashInts(hex.col, hex.row, SALT.trees));
  const out: Spot[] = [];
  for (let gy = -0.48, row = 0; gy <= 0.48; gy += STAND_STEP * 0.87, row++) {
    for (let gx = -0.5 + (row % 2 ? STAND_STEP / 2 : 0); gx <= 0.5; gx += STAND_STEP) {
      const lx = gx + v.range(-STAND_JITTER, STAND_JITTER);
      const ly = gy + v.range(-STAND_JITTER, STAND_JITTER);
      const felling = v.next();
      const seed = hashInts(hex.col, hex.row, Math.floor(v.next() * 0x7fffffff));
      const gap = v.next();
      const edge = edgeDistance(lx, ly);
      if (edge < 0.02 || Math.hypot(lx, ly) < CLEARING) continue;
      // Near an edge that faces open land, leave gaps.
      if (edge < 0.1) {
        const d = facing(lx, ly);
        const n = neighbourAt(map, index, d);
        const wood = n >= 0 && (map.hexes[n]?.terrain === 'forest' || (known !== undefined && !known(n)));
        if (!wood && gap < EDGE_GAPS) continue;
      }
      out.push({ x: c.x + lx, y: c.y + ly, felling, seed });
    }
  }
  return out;
}

/** Distance from a local point to the nearest hex edge (0.5 apothem). */
function edgeDistance(lx: number, ly: number): number {
  return 0.5 - Math.max(Math.abs(lx), Math.abs(lx * 0.5 + ly * 0.8660254), Math.abs(-lx * 0.5 + ly * 0.8660254));
}

/** The direction (E, NE, NW, W, SW, SE as 0–5) of the edge a local point lies nearest to. */
function facing(lx: number, ly: number): number {
  const a = Math.atan2(ly, lx);
  const deg = ((a * 180) / Math.PI + 360) % 360;
  // Directions on screen: E 0°, SE 60°, SW 120°, W 180°, NW 240°, NE 300°.
  const order = [0, 5, 4, 3, 2, 1];
  return order[Math.round(deg / 60) % 6] as number;
}

/**
 * Whether a tree stands at its wood's edge toward the camera (which looks north): no other trunk just
 * south of it. Fellers work at these trees (family.ts), and the quality level's thinning keeps them
 * (objects.ts), so a feller always has the tree drawn.
 */
export function atFrontEdge(trees: readonly { x: number; y: number }[], t: { x: number; y: number }): boolean {
  return !trees.some((o) => o !== t && o.y > t.y + 0.01 && o.y < t.y + 0.3 && Math.abs(o.x - t.x) < 0.07);
}

/**
 * Whether a tree is drawn at a quality level that draws `share` of a wood's trees (render/objects.ts):
 * the thinning keeps the trees at the wood's edge toward the camera, where the fellers work, and every
 * tree of a wood at its first level.
 */
export function keptTree(trees: readonly TreePlace[], t: TreePlace, level: number, share: number): boolean {
  if (level <= 1 || share >= 1 || atFrontEdge(trees, t)) return true;
  return (hashInts(t.seed, 17) % 1000) / 1000 < share;
}

/**
 * The trees and stumps of forest hex `index` at timber `level` (0 to TIMBER_LEVELS − 1). With `known`
 * (the hexes the player has explored), nothing of an unexplored neighbour shapes the stand.
 */
export function standAt(map: GameMap, index: number, level: number, known?: (hex: number) => boolean): { trees: TreePlace[]; stumps: StumpPlace[] } {
  const all = spots(map, index, known);
  const share = Math.min(1, Math.max(0, level / (TIMBER_LEVELS - 1)));
  const felled = new Set([...all].sort((a, b) => a.felling - b.felling).slice(0, Math.round((1 - share) * all.length)));
  const trees: TreePlace[] = [];
  const stumps: StumpPlace[] = [];
  for (const s of all) {
    const v = new Variation(s.seed);
    const height = v.range(TREE_HEIGHT[0], TREE_HEIGHT[1]);
    if (felled.has(s)) {
      if (s.felling < STUMP_SHARE) stumps.push({ x: s.x, y: s.y, radius: height * 0.06, height: height * v.range(0.05, 0.09), variation: v.next() });
      continue;
    }
    const leaning = v.next() < 0.25;
    trees.push({
      x: s.x,
      y: s.y,
      height,
      crown: height * v.range(CROWN_SHARE[0], CROWN_SHARE[1]),
      lean: v.range(0, 0.1) + (leaning ? v.range(0.08, 0.18) : 0),
      leanToward: v.range(0, Math.PI * 2),
      habit: v.next() < 0.45 ? 'pine' : 'cypress',
      variation: v.next(),
      seed: s.seed,
    });
  }
  // Back to front, so a 2D view can draw them in this order.
  trees.sort((a, b) => a.y - b.y);
  return { trees, stumps };
}

// ----- Buildings -----

export interface BuildingPlace {
  /** Middle of the footprint. */
  readonly x: number;
  readonly y: number;
  /** Footprint along its front and back to front, wall height (world units). */
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly rotation: number;
  readonly role: 'dwelling' | 'store';
  /** Where the door sits along the front wall, −1 (left) to 1 (right); null for none. */
  readonly door: number | null;
  readonly variation: number;
}

export interface WallPlace {
  /** A low earthen wall along these ground points: solid, no posts, no rails. */
  readonly points: readonly Point[];
  readonly height: number;
  readonly thickness: number;
}

export interface PropPlace {
  readonly kind: 'logStack' | 'choppingBlock';
  readonly x: number;
  readonly y: number;
  /** Logs: how many (1 to 6); block: 1. */
  readonly count: number;
  readonly rotation: number;
}

/**
 * A low wattle fence along these ground points, laid in straight pieces of about 4 m (0.2 world
 * units) end to end; the piece at `gap` is left out, which leaves a way through. No stake stands
 * proud of the weave.
 */
export interface FencePlace {
  readonly points: readonly Point[];
  /** Index of the piece (from the first point) that is left out for a way through, or −1. */
  readonly gap: number;
}

/** Home: the household's dwelling and store on a trodden yard, a chopping block and a stack of timber. */
export function homeLayout(map: GameMap): { buildings: BuildingPlace[]; props: PropPlace[]; walls: WallPlace[]; fences: FencePlace[] } {
  const hex = map.hexes[map.home];
  if (!hex) return { buildings: [], props: [], walls: [], fences: [] };
  const c = worldCentre(hex.col, hex.row);
  const v = new Variation(hashInts(hex.col, hex.row, SALT.buildings));
  return {
    buildings: [
      { x: c.x - 0.06, y: c.y + 0.05, width: 0.4, depth: 0.24, height: 0.17, rotation: v.range(-0.05, 0.05), role: 'dwelling', door: -0.45, variation: v.next() },
      { x: c.x + 0.22, y: c.y - 0.17, width: 0.24, depth: 0.18, height: 0.12, rotation: v.range(-0.1, 0.1), role: 'store', door: 0.5, variation: v.next() },
    ],
    props: [
      { kind: 'logStack', x: c.x - 0.27, y: c.y - 0.18, count: 6, rotation: 0.35 },
      { kind: 'choppingBlock', x: c.x + 0.26, y: c.y + 0.2, count: 1, rotation: v.range(0, Math.PI) },
    ],
    walls: [{ points: [{ x: c.x + 0.12, y: c.y + 0.34 }, { x: c.x + 0.36, y: c.y + 0.25 }], height: 0.025, thickness: 0.02 }],
    // The paths leave home on every side; a fence here would stand across one.
    fences: [],
  };
}

const SETTLEMENT_SLOTS: readonly Point[] = [
  { x: -0.17, y: -0.12 },
  { x: 0.13, y: -0.16 },
  { x: -0.28, y: 0.12 },
  { x: 0.27, y: 0.1 },
  { x: 0.0, y: 0.2 },
  { x: -0.04, y: -0.25 },
];

/** Where a settlement's pen may stand (offsets from the hex's middle). */
const PEN_SPOTS: readonly Point[] = [
  { x: 0.03, y: 0.25 },
  { x: 0.05, y: 0.3 },
  { x: -0.03, y: 0.29 },
  { x: 0.09, y: 0.22 },
];

/** Of a few spots round `c`, the one whose land varies least in height within `radius`. */
function flattest(map: GameMap, c: Point, spots: readonly Point[], radius: number): Point {
  let best = spots[0] as Point;
  let bestRange = Infinity;
  for (const s of spots) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k <= 8; k++) {
      const r = k === 8 ? 0 : radius;
      const a = (k / 8) * Math.PI * 2;
      const h = heightAt(map, c.x + s.x + Math.cos(a) * r, c.y + s.y + Math.sin(a) * r * 0.75);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    if (hi - lo < bestRange) {
      bestRange = hi - lo;
      best = s;
    }
  }
  return best;
}

/** A thing of the model set placed whole (a house cluster, a smithy, a tent, a pen, a stall). */
export interface ThingPlace {
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  /** Size as a share of the model's own (real) size. */
  readonly scale: number;
  readonly variation: number;
}

export interface SettlementLayout {
  readonly buildings: BuildingPlace[];
  readonly walls: WallPlace[];
  /** Houses standing roof to roof, at the back of the yard (model set); empty for a camp of tents only. */
  readonly clusters: ThingPlace[];
  /** Single dwellings close to the cluster (model set). */
  readonly dwellings: ThingPlace[];
  /** The smith's open shelter and his wares beside it, at a settlement with a smith. */
  readonly smithy: ThingPlace | null;
  readonly wares: ThingPlace | null;
  /** Tents and a pen of rough stones (its herd: art/herds.ts), at a settlement with tents. */
  readonly tents: ThingPlace[];
  readonly pen: ThingPlace | null;
  /** Some settlements close their front with wattle fences instead of low walls (model set). */
  readonly fences: FencePlace[];
  /** One or two market stalls on open ground in the yard, their fronts to the south (model set). */
  readonly stalls: ThingPlace[];
}

/** Where a market stall may stand (offsets from the hex's middle), clear of the middle where a figure stands. */
const STALL_SPOTS: readonly Point[] = [
  { x: 0.15, y: 0.13 },
  { x: -0.15, y: 0.15 },
  { x: 0.0, y: 0.18 },
  { x: 0.2, y: 0.33 },
  { x: -0.08, y: 0.43 },
  { x: 0.38, y: -0.2 },
  { x: -0.4, y: -0.24 },
];

/**
 * A settlement. With the model set: a cluster of houses standing roof to roof at the back of the
 * yard and single dwellings close to it; the smithy and its wares to the east where the map names a
 * smith; tents to the west and a stone pen to the south where it names tents (its herd is
 * art/herds.ts's). The middle of the yard stays open (where a figure stands). Without the model set:
 * four or five plain dwellings round the open middle (`buildings`). A low wall across the front in
 * two runs (or, at some settlements, a wattle fence along the same line), except where the pen stands.
 */
export function settlementLayout(map: GameMap, index: number): SettlementLayout {
  const empty: SettlementLayout = { buildings: [], walls: [], clusters: [], dwellings: [], smithy: null, wares: null, tents: [], pen: null, fences: [], stalls: [] };
  const hex = map.hexes[index];
  if (!hex || hex.terrain !== 'settlement') return empty;
  const c = worldCentre(hex.col, hex.row);
  const v = new Variation(hashInts(hex.col, hex.row, SALT.buildings));
  const chosen = SETTLEMENT_SLOTS.map((p) => ({ p, k: v.next() }))
    .sort((a, b) => a.k - b.k)
    .slice(0, v.int(4, 5))
    .map((s) => s.p);
  const buildings: BuildingPlace[] = chosen.map((p) => ({
    x: c.x + p.x + v.range(-0.03, 0.03),
    y: c.y + p.y + v.range(-0.03, 0.03),
    width: v.range(0.16, 0.23),
    depth: v.range(0.13, 0.18),
    height: v.range(0.085, 0.11),
    rotation: v.range(-0.25, 0.25),
    role: 'dwelling',
    door: v.next() < 0.8 ? v.range(-0.7, 0.7) : null,
    variation: v.next(),
  }));
  const smith = map.smiths.includes(index);
  const tented = map.tents.includes(index);
  const m = new Variation(hashInts(hex.col, hex.row, SALT.buildings, 2));
  const at = (x: number, y: number, rotation: number, scale: number): ThingPlace => ({ x: c.x + x + m.range(-0.012, 0.012), y: c.y + y + m.range(-0.012, 0.012), rotation, scale, variation: m.next() });
  // The cluster's front edge is about 0.1 south of its origin, its back 0.4 north (at full size).
  const clusters = [at(m.range(-0.05, 0.03), -0.16, m.range(-0.08, 0.08), 0.74)];
  const dwellings: ThingPlace[] = [];
  if (!tented) dwellings.push(at(-0.31, 0.06, m.range(0.25, 0.45), 0.72));
  if (!smith) dwellings.push(at(0.31, 0.06, m.range(-0.45, -0.25), 0.72));
  if (!tented && m.next() < 0.6) dwellings.push(at(-0.08, 0.3, m.range(-0.15, 0.15), 0.62));
  const smithy = smith ? at(0.29, 0.1, m.range(-0.35, -0.2), 0.85) : null;
  const wares = smith ? at(0.31, 0.3, m.range(-0.1, 0.05), 0.8) : null;
  const tents = tented ? [at(-0.3, 0.02, m.range(0.15, 0.35), 0.8), at(-0.27, 0.27, m.range(-0.3, -0.1), 0.75)] : [];
  // The pen stands on the flattest of a few spots towards the yard's south side, so its low wall
  // neither sinks into a slope nor stands off it.
  const penAt = tented ? flattest(map, c, PEN_SPOTS, 0.15) : null;
  const pen = penAt ? at(penAt.x, penAt.y, m.range(-0.12, 0.12), 0.58) : null;
  // The still animals that stood in and by the pen took their draws here: three to five inside
  // (seven draws each) and two outside (six each). The same draws are passed over, so that the
  // stalls, and the herds and people that keep clear of them, stay where they stand.
  if (pen) for (let i = 0, n = 7 * m.int(3, 5) + 12; i < n; i++) m.next();
  const wy = c.y + 0.4;
  const walls: WallPlace[] = tented
    ? []
    : [
        { points: [{ x: c.x - 0.4, y: c.y + 0.1 }, { x: c.x - 0.3, y: wy - 0.02 }, { x: c.x - 0.07, y: wy + 0.04 }], height: 0.035, thickness: 0.025 },
        { points: [{ x: c.x + 0.08, y: wy + 0.04 }, { x: c.x + 0.3, y: wy - 0.02 }, { x: c.x + 0.4, y: c.y + 0.1 }], height: 0.035, thickness: 0.025 },
      ];
  // Half the settlements without tents fence their front with wattle instead (where the model set has fences).
  const fenced = !tented && m.next() < 0.5;
  const fences: FencePlace[] = fenced ? walls.map((w) => ({ points: w.points, gap: -1 })) : [];
  // Market stalls: on the first clear spots (by the settlement's hash) away from every other piece.
  // Rough radii of the pieces at their scale (world units), and a stall's own (about 2.5 by 2 m).
  const pieces = [
    ...clusters.map((t) => ({ x: t.x, y: t.y - 0.14 * t.scale, r: 0.3 * t.scale })),
    ...dwellings.map((t) => ({ x: t.x, y: t.y, r: 0.15 })),
    ...tents.map((t) => ({ x: t.x, y: t.y, r: 0.17 })),
    ...(smithy ? [{ x: smithy.x, y: smithy.y, r: 0.17 }] : []),
    ...(wares ? [{ x: wares.x, y: wares.y, r: 0.1 }] : []),
    ...(pen ? [{ x: pen.x, y: pen.y, r: 0.16 }] : []),
    { x: c.x, y: c.y, r: 0.06 },
  ];
  const stalls: ThingPlace[] = [];
  const wanted = m.int(1, 2);
  for (const spot of STALL_SPOTS.map((p) => ({ p, k: m.next() })).sort((a, b) => a.k - b.k)) {
    if (stalls.length >= wanted) break;
    const x = c.x + spot.p.x;
    const y = c.y + spot.p.y;
    if (pieces.some((q) => Math.hypot(q.x - x, q.y - y) < q.r + 0.08) || stalls.some((q) => Math.hypot(q.x - x, q.y - y) < 0.2)) continue;
    stalls.push({ x, y, rotation: m.range(-0.12, 0.12), scale: 1, variation: m.next() });
  }
  return { buildings, walls, clusters, dwellings, smithy, wares, tents, pen, fences, stalls };
}

// ----- The building ground -----

export interface SiteLayout {
  /** The levelled ground (ground.ts buildingGround): middle, half length east-west, half depth north-south. */
  readonly ground: { x: number; y: number; halfLength: number; halfDepth: number };
  /** Trestles: a short beam with its legs at its very ends, splayed outwards. */
  readonly trestles: readonly { x: number; y: number; length: number; height: number; rotation: number }[];
  /** Squared beams stacked staggered (never two by two). */
  readonly beams: { x: number; y: number; count: number; length: number; size: number; rotation: number };
  /** Piles of logs, one on each side of the ark's row. */
  readonly logs: { x: number; y: number; count: number; rotation: number };
  readonly logsNorth: { x: number; y: number; count: number; rotation: number };
  /** Planks stacked flat on bearers. */
  readonly planks: { x: number; y: number; rotation: number };
  /** The pot for boiling tar on its hearth stones, west of the timber. */
  readonly tarPot: { x: number; y: number; rotation: number };
  /**
   * The tools, each as the model set lays it: the axe driven into a block, the adze and the mallet
   * leaning on a log; their heads lie along their handles as seen from the map's view, so they are
   * never turned more than a little.
   */
  readonly tools: readonly { kind: 'axe' | 'adze' | 'mallet'; x: number; y: number; rotation: number }[];
}

/** One cubit in world units (0.445 m; a hex is 20 m). */
export const CUBIT = 0.445 / 20;
/**
 * The work set out on the building ground (decision 79: the whole footprint is one ground), along
 * the ark's row, south of where the ark's side will stand: trestles at the east end next to home,
 * then the beams, the planks, a pile of logs and the tar pot further west, and a second pile of
 * logs north of the row. No ark and no people.
 */
export function siteLayout(map: GameMap): SiteLayout {
  const g = buildingGround(map);
  const hex = map.hexes[map.ark];
  const c = hex ? worldCentre(hex.col, hex.row) : { x: 0, y: 0 };
  const ground = g ? { x: (g.x0 + g.x1) / 2, y: (g.y0 + g.y1) / 2, halfLength: (g.x1 - g.x0) / 2, halfDepth: (g.y1 - g.y0) / 2 } : { x: c.x, y: c.y, halfLength: 0.4, halfDepth: 0.2 };
  const east = g ? g.eastX : c.x + 0.4;
  const row = g ? g.rowY : c.y;
  // From the building ground's own edges: no design's width is known here.
  const south = g ? g.y1 - 0.2 : row + 0.4;
  const north = g ? g.y0 + 0.08 : row - 0.4;
  return {
    ground,
    trestles: [
      { x: east - 0.17, y: south, length: 0.14, height: 0.05, rotation: 0 },
      { x: east - 0.44, y: south + 0.02, length: 0.14, height: 0.05, rotation: 0.05 },
    ],
    beams: { x: east - 0.8, y: south + 0.03, count: 3, length: 0.2, size: 0.026, rotation: 0 },
    planks: { x: east - 1.18, y: south + 0.02, rotation: 0.04 },
    logs: { x: east - 1.65, y: south + 0.03, count: 4, rotation: 0.3 },
    logsNorth: { x: east - 1.0, y: north - 0.02, count: 5, rotation: -0.25 },
    tarPot: { x: east - 2.3, y: south + 0.02, rotation: 0.3 },
    tools: [
      { kind: 'axe', x: east - 0.3, y: south + 0.13, rotation: 0.1 },
      { kind: 'adze', x: east - 0.6, y: south + 0.12, rotation: -0.08 },
      { kind: 'mallet', x: east - 0.98, y: south + 0.14, rotation: 0.05 },
    ],
  };
}

/**
 * The ark's outline as the view's design sets it, with pegs and lines: a line along each long side,
 * from the east end at the ark hex westwards, each from one peg to the other, every peg leaning
 * outwards away from its line (so a line never meets a peg square). Null when the design has no
 * length or width yet.
 */
export function arkOutline(map: GameMap, lengthCubits: number | null, widthCubits: number | null): { lines: { from: Point; to: Point }[]; pegs: { x: number; y: number; leanToward: number; height: number }[] } | null {
  const e = lengthCubits && widthCubits ? arkExtent(map, lengthCubits, widthCubits) : null;
  if (!e) return null;
  const { x0, x1, half } = e;
  const lines = [-1, 1].map((side) => ({ from: { x: x0, y: e.rowY + side * half }, to: { x: x1, y: e.rowY + side * half } }));
  const pegs = lines.flatMap((l) => [
    { x: l.from.x, y: l.from.y, leanToward: Math.PI / 2, height: 0.05 },
    { x: l.to.x, y: l.to.y, leanToward: -Math.PI / 2, height: 0.05 },
  ]);
  return { lines, pegs };
}

// ----- Field edges -----

export interface EdgePiece {
  readonly x: number;
  readonly y: number;
  /** Turn of the piece about the vertical: its length runs along the plot's outline. */
  readonly rotation: number;
  /** Length in world units. */
  readonly length: number;
  /** Width in world units: the bound's there, on both sides of a shared line. */
  readonly width: number;
  /** Height as a share of BERM_HEIGHT (it stays lower than a knee). */
  readonly height: number;
  /** Which run of berm along the outline it belongs to (pieces of one run follow one another and are drawn as one berm). */
  readonly run: number;
}

/** The berm's height at its crest where it is highest, over the bound's own rise (world units: one is about 20 m, so 0.22 m; with the rise 0.46 m, below the knee). */
export const BERM_HEIGHT = 0.011;
/** How wide a berm is drawn, as a share of its bound's width, and how high, as a share of its piece's height (render/berms.ts). */
export const BERM_SECTION = { wide: 1.2, low: 0.7 } as const;
/** No part of a berm comes nearer than this to a point where three pieces of land meet (world units), so berms never join there. */
export const BANK_JUNCTION_CLEAR = 0.05;
/** No berm's end comes nearer than this to another berm's side (world units): no T where two bounds meet, from any side. */
export const BANK_T_CLEAR = 0.04;
/** A berm keeps this far from the edge of a worn path (world units): where a path comes to a field, it passes between two ends. */
export const BANK_PATH_CLEAR = 0.035;
/**
 * A run of berm shorter than this is left out (world units): with its two ends eased down over
 * END_EASE each (render/berms.ts) a shorter one stood as a single lump (0.07 before the cure round of
 * step 24, 0.14 in it; the lump between two plots of the home fields was a run of 0.15 cut short at
 * both ends by the clearance round a point where three pieces meet).
 */
export const BERM_RUN_MIN = 0.22;
/** No run of berm is longer than this share of its piece's outline: a long one is cut, with a gap of BERM_GAP between (world units). */
export const BERM_RUN_SHARE = 0.2;
const BERM_GAP = [0.07, 0.17] as const;
/**
 * Where the bound runs free of berm: a still noise over the land, the same from both sides of a shared
 * line, of BERM_FREE_CELLS per world unit; below BERM_FREE the bound is bare. With the gaps at
 * junctions and paths, at least a third of every piece's outline stays free (life.test.ts).
 */
const BERM_FREE_CELLS = 3.2;
const BERM_FREE = 0.42;
/** The outline is followed in this many steps round a piece. */
const BERM_STEPS = 160;
/** A bound narrower than this share of its widest gets no berm: the gaps, and where it thins out. */
const BANK_MIN_SHARE = 0.45;

/**
 * The bound of a field's piece as a low, uneven berm of earth and grass (art/plots.ts), in runs along
 * the piece's outline: inside the piece at the field land's edge, on the line itself between two
 * pieces (laid by the piece of the lower hex index, so never twice). A run is as wide as the bound
 * and is broken where the bound has a gap, round a point where three pieces of land meet (no part of
 * it within BANK_JUNCTION_CLEAR + BANK_T_CLEAR, so no end stands against another bound's berm), where
 * a path comes in (it keeps BANK_PATH_CLEAR from the path's edge as the ground draws it, so the path
 * passes between two ends), and on land not shown. Each run is cut into pieces of uneven length and
 * height; the renderer joins a run's pieces into one berm and sets stones in it. No hedge, fence or post.
 */
export function fieldEdgeLayout(map: GameMap, index: number): EdgePiece[] {
  const hex = map.hexes[index];
  if (!hex || hex.terrain !== 'field' || !shownToPlots(map, index)) return [];
  const p = newPlotPoint();
  const ring = pieceOutline(map, index, BERM_STEPS, p);
  if (ring.length < 3) return [];
  const c = worldCentre(hex.col, hex.row);
  const f = features(map);
  const near = newNear();
  const v = new Variation(hashInts(hex.col, hex.row, SALT.fieldEdge));
  const pathClear = PATH_WIDTH / 2 + PATH_WOBBLE + BANK_PATH_CLEAR;
  // Each step of the outline: where its berm's middle line lies, how wide it is, or null for none.
  const at = ring.map((o): { x: number; y: number; width: number; shared: boolean } | null => {
    const r = Math.hypot(o.x - c.x, o.y - c.y) || 1;
    const nx = (c.x - o.x) / r;
    const ny = (c.y - o.y) / r;
    plotAt(map, o.x + nx * 0.006, o.y + ny * 0.006, p);
    const shared = p.owner === index && p.shared;
    if (shared) {
      // The piece across the line lays it when its index is the lower.
      plotAt(map, o.x - nx * 0.006, o.y - ny * 0.006, p);
      if (p.owner >= 0 && p.owner < index) return null;
    }
    const width = boundWidth(o.x, o.y, shared);
    if (width < (shared ? BOUND_SHARED : BOUND_OUTER)[1] * BANK_MIN_SHARE) return null;
    const x = shared ? o.x : o.x + nx * width * 0.5;
    const y = shared ? o.y : o.y + ny * width * 0.5;
    const h = hexAtWorld(x, y);
    if (h.col < 0 || h.row < 0 || h.col >= map.cols || h.row >= map.rows || !shownToPlots(map, h.row * map.cols + h.col)) return null;
    // Clear of a junction with its whole width, and of every path as drawn.
    if (nearJunction(map, x, y, p, BANK_JUNCTION_CLEAR + BANK_T_CLEAR + width * BERM_SECTION.wide)) return null;
    const segs = f.pathNear[h.row * map.cols + h.col] ?? [];
    if (segs.length > 0) {
      nearest(f.paths, segs, x, y, near);
      if (near.d < pathClear + (shared ? width : width / 2) * BERM_SECTION.wide) return null;
    }
    // Bare here and there, by the still noise (the same from both sides of a shared line).
    if (valueNoise(o.x * BERM_FREE_CELLS, o.y * BERM_FREE_CELLS, SALT.fieldEdge * 97 + 5) < BERM_FREE) return null;
    return { x, y, width: shared ? width * 2 : width, shared };
  });
  let outline = 0;
  for (let i = 0; i < ring.length; i++) outline += Math.hypot((ring[(i + 1) % ring.length] as Point).x - (ring[i] as Point).x, (ring[(i + 1) % ring.length] as Point).y - (ring[i] as Point).y);
  const runMost = BERM_RUN_SHARE * outline;
  // Runs: the steps with a berm, one after another round the outline (never closed into a ring).
  const n = at.length;
  let first = at.findIndex((a) => a === null);
  if (first < 0) {
    at[0] = null;
    first = 0;
  }
  const out: EdgePiece[] = [];
  let run = 0;
  for (let k = 1; k <= n; k++) {
    const i0 = (first + k) % n;
    if (!at[i0]) continue;
    const steps: { x: number; y: number; width: number }[] = [];
    while (k <= n && at[(first + k) % n]) steps.push(at[(first + k++) % n] as { x: number; y: number; width: number });
    let length = 0;
    for (let j = 1; j < steps.length; j++) length += Math.hypot((steps[j] as Point).x - (steps[j - 1] as Point).x, (steps[j] as Point).y - (steps[j - 1] as Point).y);
    if (length < BERM_RUN_MIN) continue;
    // A long run is cut into berms of uneven length, none longer than runMost, with gaps between.
    const along = [0];
    for (let j = 1; j < steps.length; j++) along.push((along[j - 1] as number) + Math.hypot((steps[j] as Point).x - (steps[j - 1] as Point).x, (steps[j] as Point).y - (steps[j - 1] as Point).y));
    const cuts: [number, number][] = [];
    for (let from = 0; from < steps.length - 1; ) {
      const left = length - (along[from] as number);
      if (left < BERM_RUN_MIN) break;
      const want = left <= runMost ? left : v.range(BERM_RUN_MIN, Math.max(BERM_RUN_MIN, runMost));
      let to = from;
      while (to < steps.length - 1 && (along[to] as number) - (along[from] as number) < want) to++;
      cuts.push([from, to]);
      const gap = v.range(BERM_GAP[0], BERM_GAP[1]);
      from = to;
      while (from < steps.length - 1 && (along[from] as number) - (along[to] as number) < gap) from++;
    }
    for (const [c0, c1] of cuts) {
      // Pieces of uneven length along the berm, each a little higher or lower than the last.
      let j = c0;
      while (j < c1) {
        const want = v.range(0.04, 0.1);
        let k2 = j;
        let got = 0;
        while (k2 < c1 && got < want) {
          got += Math.hypot((steps[k2 + 1] as Point).x - (steps[k2] as Point).x, (steps[k2 + 1] as Point).y - (steps[k2] as Point).y);
          k2++;
        }
        // A short rest at the berm's end goes with the piece before it.
        if (c1 - k2 < 2) k2 = c1;
        const a = steps[j] as { x: number; y: number; width: number };
        const b = steps[k2] as { x: number; y: number; width: number };
        let w = 0;
        for (let q = j; q <= k2; q++) w += (steps[q] as { width: number }).width;
        out.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, rotation: -Math.atan2(b.y - a.y, b.x - a.x), length: Math.hypot(b.x - a.x, b.y - a.y), width: w / (k2 - j + 1), height: v.range(0.55, 1), run });
        j = k2;
      }
      run++;
    }
  }
  return out;
}

const edgeLayouts = new WeakMap<GameMap, Map<number, { version: string; pieces: EdgePiece[] }>>();

/** Which hexes within two of (col, row) are shown to the plots, as a key. */
function shownRound(map: GameMap, col: number, row: number): string {
  let key = '';
  for (let r = row - 2; r <= row + 2; r++) for (let c = col - 2; c <= col + 2; c++) key += c < 0 || r < 0 || c >= map.cols || r >= map.rows ? '-' : shownToPlots(map, r * map.cols + c) ? '1' : '0';
  return key;
}

/**
 * Whether a point lies on one of the fields' banks (as `fieldEdgeLayout` lays them), or within
 * `margin` of one: a member at work on a field may stand on its bound, never on a bank.
 */
export function onFieldBank(map: GameMap, x: number, y: number, margin = 0): boolean {
  let all = edgeLayouts.get(map);
  if (!all) {
    all = new Map();
    edgeLayouts.set(map, all);
  }
  for (const f of map.fields) {
    const hex = map.hexes[f];
    if (!hex) continue;
    const c = worldCentre(hex.col, hex.row);
    if (Math.abs(c.x - x) > 1.2 || Math.abs(c.y - y) > 1.2) continue;
    // The layout drops its pieces on hexes not shown (fieldEdgeLayout), which a piece's version does not
    // count (hidden land is open land to the plots): what is shown round the field is in the key too.
    const version = `${piecesAround(map, f)}:${shownRound(map, hex.col, hex.row)}`;
    let laid = all.get(f);
    if (!laid || laid.version !== version) {
      laid = { version, pieces: fieldEdgeLayout(map, f) };
      all.set(f, laid);
    }
    const pieces = laid.pieces;
    for (const e of pieces) {
      const ux = Math.cos(-e.rotation);
      const uy = Math.sin(-e.rotation);
      const dx = x - e.x;
      const dy = y - e.y;
      if (Math.abs(dx * ux + dy * uy) <= e.length / 2 + margin && Math.abs(-dx * uy + dy * ux) <= e.width / 2 + margin) return true;
    }
  }
  return false;
}

/** A person at work on a field stands at most this far in from its outline (world units): on its bound or its headland, short of the rows (plots.ts ROWS_FROM). */
export const HEADLAND = ROWS_FROM - ROWS_EASE - 0.01;

/**
 * Whether a point is on a field's edge where a person may stand: on a piece's bound or its headland,
 * off the banks. No crop row stands there (render/crops.ts keeps its rows further in).
 */
export function onFieldEdge(map: GameMap, x: number, y: number): boolean {
  return plotAt(map, x, y, edgePoint) && edgePoint.edge < HEADLAND && !onFieldBank(map, x, y, BANK_CLEAR);
}
const edgePoint = newPlotPoint();
/** A person on a field's edge keeps this far from a bank (world units). */
const BANK_CLEAR = 0.012;

/** Whether three pieces of land (field pieces, or field land and other land) meet within `clear` of a point. */
function nearJunction(map: GameMap, x: number, y: number, p: ReturnType<typeof newPlotPoint>, clear = BANK_JUNCTION_CLEAR): boolean {
  // Round the circle finely, and round one of half its radius: a thin wedge of a third owner, or one
  // that meets the others well inside the circle, is found too (the second review of step 24 found a
  // berm 0.052 from a junction with twelve points on the circle alone).
  const seen = new Set<number>();
  for (const [n, r] of [[24, 1], [12, 0.5]] as const) {
    for (let k = 0; k < n; k++) {
      const a = ((k + (r < 1 ? 0.5 : 0)) / n) * Math.PI * 2;
      plotAt(map, x + Math.cos(a) * clear * r, y + Math.sin(a) * clear * r, p);
      seen.add(p.owner);
      if (seen.size >= 3) return true;
    }
  }
  return false;
}

/**
 * Where the reaping of a ripe field has got to: along the plot's furrows (local coordinate `u`, from
 * the plot's middle, world units), the grain still stands below this value and lies cut beyond it.
 */
export function reapedFrom(map: GameMap, index: number): number {
  const hex = map.hexes[index];
  if (!hex) return Infinity;
  const v = new Variation(hashInts(hex.col, hex.row, SALT.fieldEdge, 5));
  return v.range(0.02, 0.16) * v.sign();
}

/** Sheaves lying on the stubble of a ripe field, in the part already reaped, away from the plot's rim. */
export function sheafLayout(map: GameMap, index: number): ThingPlace[] {
  const hex = map.hexes[index];
  const plot = features(map).plots[index];
  if (!hex || !plot) return [];
  const c = worldCentre(hex.col, hex.row);
  const v = new Variation(hashInts(hex.col, hex.row, SALT.fieldEdge, 3));
  const reap = reapedFrom(map, index);
  const side = reap >= 0 ? 1 : -1;
  const ca = Math.cos(plot.angle);
  const sa = Math.sin(plot.angle);
  const out: ThingPlace[] = [];
  const n = v.int(2, 3);
  for (let k = 0; k < n * 8 && out.length < n; k++) {
    // Along the furrows, inside the reaped part; across them, anywhere on the plot.
    const u = side * v.range(Math.abs(reap) + 0.06, 0.3);
    const w = v.range(-0.2, 0.2);
    const x = ca * u - sa * w;
    const y = sa * u + ca * w;
    if (Math.hypot(x, y) < 0.09 || !onSoil(map, c.x + x, c.y + y, 0.06, index)) continue;
    if (out.some((o) => Math.hypot(o.x - c.x - x, o.y - c.y - y) < 0.12)) continue;
    out.push({ x: c.x + x, y: c.y + y, rotation: -plot.angle + v.range(-0.15, 0.15), scale: v.range(0.55, 0.72), variation: v.next() });
  }
  return out;
}

// ----- Life on open ground -----

export interface ScatterPlace {
  readonly kind: 'rock' | 'stones' | 'shrub' | 'conifer';
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  /** Size as a share of the model's own size (a conifer: its height in world units). */
  readonly size: number;
  readonly variation: number;
  readonly seed: number;
}

/** Grid of candidate spots for scattered things, world units. */
const SCATTER_CELL = 0.085;
const NO_SCATTER: ReadonlySet<string> = new Set(['forest', 'water', 'ford', 'home', 'ark', 'settlement']);

/**
 * What stands about on open ground in hex `index`: rocks, low stones, shrubs and now and then a lone
 * conifer, by a hash of the position. Denser near hills and at a wood's edge, sparse on open meadow;
 * never on a field's plot or bank, a path, a yard, the building ground, the river's bed and banks, a
 * tar seep, nor at the hex's middle (where a figure stands).
 */
export function scatterAt(map: GameMap, index: number): ScatterPlace[] {
  const hex = map.hexes[index];
  if (!hex || NO_SCATTER.has(hex.terrain)) return [];
  const c = worldCentre(hex.col, hex.row);
  const model = groundModel(map);
  const s = newSample();
  const out: ScatterPlace[] = [];
  const i0 = Math.floor((c.x - 0.5) / SCATTER_CELL);
  const i1 = Math.ceil((c.x + 0.5) / SCATTER_CELL);
  const j0 = Math.floor((c.y - 0.6) / SCATTER_CELL);
  const j1 = Math.ceil((c.y + 0.6) / SCATTER_CELL);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const v = new Variation(hashInts(i, j, SALT.scatter));
      const x = (i + 0.15 + v.next() * 0.7) * SCATTER_CELL;
      const y = (j + 0.15 + v.next() * 0.7) * SCATTER_CELL;
      // Each spot belongs to the hex it lies in, so neighbouring hexes never place the same thing twice.
      const lx = x - c.x;
      const ly = y - c.y;
      if (Math.max(Math.abs(lx), Math.abs(lx * 0.5 + ly * 0.8660254), Math.abs(-lx * 0.5 + ly * 0.8660254)) > 0.5) continue;
      if (Math.hypot(lx, ly) < 0.11) continue;
      const roll = v.next();
      // A cheap first test before the ground is sampled: the densest ground holds about one thing in nine cells.
      if (roll > 0.12) continue;
      sampleGround(model, x, y, 64, s);
      if (s.wear > 0.02) continue;
      const open = s.mat === MAT.meadow || s.mat === MAT.hill;
      if (!open) continue;
      if (plotClearance(map, x, y) < FIELD_CLEAR) continue;
      // How much life the ground holds here: a little on open meadow, more on hills and at a wood's edge.
      const edge = s.wood > 0.05 ? Math.min(1, s.wood / WOOD_FLOOR) : 0;
      const density = 0.006 + 0.03 * s.mass + 0.07 * edge + (hex.terrain === 'hill' ? 0.012 : 0);
      if (roll > density) continue;
      const pick = v.next();
      const kind: ScatterPlace['kind'] =
        s.mat === MAT.hill ? (pick < 0.35 ? 'rock' : pick < 0.7 ? 'stones' : 'shrub') : edge > 0.3 ? (pick < 0.4 ? 'conifer' : pick < 0.85 ? 'shrub' : 'stones') : pick < 0.15 ? 'conifer' : pick < 0.6 ? 'shrub' : pick < 0.88 ? 'stones' : 'rock';
      const size = kind === 'conifer' ? v.range(0.3, 0.52) : kind === 'shrub' ? v.range(0.26, 0.42) : kind === 'rock' ? v.range(0.6, 1.1) : v.range(0.7, 1.2);
      out.push({ kind, x, y, rotation: v.range(0, Math.PI * 2), size, variation: v.next(), seed: hashInts(i, j, SALT.scatter, 7) });
    }
  }
  return out;
}

// ----- The ground's dressing -----

/**
 * Low things that dress the ground (tools/blender/models_plants.py): grass and now and then low
 * scrub on open meadow and hill;
 * ferns, mossy rocks and old broken stumps on a forest's floor; reeds and pebbles along the river's
 * banks. `dry` asks for the drier grass of a hill. The plants made of cards face all round
 * (`cardFacing`), as the map's camera turns.
 */
export type CoverKind = 'grass' | 'scrub' | 'fern' | 'forestRock' | 'oldStump' | 'reeds' | 'pebbles';

export interface CoverPlace {
  readonly kind: CoverKind;
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  /** Size as a share of the model's own (real) size. */
  readonly size: number;
  readonly variation: number;
  readonly dry: boolean;
}

/**
 * The facing of a plant made of cards (grass, scrub, reeds), radians, from its place's own draw `t` (0 to 1): all round,
 * evenly. A model's cards face south within about 40 degrees (tools/blender/models_plants.py); the camera turns (decision
 * 162), and with every plant turned only a little, nearly every card would be seen edge-on, as a line, from the east and the
 * west at once. Turned all round, about a ninth of the cards stands within 10 degrees of edge-on from any direction, and as
 * many from one as from another (step 26b). Ferns, rocks, stumps and pebbles were turned all round before.
 */
export function cardFacing(t: number): number {
  return (t * 2 - 1) * Math.PI;
}

/** Grid of candidate spots for grass on open ground and for the forest floor's dressing (world units). */
const GRASS_CELL = 0.1;
/** Share of the grass cells on open ground that hold low scrub instead. */
const SCRUB_SHARE = 0.035;
const FLOOR_CELL = 0.07;
/** Nothing of the dressing at a hex's middle, where a figure stands. */
const COVER_MIDDLE = 0.1;
/** How far the forest floor's dressing keeps from a tree's foot (any planting spot), world units. */
const TRUNK_CLEAR = 0.04;
/** Along the river: the step between candidate spots, and how far out of the water reeds and pebbles stand. */
const SHORE_STEP = 0.022;
const REED_OUT = [0.004, 0.03] as const;
const PEBBLE_OUT = [0.012, 0.05] as const;

/** Whether a ground point is free for the dressing: no path, no yard's or building ground's earth, no field's plot or bank. */
function freeGround(map: GameMap, index: number, x: number, y: number, s: ReturnType<typeof newSample>): boolean {
  if (s.wear > 0.02 || s.dust > 0 || s.chip > 0) return false;
  if (s.mat === MAT.site || s.mat === MAT.clay || s.mat === MAT.soil || s.mat === MAT.bank || s.mat === MAT.tar || s.mat === MAT.stain || s.mat === MAT.cut) return false;
  const g = buildingGround(map);
  if (g && onBuildingGround(g, x, y)) return false;
  return plotClearance(map, x, y) >= FIELD_CLEAR;
}

/** Whether a local point lies inside its hex (apothem 0.5) and outside its middle. */
function inHex(lx: number, ly: number): boolean {
  return Math.max(Math.abs(lx), Math.abs(lx * 0.5 + ly * 0.8660254), Math.abs(-lx * 0.5 + ly * 0.8660254)) <= 0.5 && Math.hypot(lx, ly) >= COVER_MIDDLE;
}

/** Grass on the open meadow and hill ground of hex `index`, in patches, lusher in some stretches than in others. */
function grassAt(map: GameMap, index: number, out: CoverPlace[]): void {
  const hex = map.hexes[index];
  if (!hex || NO_SCATTER.has(hex.terrain)) return;
  const c = worldCentre(hex.col, hex.row);
  const model = groundModel(map);
  const s = newSample();
  for (let j = Math.floor((c.y - 0.6) / GRASS_CELL); j <= Math.ceil((c.y + 0.6) / GRASS_CELL); j++) {
    for (let i = Math.floor((c.x - 0.5) / GRASS_CELL); i <= Math.ceil((c.x + 0.5) / GRASS_CELL); i++) {
      const v = new Variation(hashInts(i, j, SALT.scatter, 31));
      const x = (i + 0.1 + v.next() * 0.8) * GRASS_CELL;
      const y = (j + 0.1 + v.next() * 0.8) * GRASS_CELL;
      if (!inHex(x - c.x, y - c.y)) continue;
      // Lush and bare stretches of meadow, by a broad noise: grass is never an even carpet.
      const lush = 0.5 + 0.5 * fbm(x * 2.2, y * 2.2, 517, 2);
      const scrub = v.next() < SCRUB_SHARE;
      if (!scrub && v.next() > 0.05 + 0.3 * lush) continue;
      sampleGround(model, x, y, 64, s);
      if (s.mat !== MAT.meadow && s.mat !== MAT.hill) continue;
      if (!freeGround(map, index, x, y, s)) continue;
      const dry = s.mat === MAT.hill;
      out.push({ kind: scrub ? 'scrub' : 'grass', x, y, rotation: cardFacing(v.next()), size: scrub ? v.range(0.8, 1.2) : v.range(0.8, 1.2), variation: v.next(), dry });
    }
  }
}

/** Ferns, mossy rocks and now and then an old broken stump on the floor of forest hex `index`, clear of the trees' feet. */
function forestFloorAt(map: GameMap, index: number, out: CoverPlace[], known?: (hex: number) => boolean): void {
  const hex = map.hexes[index];
  if (!hex || hex.terrain !== 'forest') return;
  const c = worldCentre(hex.col, hex.row);
  // The same planting as the trees drawn (`standAt` with the same `known`), so nothing stands in a trunk.
  const trunks = spots(map, index, known);
  const model = groundModel(map);
  const s = newSample();
  for (let j = Math.floor((c.y - 0.6) / FLOOR_CELL); j <= Math.ceil((c.y + 0.6) / FLOOR_CELL); j++) {
    for (let i = Math.floor((c.x - 0.5) / FLOOR_CELL); i <= Math.ceil((c.x + 0.5) / FLOOR_CELL); i++) {
      const v = new Variation(hashInts(i, j, SALT.trees, 41));
      const x = (i + 0.1 + v.next() * 0.8) * FLOOR_CELL;
      const y = (j + 0.1 + v.next() * 0.8) * FLOOR_CELL;
      if (!inHex(x - c.x, y - c.y)) continue;
      const roll = v.next();
      const kind: CoverKind | null = roll < 0.26 ? 'fern' : roll < 0.31 ? 'forestRock' : roll < 0.35 ? 'oldStump' : null;
      if (!kind) continue;
      const clear = kind === 'fern' ? TRUNK_CLEAR : TRUNK_CLEAR * 1.4;
      if (trunks.some((t) => Math.abs(t.x - x) < clear && Math.hypot(t.x - x, t.y - y) < clear)) continue;
      sampleGround(model, x, y, 64, s);
      if (s.mat !== MAT.forest && s.mat !== MAT.meadow && s.mat !== MAT.hill) continue;
      if (!freeGround(map, index, x, y, s)) continue;
      const size = kind === 'fern' ? v.range(1.0, 1.5) : kind === 'forestRock' ? v.range(0.7, 1.3) : v.range(0.8, 1.1);
      out.push({ kind, x, y, rotation: kind === 'fern' ? v.range(0, Math.PI * 2) : v.range(0, Math.PI * 2), size, variation: v.next(), dry: false });
    }
  }
}

const shoreCache = new WeakMap<Features, Map<number, CoverPlace[]>>();

/**
 * Reeds and pebbles along every river of the map, by hex: walking each river's course on both banks,
 * a clump of reeds now and then just at the water's wet edge, pebbles on the bank's sand a little
 * further out. None at a ford (the way across), on a path, on the building ground or a field.
 */
function shore(map: GameMap): Map<number, CoverPlace[]> {
  const f = features(map);
  let byHex = shoreCache.get(f);
  if (byHex) return byHex;
  byHex = new Map();
  const model = groundModel(map);
  const s = newSample();
  f.river.forEach((curve, ci) => {
    // At every point of the river's curve, each drawn by a hash of its place, not of how far along its
    // curve it lies: a curve of the told river begins where the told land does (features.ts), and the
    // shore on told land stays as it is however much more of the river is told (step 26i).
    for (let i = 1; i < curve.xs.length - 1; i++) {
      const sAt = curve.s[i] as number;
      const dx = (curve.xs[i + 1] as number) - (curve.xs[i - 1] as number);
      const dy = (curve.ys[i + 1] as number) - (curve.ys[i - 1] as number);
      const len = Math.hypot(dx, dy) || 1;
      const half = riverHalfWidth(f, ci, sAt, curve.xs[i] as number, curve.ys[i] as number);
      for (const side of [-1, 1]) {
        const v = new Variation(hashInts(Math.round((curve.xs[i] as number) * 1000), Math.round((curve.ys[i] as number) * 1000), side, SALT.water, 53));
        const roll = v.next();
        const kind: CoverKind | null = roll < 0.24 ? 'reeds' : roll < 0.36 ? 'pebbles' : null;
        if (!kind) continue;
        // Reeds stand in a stand of a few clumps; pebbles lie in one patch.
        const n = kind === 'reeds' ? v.int(1, 3) : 1;
        for (let k = 0; k < n; k++) {
          const outBy = kind === 'reeds' ? v.range(REED_OUT[0], REED_OUT[1]) : v.range(PEBBLE_OUT[0], PEBBLE_OUT[1]);
          const along = v.range(-0.5, 0.5) * SHORE_STEP + (k - (n - 1) / 2) * 0.03;
          const x = (curve.xs[i] as number) + (dx / len) * along + (-dy / len) * side * (half + outBy);
          const y = (curve.ys[i] as number) + (dy / len) * along + (dx / len) * side * (half + outBy);
          const { col, row } = hexAtWorld(x, y);
          if (col < 0 || row < 0 || col >= map.cols || row >= map.rows) continue;
          const index = row * map.cols + col;
          const hex = map.hexes[index];
          if (!hex || hex.terrain === 'ford') continue;
          sampleGround(model, x, y, 64, s);
          if (s.mat === MAT.bed) continue;
          // Reeds on the wet edge, the bank's sand or the damp grass just beyond it; pebbles on the sand or the wet edge.
          if (kind === 'reeds' && s.mat !== MAT.wet && s.mat !== MAT.sand && s.damp <= 0.3) continue;
          if (kind === 'pebbles' && s.mat !== MAT.sand && s.mat !== MAT.wet) continue;
          if (!freeGround(map, index, x, y, s)) continue;
          const c = worldCentre(hex.col, hex.row);
          if (Math.hypot(x - c.x, y - c.y) < COVER_MIDDLE) continue;
          const list = byHex.get(index) ?? [];
          list.push({ kind, x, y, rotation: kind === 'reeds' ? cardFacing(v.next()) : v.range(0, Math.PI * 2), size: kind === 'reeds' ? v.range(1.0, 1.45) : v.range(1.4, 2.0), variation: v.next(), dry: false });
          byHex.set(index, list);
        }
      }
    }
  });
  shoreCache.set(f, byHex);
  return byHex;
}

/**
 * The dressing of hex `index`: grass on open ground, the forest floor's ferns, rocks and old stumps,
 * reeds and pebbles on the river's banks. Each spot belongs to the hex it lies in. Never at the hex's
 * middle, on a path, a yard, the building ground, a field's plot or bank, or in the water. With
 * `known` (the hexes the player has explored) a wood's floor keeps clear of the trees as `standAt`
 * draws them with it.
 */
export function coverAt(map: GameMap, index: number, known?: (hex: number) => boolean): CoverPlace[] {
  const out: CoverPlace[] = [];
  grassAt(map, index, out);
  forestFloorAt(map, index, out, known);
  out.push(...(shore(map).get(index) ?? []));
  return out;
}

// ----- Piles -----

/** A pile of logs (each lying down, one end to the front) and a heap of raw tar on a hex. */
export function pileLayout(map: GameMap, index: number, logs: number, rawTar: number): { logs: { x: number; y: number; count: number; rotation: number } | null; tar: { x: number; y: number; lumps: { x: number; y: number; r: number }[] } | null } {
  const hex = map.hexes[index];
  if (!hex) return { logs: null, tar: null };
  const c = worldCentre(hex.col, hex.row);
  const v = new Variation(hashInts(hex.col, hex.row, SALT.marks));
  const tarLumps = Math.max(2, Math.min(7, Math.ceil((rawTar / 30) * 7)));
  return {
    logs: logs > 0 ? { x: c.x + 0.2, y: c.y + 0.25, count: Math.max(1, Math.min(6, Math.ceil((logs / 30) * 6))), rotation: v.range(0.2, 0.5) } : null,
    tar:
      rawTar > 0
        ? {
            x: c.x - 0.26,
            y: c.y + 0.12,
            lumps: Array.from({ length: tarLumps }, (_, i) => ({ x: c.x - 0.26 + (i % 4) * 0.04 - 0.06 + v.range(-0.01, 0.01), y: c.y + 0.12 - Math.floor(i / 4) * 0.03, r: v.range(0.02, 0.03) })),
          }
        : null,
  };
}

// ----- The river's course -----

/**
 * The river's course as data for the water surface, the mist's tongue and its channel: points along
 * each river with the water's width, and the fords' middles. The river as told (features.ts): with
 * `told`, for those hexes; without it, as the map's layers last showed the land.
 */
export function riverCourse(map: GameMap, told?: (index: number) => boolean): { rivers: { x: number; y: number; width: number; s: number }[][]; fords: Point[] } {
  const f = told ? toldFeatures(map, told) : features(map);
  const may = told ?? landTold(map) ?? ((): boolean => true);
  const rivers = f.river.map((curve, ci) => {
    const out: { x: number; y: number; width: number; s: number }[] = [];
    for (let i = 0; i < curve.xs.length; i += 2) {
      const s = curve.s[i] as number;
      out.push({ x: curve.xs[i] as number, y: curve.ys[i] as number, width: 2 * riverHalfWidth(f, ci, s, curve.xs[i] as number, curve.ys[i] as number), s });
    }
    return out;
  });
  const fords = map.hexes.filter((h) => h.terrain === 'ford' && may(h.index)).map((h) => worldCentre(h.col, h.row));
  return { rivers, fords };
}

/**
 * A ford's stones lie across the river at least this far from land still hidden (world units), and
 * their middle at most FORD_SHIFT from the ford hex's middle.
 */
export const FORD_CLEAR = 0.5;
export const FORD_SHIFT = 0.35;

/** How far a point lies from the nearest hex that may not be told (`told`), up to two hexes away (Infinity beyond). */
function hiddenDistance(map: GameMap, told: (index: number) => boolean, x: number, y: number): number {
  const { col, row } = hexAtWorld(x, y);
  let best = Infinity;
  for (let r = row - 2; r <= row + 2; r++) {
    for (let c = col - 2; c <= col + 2; c++) {
      if (r < 0 || c < 0 || r >= map.rows || c >= map.cols || told(r * map.cols + c)) continue;
      const w = worldCentre(c, r);
      best = Math.min(best, hexEdgeDistance(x, y, w.x, w.y));
    }
  }
  return best;
}

/**
 * The stones laid across the ford of hex `index`, across the river as told (features.ts) where it
 * passes nearest the hex's middle, each with its place, its radius, its turn and which of the model
 * set's stones it is (0 to 2), drawn by a hash of the hex's place (step 26i: by the ford's place among
 * all the map's fords before, hidden ones too). Where the river runs on into hidden land beside the
 * ford, the stones lie at the nearest point of it that keeps FORD_CLEAR from hidden land, within
 * FORD_SHIFT of the middle (the farthest from hidden land there if none does): they stand clear of
 * the mist and its tongue over the river's end, and a member crosses there.
 */
export function fordStonesAt(map: GameMap, index: number): { x: number; y: number; r: number; rotation: number; variant: number }[] {
  const hex = map.hexes[index];
  if (!hex || hex.terrain !== 'ford') return [];
  const ford = worldCentre(hex.col, hex.row);
  const course = riverCourse(map);
  const told = landTold(map) ?? ((): boolean => true);
  // Every point of the river near the ford's middle (the nearest if none is that near), with the
  // river's direction there and how clear it lies of hidden land.
  const near: { p: { x: number; y: number; width: number }; d: number; clear: number; dir: { x: number; z: number } }[] = [];
  let nearest: (typeof near)[number] | null = null;
  for (const river of course.rivers) {
    river.forEach((p, i) => {
      const d = Math.hypot(p.x - ford.x, p.y - ford.y);
      if (d > FORD_SHIFT && nearest && d >= nearest.d) return;
      const a = river[Math.max(0, i - 2)] as { x: number; y: number };
      const b = river[Math.min(river.length - 1, i + 2)] as { x: number; y: number };
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const c = { p, d, clear: Math.min(FORD_CLEAR, hiddenDistance(map, told, p.x, p.y)), dir: { x: (b.x - a.x) / len, z: (b.y - a.y) / len } };
      if (!nearest || d < nearest.d) nearest = c;
      if (d <= FORD_SHIFT) near.push(c);
    });
  }
  // The nearest that keeps clear of hidden land; or, if none does, the clearest (the nearer of equals).
  const pick = near.length > 0 ? near.reduce((a, b) => (b.clear > a.clear || (b.clear === a.clear && b.d < a.d) ? b : a)) : nearest;
  const best = pick ? pick.p : null;
  const dir = pick ? pick.dir : { x: 1, z: 0 };
  if (!best) return [];
  const centre = best as { x: number; y: number; width: number };
  const across = { x: -dir.z, z: dir.x };
  const v = new Variation(hashInts(hex.col, hex.row, 311));
  const half = centre.width * 0.62;
  const out: { x: number; y: number; r: number; rotation: number; variant: number }[] = [];
  for (let lane = -1; lane <= 1; lane++) {
    for (let t = -half; t <= half; t += 0.034) {
      if (lane !== 0 && v.next() < 0.6) continue;
      const o = lane * 0.05 + v.range(-0.012, 0.012);
      const x = centre.x + across.x * (t + v.range(-0.008, 0.008)) + dir.x * o;
      const y = centre.y + across.z * (t + v.range(-0.008, 0.008)) + dir.z * o;
      const r = v.range(0.011, 0.02);
      const variant = v.int(0, 2);
      out.push({ x, y, r, rotation: v.range(0, 6.28), variant });
    }
  }
  return out;
}
