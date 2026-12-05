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
import { features, neighbourAt } from './features.ts';
import type { Point } from './hex.ts';
import { riverHalfWidth, SITE_CENTRE_Y, SITE_HALF_DEPTH, SITE_HALF_LENGTH } from './ground.ts';
import { hashInts, SALT, Variation } from './hash.ts';
import { worldCentre } from './hex.ts';

// ----- Trees -----

/** Timber is shown at five levels; the scene keeps one stand per level. */
export const TIMBER_LEVELS = 5;

/** The level (0 = cleared, TIMBER_LEVELS − 1 = full) for a share of full timber, 0 to 1. */
export function timberLevel(share: number): number {
  return Math.round(Math.min(1, Math.max(0, share)) * (TIMBER_LEVELS - 1));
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
const STAND_STEP = 0.13;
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

/** The planting of a forest hex: every spot a tree may stand on, with its place in the felling order. */
function spots(map: GameMap, index: number): Spot[] {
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
        if ((n < 0 || map.hexes[n]?.terrain !== 'forest') && gap < EDGE_GAPS) continue;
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

/** The trees and stumps of forest hex `index` at timber `level` (0 to TIMBER_LEVELS − 1). */
export function standAt(map: GameMap, index: number, level: number): { trees: TreePlace[]; stumps: StumpPlace[] } {
  const all = spots(map, index);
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

/** Home: the household's dwelling and store on a trodden yard, a chopping block and a stack of timber. */
export function homeLayout(map: GameMap): { buildings: BuildingPlace[]; props: PropPlace[]; walls: WallPlace[] } {
  const hex = map.hexes[map.home];
  if (!hex) return { buildings: [], props: [], walls: [] };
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

/** A settlement: four or five plain dwellings round an open middle, a low wall across the front in two runs. */
export function settlementLayout(map: GameMap, index: number): { buildings: BuildingPlace[]; walls: WallPlace[] } {
  const hex = map.hexes[index];
  if (!hex || hex.terrain !== 'settlement') return { buildings: [], walls: [] };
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
  const wy = c.y + 0.4;
  return {
    buildings,
    walls: [
      { points: [{ x: c.x - 0.4, y: c.y + 0.1 }, { x: c.x - 0.3, y: wy - 0.02 }, { x: c.x - 0.07, y: wy + 0.04 }], height: 0.035, thickness: 0.025 },
      { points: [{ x: c.x + 0.08, y: wy + 0.04 }, { x: c.x + 0.3, y: wy - 0.02 }, { x: c.x + 0.4, y: c.y + 0.1 }], height: 0.035, thickness: 0.025 },
    ],
  };
}

// ----- The building ground -----

export interface SiteLayout {
  /** The levelled ground: middle, half length east-west, half depth north-south. */
  readonly ground: { x: number; y: number; halfLength: number; halfDepth: number };
  /**
   * Lines set out along the two long sides only, each from one peg to another. Each peg leans
   * outwards, away from its line, so a line never meets a peg square.
   */
  readonly lines: readonly { from: Point; to: Point }[];
  readonly pegs: readonly { x: number; y: number; leanToward: number; height: number }[];
  /** Trestles: a short beam with its legs at its very ends, splayed outwards. */
  readonly trestles: readonly { x: number; y: number; length: number; height: number; rotation: number }[];
  /** Squared beams stacked staggered (never two by two). */
  readonly beams: { x: number; y: number; count: number; length: number; size: number; rotation: number };
  readonly logs: { x: number; y: number; count: number; rotation: number };
}

/** The building ground next to home, with the work set out on it. No ark and no people. */
export function siteLayout(map: GameMap): SiteLayout {
  const hex = map.hexes[map.ark];
  const c = hex ? worldCentre(hex.col, hex.row) : { x: 0, y: 0 };
  const y0 = c.y + SITE_CENTRE_Y;
  const back = y0 - SITE_HALF_DEPTH + 0.06;
  const front = y0 + SITE_HALF_DEPTH - 0.06;
  const x0 = c.x - SITE_HALF_LENGTH + 0.05;
  const x1 = c.x + SITE_HALF_LENGTH - 0.05;
  // Each line runs only part of the way, so no stack stands across it.
  const lines = [
    { from: { x: c.x - 0.06, y: back }, to: { x: x1, y: back } },
    { from: { x: x0, y: front }, to: { x: c.x + 0.07, y: front } },
  ];
  const pegs = lines.flatMap((l) => [
    { x: l.from.x, y: l.from.y, leanToward: Math.PI / 2, height: 0.05 },
    { x: l.to.x, y: l.to.y, leanToward: -Math.PI / 2, height: 0.05 },
  ]);
  return {
    ground: { x: c.x, y: y0, halfLength: SITE_HALF_LENGTH, halfDepth: SITE_HALF_DEPTH },
    lines,
    pegs,
    trestles: [
      { x: c.x - 0.2, y: y0 + 0.01, length: 0.14, height: 0.05, rotation: 0 },
      { x: c.x + 0.03, y: y0 + 0.02, length: 0.14, height: 0.05, rotation: 0.05 },
    ],
    beams: { x: c.x + 0.27, y: front + 0.02, count: 3, length: 0.2, size: 0.026, rotation: 0 },
    logs: { x: c.x - 0.3, y: back + 0.03, count: 4, rotation: 0.3 },
  };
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

/** The river's course as data for the water surface: points along each river with the water's width, and the fords. */
export function riverCourse(map: GameMap): { rivers: { x: number; y: number; width: number; s: number }[][]; fords: Point[] } {
  const f = features(map);
  const rivers = f.river.map((curve, ci) => {
    const out: { x: number; y: number; width: number; s: number }[] = [];
    for (let i = 0; i < curve.xs.length; i += 2) {
      const s = curve.s[i] as number;
      out.push({ x: curve.xs[i] as number, y: curve.ys[i] as number, width: 2 * riverHalfWidth(f, ci, s), s });
    }
    return out;
  });
  const fords = map.hexes.filter((h) => h.terrain === 'ford').map((h) => worldCentre(h.col, h.row));
  return { rivers, fords };
}
