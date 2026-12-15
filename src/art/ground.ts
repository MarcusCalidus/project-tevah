/**
 * The ground model: what lies at any point of the map, its unlit surface colour, its roughness, and
 * the height of the land. Pure functions of world coordinates (see hex.ts: one unit is one hex width,
 * x east, y south), with no canvas and no DOM: the same point always gives the same answer, in every
 * chunk, in the 3D mesh and in tests.
 *
 * No light is baked in: no relief shading, no cast shadows, no highlights, no haze. The 3D scene
 * lights the ground and multiplies these colours.
 *
 * What lies where (the large shapes come from features.ts):
 * 1. Open meadow, with broad drifts of lighter and darker grass, dry and damp patches, bare earth and
 *    stones as flecks.
 * 2. Masses: hill hexes raise one smooth mass each, set off their middle; neighbouring masses join
 *    into ridges and massifs, with rock on the steep sides and scree at the foot. Forest hexes lay a
 *    floor of needles that follows the wood's mass, not the hex outline.
 * 3. The fields as joined plots (plots.ts): one piece per field hex, joined to its neighbours, with
 *    an outline that follows no hex; soil with furrows at the plot's own angle and its crop, and a
 *    low bound of rough grass and stones round it, uneven and with gaps. Furrows fade out before the
 *    bound, so they never meet it, a path or a neighbouring plot's rows.
 *    Features of one hex, kept inside its edges: the trodden yard of home and of a settlement, the
 *    levelled building ground with cut earth at its uphill (north) edge, a tar seep with stained
 *    ground round it.
 * 4. Worn paths from home: trodden earth.
 * 5. The river: a winding bed between banks, a darker channel swinging to the outside of bends, sand
 *    on the inside, wet edges; a ford spreads it wide and shallow over sand.
 *
 * Colours only mix palette colours or move along a palette ramp; no other hue appears.
 */

import type { GameMap, TerrainId } from '../sim/index.ts';
import { bucket, catmullRom, features, nearest, neighbourAt, neighbourList, newNear, RIVER_DRIFT_CENTRE, RIVER_DRIFT_EDGE, RIVER_RUN_OUT } from './features.ts';
import type { Bump, Curve, Features, Near } from './features.ts';
import { hashInts, SALT, Variation } from './hash.ts';
import { DIRECTION_ANGLES, HEX_RADIUS, hexAtWorld, worldCentre } from './hex.ts';
import { fbm, hash2, NOISE } from './noise.ts';
import { boundProfile, BOUND_RISE, newPlotPoint, plotAt, ROWS_EASE, ROWS_FROM } from './plots.ts';
import type { PlotPoint } from './plots.ts';
import { BUILDING_FEATHER, BUILDING_LEVEL, buildingGround, siteTracks, TRACK_EDGE, TRACK_HALF, trackDistance } from './site.ts';
import type { BuildingGround } from './site.ts';

export { buildingGround };
export type { BuildingGround };
import { PALETTE } from './palette.ts';
import type { ColourName, Rgb } from './palette.ts';

// ----- Materials -----

export const MAT = {
  meadow: 0,
  forest: 1,
  hill: 2,
  soil: 3,
  bank: 4,
  clay: 5,
  site: 6,
  cut: 7,
  bed: 8,
  wet: 9,
  sand: 10,
  tar: 11,
  stain: 12,
} as const;
export type Material = (typeof MAT)[keyof typeof MAT];

/** The state of a field's crop as it is shown. */
export type FieldLook = 'bare' | 'sown' | 'growing' | 'ripe';
export const FIELD_LOOKS: readonly FieldLook[] = ['bare', 'sown', 'growing', 'ripe'];

// ----- Shapes, in world units (one hex width) -----

/** Gentle relief everywhere: broad, then finer. */
const RELIEF_BROAD = 0.09;
const RELIEF_FINE = 0.02;
/** Rocky relief on hills, as a share of the hill mass there. */
const HILL_ROCK = 0.09;
/** How high a hill's masses stand, as a share of their summed bumps. */
const HILL_LIFT = 0.6;
/** Where a hill's mass counts as hill ground, and how soft its foot is. */
const HILL_FOOT = 0.38;
const HILL_FOOT_SOFT = 0.14;
/** Where a wood's mass lays a forest floor. */
export const WOOD_FLOOR = 0.34;
/** River: half width, its variation along the river, the wet edge, the sandy bank, the bed's depth, the channel's extra depth. */
export const WATER_HALF = 0.12;
const WATER_HALF_VARY = 0.3;
const WET_EDGE = 0.025;
const BANK = 0.06;
/** Beyond the bank's sand, a fringe of damp, darker grass (world units). */
const DAMP_FRINGE = 0.035;
const RIVER_DEPTH = 0.07;
const CHANNEL_DEPTH = 0.04;
/** A ford: how much wider, and how far along the river the widening reaches. */
const FORD_WIDEN = 0.09;
const FORD_REACH = 0.5;
/** How flat a plot is levelled, and how far round its outline the levelling eases out (world units). */
const FIELD_LEVEL = 0.45;
const FIELD_EASE = [-0.04, 0.05] as const;
/** Next to the plot's bound its soil gives way to its grass over this much (world units); the furrows begin further in (plots.ts ROWS_FROM). */
const SOIL_TUFTS = 0.05;
/** Furrows: spacing in world units, never closer than this many texture pixels. */
const FURROW_SPACING = 0.055;
const FURROW_MIN_PX = 5;
/** Yard of a settlement or home: radius of its trodden patch. */
export const YARD_RADIUS = { settlement: 0.36, home: 0.43 } as const;
/** Worn paths: half width of the trodden middle and of the worn edge; how much they sink. */
const PATH_HALF = 0.007;
const PATH_EDGE = 0.022;
/** The full width of a worn path, its soft edges included (world units). */
export const PATH_WIDTH = 2 * (PATH_HALF + PATH_EDGE);
/** How far a path's worn edge wanders either way of its line (world units, at most). */
export const PATH_WOBBLE = 0.012;
/** How far the river's bank reaches beyond its water on each side (world units). */
export const RIVER_BANK = BANK;
const PATH_SINK = 0.005;
/** Tar seep: centre offset from the hex centre (below and right, away from a figure's head), radii, hollow. */
export const SEEP = { x: 0.06, y: 0.15, rx: 0.27, ry: 0.15, depth: 0.035 } as const;
export const SEEP_SMALL = { x: 0.26, y: -0.14, rx: 0.08, ry: 0.05 } as const;
/** The least roughness of a seep's tar (roughnessOf): a dull sheen that throws no white glint of the sun from any side. */
export const TAR_ROUGHNESS = 0.6;
/** The stain round a seep, as a share of the seep's radii beyond it. */
const STAIN = 0.55;
/** How far a tar pool's skin (the palette's tar over its deepest tone) lightens it at most, and how dark the hollow's earth is spotted with tar at the pool's edge (step 26l: the pool tar black, the hollow earth). */
export const TAR_SKIN = 0.6;
export const STAIN_TAR = 0.15;
/** Stones as flecks: cell size of their grid, the share of cells that hold one, their radius. */
const STONE_CELL = 0.045;
const STONE_SHARE = 0.1;
const STONE_RADIUS = 0.011;
/** Flecks and fine texture are left out below this many pixels (a speck of a pixel reads as a plus sign). */
const MIN_FLECK_PX = 2.5;

/** Furrow spacing in world units at a scale (pixels per hex width). */
export function furrowSpacing(scale: number): number {
  return Math.max(FURROW_SPACING, FURROW_MIN_PX / scale);
}

/** Distance from a hex's middle in hex terms (0.5 on its edges), local world coordinates. */
export function hexDistance(lx: number, ly: number): number {
  const a = Math.abs(lx);
  const b = Math.abs(lx * 0.5 + ly * 0.8660254);
  const c = Math.abs(-lx * 0.5 + ly * 0.8660254);
  return Math.max(a, b, c);
}

// ----- The model of one map -----

export interface GroundModel {
  readonly map: GameMap;
  readonly terrain: readonly TerrainId[];
  readonly f: Features;
}

const models = new WeakMap<GameMap, GroundModel>();

export function groundModel(map: GameMap): GroundModel {
  const cached = models.get(map);
  if (cached) return cached;
  const model: GroundModel = { map, terrain: map.hexes.map((h) => h.terrain), f: features(map) };
  models.set(map, model);
  return model;
}

function clampIndex(model: GroundModel, wx: number, wy: number): number {
  const { col, row } = hexAtWorld(wx, wy);
  const r = Math.min(model.map.rows - 1, Math.max(0, row));
  const c = Math.min(model.map.cols - 1, Math.max(0, col));
  return r * model.map.cols + c;
}

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Sum of smooth bumps (each 1 at its middle, 0 at its rim), optionally weighted by their heights. */
function massAt(bumps: readonly { x: number; y: number; r: number; h: number }[], wx: number, wy: number, weighted: boolean): number {
  let sum = 0;
  for (const b of bumps) {
    const dx = (wx - b.x) / b.r;
    const dy = (wy - b.y) / b.r;
    const d2 = dx * dx + dy * dy;
    if (d2 < 1) {
      const k = 1 - d2;
      sum += k * k * (weighted ? b.h : 1);
    }
  }
  return sum;
}

/** Normalised distance from a seep's middle (1 on its rim), with a ragged, lopsided outline. */
function seepValue(dx: number, dy: number, rx: number, ry: number, wx: number, wy: number): number {
  // A second lobe to the left makes it lopsided: never a round pool.
  const lobe = Math.hypot((dx + rx * 0.6) / (rx * 0.5), (dy - ry * 0.2) / (ry * 0.7));
  const main = Math.hypot(dx / rx, dy / ry);
  return Math.min(main, lobe) + fbm(wx * 6, wy * 6, NOISE.tar, 3) * 0.3;
}

function seepAt(lx: number, ly: number, wx: number, wy: number): { d: number; big: boolean } {
  const big = seepValue(lx - SEEP.x, ly - SEEP.y, SEEP.rx, SEEP.ry, wx, wy);
  const small = seepValue(lx - SEEP_SMALL.x, ly - SEEP_SMALL.y, SEEP_SMALL.rx, SEEP_SMALL.ry, wx, wy);
  return big <= small ? { d: big, big: true } : { d: small, big: false };
}

/** How much of a ford there is at the nearest river point (0–1), measured along the river. */
function fordAt(f: RiverSet, n: Near): number {
  let ford = 0;
  for (const fd of f.fords) if (fd.curve === n.curve) ford = Math.max(ford, 1 - Math.abs(n.s - fd.s) / FORD_REACH);
  return smoothstep(0, 0.6, ford);
}

/** A river's course as the ground reads it: its curves, the segments near each hex, its fords. */
export type RiverSet = Pick<Features, 'river' | 'riverNear' | 'fords'>;

/** Half the river's width at arc length `s` of river `curve`, with a ford's widening. */
export function riverHalfWidth(f: RiverSet, curve: number, s: number): number {
  const n: Near = { d: 0, side: 1, s, k: 0, curve };
  return WATER_HALF * (1 + fbm(s * 1.3, curve * 7.3, NOISE.water, 2) * WATER_HALF_VARY) + FORD_WIDEN * fordAt(f, n);
}

const near: Near = newNear();
const plotHere: PlotPoint = newPlotPoint();

// ----- Height -----

/**
 * The height of the land at world point (wx, wy), in world units (one hex width): continuous across
 * hex borders, for the 3D mesh. Hills rise as joined masses, the river lies in a bed between banks,
 * the tar seeps sit in hollows, the building ground, the yards and the plots are levelled.
 */
export function heightAt(map: GameMap, wx: number, wy: number): number {
  const model = groundModel(map);
  const f = model.f;
  const own = clampIndex(model, wx, wy);
  const terrain = model.terrain[own] as TerrainId;
  const hex = model.map.hexes[own] as { col: number; row: number };
  const c = worldCentre(hex.col, hex.row);
  const lx = wx - c.x;
  const ly = wy - c.y;

  let h = fbm(wx * 1.1, wy * 1.1, NOISE.relief, 3) * RELIEF_BROAD + fbm(wx * 4, wy * 4, NOISE.relief + 3, 2) * RELIEF_FINE;
  const hills = f.hills[own] ?? [];
  if (hills.length > 0) {
    const mass = 1 - Math.exp(-massAt(hills, wx, wy, false) * 1.6);
    const rock = Math.abs(fbm(wx * 3.5, wy * 3.5, NOISE.relief + 5, 4));
    h += massAt(hills, wx, wy, true) * HILL_LIFT + mass * (1 - rock) * HILL_ROCK;
  }

  // A field's piece is levelled, easing out round its outline, with its low bound on it (plots.ts).
  plotAt(model.map, wx, wy, plotHere);
  if (plotHere.edge > FIELD_EASE[0]) h = h * (1 - smoothstep(FIELD_EASE[0], FIELD_EASE[1], plotHere.edge) * FIELD_LEVEL) + BOUND_RISE * boundProfile(plotHere);

  switch (terrain) {
    case 'settlement':
    case 'home': {
      // The yard is levelled; round a settlement the land is eased out a little further, so its pen
      // and tents stand level (still inside the hex, so it joins its neighbours).
      const d = Math.min(1, Math.hypot(lx, ly * 1.1) / (YARD_RADIUS[terrain] * (terrain === 'settlement' ? 1.33 : 1)));
      h *= terrain === 'settlement' ? 0.1 + 0.9 * d * d * d * d : 0.2 + 0.8 * d * d;
      break;
    }
    case 'tarpit': {
      const seep = seepAt(lx, ly, wx, wy);
      h -= SEEP.depth * smoothstep(1.35, 0.55, seep.d) * (seep.big ? 1 : 0.5);
      break;
    }
    default:
      break;
  }

  // The building ground is levelled, and so is the strip the longest ark needs, wherever it reaches
  // (on any hex, so the land stays continuous across the hexes' borders).
  const level = groundLevelShare(map, wx, wy);
  if (level > 0) h = groundHeight(map, wx, wy, h);
  const paths = f.pathNear[own] ?? [];
  if (paths.length > 0) {
    nearest(f.paths, paths, wx, wy, near);
    // Paths are not worn into the levelled building ground.
    h -= PATH_SINK * smoothstep(PATH_HALF + PATH_EDGE, PATH_HALF, near.d) * (1 - level);
  }

  const river = f.riverNear[own] ?? [];
  if (river.length > 0) {
    nearest(f.river, river, wx, wy, near);
    const half = riverHalfWidth(f, near.curve, near.s);
    // The land falls over the bank into the bed; the channel is deepest towards the outside of a bend.
    const low = smoothstep(half + BANK + 0.1, half * 0.7, near.d);
    const x = (near.side * near.d) / half;
    const centre = -Math.max(-1, Math.min(1, near.k * 0.35)) * 0.4;
    const channel = Math.max(0, 1 - Math.abs(x - centre) / (1 + Math.abs(centre)));
    h = h * (1 - low) - RIVER_DEPTH * low - CHANNEL_DEPTH * channel * (1 - fordAt(f, near) * 0.7);
  }
  return h;
}


type Rect = { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number };

/** Signed distance to a rectangle's edge: negative inside, positive outside. */
function rectEdge(r: Rect, wx: number, wy: number): number {
  const out = Math.hypot(Math.max(0, r.x0 - wx, wx - r.x1), Math.max(0, r.y0 - wy, wy - r.y1));
  return out > 0 ? out : -Math.min(wx - r.x0, r.x1 - wx, wy - r.y0, r.y1 - wy);
}

/** Signed distance to the building ground's edge (the rectangle and the ark's strip): negative inside, positive outside. */
function groundEdge(g: BuildingGround, wx: number, wy: number): number {
  return Math.min(rectEdge(g, wx, wy), rectEdge(g.strip, wx, wy));
}

/** How far a point lies outside the building ground (0 inside). */
function outsideGround(g: BuildingGround, wx: number, wy: number): number {
  return Math.max(0, groundEdge(g, wx, wy));
}

// ----- The building ground as painted -----

/** How far inside its rectangle the painted ground's edge lies on average (world units). */
const SITE_IN = 0.03;
/**
 * How far the edge wanders out and in (world units, never quite reached). Every shape the painted
 * ground is joined from wanders by the same amount at the same point, so the joined edge reads as
 * one edge: the hull and the work's pieces lie far enough inside the strip and the kept ground that
 * neither the wander nor a tuft of grass reaches them.
 */
const SITE_OUT = 0.065;
const SITE_INWARD = 0.045;
/** The wander's softness: a wander of this size goes about three quarters of the way out or in. */
const SITE_SOFT = 0.6;
/** How softly the shapes are joined (world units): no corner where two outlines meet. */
const SITE_JOIN = 0.08;
/** Its corners are rounded off with this radius. */
const SITE_CORNER = 0.28;
/** How far beyond the painted edge the grass round it is worn, and how far inside it tufts of grass hold on. */
const SITE_FADE = 0.09;
const SITE_MARGIN = 0.09;
/** Wood chips: their grid, the share of cells near the hewing that hold one, their half length and half width. */
const CHIP_CELL = 0.03;
const CHIP_SHARE = 0.4;
const CHIP_LONG = 0.0088;
const CHIP_WIDE = 0.0032;
/** Below this many pixels a chip's width is not drawn: the hewing shows as a pale scatter instead. */
const CHIP_MIN_PX = 2.2;

/** Signed distance to a rectangle with rounded corners: negative inside. */
function roundRectEdge(r: Rect, radius: number, wx: number, wy: number): number {
  const hx = (r.x1 - r.x0) / 2 - radius;
  const hy = (r.y1 - r.y0) / 2 - radius;
  const qx = Math.abs(wx - (r.x0 + r.x1) / 2) - hx;
  const qy = Math.abs(wy - (r.y0 + r.y1) / 2) - hy;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

/** A cheap test: whether a point lies near enough to the building ground to be painted by it. */
function nearGround(g: BuildingGround, wx: number, wy: number): boolean {
  const m = SITE_FADE + SITE_OUT + 0.1;
  return wx > Math.min(g.x0, g.strip.x0) - m && wx < Math.max(g.x1, g.strip.x1) + m && wy > Math.min(g.y0, g.strip.y0) - m && wy < Math.max(g.y1, g.strip.y1) + m;
}

const strips = new WeakMap<BuildingGround, Rect>();

/**
 * The ark's strip as painted: wider and longer at both ends, so that the widest and longest hull
 * stands on trodden earth with no tuft at its walls however far the edge wanders in (0.08 past the
 * walls and the west end; the east end a little more, to the ark hex's side).
 */
const STRIP_CORNER = 0.06;
function paintedStrip(g: BuildingGround): Rect {
  let r = strips.get(g);
  if (!r) {
    r = { x0: g.strip.x0 - 0.05, x1: g.strip.x1 + 0.07, y0: g.strip.y0 - 0.02, y1: g.strip.y1 + 0.02 };
    strips.set(g, r);
  }
  return r;
}

/**
 * Where the work's piles, trestles, tools and people stand (art/placement.ts `siteLayout`, art/ark.ts
 * `siteWork`), as rounded rectangles with a margin round them: the row of gear along the south edge,
 * wherever the work moves it, and the pile of logs against the north edge east of the middle. The
 * wandering edge is pushed outward round them, so that everything placed stands on trodden earth with
 * no tuft of grass under it (tests/unit/art/people.test.ts holds every fixture to that).
 */
const keeps = new WeakMap<BuildingGround, readonly Rect[]>();
/** How far outside the outermost placed piece the kept ground reaches, and the rounding of its corners. */
const KEEP_CLEAR = 0.065;
const KEEP_CORNER = 0.1;

function siteKeep(g: BuildingGround): readonly Rect[] {
  let k = keeps.get(g);
  if (!k) {
    // The south row: its stacks stand about 0.17 in from the edge, the tools laid by about 0.04 in.
    const south = { x0: g.x0 + 0.15, x1: g.x1 + 0.02, y0: g.y1 - 0.4, y1: g.y1 + KEEP_CLEAR };
    // The north pile, about 0.07 in from the edge, with a pile's length on either side of its places.
    const west = Math.min(g.eastX - 1.0, g.arkEast - 1.0);
    const east = Math.min(Math.max(g.eastX - 1.0, g.arkEast - 1.0), g.eastX - 0.12);
    const north = { x0: west - 0.2, x1: east + 0.2, y0: g.y0 + 0.02 - KEEP_CLEAR, y1: g.y0 + 0.2 };
    k = [south, north];
    keeps.set(g, k);
  }
  return k;
}

/**
 * How far the edge lies in from (positive) or out beyond (negative) its shapes' outlines here: a
 * wander at several sizes, eased so that it never goes past SITE_OUT or SITE_INWARD.
 */
function edgeWander(wx: number, wy: number, minWave: number): number {
  const w = fbm(wx * 1.1, wy * 1.1, NOISE.edge + 5, 2) * 0.75 + fbm(wx * 5, wy * 5, NOISE.soil + 4, 3, minWave) * 0.45 + fbm(wx * 15, wy * 15, NOISE.edge + 6, 2, minWave) * 0.2;
  const e = Math.tanh(w / SITE_SOFT);
  return e > 0 ? e * SITE_INWARD : e * SITE_OUT;
}

/** The smaller of two distances, joined softly (never larger than the smaller one). */
function softMin(a: number, b: number): number {
  const h = Math.max(SITE_JOIN - Math.abs(a - b), 0) / SITE_JOIN;
  return Math.min(a, b) - h * h * SITE_JOIN * 0.25;
}

/** Signed distance to the ground kept round the work's pieces, wandering as the whole edge does: negative inside. */
function keepEdge(g: BuildingGround, wx: number, wy: number, wander: number): number {
  let d = Infinity;
  for (const r of siteKeep(g)) d = softMin(d, roundRectEdge(r, KEEP_CORNER, wx, wy));
  return d + wander;
}

function edgeOf(g: BuildingGround, wx: number, wy: number, wander: number, keep: number): number {
  // The rectangle, the strip the longest ark needs (the ark always stands on its ground, with trodden
  // earth along its walls) and the ground kept round the work's pieces, softly joined: each wanders
  // by the same amount here, so the joined edge wanders as one.
  const rect = roundRectEdge(g, SITE_CORNER, wx, wy) + SITE_IN + wander;
  const strip = roundRectEdge(paintedStrip(g), STRIP_CORNER, wx, wy) + wander;
  return softMin(softMin(rect, strip), keep);
}

/**
 * The painted edge of the building ground: its rectangle with rounded corners, the edge wandering in
 * and out at several sizes (never ruler-straight), pushed outward round the work's pieces. Signed:
 * negative on the ground.
 */
export function siteEdge(g: BuildingGround, wx: number, wy: number, minWave = 0): number {
  const wander = edgeWander(wx, wy, minWave);
  return edgeOf(g, wx, wy, wander, keepEdge(g, wx, wy, wander));
}

/**
 * The building ground's edge in the planning view: one rounded rectangle round both the ground and the
 * strip the longest ark needs (joined as on the land they leave a narrower tab at the ground's end,
 * which the flat picture shows as a step), with the land's wander without its finest octaves.
 */
export function planningSiteEdge(g: BuildingGround, wx: number, wy: number): number {
  // The land's wander is a few pixels at the planning view's scale, so the flat picture's edge would
  // run ruler-straight: it wanders PLANNING_SITE_SWAY times as far here.
  const wander = edgeWander(wx, wy, PLANNING_SITE_WAVE) * PLANNING_SITE_SWAY;
  const s = paintedStrip(g);
  // The ground widened to the strip's ends: one rounded rectangle, with no step where the ground
  // stopped and the strip went on.
  const both = { x0: Math.min(g.x0, s.x0), x1: Math.max(g.x1, s.x1), y0: g.y0, y1: g.y1 };
  return softMin(roundRectEdge(both, SITE_CORNER, wx, wy) + SITE_IN + wander, keepEdge(g, wx, wy, wander));
}

/**
 * What the building ground puts at a point: trodden earth inside its edge, with tufts of grass holding
 * on near the edge, the work tracks and the chips of the hewing; round it, grass worn by feet.
 */
function siteInto(s: Sample, g: BuildingGround, wx: number, wy: number, scale: number, minWave: number): void {
  const wander = edgeWander(wx, wy, minWave);
  const keep = keepEdge(g, wx, wy, wander);
  const d = edgeOf(g, wx, wy, wander, keep);
  if (d < 0) {
    // Tufts of grass near the edge: patches, thinning out further in, and none where the hull and the
    // work's pieces stand (only along the outer rim of the strip and of the ground kept round them,
    // which wanders as the edge does).
    const margin = smoothstep(-SITE_MARGIN, 0, d);
    const strip = roundRectEdge(paintedStrip(g), STRIP_CORNER, wx, wy) + wander;
    const kept = smoothstep(-0.01, -0.03, Math.min(keep, strip));
    const tuft = fbm(wx * 9, wy * 9, NOISE.grass + 13, 2, minWave);
    if (margin > 0 && tuft > 0.5 - margin * 0.42 + kept * 2) {
      s.mat = MAT.meadow;
      s.wear = Math.max(s.wear, 0.4);
      s.dust = 0.3 + (1 - margin) * 0.25;
      return;
    }
    s.mat = MAT.site;
    s.aux = margin;
    const tr = trackDistance(siteTracks(g), wx, wy);
    if (tr.along > 0) {
      const wobble = fbm(wx * 9, wy * 9, NOISE.edge + 7, 2, minWave) * 0.006;
      const deep = 0.55 + 0.25 * smoothstep(-0.4, 0.4, fbm(wx * 2.2, wy * 2.2, NOISE.soil + 8, 2));
      s.wear = Math.max(s.wear, smoothstep(TRACK_HALF + TRACK_EDGE, TRACK_HALF, tr.d + wobble) * tr.along * deep);
    }
    chipInto(s, g, wx, wy, scale);
    return;
  }
  // Round the ground: grass worn thin and dusty with its earth, in patches, fading out.
  const patch = fbm(wx * 7, wy * 7, NOISE.edge + 8, 2, minWave) * 0.03;
  s.dust = smoothstep(SITE_FADE * 1.4, 0, d + patch) * 0.7;
  const wear = smoothstep(SITE_FADE, 0, d + patch) * 0.42;
  s.wear = Math.max(s.wear, wear);
}

/**
 * Wood chips where beams are hewn: along the south side, where the trestles stand (ark.ts
 * `siteWork`), and a few anywhere on the ground. Each is a sliver at an angle of its own, inside a
 * cell of its own (so two never touch or cross), drawn only where it is a few pixels wide; smaller,
 * the ground there is only a little paler.
 */
function chipInto(s: Sample, g: BuildingGround, wx: number, wy: number, scale: number): void {
  const band = smoothstep(g.rowY + 0.42, g.rowY + 0.62, wy) * smoothstep(g.y1 + 0.02, g.y1 - 0.12, wy);
  const clusters = smoothstep(0.05, 0.45, fbm(wx * 2.2, wy * 2.2, NOISE.stones + 7, 2));
  const share = CHIP_SHARE * (0.03 + 0.97 * band * clusters);
  if (CHIP_WIDE * 2 * scale < CHIP_MIN_PX) {
    s.chip = share * 0.35;
    s.chipTone = 0.5;
    return;
  }
  // Cells in rows set off by half a cell from the row before (bricks, never a square lattice).
  const j = Math.floor(wy / CHIP_CELL);
  const shift = (j & 1) * 0.5;
  const i = Math.floor(wx / CHIP_CELL - shift);
  if (hash2(i, j, NOISE.stones + 11) > share) return;
  const cx = (i + shift + 0.3 + hash2(i, j, NOISE.stones + 12) * 0.4) * CHIP_CELL;
  const cy = (j + 0.3 + hash2(i, j, NOISE.stones + 13) * 0.4) * CHIP_CELL;
  const a = hash2(i, j, NOISE.stones + 14) * Math.PI;
  const long = CHIP_LONG * (0.6 + 0.4 * hash2(i, j, NOISE.stones + 15));
  const wide = CHIP_WIDE * (0.7 + 0.3 * hash2(i, j, NOISE.stones + 16));
  const u = ((wx - cx) * Math.cos(a) + (wy - cy) * Math.sin(a)) / long;
  const v = (-(wx - cx) * Math.sin(a) + (wy - cy) * Math.cos(a)) / wide;
  // A sliver, pointed at one end and blunt at the other.
  const taper = u > 0 ? 1 - u * 0.6 : 1;
  const k = Math.abs(u) + (v * v) / Math.max(0.2, taper);
  if (k < 1) {
    s.chip = smoothstep(1, 0.6, k);
    s.chipTone = hash2(i, j, NOISE.stones + 17);
  }
}

/** Whether a point lies on the building ground (the rectangle or the ark's strip). */
export function onBuildingGround(g: BuildingGround, wx: number, wy: number): boolean {
  return groundEdge(g, wx, wy) <= 0;
}

/** How much of the building ground's level holds at a point: 1 on the ground, easing to 0 round it. */
function groundLevelShare(map: GameMap, wx: number, wy: number): number {
  const g = buildingGround(map);
  return g ? smoothstep(BUILDING_FEATHER, 0, outsideGround(g, wx, wy)) : 0;
}

/** The land on a footprint hex: level on the building ground, easing back to its own height round it. */
function groundHeight(map: GameMap, wx: number, wy: number, h: number): number {
  const k = groundLevelShare(map, wx, wy);
  return h * (1 - k) + BUILDING_LEVEL * k;
}

// ----- What lies at a point -----

/** What lies at one point. Reused between calls, to keep the painter's inner loop free of garbage. */
export interface Sample {
  mat: Material;
  /** Material-specific: bed depth 0–1; furrow −1–1; tar or stain closeness 0–1; bank closeness 0–1. */
  aux: number;
  /** Bed: how much of a ford (0–1) and how much sand shows (0–1). Soil: `shoal` is how near the plot's edge (0–1). */
  shoal: number;
  bar: number;
  /** How worn the ground is by a path (0–1). */
  wear: number;
  /** Hill mass (0–1), for rock and scree; steepness of the hill there (0 flat). */
  mass: number;
  slope: number;
  /** Field only: index of the hex, for its crop. */
  field: number;
  /** How far into a wood's mass the point lies (0 none; the forest floor starts at WOOD_FLOOR). */
  wood: number;
  /** Building ground: a wood chip here (0 none to 1 its middle), and its tone (0 dark to 1 pale). */
  chip: number;
  chipTone: number;
  /** Grass round the building ground: how much of the ground's trodden earth lies on it (0–1). */
  dust: number;
  /** Grass just beyond the river's bank: how damp it is, darker and lusher near the water (0–1). */
  damp: number;
}

export function newSample(): Sample {
  return { mat: MAT.meadow, aux: 0, shoal: 0, bar: 0, wear: 0, mass: 0, slope: 0, field: -1, wood: 0, chip: 0, chipTone: 0, dust: 0, damp: 0 };
}

/**
 * Fills `s` with what lies at world point (wx, wy). `scale` is pixels per hex width of the texture
 * being painted; texture finer than a few pixels at that scale is left out.
 */
export function sampleGround(model: GroundModel, wx: number, wy: number, scale: number, s: Sample): void {
  const minWave = 4 / scale;
  const f = model.f;
  const own = clampIndex(model, wx, wy);
  const terrain = model.terrain[own] as TerrainId;
  const hex = model.map.hexes[own] as { col: number; row: number };
  const c = worldCentre(hex.col, hex.row);
  const lx = wx - c.x;
  const ly = wy - c.y;
  s.mat = MAT.meadow;
  s.aux = 0;
  s.shoal = 0;
  s.bar = 0;
  s.wear = 0;
  s.mass = 0;
  s.slope = 0;
  s.field = -1;
  s.wood = 0;
  s.chip = 0;
  s.chipTone = 0;
  s.dust = 0;
  s.damp = 0;

  const hills = f.hills[own] ?? [];
  if (hills.length > 0) {
    const raw = massAt(hills, wx, wy, false);
    const edge = raw + fbm(wx * 3, wy * 3, NOISE.edge, 3, minWave) * 0.18;
    s.mass = smoothstep(HILL_FOOT - HILL_FOOT_SOFT, HILL_FOOT + HILL_FOOT_SOFT, edge);
    // Steepness of the masses, measured a little way either side (the masses alone: cheap and smooth).
    const e = 0.02;
    const gx = massAt(hills, wx + e, wy, true) - massAt(hills, wx - e, wy, true);
    const gy = massAt(hills, wx, wy + e, true) - massAt(hills, wx, wy - e, true);
    s.slope = (Math.hypot(gx, gy) / (2 * e)) * HILL_LIFT;
    if (s.mass > 0.5) s.mat = MAT.hill;
  }
  const woods = f.woods[own] ?? [];
  // A wood's floor lies over meadow and over a hill's grass alike (not over its bare rock).
  if ((s.mat === MAT.meadow || (s.mat === MAT.hill && s.slope < 1.1)) && woods.length > 0) {
    const wood = massAt(woods, wx, wy, false) + fbm(wx * 3.2, wy * 3.2, NOISE.edge + 1, 3, minWave) * 0.2;
    s.wood = Math.max(0, wood);
    if (wood > WOOD_FLOOR) s.mat = MAT.forest;
  }

  // A field's piece (plots.ts): its soil, furrowed at the plot's own angle, and its bound.
  const plot = plotAt(model.map, wx, wy, plotHere) ? f.plots[plotHere.owner] : null;
  if (plot) {
    if (plotHere.edge < plotHere.bound) {
      s.mat = MAT.bank;
      s.aux = boundProfile(plotHere);
    } else {
      const into = plotHere.edge - plotHere.bound;
      const pc = model.map.hexes[plotHere.owner] as { col: number; row: number };
      const o = worldCentre(pc.col, pc.row);
      s.mat = MAT.soil;
      s.field = plotHere.owner;
      s.shoal = smoothstep(SOIL_TUFTS, 0, into);
      const across = -Math.sin(plot.angle) * (wx - o.x) + Math.cos(plot.angle) * (wy - o.y);
      // The furrows begin at one distance from the outline all round (a clean headland), each inside the plot.
      s.aux = Math.sin((across / furrowSpacing(scale) + plot.phase) * Math.PI * 2) * smoothstep(ROWS_FROM - ROWS_EASE, ROWS_FROM, plotHere.edge);
    }
  }

  switch (terrain) {
    case 'settlement':
    case 'home': {
      const r = YARD_RADIUS[terrain] * (1 + fbm(wx * 2.6, wy * 2.6, NOISE.soil + 1, 3, minWave) * 0.32);
      const d = Math.hypot(lx, ly * 1.1) / r;
      if (d < 1) {
        s.mat = MAT.clay;
        s.aux = 1 - d;
      }
      break;
    }
    case 'tarpit': {
      const seep = seepAt(lx, ly, wx, wy);
      if (seep.d < 1) {
        s.mat = MAT.tar;
        s.aux = 1 - seep.d;
      } else if (seep.d < 1 + STAIN) {
        s.mat = MAT.stain;
        s.aux = 1 - (seep.d - 1) / STAIN;
      }
      break;
    }
    default:
      break;
  }

  // The building ground, on whatever hex it reaches (so its edge never follows a hex's outline).
  const g = buildingGround(model.map);
  if (g && (s.mat === MAT.meadow || s.mat === MAT.forest || s.mat === MAT.hill) && nearGround(g, wx, wy)) siteInto(s, g, wx, wy, scale, minWave);

  const mat = s.mat as Material; // siteInto may have changed it
  if (mat !== MAT.soil && mat !== MAT.site && mat !== MAT.tar) {
    const paths = f.pathNear[own] ?? [];
    if (paths.length > 0) {
      nearest(f.paths, paths, wx, wy, near);
      const wobble = fbm(wx * 7, wy * 7, NOISE.edge + 2, 2, minWave) * PATH_WOBBLE;
      s.wear = Math.max(s.wear, smoothstep(PATH_HALF + PATH_EDGE, PATH_HALF, near.d + wobble));
    }
  }

  const river = f.riverNear[own] ?? [];
  if (river.length > 0) {
    nearest(f.river, river, wx, wy, near);
    const ford = fordAt(f, near);
    const half = riverHalfWidth(f, near.curve, near.s);
    const d = near.d + fbm(wx * 7, wy * 7, NOISE.water + 1, 2, minWave) * 0.012;
    if (d < half) {
      // Across the river (−1 to 1): the channel swings to the outside of a bend, sand lies on the inside.
      const x = (near.side * d) / half;
      const bend = Math.max(-1, Math.min(1, near.k * 0.35));
      const inner = x * Math.sign(bend) > 0 ? Math.abs(bend) * Math.abs(x) : 0;
      const centre = -bend * 0.4;
      s.mat = MAT.bed;
      s.aux = Math.max(0, 1 - Math.abs(x - centre) / (1 + Math.abs(centre))) * (1 - ford * 0.6);
      s.shoal = ford;
      const sand = fbm(near.s * 2.5, x * 2, NOISE.ripple + 5, 3);
      s.bar = Math.max(smoothstep(0.35, 0.75, inner + sand * 0.2) * 0.9, ford * smoothstep(0.55, 0.15, s.aux) * smoothstep(0.0, 0.3, sand));
      s.wear = 0;
    } else if (d < half + WET_EDGE) {
      s.mat = MAT.wet;
      s.aux = 1 - (d - half) / WET_EDGE;
      s.wear = 0;
    } else {
      const bank = BANK * (0.6 + 0.7 * fbm(wx * 5, wy * 5, NOISE.water + 3, 2, minWave));
      if (d < half + bank && s.mat !== MAT.forest && s.mat !== MAT.soil) {
        s.mat = MAT.sand;
        // How near the water: the bank is wet and dark at the water's edge, dry and pale further up.
        s.aux = 1 - (d - half - WET_EDGE) / Math.max(1e-3, bank - WET_EDGE);
      } else if ((s.mat === MAT.meadow || s.mat === MAT.hill) && d < half + bank + DAMP_FRINGE) {
        s.damp = 1 - Math.max(0, d - half - bank) / DAMP_FRINGE;
      }
    }
  }
}

// ----- Colour -----

/** A colour as three floats 0–255. */
type Triple = [number, number, number];

const unpack = (c: Rgb): Triple => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const tone = (name: ColourName, t: 'deep' | 'shade' | 'base' | 'light' | 'pale' = 'base'): Triple => unpack(PALETTE[name][t]);

const PAPER = unpack(PALETTE.paper.base);
const DUSK = unpack(PALETTE.dusk.base);

const C = {
  meadow: tone('meadow'),
  meadowLight: tone('meadow', 'light'),
  meadowDeep: tone('meadow', 'shade'),
  meadowDark: tone('meadow', 'deep'),
  dry: tone('hill', 'light'),
  dryDeep: tone('hill'),
  damp: tone('forestFloor'),
  bare: tone('earth', 'light'),
  forest: tone('forestFloor', 'shade'),
  litter: tone('earth', 'shade'),
  needles: tone('bark', 'light'),
  hill: tone('hill'),
  rock: tone('stone'),
  rockLight: tone('stone', 'light'),
  stone: tone('stone'),
  soil: tone('soil'),
  soilDark: tone('soil', 'shade'),
  soilLight: tone('soil', 'light'),
  shoot: tone('crop', 'light'),
  crop: tone('crop'),
  cropDark: tone('crop', 'shade'),
  grain: tone('grain'),
  grainLight: tone('grain', 'pale'),
  grainDark: tone('grain', 'shade'),
  bank: tone('hill', 'shade'),
  clay: tone('clay', 'shade'),
  claySun: tone('clay'),
  site: tone('clay', 'shade'),
  cut: tone('earth'),
  path: tone('earth'),
  pathEdge: tone('earth', 'light'),
  bedShallow: tone('sand', 'shade'),
  bed: tone('earth', 'shade'),
  bedDeep: tone('soil', 'deep'),
  sand: tone('sand'),
  sandLight: tone('sand', 'light'),
  wet: tone('sand', 'deep'),
  tar: tone('tar'),
  tarDeep: tone('tar', 'deep'),
  stain: tone('earth', 'shade'),
  track: tone('earth', 'shade'),
  chipLight: tone('wood', 'light'),
  chipDark: tone('wood', 'shade'),
} as const;

function mixInto(out: Triple, a: Triple, b: Triple, t: number): void {
  const k = Math.min(1, Math.max(0, t));
  out[0] = a[0] + (b[0] - a[0]) * k;
  out[1] = a[1] + (b[1] - a[1]) * k;
  out[2] = a[2] + (b[2] - a[2]) * k;
}

/** Moves a colour along its ramp: towards `paper` for step > 0, towards `dusk` for step < 0. */
function rampInto(out: Triple, step: number): void {
  if (step >= 0) mixInto(out, out, PAPER, step);
  else mixInto(out, out, DUSK, -step);
}

const scratch: Triple = [0, 0, 0];
const scratch2: Triple = [0, 0, 0];

/** How much of the wood's floor shows at a wood mass, the same on both sides of where the floor starts. */
function woodShare(wood: number): number {
  return smoothstep(WOOD_FLOOR - 0.14, WOOD_FLOOR + 0.22, wood) * 0.9;
}

/** How much of the hill's own colour shows at a hill mass (0 to 1), the same on both sides of the hill's foot. */
function hillShare(mass: number): number {
  return smoothstep(0.15, 0.9, mass) * 0.8;
}

/** Stones as flecks: 0 outside a stone, up to 1 at its middle; only where a stone is a few pixels wide. */
function stoneAt(wx: number, wy: number, scale: number, share: number): number {
  if (STONE_RADIUS * scale < MIN_FLECK_PX) return 0;
  const ix = Math.floor(wx / STONE_CELL);
  const iy = Math.floor(wy / STONE_CELL);
  let best = 0;
  for (let j = iy - 1; j <= iy + 1; j++) {
    for (let i = ix - 1; i <= ix + 1; i++) {
      if (hash2(i, j, NOISE.stones) > share) continue;
      const cx = (i + 0.2 + hash2(i, j, NOISE.stones + 1) * 0.6) * STONE_CELL;
      const cy = (j + 0.2 + hash2(i, j, NOISE.stones + 2) * 0.6) * STONE_CELL;
      const r = STONE_RADIUS * (0.6 + hash2(i, j, NOISE.stones + 3) * 0.9);
      // A lopsided stone, wider than deep.
      const d = Math.hypot((wx - cx) / (r * 1.3), (wy - cy) / r);
      if (d < 1) best = Math.max(best, 1 - d);
    }
  }
  return best;
}

/**
 * Open grass: broad zones of lusher and drier sward, drifts of lighter and darker grass, damp
 * hollows (where the broad relief is low) and drier rises, bare earth, stones. Returns a ramp step
 * for fine texture.
 */
function meadowInto(col: Triple, wx: number, wy: number, scale: number, minWave: number): number {
  const m = meadowFields(wx, wy, minWave);
  // Broad zones first: lush and deep in one place, dry and pale in another.
  mixInto(col, C.meadow, m.zone > 0 ? C.meadowDeep : C.dryDeep, smoothstep(0.05, 0.6, Math.abs(m.zone)) * (m.zone > 0 ? 0.45 : 0.5));
  // Drifts of lighter and darker grass.
  mixInto(col, col, m.drift > 0 ? C.meadowLight : C.meadowDark, smoothstep(0.08, 0.6, Math.abs(m.drift)) * (m.drift > 0 ? 0.3 : 0.35));
  // Damp hollows and dry rises follow the broad relief (heightAt's first term).
  if (m.relief < -0.1) mixInto(col, col, C.damp, smoothstep(-0.1, -0.45, m.relief) * 0.75);
  else if (m.relief > 0.15) mixInto(col, col, C.dry, smoothstep(0.15, 0.55, m.relief) * 0.7);
  // Patches of dry grass and of bare earth, with ragged edges.
  if (m.patch > 0.3) mixInto(col, col, C.dry, smoothstep(0.3, 0.55, m.patch) * 0.6);
  if (m.bare > 0.46) mixInto(col, col, C.bare, smoothstep(0.46, 0.64, m.bare) * 0.45);
  // Stones lie where the ground is thin: near bare earth.
  const stone = stoneAt(wx, wy, scale, STONE_SHARE * smoothstep(0.15, 0.45, m.bare));
  if (stone > 0) mixInto(col, col, C.stone, smoothstep(0, 0.3, stone) * 0.4);
  // Tussocks and the fine grain of the sward.
  return fbm(wx * 5, wy * 5, NOISE.grass + 1, 3, minWave) * 0.12 + fbm(wx * 16, wy * 16, NOISE.grassFine, 2, minWave) * 0.1 + fbm(wx * 48, wy * 48, NOISE.grassFine + 2, 2, minWave) * 0.08;
}

/** The meadow's large patterns at a point: broad zones, drifts, the broad relief, dry patches, bare earth. */
function meadowFields(wx: number, wy: number, minWave: number): { zone: number; drift: number; relief: number; patch: number; bare: number } {
  return {
    zone: fbm(wx * 0.32 + 7, wy * 0.32, NOISE.grass + 9, 2),
    drift: fbm(wx * 0.9, wy * 0.9, NOISE.grass, 2),
    relief: fbm(wx * 1.1, wy * 1.1, NOISE.relief, 2) + fbm(wx * 0.55 + 31, wy * 0.55, NOISE.grass + 4, 2) * 0.5,
    patch: fbm(wx * 2.2 + 13, wy * 2.2, NOISE.grass + 5, 3, minWave),
    bare: fbm(wx * 2.6, wy * 2.6, NOISE.stones, 3, minWave),
  };
}

/**
 * How dry the grass of open meadow is at a point, 0 (lush) to 1 (dry), as the painter paints it:
 * for the renderer, to lay a photo of dry grass where the picture shows dry grass.
 */
export function meadowDryness(wx: number, wy: number): number {
  const m = meadowFields(wx, wy, 0.05);
  const zone = m.zone < 0 ? smoothstep(0.05, 0.55, -m.zone) * 0.55 : 0;
  const rise = smoothstep(0.15, 0.55, m.relief) * 0.7;
  const patch = smoothstep(0.3, 0.55, m.patch) * 0.6;
  const damp = smoothstep(-0.1, -0.45, m.relief);
  return Math.min(1, Math.max(0, Math.max(zone, rise, patch) * 1.3 - damp));
}

/** The crop on a plot's soil at furrow value `furrow` (−1 trough to 1 ridge). Returns a ramp step. */
function cropInto(col: Triple, look: FieldLook, furrow: number, wx: number, wy: number, minWave: number): number {
  // Soil first: darker in the troughs, lighter on the ridges.
  mixInto(col, C.soil, furrow > 0 ? C.soilLight : C.soilDark, Math.abs(furrow) * 0.6);
  const ridge = smoothstep(0.2, 0.8, furrow);
  const speck = fbm(wx * 30, wy * 30, NOISE.soil + 5, 2, minWave);
  switch (look) {
    case 'bare':
      return speck * 0.05;
    case 'sown':
      // Shoots just up along the ridges, broken.
      mixInto(col, col, C.shoot, ridge * smoothstep(0.0, 0.4, speck + 0.2) * 0.8);
      return 0;
    case 'growing':
      mixInto(col, col, furrow > 0.6 ? C.crop : C.cropDark, smoothstep(-0.2, 0.5, furrow) * 0.95);
      return speck * 0.08;
    case 'ripe':
      // Ripe grain: the upper side of each row lighter, the lower side darker, as stalks stand.
      mixInto(col, col, C.grain, smoothstep(-0.5, 0.2, furrow));
      mixInto(col, col, furrow > 0.5 ? C.grainLight : C.grainDark, Math.abs(furrow - 0.5) * 0.5 + speck * 0.2);
      return speck * 0.06;
  }
}

/**
 * The unlit colour of a sample at world point (wx, wy), written as r, g, b, 255 into `out` at `o`.
 * `field(index)` gives the crop state of a field hex.
 */
export function colourOf(s: Sample, wx: number, wy: number, scale: number, field: (index: number) => FieldLook, out: Uint8ClampedArray, o: number): void {
  const minWave = 4 / scale;
  const col = scratch;
  let step = 0;
  const grain = fbm(wx * 14, wy * 14, NOISE.grassFine + 1, 2, minWave);
  switch (s.mat) {
    case MAT.meadow:
      step = meadowInto(col, wx, wy, scale, minWave);
      if (s.mass > 0) mixInto(col, col, C.hill, hillShare(s.mass));
      // Towards a wood the grass darkens with its shade and first needles.
      if (s.wood > 0) mixInto(col, col, C.forest, woodShare(s.wood));
      // Beside the river's bank the grass is damp: darker and lusher.
      if (s.damp > 0) mixInto(col, col, C.damp, s.damp * s.damp * 0.5);
      break;
    case MAT.forest: {
      // The meadow fades into the wood's floor over a stretch, never at a line.
      step = meadowInto(col, wx, wy, scale, minWave) * 0.5;
      if (s.mass > 0) mixInto(col, col, C.hill, hillShare(s.mass));
      scratch2[0] = C.forest[0];
      scratch2[1] = C.forest[1];
      scratch2[2] = C.forest[2];
      mixInto(scratch2, scratch2, C.litter, smoothstep(0.0, 0.5, fbm(wx * 4, wy * 4, NOISE.grass + 2, 3, minWave)) * 0.5);
      mixInto(scratch2, scratch2, C.needles, smoothstep(0.3, 0.7, fbm(wx * 11, wy * 11, NOISE.grass + 7, 2, minWave)) * 0.3);
      mixInto(col, col, scratch2, woodShare(s.wood));
      step += grain * 0.08;
      break;
    }
    case MAT.hill: {
      // The meadow runs on up the hill and turns drier with the hill's mass: no line at the hill's foot.
      step = meadowInto(col, wx, wy, scale, minWave) * 0.8;
      mixInto(col, col, C.hill, hillShare(s.mass));
      mixInto(col, col, C.dry, smoothstep(-0.2, 0.3, fbm(wx * 1.5, wy * 1.5, NOISE.grass + 6, 2)) * 0.3 * smoothstep(0.5, 0.8, s.mass));
      // Rock on the steep sides, scree at the foot (faded in, so the foot has no edge).
      mixInto(col, col, C.rock, smoothstep(0.45, 1.0, s.slope) * 0.8);
      const scree = (1 - s.mass) * 2 * smoothstep(0.25, 0.55, fbm(wx * 9, wy * 9, NOISE.stones + 1, 2, minWave)) * smoothstep(0.5, 0.62, s.mass);
      mixInto(col, col, C.rock, Math.min(0.5, scree));
      const stone = stoneAt(wx, wy, scale, STONE_SHARE * 0.8);
      if (stone > 0) mixInto(col, col, C.stone, smoothstep(0, 0.3, stone) * 0.5);
      step += grain * 0.05;
      break;
    }
    case MAT.soil: {
      step = cropInto(col, field(s.field), s.aux, wx, wy, minWave) + grain * 0.05;
      // At its edge the tilled soil gives way to the bank's grass in patches, not at a drawn line.
      const tuft = smoothstep(-0.2, 0.5, fbm(wx * 11, wy * 11, NOISE.grass + 14, 2, minWave));
      if (s.shoal > 0) {
        meadowInto(scratch2, wx, wy, scale, minWave);
        mixInto(scratch2, scratch2, C.bank, 0.2);
        mixInto(col, col, scratch2, s.shoal * (0.35 + 0.55 * tuft));
      }
      break;
    }
    case MAT.bank: {
      // Rough, uncut grass on the plot's low bank: the meadow's own colour, a little drier and darker
      // in places and hardly at all in others.
      step = meadowInto(col, wx, wy, scale, minWave);
      const rough = smoothstep(-0.35, 0.45, fbm(wx * 3.2, wy * 3.2, NOISE.grass + 15, 2));
      mixInto(col, col, C.bank, (0.08 + 0.3 * rough) * (0.6 + 0.4 * s.aux) + grain * 0.12);
      // Stones picked off the plot and laid on its bound.
      const stone = stoneAt(wx, wy, scale, STONE_SHARE * 3);
      if (stone > 0) mixInto(col, col, C.stone, smoothstep(0, 0.3, stone) * 0.55);
      break;
    }
    case MAT.clay: {
      // A trodden yard: worn grass at its rim, bare packed earth further in, sunlit clay in the middle.
      const rim = meadowInto(col, wx, wy, scale, minWave);
      const k = smoothstep(0.0, 0.4, s.aux + fbm(wx * 9, wy * 9, NOISE.soil + 2, 2, minWave) * 0.15);
      scratch2[0] = C.path[0];
      scratch2[1] = C.path[1];
      scratch2[2] = C.path[2];
      mixInto(scratch2, scratch2, C.clay, smoothstep(0.25, 0.7, s.aux));
      mixInto(scratch2, scratch2, C.claySun, smoothstep(0.6, 1.0, s.aux) * 0.4);
      mixInto(col, col, scratch2, k);
      step = rim * (1 - k) + grain * 0.1 * k;
      break;
    }
    case MAT.site:
      // Levelled, trodden earth: packed clay with darker trodden patches; towards its edge it turns
      // to the worn grass's earth, so it meets the grass without a line.
      mixInto(col, C.site, C.path, smoothstep(-0.1, 0.5, fbm(wx * 3.5, wy * 3.5, NOISE.soil + 6, 3, minWave)) * 0.55);
      mixInto(col, col, C.pathEdge, s.aux * s.aux * 0.4);
      // A work track: trodden harder and darker than the ground round it.
      if (s.wear > 0) mixInto(col, col, C.track, s.wear * s.wear * 0.5);
      step = fbm(wx * 1.5, wy * 22, NOISE.soil + 3, 1) * 0.05 + grain * 0.06;
      break;
    case MAT.cut:
      mixInto(col, C.cut, C.soil, 0.3 + s.aux * 0.4 + grain * 0.2);
      break;
    case MAT.bed:
      if (s.aux < 0.4) mixInto(col, C.bedShallow, C.bed, s.aux / 0.4);
      else mixInto(col, C.bed, C.bedDeep, (s.aux - 0.4) / 0.6);
      mixInto(col, col, C.sand, s.shoal * 0.6);
      mixInto(col, col, C.sandLight, s.bar);
      step = grain * 0.06;
      break;
    case MAT.wet:
      // Wet earth at the water's edge: the sand's darkest tone, darker still with the earth's shade.
      mixInto(col, C.sand, C.wet, 0.6 + s.aux * 0.4);
      mixInto(col, col, C.litter, 0.2 + 0.3 * s.aux + grain * 0.08);
      break;
    case MAT.sand:
      mixInto(col, C.sand, C.sandLight, smoothstep(-0.2, 0.4, grain) * 0.5);
      // Damp towards the water: it darkens over the lower part of the bank, unevenly.
      mixInto(col, col, C.wet, Math.max(0, s.aux) ** 1.5 * (0.55 + 0.2 * grain));
      break;
    case MAT.tar:
      // Tar black (the palette's deepest tar, nearly neutral), with faint wrinkles of its skin in its
      // base tone at close detail; the dull sheen comes from the roughness map and the light. Darker
      // and more neutral than the earth of the hollow round it (step 26l).
      mixInto(col, C.tarDeep, C.tar, smoothstep(0.4, 0.9, Math.abs(fbm(wx * 22, wy * 9, NOISE.tar + 2, 2, minWave))) * TAR_SKIN * s.aux);
      break;
    case MAT.stain: {
      // The hollow's bare earth round the pool, a margin that eases out into the grass: earth in full
      // at the pool's edge, with a few dark spots of tar, so the pool's own outline stays clear.
      const blot = smoothstep(-0.1, 0.4, fbm(wx * 6, wy * 6, NOISE.tar + 3, 3, minWave));
      step = meadowInto(col, wx, wy, scale, minWave);
      mixInto(col, col, C.stain, smoothstep(0, 0.6, s.aux) * (0.55 + blot * 0.45));
      mixInto(col, col, C.tar, s.aux * s.aux * blot * STAIN_TAR);
      break;
    }
  }
  // Grass at the building ground's edge, dusty with its earth: it eases into the ground's own colour.
  if (s.dust > 0) mixInto(col, col, C.site, s.dust);
  if (s.wear > 0) {
    // A worn path: the grass thins at its soft edge, the trodden earth shows in its middle.
    const w = s.wear * s.wear;
    mixInto(col, col, C.pathEdge, smoothstep(0.0, 0.6, s.wear) * 0.35);
    mixInto(col, col, C.path, w * (0.7 + grain * 0.3));
  }
  if (s.chip > 0) {
    // Chips of fresh wood from the hewing, each a little paler or darker.
    mixInto(scratch2, C.chipDark, C.chipLight, s.chipTone);
    mixInto(col, col, scratch2, s.chip * 0.85);
  }
  rampInto(col, step);
  out[o] = col[0];
  out[o + 1] = col[1];
  out[o + 2] = col[2];
  out[o + 3] = 255;
}

/** Roughness for the 3D material, 0 (shiny) to 1 (matt): the water-bed shiny, tar and wet edges a little, the rest matt. */
export function roughnessOf(s: Sample, wx: number, wy: number): number {
  switch (s.mat) {
    case MAT.bed:
      return 0.08 + s.bar * 0.5;
    case MAT.tar:
      // A dull sheen, never a glint: smoother, it threw the sun back white from the south-east (step 26l).
      return TAR_ROUGHNESS + smoothstep(0.3, 0.8, fbm(wx * 4, wy * 10, NOISE.tar + 1, 2)) * 0.1;
    case MAT.wet:
      return 0.45;
    case MAT.sand:
      return 0.75 - 0.2 * Math.max(0, s.aux);
    case MAT.stain:
      return 0.8 - s.aux * 0.3;
    default:
      return 0.95;
  }
}

/** The flat colour of a sample in the planning view. */
export function planningColourOf(s: Sample, field: (index: number) => FieldLook, out: Uint8ClampedArray, o: number): void {
  const col = scratch;
  switch (s.mat) {
    case MAT.forest:
      mixInto(col, C.damp, C.damp, 0);
      break;
    case MAT.hill:
      mixInto(col, C.hill, C.hill, 0);
      break;
    case MAT.soil: {
      const look = field(s.field);
      mixInto(col, look === 'ripe' ? C.grain : look === 'growing' ? C.crop : look === 'sown' ? C.soilLight : C.soil, C.soil, 0);
      break;
    }
    case MAT.clay:
      mixInto(col, C.clay, C.clay, 0);
      break;
    case MAT.site:
      mixInto(col, C.site, C.site, 0);
      break;
    case MAT.bed:
      mixInto(col, tone('water'), tone('shallows'), s.shoal * 0.8);
      break;
    case MAT.tar:
      mixInto(col, C.tar, C.tar, 0);
      break;
    case MAT.stain:
      // A tar pit's stained ground: the earth of the stain round a seep, darkened with tar, so it is
      // told from a field's soil and the pools on it (painter.ts) still read.
      mixInto(col, C.stain, C.tar, PLANNING_STAIN);
      break;
    default:
      mixInto(col, C.meadow, C.meadow, 0);
  }
  out[o] = col[0];
  out[o + 1] = col[1];
  out[o + 2] = col[2];
  // The river is marked in the picture's alpha, which the planning view does not show: there the
  // plain does not wash it out (render/shaders.ts planningFields), so it runs on to the mist.
  out[o + 3] = s.mat === MAT.bed ? PLANNING_WATER_ALPHA : 255;
}

/** How much further the building ground's edge wanders in the planning view than on the land. */
const PLANNING_SITE_SWAY = 2.5;
/** The building ground's edge in the planning view drops the wander's octaves finer than this (in each noise's own units). */
const PLANNING_SITE_WAVE = 0.5;

/** How far a tar pit's stained ground (the stain's earth) is darkened towards tar in the planning view. */
const PLANNING_STAIN = 0.22;

/** The planning picture's alpha on the river (255 elsewhere). */
export const PLANNING_WATER_ALPHA = 128;

/**
 * The planning view's masses are read this far off each point (world units, at most), by a still
 * warp of two waves of noise: the land's masses are one round bump per hex, and read flat from above
 * their outline would scallop at a hex's spacing (step 26h); bent a little, no lump recalls a hex.
 */
export const PLANNING_WARP = 0.11;
/** The warp's noise: cells per world unit of its broad and its fine wave. */
const PLANNING_WARP_FREQ = [1.3, 3.1] as const;
/** The planning view's finest noise wave (world units): the planning picture's scale is about 56 pixels a hex, as sampleGround's `4 / scale`. */
export const PLANNING_MIN_WAVE = 4 / 56;
/** A tar pit's stained ground in the planning view: one soft mass per tar pit hex, joined with its neighbours' (radius in world units, how far off its middle), and where it counts as stained. */
const TAR_MASS = { r: 0.8, off: [0.06, 0.16] as readonly [number, number], floor: 0.36 } as const;

/** The hex a mass's bump belongs to: its middle lies inside it (it is set at most 0.18 off). */
const bumpOwners = new WeakMap<Bump, number>();
function ownerOf(model: GroundModel, b: Bump): number {
  let o = bumpOwners.get(b);
  if (o === undefined) {
    o = clampIndex(model, b.x, b.y);
    bumpOwners.set(b, o);
  }
  return o;
}

/** As massAt, for the bumps of hexes that may be told only. */
function shownMassAt(model: GroundModel, bumps: readonly Bump[], wx: number, wy: number, weighted: boolean, shown: ((index: number) => boolean) | undefined): number {
  if (!shown) return massAt(bumps, wx, wy, weighted);
  let sum = 0;
  for (const b of bumps) {
    const dx = (wx - b.x) / b.r;
    const dy = (wy - b.y) / b.r;
    const d2 = dx * dx + dy * dy;
    if (d2 < 1 && shown(ownerOf(model, b))) {
      const k = 1 - d2;
      sum += k * k * (weighted ? b.h : 1);
    }
  }
  return sum;
}

const tarBumpsOf = new WeakMap<GameMap, Bump[][]>();
/** The tar pits' masses for the planning view, as features.ts makes the woods' and the hills': per hex its own bump and its neighbours'. */
function tarBumps(model: GroundModel): Bump[][] {
  const map = model.map;
  let out = tarBumpsOf.get(map);
  if (out) return out;
  const own: (Bump | null)[] = map.hexes.map((h) => {
    if (h.terrain !== 'tarpit') return null;
    const v = new Variation(hashInts(h.col, h.row, SALT.tar, 26));
    const c = worldCentre(h.col, h.row);
    const a = v.range(0, Math.PI * 2);
    const off = v.range(TAR_MASS.off[0], TAR_MASS.off[1]);
    return { x: c.x + Math.cos(a) * off, y: c.y + Math.sin(a) * off, r: TAR_MASS.r * v.range(0.9, 1.1), h: 1 };
  });
  out = map.hexes.map((h) => {
    const list: Bump[] = [];
    for (const j of [h.index, ...neighbourList(map, h.index)]) {
      const b = own[j];
      if (b) list.push(b);
    }
    return list;
  });
  tarBumpsOf.set(map, out);
  return out;
}

/** Where the planning view reads the masses for a point: the point moved by the still warp (PLANNING_WARP), into `out`. */
export function planningWarp(wx: number, wy: number, out: [number, number] = [0, 0]): [number, number] {
  const [a, b] = PLANNING_WARP_FREQ;
  const dx = fbm(wx * a, wy * a, NOISE.edge + 21, 1) * 0.7 + fbm(wx * b, wy * b, NOISE.edge + 22, 1) * 0.3;
  const dy = fbm(wx * a, wy * a, NOISE.edge + 23, 1) * 0.7 + fbm(wx * b, wy * b, NOISE.edge + 24, 1) * 0.3;
  out[0] = wx + Math.max(-1, Math.min(1, dx)) * PLANNING_WARP;
  out[1] = wy + Math.max(-1, Math.min(1, dy)) * PLANNING_WARP;
  return out;
}
const warped: [number, number] = [0, 0];

/** The height of the hills' masses at a point as the planning view reads it (shown hexes' only), for the slope its marks follow. */
export function planningHillHeight(model: GroundModel, wx: number, wy: number, shown?: (index: number) => boolean): number {
  const own = clampIndex(model, wx, wy);
  planningWarp(wx, wy, warped);
  return shownMassAt(model, model.f.hills[own] ?? [], warped[0], warped[1], true, shown);
}

/** Distance from a point to a segment. */
function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const ex = bx - ax;
  const ey = by - ay;
  const t = Math.min(1, Math.max(0, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey)));
  return Math.hypot(px - ax - ex * t, py - ay - ey * t);
}

/** Distance from a point to a pointy-top hex of width 1 centred at (cx, cy): 0 inside. Folded into one quarter: its east edge and its north-east edge. */
export function hexEdgeDistance(px: number, py: number, cx: number, cy: number): number {
  const x = Math.abs(px - cx);
  const y = Math.abs(py - cy);
  if (x <= 0.5 && x * 0.5 + y * 0.8660254037844386 <= 0.5) return 0;
  return Math.min(segmentDistance(x, y, 0.5, 0, 0.5, HEX_RADIUS / 2), segmentDistance(x, y, 0.5, HEX_RADIUS / 2, 0, HEX_RADIUS));
}

/** How far a point lies off the map's hexes (0 on the map): in the notches between the rows' ends and beyond the rim. */
export function offMapDistance(map: Pick<GameMap, 'cols' | 'rows'>, x: number, y: number): number {
  const { col, row } = hexAtWorld(x, y);
  if (col >= 0 && row >= 0 && col < map.cols && row < map.rows) return 0;
  let best = Infinity;
  for (let dr = -1; dr <= 1; dr++) {
    const r = Math.min(map.rows - 1, Math.max(0, row)) + dr;
    if (r < 0 || r >= map.rows) continue;
    const c0 = Math.min(map.cols - 1, Math.max(0, col));
    for (let c = c0 - 1; c <= c0 + 1; c++) {
      if (c < 0 || c >= map.cols) continue;
      const w = worldCentre(c, r);
      best = Math.min(best, hexEdgeDistance(x, y, w.x, w.y));
    }
  }
  return best;
}

/**
 * Off the map's hexes the planning picture is the ground's plain colour: no field, yard or building
 * ground, and a mass of a hex at the rim ends within about this far off its hex (its floor raised
 * by the distance off, times this): the notches between the rows' ends hold no mass and no mark.
 */
const PLANNING_OFF_TAPER = 4;

const shownRivers = new WeakMap<GameMap, Map<string, RiverSet>>();

/**
 * The river as the planning view draws it with `told`: from the told hexes of water and fords
 * only, so that nothing of it on told land depends on hidden land (step 26h). Each run of told river
 * hexes is laid as the land's own river is (features.ts riverCurve: through each hex's middle, drifted
 * by its hash, and the middles of shared edges); at each end it runs on into a neighbour that is not
 * told (hidden, or off the map), the one nearest in direction to its last told stretch, where it ends
 * under the mist. A told river hex with no told river beside it runs between the two such neighbours
 * most nearly opposite each other. Its width and fords are read along these curves.
 */
export function shownRiver(map: GameMap, told: (index: number) => boolean): RiverSet {
  const quick = shownRiverOf.get(told);
  if (quick && quick.map === map) return quick.set;
  const set = shownRiverFor(map, told);
  shownRiverOf.set(told, { map, set });
  return set;
}

/** shownRiver per `told` function, for the painter's every pixel. */
const shownRiverOf = new WeakMap<object, { map: GameMap; set: RiverSet }>();

function shownRiverFor(map: GameMap, told: (index: number) => boolean): RiverSet {
  const river = map.hexes.filter((h) => (h.terrain === 'water' || h.terrain === 'ford') && told(h.index));
  const key = river.map((h) => h.index).join(',');
  const byKey = shownRivers.get(map) ?? new Map<string, RiverSet>();
  shownRivers.set(map, byKey);
  const hit = byKey.get(key);
  if (hit) return hit;
  const isOn = new Set(river.map((h) => h.index));
  const centre = (i: number): { x: number; y: number } => {
    const h = map.hexes[i] as { col: number; row: number };
    return worldCentre(h.col, h.row);
  };
  const along = (i: number): number[] => [0, 1, 2, 3, 4, 5].filter((d) => isOn.has(neighbourAt(map, i, d)));
  // The ways out of a hex into land that is not told (or off the map).
  const outs = (i: number): number[] => [0, 1, 2, 3, 4, 5].filter((d) => {
    const n = neighbourAt(map, i, d);
    return n < 0 || !told(n);
  });
  const outPoint = (i: number, d: number): { x: number; y: number } => {
    const c = centre(i);
    const a = DIRECTION_ANGLES[d] as number;
    return { x: c.x + Math.cos(a) * (0.5 + RIVER_RUN_OUT), y: c.y + Math.sin(a) * (0.5 + RIVER_RUN_OUT) };
  };
  const turn = (a: number, b: number): number => {
    const d = Math.abs(a - b) % (Math.PI * 2);
    return Math.min(d, Math.PI * 2 - d);
  };
  // The way out nearest to heading `a` (radians), or -1.
  const outNear = (i: number, a: number): number => {
    let best = -1;
    for (const d of outs(i)) if (best < 0 || turn(DIRECTION_ANGLES[d] as number, a) < turn(DIRECTION_ANGLES[best] as number, a)) best = d;
    return best;
  };
  // Runs of told river hexes, from an end (a hex with at most one told river neighbour) where there is one.
  const seen = new Set<number>();
  const chains: number[][] = [];
  const starts = [...river.filter((h) => along(h.index).length <= 1), ...river];
  for (const st of starts) {
    if (seen.has(st.index)) continue;
    const chain = [st.index];
    seen.add(st.index);
    for (;;) {
      const cur = chain[chain.length - 1] as number;
      const next = along(cur).map((d) => neighbourAt(map, cur, d)).find((n) => !seen.has(n));
      if (next === undefined) break;
      chain.push(next);
      seen.add(next);
    }
    chains.push(chain);
  }
  const curves: Curve[] = chains.map((chain) => {
    const first = chain[0] as number;
    const last = chain[chain.length - 1] as number;
    let head: { x: number; y: number } | null;
    let tail: { x: number; y: number } | null;
    if (chain.length === 1) {
      // No told river beside it: between the two ways out most nearly opposite (by its hash where they tie).
      const ways = outs(first);
      const v = new Variation(hashInts(map.hexes[first]?.col ?? 0, map.hexes[first]?.row ?? 0, SALT.water, 27));
      let pair: [number, number] | null = null;
      let best = -1;
      for (let i = 0; i < ways.length; i++) {
        for (let j = i + 1; j < ways.length; j++) {
          const score = turn(DIRECTION_ANGLES[ways[i] as number] as number, DIRECTION_ANGLES[ways[j] as number] as number) + v.next() * 1e-3;
          if (score > best) {
            best = score;
            pair = [ways[i] as number, ways[j] as number];
          }
        }
      }
      head = pair ? outPoint(first, pair[0]) : ways.length > 0 ? outPoint(first, ways[0] as number) : null;
      tail = pair ? outPoint(first, pair[1]) : null;
    } else {
      const c0 = centre(first);
      const c1 = centre(chain[1] as number);
      const dHead = outNear(first, Math.atan2(c0.y - c1.y, c0.x - c1.x));
      head = dHead >= 0 ? outPoint(first, dHead) : null;
      const a = centre(chain[chain.length - 2] as number);
      const b = centre(last);
      const dTail = outNear(last, Math.atan2(b.y - a.y, b.x - a.x));
      tail = dTail >= 0 ? outPoint(last, dTail) : null;
    }
    const pts: { x: number; y: number }[] = [];
    if (head) pts.push(head);
    chain.forEach((index, k) => {
      const h = map.hexes[index] as { col: number; row: number };
      const v = new Variation(hashInts(h.col, h.row, SALT.water));
      const c = centre(index);
      const prev = k > 0 ? centre(chain[k - 1] as number) : (head ?? c);
      const next = k + 1 < chain.length ? centre(chain[k + 1] as number) : (tail ?? c);
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      const drift = v.range(-RIVER_DRIFT_CENTRE, RIVER_DRIFT_CENTRE);
      pts.push({ x: c.x - (dy / len) * drift, y: c.y + (dx / len) * drift });
      if (k + 1 < chain.length) {
        const n = centre(chain[k + 1] as number);
        const ex = -(n.y - c.y);
        const ey = n.x - c.x;
        const el = Math.hypot(ex, ey) || 1;
        const ed = v.range(-RIVER_DRIFT_EDGE, RIVER_DRIFT_EDGE);
        pts.push({ x: (c.x + n.x) / 2 + (ex / el) * ed, y: (c.y + n.y) / 2 + (ey / el) * ed });
      }
    });
    if (tail) pts.push(tail);
    if (pts.length === 1) pts.push({ x: (pts[0] as { x: number }).x + 0.001, y: (pts[0] as { y: number }).y });
    return catmullRom(pts, 10);
  });
  const riverNear = bucket(map, curves, 0.95);
  const fords: { curve: number; s: number }[] = [];
  const n = newNear();
  for (const h of river) {
    if (h.terrain !== 'ford') continue;
    const c = worldCentre(h.col, h.row);
    nearest(curves, riverNear[h.index] ?? [], c.x, c.y, n);
    if (n.curve >= 0) fords.push({ curve: n.curve, s: n.s });
  }
  const out: RiverSet = { river: curves, riverNear, fords };
  byKey.set(key, out);
  return out;
}

/**
 * The planning view's own sampling: flat fills, the river as a flat band. Woods and hills are the
 * land's own masses, as the 3D ground has them (sampleGround), read through a still warp
 * (planningWarp), so that their outlines follow no hex and no lump of them recalls one; a tar pit's
 * ground is a stained mass of the same kind; the yards keep the land's own ragged outline. With
 * `shown`, only the masses of hexes that may be told are read: a hidden wood or hill reaches into
 * no shown land (the painter lays hidden hexes in the one plain tone itself). No fill follows a
 * hex's outline (decision 156).
 */
export function samplePlanning(model: GroundModel, wx: number, wy: number, s: Sample, shown?: (index: number) => boolean): void {
  const f = model.f;
  const own = clampIndex(model, wx, wy);
  const terrain = model.terrain[own] as TerrainId;
  const hex = model.map.hexes[own] as { col: number; row: number };
  const c = worldCentre(hex.col, hex.row);
  const lx = wx - c.x;
  const ly = wy - c.y;
  s.mat = MAT.meadow;
  s.shoal = 0;
  s.field = -1;
  const hills = f.hills[own] ?? [];
  const woods = f.woods[own] ?? [];
  const tar = tarBumps(model)[own] ?? [];
  // Off the map's hexes (in the notches between the rows' ends, and beyond): ground only.
  const off = offMapDistance(model.map, wx, wy);
  const raise = off * PLANNING_OFF_TAPER;
  if (hills.length > 0 || woods.length > 0 || tar.length > 0) {
    planningWarp(wx, wy, warped);
    const mx = warped[0];
    const my = warped[1];
    if (hills.length > 0 && shownMassAt(model, hills, mx, my, false, shown) + fbm(wx * 3, wy * 3, NOISE.edge, 2) * 0.18 > HILL_FOOT + raise) s.mat = MAT.hill;
    if (woods.length > 0 && shownMassAt(model, woods, mx, my, false, shown) + fbm(wx * 3.2, wy * 3.2, NOISE.edge + 1, 2) * 0.2 > WOOD_FLOOR + raise) s.mat = MAT.forest;
    if (tar.length > 0 && shownMassAt(model, tar, mx, my, false, shown) + fbm(wx * 3.6, wy * 3.6, NOISE.tar + 7, 2) * 0.2 > TAR_MASS.floor + raise) s.mat = MAT.stain;
  }
  if (off > 0) {
    riverAt(model, rv(model, shown), own, wx, wy, s);
    return;
  }
  // The same pieces as on the land, as flat fills; their bounds stay grass, so each piece reads.
  if (plotAt(model.map, wx, wy, plotHere) && plotHere.edge >= plotHere.bound) {
    s.mat = MAT.soil;
    s.field = plotHere.owner;
  }
  if (terrain === 'settlement' || terrain === 'home') {
    // The yard's own ragged outline, as sampleGround draws it.
    const r = YARD_RADIUS[terrain] * (1 + fbm(wx * 2.6, wy * 2.6, NOISE.soil + 1, 3, PLANNING_MIN_WAVE) * 0.32);
    if (Math.hypot(lx, ly * 1.1) < r) s.mat = MAT.clay;
  }
  // The building ground on whatever hex it reaches, as on the land (sampleGround), with the land's
  // wandering edge without its finest wander: no straight end and no corner of a hex.
  const g = buildingGround(model.map);
  if (g && (s.mat === MAT.meadow || s.mat === MAT.forest || s.mat === MAT.hill) && nearGround(g, wx, wy) && planningSiteEdge(g, wx, wy) < 0) s.mat = MAT.site;
  riverAt(model, rv(model, shown), own, wx, wy, s);
}

/** The river from told hexes only (shownRiver), or the land's own where everything may be told. */
function rv(model: GroundModel, shown: ((index: number) => boolean) | undefined): RiverSet {
  return shown ? shownRiver(model.map, shown) : model.f;
}

/** The river's bed at a point, if it lies in it. */
function riverAt(model: GroundModel, set: RiverSet, own: number, wx: number, wy: number, s: Sample): void {
  const river = set.riverNear[own] ?? [];
  if (river.length === 0) return;
  nearest(set.river, river, wx, wy, near);
  if (near.d < riverHalfWidth(set, near.curve, near.s)) {
    s.mat = MAT.bed;
    s.shoal = fordAt(set, near);
  }
}
