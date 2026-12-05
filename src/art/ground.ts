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
 * 3. Features of one hex, kept inside its edges: a field's plot (soil with furrows at the plot's own
 *    angle and its crop, a bank of rough grass round it), the trodden yard of home and of a
 *    settlement, the levelled building ground with cut earth at its uphill (north) edge, a tar seep
 *    with stained ground round it. Furrows fade out before the plot's edge, so they never meet its
 *    bank, a path or a border.
 * 4. Worn paths from home: trodden earth.
 * 5. The river: a winding bed between banks, a darker channel swinging to the outside of bends, sand
 *    on the inside, wet edges; a ford spreads it wide and shallow over sand.
 *
 * Colours only mix palette colours or move along a palette ramp; no other hue appears.
 */

import type { GameMap, TerrainId } from '../sim/index.ts';
import { features, nearest, newNear } from './features.ts';
import type { Features, Near, Plot } from './features.ts';
import { hexAtWorld, worldCentre } from './hex.ts';
import { fbm, hash2, NOISE } from './noise.ts';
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
const RIVER_DEPTH = 0.07;
const CHANNEL_DEPTH = 0.04;
/** A ford: how much wider, and how far along the river the widening reaches. */
const FORD_WIDEN = 0.09;
const FORD_REACH = 0.5;
/** A field's plot keeps this far inside its hex edges; its outline is rounded and ragged. */
const FIELD_INSET = 0.1;
export const FIELD_ROUND = 0.45;
const FIELD_RAGGED = 0.03;
/** Width and rise of the low bank of rough grass round a plot; how flat a plot is levelled. */
const FIELD_BANK = 0.045;
const FIELD_BANK_RISE = 0.012;
const FIELD_LEVEL = 0.45;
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
/** How far the river's bank reaches beyond its water on each side (world units). */
export const RIVER_BANK = BANK;
const PATH_SINK = 0.005;
/** Tar seep: centre offset from the hex centre (below and right, away from a figure's head), radii, hollow. */
export const SEEP = { x: 0.06, y: 0.15, rx: 0.27, ry: 0.15, depth: 0.035 } as const;
export const SEEP_SMALL = { x: 0.26, y: -0.14, rx: 0.08, ry: 0.05 } as const;
/** The stain round a seep, as a share of the seep's radii beyond it. */
const STAIN = 0.55;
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

/** How far a plot may reach from its hex's middle (hex distance), so its bank stays inside the hex. */
const PLOT_REACH = 0.37;

const fract = (v: number): number => v - Math.floor(v);

/**
 * A plot's distance measure, FIELD_EDGE on its edge. Without a plot: a hex with rounded corners.
 * With one: a rounded, slightly lopsided quadrilateral laid along the plot's own furrows, with an
 * uneven outline, its size and shape drawn from the plot's phase; never a copy of the hex outline,
 * never an oval. It never reaches further than PLOT_REACH from the middle.
 */
export function plotDistance(lx: number, ly: number, plot?: Plot | null): number {
  const hexD = hexDistance(lx, ly);
  if (!plot) return hexD * (1 - FIELD_ROUND) + Math.hypot(lx, ly) * FIELD_ROUND * 0.93;
  const ca = Math.cos(plot.angle);
  const sa = Math.sin(plot.angle);
  const k = plot.phase;
  // Along the furrows and across them, the plot's middle set a little off the hex's middle.
  const u = ca * lx + sa * ly - (fract(k * 5.3) - 0.5) * 0.05;
  const v = -sa * lx + ca * ly - (fract(k * 9.1) - 0.5) * 0.04;
  const a = 0.35 + 0.05 * fract(k * 7.13);
  const b0 = 0.29 + 0.05 * fract(k * 3.71);
  // Wider at one end than the other: a plot follows the lie of the land, not a ruler.
  const b = b0 * (1 + (fract(k * 11.3) - 0.5) * 0.4 * Math.max(-1, Math.min(1, u / a)));
  const n = 3.4;
  const sd = Math.pow(Math.pow(Math.abs(u) / a, n) + Math.pow(Math.abs(v) / b, n), 1 / n);
  const th = Math.atan2(v, u);
  const wobble = 1 + 0.045 * Math.sin(2 * th + k * 20) + 0.035 * Math.sin(3 * th + k * 31) + 0.02 * Math.sin(5 * th + k * 47);
  return Math.max(sd * wobble * FIELD_EDGE, (hexD * FIELD_EDGE) / PLOT_REACH);
}

/** The plot's edge, without its raggedness. */
export const FIELD_EDGE = 0.5 - FIELD_INSET - FIELD_BANK;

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
function fordAt(f: Features, n: Near): number {
  let ford = 0;
  for (const fd of f.fords) if (fd.curve === n.curve) ford = Math.max(ford, 1 - Math.abs(n.s - fd.s) / FORD_REACH);
  return smoothstep(0, 0.6, ford);
}

/** Half the river's width at arc length `s` of river `curve`, with a ford's widening. */
export function riverHalfWidth(f: Features, curve: number, s: number): number {
  const n: Near = { d: 0, side: 1, s, k: 0, curve };
  return WATER_HALF * (1 + fbm(s * 1.3, curve * 7.3, NOISE.water, 2) * WATER_HALF_VARY) + FORD_WIDEN * fordAt(f, n);
}

const near: Near = newNear();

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

  switch (terrain) {
    case 'field': {
      const pd = plotDistance(lx, ly, f.plots[own]);
      const inside = smoothstep(FIELD_EDGE + FIELD_BANK, FIELD_EDGE, pd);
      const bank = Math.max(0, 1 - Math.abs((pd - FIELD_EDGE) / FIELD_BANK - 0.5) * 2);
      h = h * (1 - inside * FIELD_LEVEL) + FIELD_BANK_RISE * bank * bank * (3 - 2 * bank);
      break;
    }
    case 'settlement':
    case 'home': {
      // The yard is levelled; round a settlement the land is eased out a little further, so its pen
      // and tents stand level (still inside the hex, so it joins its neighbours).
      const d = Math.min(1, Math.hypot(lx, ly * 1.1) / (YARD_RADIUS[terrain] * (terrain === 'settlement' ? 1.33 : 1)));
      h *= terrain === 'settlement' ? 0.1 + 0.9 * d * d * d * d : 0.2 + 0.8 * d * d;
      break;
    }
    case 'ark':
      h = groundHeight(map, wx, wy, h);
      break;
    case 'tarpit': {
      const seep = seepAt(lx, ly, wx, wy);
      h -= SEEP.depth * smoothstep(1.35, 0.55, seep.d) * (seep.big ? 1 : 0.5);
      break;
    }
    default:
      break;
  }

  const paths = f.pathNear[own] ?? [];
  if (paths.length > 0) {
    nearest(f.paths, paths, wx, wy, near);
    // Paths are not worn into the levelled building ground.
    const level = terrain === 'ark' ? groundLevelShare(map, wx, wy) : 0;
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

/**
 * The building ground (decision 79): the whole of the ark's footprint is one levelled, trodden
 * ground, not a little site per hex. It is a rectangle that lies inside every footprint hex's row,
 * at least BUILDING_FEATHER from the footprint's outline, so the land eases back to its own height
 * before it meets a hex that is not footprint and the land stays continuous.
 */
export interface BuildingGround {
  /** World rectangle: x west to east, y north to south. */
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  /** The middle of the ark's row (world y), and the east end next to home (world x). */
  readonly rowY: number;
  readonly eastX: number;
}

/** How far the levelled ground eases back into the land round it (world units). */
const BUILDING_FEATHER = 0.14;
/** How high the levelled ground lies (world units). */
const BUILDING_LEVEL = 0.01;

const grounds = new WeakMap<GameMap, BuildingGround | null>();

/** The building ground of a map's ark footprint, or null if the map has none. */
export function buildingGround(map: GameMap): BuildingGround | null {
  const hit = grounds.get(map);
  if (hit !== undefined) return hit;
  const hexes = (map.arkFootprint ?? []).map((i) => map.hexes[i]).filter((h): h is NonNullable<typeof h> => h !== undefined);
  let out: BuildingGround | null = null;
  if (hexes.length > 0) {
    const rows = [...new Set(hexes.map((h) => h.row))].sort((a, b) => a - b);
    let x0 = -Infinity;
    let x1 = Infinity;
    for (const r of rows) {
      const xs = hexes.filter((h) => h.row === r).map((h) => worldCentre(h.col, h.row).x);
      x0 = Math.max(x0, Math.min(...xs) - 0.5);
      x1 = Math.min(x1, Math.max(...xs) + 0.5);
    }
    const top = worldCentre(0, rows[0] as number).y - HEX_SIDE_HALF;
    const bottom = worldCentre(0, rows[rows.length - 1] as number).y + HEX_SIDE_HALF;
    const ark = map.hexes[map.ark];
    const rowY = ark ? worldCentre(ark.col, ark.row).y : (top + bottom) / 2;
    out = { x0: x0 + BUILDING_FEATHER, x1: x1 - BUILDING_FEATHER, y0: top + BUILDING_FEATHER, y1: bottom - BUILDING_FEATHER, rowY, eastX: x1 - BUILDING_FEATHER - 0.02 };
  }
  grounds.set(map, out);
  return out;
}

/** Half the height of a hex's flat side (from the middle of a row to where the hex's sides end), world units. */
const HEX_SIDE_HALF = 0.2887;

/** How far a point lies outside the building ground's rectangle (0 inside). */
function outsideGround(g: BuildingGround, wx: number, wy: number): number {
  return Math.hypot(Math.max(0, g.x0 - wx, wx - g.x1), Math.max(0, g.y0 - wy, wy - g.y1));
}

/** Signed distance to the building ground's edge: negative inside, positive outside. */
function groundEdge(g: BuildingGround, wx: number, wy: number): number {
  const out = outsideGround(g, wx, wy);
  return out > 0 ? out : -Math.min(wx - g.x0, g.x1 - wx, wy - g.y0, g.y1 - wy);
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
  /** Bed: how much of a ford (0–1) and how much sand shows (0–1). */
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
}

export function newSample(): Sample {
  return { mat: MAT.meadow, aux: 0, shoal: 0, bar: 0, wear: 0, mass: 0, slope: 0, field: -1, wood: 0 };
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

  switch (terrain) {
    case 'field': {
      const plot = f.plots[own];
      const edge = FIELD_EDGE + fbm(wx * 6, wy * 6, NOISE.soil, 2, minWave) * FIELD_RAGGED;
      const pd = plotDistance(lx, ly, plot);
      if (pd < edge && plot) {
        s.mat = MAT.soil;
        s.field = own;
        const across = -Math.sin(plot.angle) * lx + Math.cos(plot.angle) * ly;
        // Furrows fade out before the plot's edge, so each ends inside it.
        const fade = smoothstep(edge, edge - 0.07, pd);
        s.aux = Math.sin((across / furrowSpacing(scale) + plot.phase) * Math.PI * 2) * fade;
      } else if (pd < edge + FIELD_BANK) {
        s.mat = MAT.bank;
        s.aux = 1 - Math.abs((pd - edge) / FIELD_BANK - 0.5) * 2;
      }
      break;
    }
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
    case 'ark': {
      // The building ground: trodden earth over the whole footprint, with a ragged edge where it
      // meets the grass; the grass round it worn.
      const g = buildingGround(model.map);
      if (g) {
        const d = groundEdge(g, wx, wy) - fbm(wx * 5, wy * 5, NOISE.soil + 4, 3, minWave) * 0.05;
        if (d < 0.03) s.mat = MAT.site;
        else s.wear = Math.max(s.wear, smoothstep(0.14, 0.03, d) * 0.8);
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

  if (s.mat !== MAT.soil && s.mat !== MAT.site && s.mat !== MAT.tar) {
    const paths = f.pathNear[own] ?? [];
    if (paths.length > 0) {
      nearest(f.paths, paths, wx, wy, near);
      const wobble = fbm(wx * 7, wy * 7, NOISE.edge + 2, 2, minWave) * 0.012;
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
    } else if (d < half + BANK * (0.6 + 0.7 * fbm(wx * 5, wy * 5, NOISE.water + 3, 2, minWave)) && s.mat !== MAT.forest && s.mat !== MAT.soil) {
      s.mat = MAT.sand;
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
  tarSkin: tone('tar', 'light'),
  stain: tone('earth', 'shade'),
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
    case MAT.soil:
      step = cropInto(col, field(s.field), s.aux, wx, wy, minWave) + grain * 0.05;
      break;
    case MAT.bank:
      // Rough, uncut grass on the plot's low bank: the meadow's own colour, a little drier and darker.
      step = meadowInto(col, wx, wy, scale, minWave);
      mixInto(col, col, C.bank, 0.3 + grain * 0.2);
      break;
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
      // Levelled, trodden earth: packed clay with darker trodden patches and chips of wood.
      mixInto(col, C.site, C.path, smoothstep(-0.1, 0.5, fbm(wx * 3.5, wy * 3.5, NOISE.soil + 6, 3, minWave)) * 0.55);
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
      mixInto(col, C.sand, C.wet, 0.45 + s.aux * 0.5);
      break;
    case MAT.sand:
      mixInto(col, C.sand, C.sandLight, smoothstep(-0.2, 0.4, grain) * 0.5);
      break;
    case MAT.tar:
      // A skin with wrinkles at close detail; the dull gloss comes from the roughness map and the light.
      mixInto(col, C.tar, C.tarSkin, smoothstep(0.4, 0.9, Math.abs(fbm(wx * 22, wy * 9, NOISE.tar + 2, 2, minWave))) * 0.6 * s.aux);
      break;
    case MAT.stain: {
      const blot = smoothstep(-0.1, 0.4, fbm(wx * 6, wy * 6, NOISE.tar + 3, 3, minWave));
      step = meadowInto(col, wx, wy, scale, minWave);
      mixInto(col, col, C.stain, s.aux * (0.4 + blot * 0.6));
      mixInto(col, col, C.tar, s.aux * s.aux * blot * 0.5);
      break;
    }
  }
  if (s.wear > 0) {
    // A worn path: the grass thins at its soft edge, the trodden earth shows in its middle.
    const w = s.wear * s.wear;
    mixInto(col, col, C.pathEdge, smoothstep(0.0, 0.6, s.wear) * 0.35);
    mixInto(col, col, C.path, w * (0.7 + grain * 0.3));
  }
  rampInto(col, step);
  out[o] = col[0];
  out[o + 1] = col[1];
  out[o + 2] = col[2];
  out[o + 3] = 255;
}

/** Roughness for the 3D material, 0 (shiny) to 1 (matt): water-bed and tar shiny, wet edges a little, the rest matt. */
export function roughnessOf(s: Sample, wx: number, wy: number): number {
  switch (s.mat) {
    case MAT.bed:
      return 0.08 + s.bar * 0.5;
    case MAT.tar:
      return 0.18 + smoothstep(0.3, 0.8, fbm(wx * 4, wy * 10, NOISE.tar + 1, 2)) * 0.15;
    case MAT.wet:
      return 0.45;
    case MAT.sand:
      return 0.75;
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
    default:
      mixInto(col, C.meadow, C.meadow, 0);
  }
  out[o] = col[0];
  out[o + 1] = col[1];
  out[o + 2] = col[2];
  out[o + 3] = 255;
}

/** The planning view's own sampling: flat fills by hex, the river as a flat band. */
export function samplePlanning(model: GroundModel, wx: number, wy: number, s: Sample): void {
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
  switch (terrain) {
    case 'forest':
      s.mat = MAT.forest;
      break;
    case 'hill':
      s.mat = MAT.hill;
      break;
    case 'field':
      if (plotDistance(lx, ly, f.plots[own]) < FIELD_EDGE) {
        s.mat = MAT.soil;
        s.field = own;
      }
      break;
    case 'settlement':
    case 'home':
      if (Math.hypot(lx, ly * 1.1) < YARD_RADIUS[terrain]) s.mat = MAT.clay;
      break;
    case 'ark': {
      const g = buildingGround(model.map);
      if (g && outsideGround(g, wx, wy) < 0.03) s.mat = MAT.site;
      break;
    }
    case 'tarpit':
      if (seepAt(lx, ly, wx, wy).d < 1) s.mat = MAT.tar;
      break;
    default:
      break;
  }
  const river = f.riverNear[own] ?? [];
  if (river.length > 0) {
    nearest(f.river, river, wx, wy, near);
    if (near.d < riverHalfWidth(f, near.curve, near.s)) {
      s.mat = MAT.bed;
      s.shoal = fordAt(f, near);
    }
  }
}
