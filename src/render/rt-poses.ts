/**
 * The game in real time (step 25b): where each of the eight goes for a view of the engine in ticks,
 * as targets for the motion (rt-motion.ts). Reads the map, the ground (rt-view.ts) and the view's
 * members only; never the state.
 *
 * - **On a way** (`place` null): the game's point on the walk the view tells (rules section 3): a
 *   stretch of a way (`heading`: two neighbouring hexes), a line straight across a zone (decision 193:
 *   any two hexes of it), or the walk off a line after a recall (step 22e: `heading` names the land
 *   under the point twice; the walk runs from where the member stood to that land's middle). Each is
 *   straight, and the figure is drawn on it (`wayFor`), walking with the load's carrying
 *   (art/rt-family.ts `walkMoveOf`: pulling a log or a sledge on a rope, step 25c). A member held on the way (cut off) stands. A member whose point is
 *   still the stretch's first hex (a walk that has not begun) is at that place.
 * - **At a place** (`place` a hex): the layout's own spot of that member for that kind of work there
 *   (art/family.ts `placesAt`: the turn-based layout's rules and spots, one member's change never
 *   moving another); a hewer beside the trestle's log and a tar gatherer at the tar's edge, facing the
 *   work (rt-spots.ts); at home, a place on open ground of the yard (rt-home.ts): at ease along the
 *   walls, the ring only for the family come together, the storer to and fro along the store.
 * - The places at a hex are worked out once per key of what they read (the land and the mist there and
 *   beside it, the pile, the standing timber, the building ground's layout), not per view (`tables`).
 * - What a figure keeps off (`cost`): the houses at home (their own footprints), the bays of the hull
 *   the ark draws a piece in (`standingHull`), the rounds of
 *   the settlements' and the building ground's things (art/family.ts `figureBlocks`), tar, and a field's
 *   rows (a person walks on a field's bound or headland: `onRows`). A walk is the engine's own line, its
 *   ends cut back to open land (the ways run from hex centre to hex centre, and the centres at home and
 *   on a field lie in a house or on the rows), stepped aside where it passes through one of those
 *   (`waySteps`), worked out once per walk and kept by what it read. Hidden land is open land here:
 *   nothing on it is read.
 */

import type { GameMap, MemberId, RtNetwork, RtView, RtViewMember } from '../sim/index.ts';
import { neighbours, rt } from '../sim/index.ts';
import { arkPlan, siteKey, siteWork, STATIONS } from '../art/ark.ts';
import type { SiteBusy, SiteWork } from '../art/ark.ts';
import { figureBlocks, hexIndexAt, placesAt } from '../art/family.ts';
import type { Doing, FigurePlace } from '../art/family.ts';
import { groundModel, MAT, newSample, sampleGround } from '../art/ground.ts';
import type { GroundView } from '../art/ground-view.ts';
import { HEADLAND, onFieldEdge, pileLayout, timberLevel } from '../art/placement.ts';
import { newPlotPoint, pieceVersion, pieceWeight, plotAt } from '../art/plots.ts';
import { DOING_PICTURES, ringOf, rtKindsAt, walkMoveOf } from '../art/rt-family.ts';
import type { PlacePicture } from '../art/rt-family.ts';
import { sceneOfMm } from './coords.ts';
import { arkStore, arkStoreRoute, hewSpot, rampLift, tarSpot, trestleBlocks } from './rt-spots.ts';
import type { ArkStore } from './rt-spots.ts';
import { homeFootprints, homeYard, inFootprint, ringSeat, storeRoute, WALL_KEEP } from './rt-home.ts';
import type { Footprint } from './rt-home.ts';
import { shownAtFor, shownHex, shownKey } from './explored.ts';
import { ROOM_MOST, ROOM_STEP, SIDE_SLOPE, sideAt, TURN_HALF } from './rt-motion.ts';
import type { MemberTarget, MotionGround, MotionMove, WayLine } from './rt-motion.ts';
import { directionAt, drain, findPath, openLine, pathOf, pointAt, WALLED } from './rt-paths.ts';
import type { Cost, Path } from './rt-paths.ts';

const STAND: PlacePicture = { kind: 'work', show: 'stay', move: 'stand' };
/** The grid the line round something is sought on, and how far beyond the box of its ends, scene units (30 cm and 8 m). */
const PATH_CELL = 0.01;
/** The kept costs away from the building ground are held in blocks of 2^KNOWN_SHIFT points of the grid a side (`known`). */
const KNOWN_SHIFT = 5;
/** The most costs kept away from the building ground (about the land of 15 hexes searched through), and near it. */
export const KNOWN_KEEP = 150_000;
export const SITE_KEEP = 100_000;
const PATH_MARGIN = 0.3;
/** How far a walk is stepped aside at most, and in what steps the open land beside it is looked for, scene units (30 m and 20 cm: the kept costs' grid). */
const SIDE_MOST = 1.5;
const SIDE_PROBE = PATH_CELL;
/** How often a sidestep is raised where, grown towards an obstacle, it meets another. */
const SIDE_ROUNDS = 8;
/** What a step costs where a person keeps off (rt-paths.ts `Cost`): so high that the line goes round where it can. */
const COST_BUILT = 400;
const COST_ROWS = 300;
const COST_BANK = 6;
/** How far a figure keeps from the hull, scene units. */
const HULL_KEEP = 0.02;
/** How much wider than that a house, the hull and a thing that stands are when a line round them is sought, scene units (25 cm), so that a line between two points of the search grid never clips a corner. */
const SEARCH_PAD = 0.0125;

/**
 * Where the figure is drawn on a walk for the engine's point at `raw` along it (rules section 3: the
 * drawn way follows the engine's walk). Between the open ends (`s0`, `s1`) it is the engine's point;
 * where a walk's end is cut back (it starts or ends in a house, on a field's rows), the engine's point
 * walks through the cut part while the figure cannot, and would stand at the open end waiting. So the
 * engine's progress over the cut part and an approach twice as long beside it is drawn over the
 * approach alone, two thirds as fast: the figure walks on slowly into the open end (or out of it)
 * instead of standing, never ahead of where the engine has got, and is at the engine's point again
 * past the approach. Continuous and never going back as the engine's point goes on.
 */
export function approachAlong(way: Pick<WayLine, 's0' | 's1' | 'path'>, raw: number): number {
  const length = way.path.length;
  const c0 = Math.max(0, way.s0);
  const c1 = Math.max(0, length - way.s1);
  let a0 = 2 * c0;
  let a1 = 2 * c1;
  const room = Math.max(0, way.s1 - way.s0);
  if (a0 + a1 > room) {
    const k = a0 + a1 > 0 ? room / (a0 + a1) : 0;
    a0 *= k;
    a1 *= k;
  }
  if (c0 > 0 && raw < way.s0 + a0) return way.s0 + (Math.max(0, raw) * a0) / (c0 + a0);
  if (c1 > 0 && raw > way.s1 - a1) return way.s1 - a1 + ((Math.min(length, raw) - (way.s1 - a1)) * a1) / (a1 + c1);
  return Math.min(way.s1, Math.max(way.s0, raw));
}

/**
 * The part of the hull that stands: the hull's box cut to the bays in which the ark draws a piece
 * (art/ark.ts `arkPlan`), or null while none is drawn. The frame goes up from the west end bay by bay,
 * so a figure walks round what it sees standing, and over the outline where nothing stands yet.
 */
export function standingHull(map: GameMap, ground: GroundView, hull: { x0: number; x1: number; y0: number; y1: number }): { x0: number; x1: number; y0: number; y1: number } | null {
  const plan = arkPlan(map, ground);
  if (!plan) return null;
  let west = Infinity;
  let east = -Infinity;
  for (const p of plan.pieces) {
    if (p.bay < 0) continue;
    west = Math.min(west, p.bay);
    east = Math.max(east, p.bay);
  }
  if (west > east) return null;
  const half = (plan.shape.east - plan.shape.west) / plan.shape.bays / 2;
  return { x0: Math.max(hull.x0, (plan.shape.bayX[west] as number) - half), x1: Math.min(hull.x1, (plan.shape.bayX[east] as number) + half), y0: hull.y0, y1: hull.y1 };
}

/** The rounds a figure keeps clear of on a hex and its neighbours, and the same sorted into a grid (`nearOf`). */
interface Near {
  readonly site: SiteWork | null;
  readonly list: readonly { x: number; y: number; r: number }[];
  readonly cells: ReadonlyMap<number, readonly { x: number; y: number; r: number }[]>;
}
/** The grid the rounds are sorted into, scene units (2 m). */
const BLOCK_CELL = 0.1;

interface Table {
  key: string;
  ground: GroundView;
  places: Map<Doing, FigurePlace>[];
}


export class RtPoses {
  private ground: GroundView | null = null;
  private shown: (x: number, y: number) => boolean = () => true;
  /**
   * Which hexes are shown, and the version of each field's piece (art/plots.ts `pieceVersion`) the
   * caches were made with. Nothing of a hidden hex is read: its land costs a step as open land does,
   * nothing on it is kept off, and a field's piece is read only as the plots give it for the shown land
   * (art/plots.ts `showPlots`, which the map's land calls before the ground reaches here).
   */
  private shownMask: Uint8Array | null = null;
  private readonly pieces: Uint32Array;
  /** The weight of each field's piece (art/plots.ts `pieceWeight`) the kept costs were worked out with. */
  private readonly weights: Float64Array;
  /** The hexes whose land changed with the last ground (opened, or a field's piece moved), and those beside them. */
  private touched = new Set<number>();
  private site: SiteWork | null = null;
  private siteKeyNow = '';
  private readonly tables = new Map<number, Table>();
  private readonly blocks = new Map<number, { site: SiteWork | null; list: readonly { x: number; y: number; r: number }[] }>();
  /** The houses at home as drawn (rt-home.ts: the larger of the layout's and the model set's footprints). */
  private readonly houses: readonly Footprint[];
  private readonly sample = newSample();
  private members: readonly MemberId[] = [];
  /** Where a member who leaves a line (step 22e) began that walk, by member: the walk's start. */
  private readonly offStart = new Map<string, { hex: number; x: number; y: number }>();
  /** Each member's last point on a way, for a direction where the view gives none. */
  private readonly lastPoint = new Map<string, { x: number; y: number; dx: number; dy: number }>();
  /** For the tests and the numbers: how often the places of a hex were worked out. */
  readonly counts = { tables: 0, ways: 0, waysNow: 0, waysAhead: 0, trims: 0, siteClears: 0, costs: 0, routes: 0, routesRound: 0, routeCosts: 0 };

  private readonly map: GameMap;

  constructor(map: GameMap) {
    this.map = map;
    const site = [map.ark, ...(map.arkFootprint ?? [])].flatMap((h) => [h, ...neighbours(h)]).map((h) => sceneOfMm(rt.centreOf(h)));
    this.siteBox = { x0: Math.min(...site.map((p) => p.x)) - 0.6, y0: Math.min(...site.map((p) => p.z)) - 0.6, x1: Math.max(...site.map((p) => p.x)) + 0.6, y1: Math.max(...site.map((p) => p.z)) + 0.6 };
    this.houses = homeFootprints(map);
    this.pieces = new Uint32Array(map.hexes.length);
    this.weights = new Float64Array(map.hexes.length);
  }

  /** Whether hex `hex` is shown on the ground as it is now (before any ground: none is). */
  private isShown(hex: number): boolean {
    return this.shownMask !== null && this.shownMask[hex] === 1;
  }

  /**
   * The land shown changed: what was read of the hexes that opened (or closed, on a step back) and of
   * the fields whose piece moved, and of the hexes beside them, is read again when next asked.
   * Returns the hexes touched.
   */
  private landFrom(ground: GroundView): Set<number> {
    const map = this.map;
    const mask = new Uint8Array(map.hexes.length);
    for (const h of map.hexes) mask[h.index] = shownHex(map, ground, h.index) ? 1 : 0;
    const changed: number[] = [];
    const weighed: number[] = [];
    const old = this.shownMask;
    for (const h of map.hexes) {
      const i = h.index;
      const version = pieceVersion(map, i);
      const opened = (old ? old[i] : 0) !== mask[i];
      if (opened || version !== this.pieces[i]) changed.push(i);
      // Land that is not open land changes what the plots read round it as far as a weight does
      // (art/plots.ts `kindOf`: hidden land counts as open land).
      if (opened && !OPEN_KINDS.has(h.terrain)) weighed.push(i);
      this.pieces[i] = version;
      // The costs keep answers of `plotAt` itself, which reads a field's weight exactly, also where it
      // moved by less than the piece's version tells (art/plots.ts `pieceWeight`): keyed on the weight.
      const weight = pieceWeight(map, i);
      if (weight !== this.weights[i]) weighed.push(i);
      this.weights[i] = weight;
    }
    this.shownMask = mask;
    const touched = new Set<number>();
    for (const i of changed) for (const n of [i, ...neighbours(i)]) if (n >= 0) touched.add(n);
    for (const n of ringsOf(weighed, WEIGHT_READ)) touched.add(n);
    if (touched.size === 0) return touched;
    const boxes = [...touched].map((h) => {
      const c = sceneOfMm(rt.centreOf(h));
      return { x0: c.x - HEX_REACH, y0: c.z - HEX_REACH, x1: c.x + HEX_REACH, y1: c.z + HEX_REACH };
    });
    // The kept costs on the hexes touched: only the blocks that reach one are looked into.
    const side = (1 << KNOWN_SHIFT) * PATH_CELL;
    for (const [bk, block] of this.known) {
      const box = { x0: (block.i << KNOWN_SHIFT) * PATH_CELL - PATH_CELL, y0: (block.j << KNOWN_SHIFT) * PATH_CELL - PATH_CELL, x1: 0, y1: 0 };
      box.x1 = box.x0 + side + PATH_CELL;
      box.y1 = box.y0 + side + PATH_CELL;
      if (!boxes.some((b) => overlaps(b, box))) continue;
      for (const k of [...block.costs.keys()]) {
        const x = (Math.floor(k / 16384) - 1024) * PATH_CELL;
        const y = ((k % 16384) - 1024) * PATH_CELL;
        if (touched.has(hexIndexAt(map, x, y))) {
          block.costs.delete(k);
          this.knownSize--;
        }
      }
      if (block.costs.size === 0) this.known.delete(bk);
    }
    this.knownSite.clear();
    for (const h of touched) {
      this.soil[h] = undefined;
      this.blocks.delete(h);
    }
    this.nearBlocks.clear();
    // A line is dropped where any land it read (its search, its ends, its room: `reads`) lies on a hex touched.
    for (const [k, read] of this.reads) {
      if (!boxes.some((b) => overlaps(b, read))) continue;
      this.ways.delete(k);
      this.reads.delete(k);
    }
    return touched;
  }

  /** Whether a path passes over one of these hexes (sampled every 2 m). */
  private pathTouches(path: Path, hexes: ReadonlySet<number>): boolean {
    if (hexes.size === 0) return false;
    const at = { x: 0, y: 0, dx: 0, dy: 0 };
    const n = Math.max(1, Math.ceil(path.length / 0.1));
    for (let k = 0; k <= n; k++) {
      pointAt(path, (path.length * k) / n, at);
      if (hexes.has(hexIndexAt(this.map, at.x, at.y))) return true;
    }
    return false;
  }

  /** Whether a line being walked must be sought again for the last ground: it reaches the building ground that changed, or land that opened. */
  pathChanged(path: Path): boolean {
    return (this.siteMoved && this.pathNearSite(path)) || this.pathTouches(path, this.touched);
  }
  private siteMoved = false;

  /**
   * A new ground (only when something on it changed): the places are checked against it when next
   * asked. Returns whether what a figure walks round changed (the building ground: the hull, the gear),
   * so that the lines being walked are sought again (FamilyMotion.reroute).
   */
  setGround(ground: GroundView): boolean {
    if (ground === this.ground) return false;
    const before = this.siteKeyNow;
    const hullBefore = this.hull;
    this.ground = ground;
    this.shown = shownAtFor(this.map, ground);
    this.touched = this.landFrom(ground);
    this.site = siteWork(this.map, ground);
    this.siteKeyNow = siteKey(this.map, ground);
    const h = this.site.hull ? standingHull(this.map, ground, this.site.hull) : null;
    this.hull = h ? { x0: h.x0 - HULL_KEEP, x1: h.x1 + HULL_KEEP, y0: h.y0 - HULL_KEEP, y1: h.y1 + HULL_KEEP } : null;
    const sameHull = (hullBefore === null) === (this.hull === null) && (!hullBefore || !this.hull || (hullBefore.x0 === this.hull.x0 && hullBefore.x1 === this.hull.x1 && hullBefore.y0 === this.hull.y0 && hullBefore.y1 === this.hull.y1));
    this.siteMoved = before !== this.siteKeyNow || !sameHull;
    if (this.siteMoved) this.siteChanged();
    this.store = arkStore(this.map, ground);
    this.storeRoutes.clear();
    return this.siteMoved || this.touched.size > 0;
  }

  /** Where the stores go into the ark (rt-spots.ts `arkStore`), and the storers' routes there by lane, worked out once per ground. */
  private store: ArkStore | null = null;
  private readonly storeRoutes = new Map<number, readonly { x: number; y: number }[] | null>();

  /** How high a figure at (x, y) stands above the ground (the entrance's ramp: rt-spots.ts `rampLift`), scene units. */
  readonly lift = (x: number, y: number): number => rampLift(this.store, x, y);

  /**
   * Storer `k`'s to and fro at the ark (rt-spots.ts `arkStoreRoute`), moved along the wall by whole
   * metres where its way out from the entrance (or its place beside the hull) meets something a figure
   * keeps off (the ramp itself is the way in and is not asked); null where none is open within 12 m.
   */
  private storeRoute(k: number): readonly { x: number; y: number }[] | null {
    const hit = this.storeRoutes.get(k);
    if (hit !== undefined) return hit;
    const store = this.store;
    let out: readonly { x: number; y: number }[] | null = null;
    if (store) {
      const base = arkStoreRoute(store, k);
      const [a, b] = base as [{ x: number; y: number }, { x: number; y: number }];
      const open = (dx: number, dy: number): boolean => {
        for (let i = 0; i <= 20; i++) {
          const x = a.x + (b.x - a.x) * (i / 20) + dx;
          const y = a.y + (b.y - a.y) * (i / 20) + dy;
          if (rampLift(store, x, y) > 0) continue;
          if (this.cost(x, y) >= WALLED) return false;
        }
        return true;
      };
      for (let step = 0; step <= 24 && !out; step++) {
        const shift = ((step % 2 === 0 ? 1 : -1) * Math.ceil(step / 2)) / 20;
        // Along the wall: (−oy, ox).
        const dx = -store.oy * shift;
        const dy = store.ox * shift;
        if (open(dx, dy)) out = base.map((p) => ({ x: p.x + dx, y: p.y + dy }));
      }
    }
    this.storeRoutes.set(k, out);
    return out;
  }

  /** The building ground's layout for the ground as it is now (the gear's stations are added by `busy`). */
  get siteWork(): SiteWork | null {
    return this.site;
  }

  /** What the map gives the motion: what a step costs, the line between two points, and whether the land is shown. */
  readonly motionGround: MotionGround = {
    cost: (x, y) => this.cost(x, y),
    route: (ax, ay, bx, by) => this.findPath(ax, ay, bx, by),
    shown: (x, y) => this.shown(x, y),
  };
  /**
   * The search's cost: kept per point of the search grid, those near the building ground only while it
   * stays as it is (`siteBox`), the rest for good (the houses and the fields do not move).
   */
  private readonly costFn = (x: number, y: number): number => {
    // The cost of the grid's point nearest (x, y), worked out at that point itself: what is kept for a
    // point of the grid is the same whichever point near it asked first, so a kept cost and one asked
    // afresh agree as long as the land the point reads is the same (it is dropped when that changes:
    // `landFrom`, `siteChanged`).
    const i = Math.round(x / PATH_CELL);
    const j = Math.round(y / PATH_CELL);
    const gx = i * PATH_CELL;
    const gy = j * PATH_CELL;
    const key = (i + 1024) * 16384 + (j + 1024);
    const near = this.nearSite(gx, gy, gx, gy);
    if (near) {
      let v = this.knownSite.get(key);
      if (v === undefined) {
        this.counts.costs++;
        v = this.costAt(gx, gy, SEARCH_PAD);
        // Bounded: past SITE_KEEP the costs near the building ground are asked anew (each is the same afresh).
        if (this.knownSite.size >= SITE_KEEP) {
          this.knownSite.clear();
          this.counts.siteClears++;
        }
        this.knownSite.set(key, v);
      }
      return v;
    }
    const bk = ((i >> KNOWN_SHIFT) + 2048) * 8192 + ((j >> KNOWN_SHIFT) + 2048);
    let block = this.known.get(bk);
    if (!block) this.known.set(bk, (block = { i: i >> KNOWN_SHIFT, j: j >> KNOWN_SHIFT, costs: new Map(), used: 0 }));
    block.used = ++this.knownUse;
    let v = block.costs.get(key);
    if (v === undefined) {
      this.counts.costs++;
      v = this.costAt(gx, gy, SEARCH_PAD);
      block.costs.set(key, v);
      if (++this.knownSize > KNOWN_KEEP) this.trimKnown();
    }
    return v;
  };
  /**
   * The kept costs away from the building ground, in blocks of the search grid (KNOWN_SHIFT: 32 by 32
   * points, 6.4 m square), each with when it was last asked: bounded to KNOWN_KEEP costs, the blocks
   * asked longest ago dropped first; a change of the land drops the costs of the hexes touched,
   * looking only into the blocks that reach them (`landFrom`).
   */
  private readonly known = new Map<number, { readonly i: number; readonly j: number; readonly costs: Map<number, number>; used: number }>();
  private knownSize = 0;
  private knownUse = 0;
  private readonly knownSite = new Map<number, number>();

  /** Drops the blocks of kept costs asked longest ago, down to three quarters of KNOWN_KEEP. */
  private trimKnown(): void {
    const blocks = [...this.known.entries()].sort((a, b) => a[1].used - b[1].used);
    for (const [k, b] of blocks) {
      if (this.knownSize <= KNOWN_KEEP * 0.75) break;
      this.known.delete(k);
      this.knownSize -= b.costs.size;
    }
    this.counts.trims++;
  }

  /** For the tests and the numbers: how many costs are kept, away from the building ground and near it. */
  get keptCosts(): { known: number; site: number; blocks: number } {
    return { known: this.knownSize, site: this.knownSite.size, blocks: this.known.size };
  }
  /** The box round the building ground (its hexes and those beside them) within which what a figure walks round changes with the work. */
  private readonly siteBox: { x0: number; y0: number; x1: number; y1: number };

  /** Whether a box reaches the building ground's box. */
  nearSite(x0: number, y0: number, x1: number, y1: number): boolean {
    const b = this.siteBox;
    return x1 >= b.x0 && x0 <= b.x1 && y1 >= b.y0 && y0 <= b.y1;
  }

  /** Whether a path reaches the building ground's box. */
  pathNearSite(path: Path): boolean {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < path.xs.length; i++) {
      x0 = Math.min(x0, path.xs[i] as number);
      x1 = Math.max(x1, path.xs[i] as number);
      y0 = Math.min(y0, path.ys[i] as number);
      y1 = Math.max(y1, path.ys[i] as number);
    }
    return this.nearSite(x0 - PATH_MARGIN, y0 - PATH_MARGIN, x1 + PATH_MARGIN, y1 + PATH_MARGIN);
  }
  /** The search's box takes in the whole hull (and a margin round it) where it reaches into it, so that a line can go round it. */
  private readonly widen = (box: { x0: number; y0: number; x1: number; y1: number }): { x0: number; y0: number; x1: number; y1: number } => {
    const h = this.hull;
    if (!h || box.x1 < h.x0 || box.x0 > h.x1 || box.y1 < h.y0 || box.y0 > h.y1) return box;
    const m = PATH_MARGIN;
    return { x0: Math.min(box.x0, h.x0 - m), y0: Math.min(box.y0, h.y0 - m), x1: Math.max(box.x1, h.x1 + m), y1: Math.max(box.y1, h.y1 + m) };
  };
  /** The hull as a figure walks round it: the bays the ark draws a piece in (`standingHull`; before, the outline lies on open ground). */
  private hull: { x0: number; x1: number; y0: number; y1: number } | null = null;

  private findPath(ax: number, ay: number, bx: number, by: number): Path {
    this.counts.routes++;
    const before = this.counts.costs;
    // Where the straight line itself crosses open land only (sampled every 10 cm on the land as it is,
    // not padded as the search grid is: its points are no corners to clip), it is the line: a figure
    // whose spot lies just beside a thing that stands (within the search's pad) is not searched round
    // the whole box for (round 4: such searches failed and flooded their box, 10 to 30 ms each).
    if (openLine((x, y) => this.costAt(x, y, 0), ax, ay, bx, by, PATH_CELL / 2)) return pathOf([{ x: ax, y: ay }, { x: bx, y: by }]);
    const path = findPath(this.costFn, ax, ay, bx, by, PATH_CELL, PATH_MARGIN, { widen: this.widen });
    this.counts.routeCosts += this.counts.costs - before;
    if (path.xs.length > 2) this.counts.routesRound++;
    return path;
  }
  /** The line of each stretch walked, by its two hexes and the building ground's key. */
  private readonly ways = new Map<string, WayLine>();
  private waysFor = '';

  /**
   * Forgets what was kept of the members' walks (where a walk off a line began, each member's last
   * point on a way): the world they belonged to is replaced (a return to an earlier tick, a loaded game).
   */
  forget(): void {
    this.offStart.clear();
    this.lastPoint.clear();
  }

  /** Each member's target for a view. */
  targets(view: RtView): MemberTarget[] {
    this.members = view.members.map((m) => m.id);
    return view.members.map((m, mi) => this.targetOf(view, m, mi));
  }

  /** Which stations of the building ground someone works at in the view (two places at each, by member, as art/family.ts `siteBusy`). */
  busy(view: RtView, out: { hew: boolean[]; boil: boolean[] }): SiteBusy {
    out.hew.length = STATIONS;
    out.boil.length = STATIONS;
    out.hew.fill(false);
    out.boil.fill(false);
    const joinPlaces = this.site?.spots.some((p) => p.doing === 'join' && p.slot >= 0) ?? false;
    view.members.forEach((m, mi) => {
      const at = this.placeOf(m);
      if (at === null || !(at === this.map.ark || (this.map.arkFootprint ?? []).includes(at))) return;
      const station = Math.floor(mi / 2);
      if (station >= STATIONS) return;
      if (m.doing === 'hew' || (m.doing === 'join' && !joinPlaces)) out.hew[station] = true;
      if (m.doing === 'boil_tar') out.boil[station] = true;
    });
    return out;
  }

  /** The place a member is at: the view's place, or the first hex of a stretch not yet begun. */
  private placeOf(m: RtViewMember): number | null {
    if (m.place !== null) return m.place;
    if (!m.heading) return null;
    const c = rt.centreOf(m.heading.from);
    return c.x === m.point.x && c.y === m.point.y ? m.heading.from : null;
  }

  private targetOf(view: RtView, m: RtViewMember, mi: number): MemberTarget {
    const at = this.placeOf(m);
    const picture = DOING_PICTURES[m.doing];
    // Walking with the load's carrying, or pulling a log or a sledge on a rope (art/rt-family.ts `walkMoveOf`, step 25c).
    const walkMove = walkMoveOf(m, view);
    if (at === null) {
      const p = sceneOfMm(m.point);
      let dx = 0;
      let dy = 0;
      let way: WayLine | null = null;
      let along = 0;
      if (m.heading) {
        // Every walk the engine tells is straight: a stretch of a way and a line across a zone from the
        // centre of `from` to the centre of `to`; leaving a line (step 22e, `from` = `to`), from where
        // the member stood on it to the middle of the land under that point (kept from the first view
        // of that walk). The figure is drawn at the engine's point on it (`wayOf`).
        let a: { x: number; z: number };
        let key: string;
        if (m.heading.from === m.heading.to) {
          let start = this.offStart.get(m.id);
          if (!start || start.hex !== m.heading.from) {
            start = { hex: m.heading.from, x: m.point.x, y: m.point.y };
            this.offStart.set(m.id, start);
          }
          a = sceneOfMm(start);
          key = `${start.x},${start.y}~${m.heading.to}`;
        } else {
          this.offStart.delete(m.id);
          a = sceneOfMm(rt.centreOf(m.heading.from));
          key = `${m.heading.from}>${m.heading.to}`;
        }
        const b = sceneOfMm(rt.centreOf(m.heading.to));
        const d = Math.hypot(b.x - a.x, b.z - a.z);
        if (d > 1e-9) {
          dx = (b.x - a.x) / d;
          dy = (b.z - a.z) / d;
        }
        way = this.wayFor(key, a.x, a.z, b.x, b.z);
        // How far along the walk the engine's point is (it lies on the line, to a millimetre), drawn
        // slower through the approach to a cut end, never standing (`approachAlong`).
        along = approachAlong(way, (p.x - a.x) * dx + (p.z - a.z) * dy);
      } else {
        // A straight walk inside a zone (decision 193): the direction from the points.
        const last = this.lastPoint.get(m.id);
        if (last) {
          const d = Math.hypot(p.x - last.x, p.z - last.y);
          if (d > 1e-9) {
            dx = (p.x - last.x) / d;
            dy = (p.z - last.y) / d;
          } else {
            dx = last.dx;
            dy = last.dy;
          }
        }
      }
      this.lastPoint.set(m.id, { x: p.x, y: p.z, dx, dy });
      const held = !picture.way || m.why === 'cut_off';
      return { key: m.id, index: mi, onWay: true, x: p.x, y: p.z, dx, dy, way, along, rotation: Math.atan2(dx, dy), move: held ? 'stand' : walkMove, walkMove, route: null, held, phase: (mi * 0.137) % 1 };
    }
    this.lastPoint.delete(m.id);
    this.offStart.delete(m.id);
    const place = this.placeFor(view, m, mi, at, picture.way ? STAND : picture.place);
    return { key: m.id, index: mi, onWay: false, x: place.x, y: place.y, dx: 0, dy: 0, way: null, along: 0, rotation: place.rotation, move: place.move, walkMove, route: place.route, held: false, phase: place.phase };
  }

  /** A member's place at hex `at` for a picture. */
  private placeFor(view: RtView, m: RtViewMember, mi: number, at: number, picture: PlacePicture): { x: number; y: number; rotation: number; move: MotionMove; route: FigurePlace['route']; phase: number } {
    // At home every place is on open ground of the yard, clear of the houses as drawn (rt-home.ts).
    if (at === this.map.home) {
      const home = this.homePlace(view, m, mi, picture);
      if (home) return home;
    }
    let show: Doing = picture.kind === 'work' ? picture.show : 'stay';
    // Storing at the ark: to and fro with the sack at the entrance (or where the stores are laid down until it stands).
    if (picture.kind === 'work' && show === 'store' && this.onSite(at)) {
      const storers = view.members.filter((o) => o.doing === 'store' && o.place !== null && this.onSite(o.place)).map((o) => o.id);
      const route = this.storeRoute(Math.max(0, storers.indexOf(m.id)));
      const a = route?.[0];
      const b = route?.[1];
      if (route && a && b) return { x: a.x, y: a.y, rotation: Math.atan2(b.x - a.x, b.y - a.y), move: 'carry', route, phase: (mi * 0.137) % 1 };
    }
    // On a field a member who stands stands at its edge, where a farmer works, never on its rows.
    if (show === 'stay' && this.isShown(at) && this.map.hexes[at]?.terrain === 'field') show = 'farm';
    const own = this.placesAtHex(at)[mi];
    const p = own?.get(show) ?? own?.get('stay');
    if (!p) {
      const c = sceneOfMm(rt.centreOf(at));
      return { x: c.x, y: c.z, rotation: 0, move: 'stand', route: null, phase: 0 };
    }
    // Hewing at the log's end, looking along it, and gathering at the tar's edge (rt-spots.ts), facing the work.
    if (picture.kind === 'work' && (show === 'hew' || show === 'join') && this.site && this.onSite(at)) {
      const h = hewSpot(this.site, p.x, p.y);
      if (h) return { x: h.x, y: h.y, rotation: h.rotation, move: picture.move, route: null, phase: p.phase };
    }
    if (picture.kind === 'work' && show === 'gather_tar' && this.isShown(at)) {
      const gatherers = view.members.filter((o) => o.doing === 'gather_tar' && o.place === at).map((o) => o.id);
      const t = tarSpot(this.map, at, Math.max(0, gatherers.indexOf(m.id)));
      if (t) return { x: t.x, y: t.y, rotation: t.rotation, move: picture.move, route: null, phase: p.phase };
    }
    // Resting at home: seated at one's own place in the yard, the two ways of sitting by turns.
    if (picture.kind === 'rest' || picture.kind === 'seat') return { x: p.x, y: p.y, rotation: p.rotation, move: mi % 2 === 0 ? 'sit_a' : 'sit_b', route: null, phase: p.phase };
    // The movement of the doing (a member who stands at a farmer's place stands); the carrier's to and fro only while storing.
    const move = picture.kind === 'work' ? picture.move : p.move;
    return { x: p.x, y: p.y, rotation: p.rotation, move, route: move === 'carry' ? p.route : null, phase: p.phase };
  }

  /**
   * A member's place at home (rt-home.ts): at ease in twos and threes along the house's walls (standing
   * when staying, seated when resting), in the ring when the family has come together (the talk's ring
   * of four: the two couples of the disagreement), to and fro along the store's front when storing.
   */
  private homePlace(view: RtView, m: RtViewMember, mi: number, picture: PlacePicture): { x: number; y: number; rotation: number; move: MotionMove; route: FigurePlace['route']; phase: number } | null {
    const phase = (mi * 0.137) % 1;
    if (picture.kind === 'seat') {
      const d = view.disagreement;
      const couples: MemberId[] | null = d ? [d.a, `${d.a}_wife`, d.b, `${d.b}_wife`] : null;
      const ring = ringOf(picture.ring, this.members, couples);
      const k = ring.indexOf(m.id);
      if (k >= 0) {
        const s = ringSeat(this.map, m.id, mi, k, ring.length);
        return { x: s.x, y: s.y, rotation: s.rotation, move: s.move, route: null, phase: s.phase };
      }
      // Not one of the ring: at ease in the yard.
      const s = homeYard(this.map, mi);
      return { x: s.x, y: s.y, rotation: s.rotation, move: 'stand', route: null, phase };
    }
    if (picture.kind === 'rest') {
      const s = homeYard(this.map, mi);
      return { x: s.x, y: s.y, rotation: s.rotation, move: mi % 2 === 0 ? 'sit_a' : 'sit_b', route: null, phase };
    }
    if (picture.show === 'store') {
      const storers = view.members.filter((o) => o.doing === 'store' && o.place === this.map.home).map((o) => o.id);
      const route = storeRoute(this.map, Math.max(0, storers.indexOf(m.id)));
      const a = route[0];
      const b = route[1];
      if (a && b) return { x: a.x, y: a.y, rotation: Math.atan2(b.x - a.x, b.y - a.y), move: 'carry', route, phase };
    }
    if (picture.show === 'stay') {
      const s = homeYard(this.map, mi);
      return { x: s.x, y: s.y, rotation: s.rotation, move: 'stand', route: null, phase };
    }
    return null;
  }

  /** Whether a hex is the building ground (the ark's hex or its footprint). */
  private onSite(hex: number): boolean {
    return hex === this.map.ark || (this.map.arkFootprint ?? []).includes(hex);
  }

  /** The places of every member at a hex, worked out again only when what they read there changed. */
  private placesAtHex(hex: number): Map<Doing, FigurePlace>[] {
    const ground = this.ground;
    if (!ground) return [];
    let t = this.tables.get(hex);
    if (t && t.ground === ground) return t.places;
    const key = this.tableKey(ground, hex);
    if (t && t.key === key) {
      t.ground = ground;
      return t.places;
    }
    this.counts.tables++;
    t = { key, ground, places: placesAt(this.map, ground, this.members, hex, rtKindsAt(this.map, hex), this.shown) };
    this.tables.set(hex, t);
    return t.places;
  }

  /** Everything the places at a hex read of the ground, as one key. */
  private tableKey(ground: GroundView, hex: number): string {
    const map = this.map;
    const parts: string[] = [this.members.join(','), shownKey(map, ground, hex)];
    for (const n of neighbours(hex)) parts.push(String(ground.explored[n] ?? 0));
    const pile = ground.piles.find((p) => p.hex === hex);
    if (pile) {
      const l = pileLayout(map, hex, pile.logs, pile.rawTar);
      parts.push(`p${l.logs ? 1 : 0},${l.tar ? l.tar.lumps.length : 0}`);
    }
    // A field's piece here or beside (it reaches over) as the plots give it for the land shown.
    // Its version and its weight exactly (`plotAt` reads the weight, which may move by less than the version tells).
    for (const n of [hex, ...neighbours(hex)]) if (n >= 0 && map.hexes[n]?.terrain === 'field') parts.push(`f${n}:${pieceVersion(map, n)}:${pieceWeight(map, n)}`);
    const h = map.hexes[hex];
    if (h?.terrain === 'forest') {
      const logs = ground.timber.find((t) => t.hex === hex)?.logs ?? 0;
      parts.push(`t${timberLevel(logs / (h.fullTimber || 1))}`);
    }
    if (hex === map.ark || (map.arkFootprint ?? []).includes(hex)) parts.push(this.siteKeyNow);
    return parts.join('|');
  }

  /**
   * The rounds a figure keeps clear of on a hex and its neighbours, together (none at home: the houses
   * there are kept clear of by their own footprints), sorted into a grid of BLOCK_CELL so that a point
   * asks only those that may reach it.
   */
  private nearOf(hex: number): Near {
    const hit = this.nearBlocks.get(hex);
    if (hit && hit.site === this.site) return hit;
    const list = [hex, ...neighbours(hex)].flatMap((n) => this.blocksAt(n));
    const cells = new Map<number, { x: number; y: number; r: number }[]>();
    for (const b of list) {
      // Each round in every cell it reaches, widened by the most a search pads it.
      const r = b.r + SEARCH_PAD;
      for (let i = Math.floor((b.x - r) / BLOCK_CELL); i <= Math.floor((b.x + r) / BLOCK_CELL); i++) {
        for (let j = Math.floor((b.y - r) / BLOCK_CELL); j <= Math.floor((b.y + r) / BLOCK_CELL); j++) {
          const key = (i + 4096) * 16384 + (j + 4096);
          let at = cells.get(key);
          if (!at) cells.set(key, (at = []));
          at.push(b);
        }
      }
    }
    const near: Near = { site: this.site, list, cells };
    this.nearBlocks.set(hex, near);
    return near;
  }
  private readonly nearBlocks = new Map<number, Near>();

  /** Whether tar or a field's soil can lie on a hex: a tar pit, a field, or a hex beside a field. */
  private soilNear(hex: number): boolean {
    let v = this.soil[hex];
    if (v === undefined) {
      const kind = (h: number): string | undefined => (this.isShown(h) ? this.map.hexes[h]?.terrain : undefined);
      v = kind(hex) === 'tarpit' || kind(hex) === 'field' || neighbours(hex).some((n) => kind(n) === 'field' || kind(n) === 'tarpit');
      this.soil[hex] = v;
    }
    return v;
  }
  private readonly soil: (boolean | undefined)[] = [];

  private blocksAt(hex: number): readonly { x: number; y: number; r: number }[] {
    if (hex === this.map.home || hex < 0 || !this.isShown(hex)) return [];
    const hit = this.blocks.get(hex);
    if (hit && hit.site === this.site) return hit.list;
    // A hewing trestle as rounds along its log (rt-spots.ts): its hewers stand beside it.
    const list = this.site ? (this.onSite(hex) ? trestleBlocks(this.site, figureBlocks(this.map, hex, this.site)) : figureBlocks(this.map, hex, this.site)) : [];
    this.blocks.set(hex, { site: this.site, list });
    return list;
  }

  /**
   * The walk drawn for a stretch of a way (from hex centre to hex centre): `wayFor` with its key.
   */
  wayOf(from: number, to: number): WayLine {
    const a = sceneOfMm(rt.centreOf(from));
    const b = sceneOfMm(rt.centreOf(to));
    return this.wayFor(`${from}>${to}`, a.x, a.z, b.x, b.z);
  }

  /**
   * The walk drawn for a straight walk of the engine from (ax, ay) to (bx, by), kept by `key`: the
   * engine's line itself, cut back at either end to the last open point (a way's end at home lies in a
   * house, at a field in its rows: the figure waits there while the engine's point is inside), and
   * stepped aside where it passes through something in between (`waySteps`). Never a second route.
   */
  wayFor(key: string, ax: number, ay: number, bx: number, by: number): WayLine {
    const hit = this.ways.get(key);
    if (hit) return hit;
    this.counts.waysNow++;
    return drain(this.waySteps(key, ax, ay, bx, by));
  }

  /**
   * The stretches sought ahead (`warm`): for which ground, the network of ways and the hexes they lead
   * to, the list of stretches and how far down it the search has come, and the search in hand.
   */
  private warming: {
    ground: GroundView;
    net: RtNetwork;
    aims: string;
    list: (readonly [number, number])[];
    at: number;
    search: { key: string; steps: Generator<void, WayLine, void> } | null;
  } | null = null;

  /**
   * Between views (step 25b, round 2): the lines of the stretches the family is likely to walk next are
   * sought ahead, in slices of about `budgetMs`, so that a view seldom has to seek one. First the
   * stretch each walker takes after the one they are on (towards home, and towards each aim), then
   * every stretch of the ways (rules section 3: the network from home) from home to each hex a member
   * is at, works in or walks to, to the ark, the household's fields, the piles and the timber, both
   * ways, those nearest home first. A walk worked out ahead is the walk `wayFor` would work out in a view
   * (the same steps on the same kept costs, `waySteps`); one in hand is dropped, never kept, when the
   * ground changes before it is whole. Returns whether nothing is left to seek.
   */
  warm(view: RtView, budgetMs: number, now: () => number = () => performance.now()): boolean {
    const ground = this.ground;
    if (!ground) return true;
    const aims = this.aimsOf(view);
    const key = aims.join(',');
    let w = this.warming;
    if (!w || w.ground !== ground) {
      const net = rt.buildNetwork(view.explored, view.regions);
      w = this.warming = { ground, net, aims: key, list: this.stretchesTo(net, aims), at: 0, search: null };
    } else if (w.aims !== key) {
      w.aims = key;
      w.list = this.stretchesTo(w.net, aims);
      w.at = 0;
    }
    this.clock = now;
    this.deadline = now() + budgetMs;
    try {
      for (;;) {
        if (!w.search) {
          const next = this.nextOf(view, w.net, aims).find((k) => !this.ways.has(k)) ?? this.listed(w);
          if (next === null) return true;
          const [a, b] = next.split('>').map(Number) as [number, number];
          const pa = sceneOfMm(rt.centreOf(a));
          const pb = sceneOfMm(rt.centreOf(b));
          w.search = { key: next, steps: this.waySteps(next, pa.x, pa.z, pb.x, pb.z) };
        }
        if (!w.search.steps.next().done) return false;
        w.search = null;
        this.counts.waysAhead++;
        if (this.pause()) return false;
      }
    } finally {
      this.deadline = Infinity;
    }
  }

  /**
   * For the tests: every line kept (sought ahead or in a view) sought again, on the same kept costs, as
   * `wayOf` would seek it now; the stretches whose line differs. A line kept must never differ: it was
   * sought on the ground as it is (the lines of land or a building ground that changed are dropped).
   */
  checkWays(): { checked: number; differ: string[] } {
    const differ: string[] = [];
    let checked = 0;
    for (const [key, kept] of [...this.ways]) {
      const read = this.reads.get(key);
      if (!read) continue;
      this.ways.delete(key);
      const fresh = drain(this.waySteps(key, read.ax, read.ay, read.bx, read.by));
      this.counts.ways--;
      this.ways.set(key, kept);
      this.reads.set(key, read);
      checked++;
      const sameSide = (fresh.side?.length ?? 0) === (kept.side?.length ?? 0) && (fresh.side ?? []).every((v, i) => v === kept.side?.[i]);
      const same = fresh.key === kept.key && fresh.s0 === kept.s0 && fresh.s1 === kept.s1 && fresh.path.xs.length === kept.path.xs.length && fresh.path.xs.every((x, i) => x === kept.path.xs[i] && fresh.path.ys[i] === kept.path.ys[i]) && fresh.room.every((r, i) => r === kept.room[i]) && fresh.room.length === kept.room.length && sameSide;
      if (!same) differ.push(key);
    }
    return { checked, differ };
  }

  /** For the tests: every walk kept now, by its key. */
  keptWays(): ReadonlyMap<string, WayLine> {
    return this.ways;
  }

  /** The next stretch down the list of `warm` that has no line yet, or null. */
  private listed(w: { list: (readonly [number, number])[]; at: number }): string | null {
    while (w.at < w.list.length) {
      const [a, b] = w.list[w.at++] as readonly [number, number];
      const k = `${a}>${b}`;
      if (!this.ways.has(k)) return k;
    }
    return null;
  }

  /** The hexes the family is likely to walk to next (`warm`), in order. */
  private aimsOf(view: RtView): number[] {
    const aims = new Set<number>([this.map.ark]);
    for (const m of view.members) {
      if (m.place !== null) aims.add(m.place);
      if (m.heading) aims.add(m.heading.to);
      if (m.zone) aims.add(rt.hexAt(m.zone));
      if (m.order?.settlement != null) aims.add(m.order.settlement);
    }
    for (const f of view.fields) if (f.household) aims.add(f.hex);
    for (const p of view.piles) aims.add(p.hex);
    for (const t of view.timber) aims.add(t.hex);
    return [...aims].filter((h) => h >= 0 && h < this.map.hexes.length).sort((a, b) => a - b);
  }

  /** The stretch each walker may take after the one they are on: towards home, and towards each aim. */
  private nextOf(view: RtView, net: RtNetwork, aims: readonly number[]): string[] {
    const out: string[] = [];
    for (const m of view.members) {
      if (!m.heading) continue;
      const to = m.heading.to;
      const home = net.prev[to] ?? -1;
      if (home >= 0) out.push(`${to}>${home}`);
      for (const aim of aims) {
        const way = rt.wayBetween(net, to, aim);
        if (way && way.length > 1) out.push(`${to}>${way[1] as number}`);
      }
    }
    return out;
  }

  /** Every stretch from home to each aim, both ways, nearest home first. */
  private stretchesTo(net: RtNetwork, aims: readonly number[]): (readonly [number, number])[] {
    const byDepth: (readonly [number, number])[][] = [];
    const seen = new Set<string>();
    for (const aim of aims) {
      const way = rt.wayHome(net, aim);
      if (!way) continue;
      // From home outwards: depth d is the stretch between the d-th and (d+1)-th hex from home.
      const out = [...way].reverse();
      for (let d = 0; d + 1 < out.length; d++) {
        const a = out[d] as number;
        const b = out[d + 1] as number;
        for (const [p, q] of [
          [a, b],
          [b, a],
        ] as const) {
          const k = `${p}>${q}`;
          if (seen.has(k)) continue;
          seen.add(k);
          (byDepth[d] ??= []).push([p, q]);
        }
      }
    }
    return byDepth.flatMap((l) => l ?? []);
  }

  /**
   * `wayFor` in steps, so that a walk can be worked out ahead in short slices of idle time (`warm`). The
   * walk is kept when it is whole, with the box of all the land it read (`reads`), so that it is dropped
   * when anything there changes.
   *
   * The sidestep (CONTRIBUTING section 4, "The map is alive": the drawn way follows the engine's walk):
   * along the line, at every `ROOM_STEP`, the least distance to either side at which a figure stands on
   * open land (`blockedAt`); the stretches of the line that pass through something are grouped where
   * their sidesteps would meet, and each group steps aside to the one side where it has to go least far.
   * The sidestep is the smallest that clears every point and changes by no more than `SIDE_SLOPE` for
   * each unit walked: it grows before the obstacle and shrinks after it, continuous in the engine's
   * progress, and never switches sides between two points of the line.
   */
  private *waySteps(key: string, ax: number, ay: number, bx: number, by: number): Generator<void, WayLine, void> {
    // Every point this walk reads widens its box.
    const read = { x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) };
    const saw = (x: number, y: number): void => {
      if (x < read.x0) read.x0 = x;
      if (x > read.x1) read.x1 = x;
      if (y < read.y0) read.y0 = y;
      if (y > read.y1) read.y1 = y;
    };
    // The costs kept per point of the search grid (a person keeps a little wider of a house, the hull or
    // a thing that stands there: `SEARCH_PAD`), so that a walk is worked out from what is kept.
    const kept: Cost = (x, y) => (saw(x, y), this.costFn(x, y));
    const path = pathOf([
      { x: ax, y: ay },
      { x: bx, y: by },
    ]);
    const length = path.length;
    const ux = length > 0 ? (bx - ax) / length : 0;
    const uy = length > 0 ? (by - ay) / length : 0;
    // The right of the line (as rt-motion.ts lays a lane): (−uy, ux).
    const n = Math.max(1, Math.ceil(length / ROOM_STEP));
    const sAt = (k: number): number => Math.min(length, k * ROOM_STEP);
    const blocked = (x: number, y: number): boolean => kept(x, y) >= WALLED;
    const pointOn = (k: number, off: number): { x: number; y: number } => ({ x: ax + ux * sAt(k) - uy * off, y: ay + uy * sAt(k) + ux * off });
    const onLine = new Uint8Array(n + 1);
    for (let k = 0; k <= n; k++) {
      const p = pointOn(k, 0);
      onLine[k] = blocked(p.x, p.y) ? 1 : 0;
      if (this.pause()) yield;
    }
    // The ends cut back to the last open point; where no point of the line is open, all of it steps aside.
    let k0 = 0;
    while (k0 <= n && onLine[k0]) k0++;
    let k1 = n;
    while (k1 >= 0 && onLine[k1]) k1--;
    if (k0 > k1) {
      k0 = 0;
      k1 = n;
    }
    // The least sidestep to one side at point k from `from` outwards (Infinity beyond SIDE_MOST).
    const least = (k: number, sign: number, from: number): number => {
      for (let o = from; o <= SIDE_MOST + 1e-9; o += SIDE_PROBE) {
        const p = pointOn(k, sign * o);
        if (!blocked(p.x, p.y)) return o;
      }
      return Infinity;
    };
    const side = new Float32Array(n + 1);
    // The runs of the line between its ends that pass through something.
    const runs: { a: number; b: number }[] = [];
    for (let k = k0; k <= k1; k++) {
      if (!onLine[k]) continue;
      const last = runs[runs.length - 1];
      if (last && last.b === k - 1) last.b = k;
      else runs.push({ a: k, b: k });
    }
    // Each run's least sidestep to either side, the larger of its points: what decides the side and the groups.
    // The least sidestep from the line itself, each side, worked out once per point.
    const fromLine = [new Float32Array(n + 1).fill(-1), new Float32Array(n + 1).fill(-1)] as const;
    const leastFromLine = (k: number, sign: number): number => {
      const kept = fromLine[sign > 0 ? 0 : 1];
      let v = kept[k] as number;
      if (v < 0) {
        v = least(k, sign, SIDE_PROBE);
        kept[k] = v;
      }
      return v;
    };
    const need = (run: { a: number; b: number }, sign: number): number => {
      let most = 0;
      for (let k = run.a; k <= run.b; k++) most = Math.max(most, leastFromLine(k, sign));
      return most;
    };
    // Each point's least sidestep each side first, pausing after each (a search sought ahead keeps its
    // slice: a long run's points each probe up to SIDE_MOST out), then each run's from what is kept.
    for (const r of runs) {
      for (let k = r.a; k <= r.b; k++) {
        leastFromLine(k, 1);
        leastFromLine(k, -1);
        if (this.pause()) yield;
      }
    }
    const sized = runs.map((r) => ({ ...r, right: need(r, 1), left: need(r, -1) }));
    // Runs whose sidesteps would meet are one group, which steps aside to one side.
    const groups: (typeof sized)[] = [];
    for (const r of sized) {
      const g = groups[groups.length - 1];
      const prev = g?.[g.length - 1];
      const reach = (x: (typeof sized)[number]): number => Math.min(x.right, x.left, SIDE_MOST) / SIDE_SLOPE;
      if (g && prev && (r.a - prev.b) * ROOM_STEP <= reach(prev) + reach(r) + ROOM_STEP) g.push(r);
      else groups.push([r]);
    }
    const profile = new Float32Array(n + 1);
    for (const g of groups) {
      const right = Math.max(...g.map((r) => r.right));
      const left = Math.max(...g.map((r) => r.left));
      const sign = right <= left ? 1 : -1;
      // The least sidestep wanted at each point of the group's runs, then raised until every point it
      // reaches stands on open land (a sidestep that grows towards a run may meet something else).
      const want = new Float32Array(n + 1);
      for (const r of g) for (let k = r.a; k <= r.b; k++) want[k] = Math.min(SIDE_MOST, leastFromLine(k, sign));
      for (let round = 0; round < SIDE_ROUNDS; round++) {
        slopeUp(want, profile, k0, k1);
        let raised = false;
        for (let k = k0; k <= k1; k++) {
          const o = profile[k] as number;
          if (o <= 0) continue;
          const p = pointOn(k, sign * o);
          if (this.pause()) yield;
          if (!blocked(p.x, p.y)) continue;
          const more = least(k, sign, o);
          if (!Number.isFinite(more) || more <= (want[k] as number)) continue;
          want[k] = more;
          raised = true;
        }
        if (!raised) break;
      }
      for (let k = k0; k <= k1; k++) if ((profile[k] as number) > 0) side[k] = (side[k] as number) + sign * (profile[k] as number);
    }
    // Beyond the open ends (never walked: the figure stays between them) the sidestep holds at the end's.
    side.fill(side[k0] as number, 0, k0);
    side.fill(side[k1] as number, k1 + 1);
    const s0 = sAt(k0);
    const s1 = sAt(k1);
    const room = yield* this.roomOf(kept, path, side, s0, s1);
    const before = this.ways.get(key);
    if (before) return before;
    // A point read stands for the land of the grid's cell round it and for what it reads beside it (a
    // house's or a thing's round, the plots): the box is widened by a cell and the widest such reach.
    const pad = PATH_CELL + SEARCH_PAD;
    const box = { x0: read.x0 - pad, y0: read.y0 - pad, x1: read.x1 + pad, y1: read.y1 + pad, ax, ay, bx, by };
    const way: WayLine = { key: `${key}|${this.nearSite(box.x0, box.y0, box.x1, box.y1) ? this.waysFor : ''}`, path, s0, s1, side, room };
    this.counts.ways++;
    this.ways.set(key, way);
    this.reads.set(key, box);
    return way;
  }
  /** The box of the land each kept line read (`waySteps`), by its stretch. */
  private readonly reads = new Map<string, { x0: number; y0: number; x1: number; y1: number; ax: number; ay: number; bx: number; by: number }>();

  /** The building ground changed: the lines that read land near it are sought again, the others stay; the costs near it are asked anew. */
  private siteChanged(): void {
    for (const [k, r] of this.reads) {
      if (!this.nearSite(r.x0, r.y0, r.x1, r.y1)) continue;
      this.ways.delete(k);
      this.reads.delete(k);
    }
    this.knownSite.clear();
    this.blocks.clear();
    this.nearBlocks.clear();
    this.waysFor = `${this.siteKeyNow}|${this.hull ? `${this.hull.x0},${this.hull.x1}` : 0}`;
  }

  /**
   * How far to the right of a walk (stepped aside) the land is open, at every ROOM_STEP from `s0` to
   * `s1` (rt-motion.ts `WayLine.room`), as the search sees it (its cost per point of its grid, kept;
   * what a person keeps off is a little wider there, `SEARCH_PAD`).
   */
  private *roomOf(cost: Cost, path: Path, side: Float32Array, s0: number, s1: number): Generator<void, Float32Array, void> {
    const n = Math.max(1, Math.ceil((s1 - s0) / ROOM_STEP) + 1);
    const room = new Float32Array(n);
    const at = { x: 0, y: 0, dx: 0, dy: 0 };
    const way = { key: '', path, s0, s1, side, room };
    for (let k = 0; k < n; k++) {
      const s = Math.min(s1, s0 + k * ROOM_STEP);
      directionAt(path, s, TURN_HALF, at);
      const o = sideAt(way, s);
      let r = 0;
      while (r < ROOM_MOST && cost(at.x - at.dy * (o + r + ROOM_STEP / 2), at.y + at.dx * (o + r + ROOM_STEP / 2)) <= 1) r += ROOM_STEP / 2;
      room[k] = r;
      if (this.pause()) yield;
    }
    return room;
  }

  /** Until when `warm` may work (Infinity: a view's search, never paused), on its clock. */
  private deadline = Infinity;
  private clock: () => number = () => performance.now();
  /** Whether a search sought ahead pauses: its slice of idle time is used up. */
  private readonly pause = (): boolean => this.deadline !== Infinity && this.clock() >= this.deadline;

  /** Whether the straight line between two points is open land. */
  openLine(ax: number, ay: number, bx: number, by: number): boolean {
    return openLine(this.costFn, ax, ay, bx, by, PATH_CELL / 2);
  }

  /**
   * What a step at a point costs a walking figure (rt-paths.ts `Cost`): 1 on open land; much more in a
   * house, in the hull or in the round of a thing that stands (settlements, the building ground's gear);
   * high in tar and on a field's rows; a little more on a bank between two pieces of a field.
   */
  cost(x: number, y: number): number {
    return this.costAt(x, y, 0);
  }

  /** `cost` with houses, the hull and the rounds of things that stand widened by `pad` (for the search). */
  private costAt(x: number, y: number, pad: number): number {
    for (const f of this.houses) if (inFootprint(f, x, y, WALL_KEEP + pad)) return COST_BUILT;
    const hull = this.hull;
    if (hull && x > hull.x0 - pad && x < hull.x1 + pad && y > hull.y0 - pad && y < hull.y1 + pad) return COST_BUILT;
    const hex = hexIndexAt(this.map, x, y);
    if (hex < 0) return COST_BUILT;
    // Hidden land is open land to a walking figure: nothing on it is read.
    if (!this.isShown(hex)) return 1;
    const cell = this.nearOf(hex).cells.get((Math.floor(x / BLOCK_CELL) + 4096) * 16384 + (Math.floor(y / BLOCK_CELL) + 4096));
    if (cell) for (const b of cell) if (Math.hypot(x - b.x, y - b.y) < b.r + pad) return COST_BUILT;
    // Tar lies on a tar pit; a field's pieces on a field and the land beside it (they reach over).
    const terrain = this.map.hexes[hex]?.terrain;
    if (terrain === 'tarpit') {
      sampleGround(groundModel(this.map), x, y, 64, this.sample);
      if (this.sample.mat === MAT.tar) return COST_ROWS;
    }
    if (!this.soilNear(hex)) return 1;
    const rows = onRows(this.map, x, y, pad / 2);
    return rows === 'rows' ? COST_ROWS : rows === 'bank' ? COST_BANK : 1;
  }
}

/**
 * Where a point lies on a field: on its rows (`rows`: where a person does not walk), on a bank between
 * two pieces (`bank`: crossed, not walked along), or on open land, a piece's bound or its headland
 * (null). As art/placement.ts `onFieldEdge` reads it; the one place this module reads the field's pieces.
 */
/** The land the plots count as open land, as a hidden hex is (art/plots.ts `kindOf`). */
const OPEN_KINDS: ReadonlySet<string> = new Set(['plain', 'hill', 'forest']);

/** How far from a hex's centre its land reaches, scene units (a hex is one unit across its flats; its corners lie 0.58 out). */
const HEX_REACH = 0.6;

/** Whether two boxes overlap. */
function overlaps(a: { x0: number; y0: number; x1: number; y1: number }, b: { x0: number; y0: number; x1: number; y1: number }): boolean {
  return a.x1 >= b.x0 && a.x0 <= b.x1 && a.y1 >= b.y0 && a.y0 <= b.y1;
}

/**
 * How many rings round a field whose weight moved hold points whose answer of `plotAt` may move with
 * it: a point is bent by less than a hex (art/plots.ts `plotWarp`), and its answer reads the fields
 * within two steps of the bent point (`AROUND`) and their weights; one ring more for safety.
 */
const WEIGHT_READ = 4;

/** The hexes within `rings` rings of any of `from`. */
function ringsOf(from: readonly number[], rings: number): Set<number> {
  const out = new Set<number>(from);
  let front = [...from];
  for (let r = 0; r < rings && front.length > 0; r++) {
    const grown: number[] = [];
    for (const k of front) {
      for (const n of neighbours(k)) {
        if (n < 0 || out.has(n)) continue;
        out.add(n);
        grown.push(n);
      }
    }
    front = grown;
  }
  return out;
}

function onRows(map: GameMap, x: number, y: number, pad = 0): 'rows' | 'bank' | null {
  if (!plotAt(map, x, y, rowPoint)) return null;
  if (rowPoint.edge >= rowPoint.bound + HEADLAND - pad) return 'rows';
  return onFieldEdge(map, x, y) ? null : 'bank';
}
const rowPoint = newPlotPoint();


/**
 * The smallest profile at or above `want` between k0 and k1 whose change from one point to the next is
 * at most SIDE_SLOPE × ROOM_STEP (a forward and a backward pass), into `out` (0 elsewhere).
 */
function slopeUp(want: Float32Array, out: Float32Array, k0: number, k1: number): void {
  const d = SIDE_SLOPE * ROOM_STEP;
  out.fill(0);
  for (let k = k0; k <= k1; k++) out[k] = Math.max(want[k] as number, k > k0 ? (out[k - 1] as number) - d : 0);
  for (let k = k1 - 1; k >= k0; k--) out[k] = Math.max(out[k] as number, (out[k + 1] as number) - d);
}
