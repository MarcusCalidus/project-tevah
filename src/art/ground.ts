/**
 * The ground model: what lies at any point of the map, how high it is, and what colour it has
 * before and after lighting. Pure functions of world coordinates (see hex.ts), with no canvas and no
 * DOM, so that the same point always gives the same answer, in every chunk and in tests.
 *
 * How the land is put together, for a world point p:
 * 1. Land cover (meadow, forest floor, hill) is read from the hex under p moved by a smooth noise
 *    offset, so that stretches of one cover flow across hex borders and different covers meet along
 *    a soft, irregular line instead of a straight hex side.
 * 2. Features that belong to one hex are read from the hex under p itself, kept inside its edges:
 *    a field's soil and furrows, the clay of a yard, the levelled building ground, a tar seep.
 *    Furrows end before the hex edge, so they never meet a border line.
 * 3. The river is a band round centre lines that run from each river hex's middle to the edges it
 *    shares with other river hexes; a ford widens it into shallows with sand bars.
 * 4. Height: soft multi-octave relief, rises on hills (set off the hex centre), the river low in
 *    its bed, the tar seep in a hollow, yards and the building ground levelled.
 *
 * Lighting (one light, from the upper left) and texture only move a colour along its palette ramp
 * (towards `paper` or `dusk`) or mix two palette colours; no other hue appears.
 */

import type { GameMap, TerrainId } from '../sim/index.ts';
import { DIRECTION_ANGLES, hexAtWorld, worldCentre } from './hex.ts';
import { hashInts, Variation, SALT } from './hash.ts';
import { fbm, NOISE } from './noise.ts';
import { PALETTE } from './palette.ts';
import type { ColourName, Rgb } from './palette.ts';
import { riverLinks } from './water.ts';

// ----- Materials -----

export const MAT = {
  meadow: 0,
  forest: 1,
  hill: 2,
  soil: 3,
  clay: 4,
  site: 5,
  water: 6,
  shallows: 7,
  wet: 8,
  sand: 9,
  tar: 10,
  stain: 11,
} as const;
export type Material = (typeof MAT)[keyof typeof MAT];

/** Land cover of each terrain: the ground that flows across hex borders. */
const COVER: Readonly<Record<TerrainId, Material>> = {
  plain: MAT.meadow,
  field: MAT.meadow,
  forest: MAT.forest,
  hill: MAT.hill,
  water: MAT.meadow,
  ford: MAT.meadow,
  tarpit: MAT.meadow,
  settlement: MAT.meadow,
  home: MAT.meadow,
  ark: MAT.meadow,
};

// ----- Shapes, in world units (one hex width) -----

/** How far, at most, land cover is pushed across a hex border. */
const WARP_REACH = 0.17;
/** Fine raggedness of cover edges. */
const WARP_FINE = 0.04;
/** Relief everywhere, and extra relief under hills. */
const RELIEF = 0.035;
const HILL_RELIEF = 0.06;
/** River: half width of the water, of the wet edge outside it, and of the sand beyond. */
const WATER_HALF = 0.14;
const WET_EDGE = 0.03;
const BANK = 0.07;
/** How much wider the water gets at a ford, and how far the widening reaches from the ford's middle. */
const FORD_WIDEN = 0.07;
const FORD_REACH = 0.55;
/** Smallest scale (pixels per hex) at which water shows ripples. */
const RIPPLE_MIN_SCALE = 40;
/** Depth of the river bed below the land. */
const RIVER_DEPTH = 0.07;
/** A field's soil keeps this far inside its hex edges. */
const FIELD_INSET = 0.09;
/** How much a field's outline is rounded towards a circle (0 a hex, 1 a circle). */
export const FIELD_ROUND = 0.45;
/** Rise of a furrow's ridge. */
const FURROW_RIDGE = 0.006;
/** Yard of a settlement or home: radius of its clay patch. */
const YARD_RADIUS = 0.36;
/** Building ground: half its length and half its depth. */
export const SITE_HALF_LENGTH = 0.4;
export const SITE_HALF_DEPTH = 0.13;
/** The building ground is levelled a little above the land round it, so its edge catches the light. */
const SITE_RAISE = 0.02;
/** Tar seep: centre offset from the hex centre (below and right of it, away from a figure's head), radii, hollow. */
const SEEP = { x: 0.07, y: 0.16, rx: 0.25, ry: 0.13, depth: 0.05 } as const;
const SEEP_SMALL = { x: 0.25, y: -0.13, rx: 0.08, ry: 0.045 } as const;
/** Stain of tar in the soil round a seep, as a share of the seep's radii beyond it. */
const STAIN = 0.45;

/** Furrow spacing in world units at a scale: never closer than five screen pixels. */
export function furrowSpacing(scale: number): number {
  return Math.max(0.065, 5 / scale);
}

/** Distance from a hex's middle in hex terms (0.5 on its edges), untilted local coordinates. */
export function hexDistance(lx: number, ly: number): number {
  const a = Math.abs(lx);
  const b = Math.abs(lx * 0.5 + ly * 0.8660254);
  const c = Math.abs(-lx * 0.5 + ly * 0.8660254);
  return Math.max(a, b, c);
}

/** The edge a field's soil keeps to, at a scale. */
export function fieldEdge(scale: number): number {
  return 0.5 - Math.max(FIELD_INSET, 4 / scale);
}

// ----- The model of one map -----

interface Mound {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly h: number;
}

interface Arm {
  /** Centre line points, x and y pairs, world units. */
  readonly pts: readonly number[];
  readonly ford: boolean;
}

export interface GroundModel {
  readonly map: GameMap;
  /** Terrain of each hex. */
  readonly terrain: readonly TerrainId[];
  /** River arms near each hex (its own and its neighbours'). */
  readonly armsNear: readonly (readonly Arm[])[];
  /** Middles of fords near each hex. */
  readonly fordsNear: readonly (readonly { x: number; y: number }[])[];
  /** Hill rises near each hex. */
  readonly moundsNear: readonly (readonly Mound[])[];
}

const models = new WeakMap<GameMap, GroundModel>();

export function groundModel(map: GameMap): GroundModel {
  const cached = models.get(map);
  if (cached) return cached;
  const n = map.hexes.length;
  const terrain = map.hexes.map((h) => h.terrain);
  const ownArms: Arm[][] = Array.from({ length: n }, () => []);
  const ownMounds: Mound[][] = Array.from({ length: n }, () => []);
  for (const hex of map.hexes) {
    const c = worldCentre(hex.col, hex.row);
    if (hex.terrain === 'water' || hex.terrain === 'ford') ownArms[hex.index] = riverArms(hex.col, hex.row, c, riverLinks(map, hex.index), hex.terrain === 'ford');
    if (hex.terrain === 'hill') ownMounds[hex.index] = hillMounds(hex.col, hex.row, c);
  }
  const near = <T>(own: readonly (readonly T[])[], i: number): T[] => [...(own[i] ?? []), ...neighbourList(map, i).flatMap((j) => own[j] ?? [])];
  const model: GroundModel = {
    map,
    terrain,
    armsNear: map.hexes.map((h) => near(ownArms, h.index)),
    fordsNear: map.hexes.map((h) =>
      [h.index, ...neighbourList(map, h.index)].filter((j) => terrain[j] === 'ford').map((j) => {
        const x = map.hexes[j] as { col: number; row: number };
        return worldCentre(x.col, x.row);
      }),
    ),
    moundsNear: map.hexes.map((h) => near(ownMounds, h.index)),
  };
  models.set(map, model);
  return model;
}

function neighbourList(map: GameMap, index: number): number[] {
  const hex = map.hexes[index];
  if (!hex) return [];
  const out: number[] = [];
  for (const [dq, dr] of [
    [1, 0],
    [1, -1],
    [0, -1],
    [-1, 0],
    [-1, 1],
    [0, 1],
  ] as const) {
    const r = hex.r + dr;
    const col = hex.q + dq + (r - (r & 1)) / 2;
    if (r >= 0 && r < map.rows && col >= 0 && col < map.cols) out.push(r * map.cols + col);
  }
  return out;
}

/** Arms of the river on one hex: gentle curves from near its middle to the shared edges' midpoints. */
function riverArms(col: number, row: number, c: { x: number; y: number }, links: readonly boolean[], ford: boolean): Arm[] {
  const v = new Variation(hashInts(col, row, SALT.water));
  const mid = { x: c.x + v.range(-0.04, 0.04), y: c.y + v.range(-0.04, 0.04) };
  const arms: Arm[] = [];
  links.forEach((on, d) => {
    if (!on) return;
    const a = DIRECTION_ANGLES[d] as number;
    const wobble = v.range(-0.05, 0.05);
    const p3 = { x: c.x + Math.cos(a) * 0.5, y: c.y + Math.sin(a) * 0.5 };
    // The last control point lies on the arm's own line, so the arm meets the edge square and its neighbour's arm exactly.
    const p2 = { x: c.x + Math.cos(a) * 0.3, y: c.y + Math.sin(a) * 0.3 };
    const p1 = { x: (mid.x + p2.x) / 2 - Math.sin(a) * wobble, y: (mid.y + p2.y) / 2 + Math.cos(a) * wobble };
    const pts: number[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const s = 1 - t;
      pts.push(s * s * s * mid.x + 3 * s * s * t * p1.x + 3 * s * t * t * p2.x + t * t * t * p3.x, s * s * s * mid.y + 3 * s * s * t * p1.y + 3 * s * t * t * p2.y + t * t * t * p3.y);
    }
    arms.push({ pts, ford });
  });
  // A river hex with no river neighbour is a small lake: one arm of no length.
  if (arms.length === 0) arms.push({ pts: [mid.x, mid.y, mid.x + 0.001, mid.y], ford });
  return arms;
}

/** Rises of a hill hex: two or three, never centred on the hex's middle (a round rise behind a head reads as a halo). */
function hillMounds(col: number, row: number, c: { x: number; y: number }): Mound[] {
  const v = new Variation(hashInts(col, row, SALT.hill));
  const side = v.sign();
  const out: Mound[] = [
    { x: c.x + side * v.range(0.16, 0.24), y: c.y - v.range(0.02, 0.1), r: v.range(0.3, 0.38), h: v.range(0.24, 0.3) },
    { x: c.x - side * v.range(0.14, 0.22), y: c.y + v.range(0.12, 0.2), r: v.range(0.26, 0.32), h: v.range(0.15, 0.2) },
  ];
  if (v.next() < 0.5) out.push({ x: c.x + side * v.range(0.0, 0.1), y: c.y + v.range(0.3, 0.36), r: 0.18, h: 0.06 });
  return out;
}

// ----- Sampling -----

/** What lies at one point. Reused between calls, to keep the painter's inner loop free of garbage. */
export interface Sample {
  mat: Material;
  height: number;
  /** Material-specific: water depth 0–1; furrow −1–1; tar closeness 0–1. */
  aux: number;
  /** Material-specific: ripple strength 0–1. */
  aux2: number;
  /** Water only: how shallow it is at a ford (0 river, 1 ford shallows), and how much of a sand bar shows (0–1). */
  shoal: number;
  bar: number;
}

export function newSample(): Sample {
  return { mat: MAT.meadow, height: 0, aux: 0, aux2: 0, shoal: 0, bar: 0 };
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

/**
 * Fills `s` with what lies at world point (wx, wy). `scale` is pixels per hex width; texture finer
 * than a few pixels at that scale is left out. `flat` (the planning view) skips relief and the
 * cover's flow across borders.
 */
export function sampleGround(model: GroundModel, wx: number, wy: number, scale: number, flat: boolean, s: Sample): void {
  const minWave = 4 / scale;
  const own = clampIndex(model, wx, wy);
  const ownTerrain = model.terrain[own] as TerrainId;
  const ownHex = model.map.hexes[own] as { col: number; row: number };
  const c = worldCentre(ownHex.col, ownHex.row);
  const lx = wx - c.x;
  const ly = wy - c.y;

  // 1. Land cover, flowing across borders.
  let coverIndex = own;
  if (!flat) {
    const dx = fbm(wx * 2.2, wy * 2.2, NOISE.warp, 3) * WARP_REACH + fbm(wx * 9, wy * 9, NOISE.edge, 2, minWave) * WARP_FINE;
    const dy = fbm(wx * 2.2 + 7.1, wy * 2.2 - 3.3, NOISE.warp2, 3) * WARP_REACH + fbm(wx * 9 + 2.5, wy * 9 + 5.1, NOISE.edge, 2, minWave) * WARP_FINE;
    coverIndex = clampIndex(model, wx + dx, wy + dy);
  }
  s.mat = COVER[model.terrain[coverIndex] as TerrainId];
  s.aux = 0;
  s.aux2 = 0;
  s.shoal = 0;
  s.bar = 0;
  let h = flat ? 0 : fbm(wx * 1.6, wy * 1.6, NOISE.relief, 4, minWave) * RELIEF;

  if (!flat) {
    // Rises of nearby hills.
    for (const m of model.moundsNear[own] ?? []) {
      const ddx = (wx - m.x) / m.r;
      const ddy = (wy - m.y) / m.r;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 < 1) {
        const k = 1 - d2;
        h += m.h * Math.pow(k, 1.6) * (1 + fbm(wx * 5, wy * 5, NOISE.relief + 1, 3, minWave) * 0.45);
      }
    }
    if (s.mat === MAT.hill) h += fbm(wx * 3, wy * 3, NOISE.relief + 2, 3, minWave) * HILL_RELIEF;
  }

  // 2. Features of the hex itself, kept inside its edges.
  const hd = hexDistance(lx, ly);
  switch (ownTerrain) {
    case 'field': {
      const edge = fieldEdge(scale) + (flat ? 0 : fbm(wx * 8, wy * 8, NOISE.soil, 2, minWave) * 0.015);
      // A hex with rounded corners: never a copy of the hex outline.
      const fd = hd * (1 - FIELD_ROUND) + Math.hypot(lx, ly) * FIELD_ROUND * 0.93;
      if (fd < edge) {
        s.mat = MAT.soil;
        const spacing = furrowSpacing(scale);
        // Furrows fade out before the soil's edge, so each one ends inside it.
        const fade = smoothstep(edge, edge - 0.08, fd);
        s.aux = flat ? 0 : Math.sin((wy / spacing) * Math.PI * 2) * fade;
        h = h * 0.4 + s.aux * FURROW_RIDGE;
      }
      break;
    }
    case 'settlement':
    case 'home': {
      const r = YARD_RADIUS * (1 + (flat ? 0 : fbm(wx * 4, wy * 4, NOISE.soil + 1, 2, minWave) * 0.15));
      const d = Math.hypot(lx, ly * 1.15) / r;
      if (d < 1) {
        s.mat = MAT.clay;
        h *= 0.3 + 0.7 * d * d;
      }
      break;
    }
    case 'ark': {
      const inSite = Math.abs(lx) < SITE_HALF_LENGTH && Math.abs(ly) < SITE_HALF_DEPTH;
      if (inSite) {
        s.mat = MAT.site;
        h = SITE_RAISE;
      } else {
        // The land round the levelled ground runs down to it.
        const ex = Math.max(0, Math.abs(lx) - SITE_HALF_LENGTH);
        const ey = Math.max(0, Math.abs(ly) - SITE_HALF_DEPTH);
        h *= smoothstep(0, 0.12, Math.hypot(ex, ey));
      }
      break;
    }
    case 'tarpit': {
      const big = seepValue(lx - SEEP.x, ly - SEEP.y, SEEP.rx, SEEP.ry, wx, wy, minWave, flat);
      const small = seepValue(lx - SEEP_SMALL.x, ly - SEEP_SMALL.y, SEEP_SMALL.rx, SEEP_SMALL.ry, wx, wy, minWave, flat);
      const d = Math.min(big, small);
      if (d < 1) {
        s.mat = MAT.tar;
        s.aux = 1 - d;
        h -= SEEP.depth * (1 - d * d) * (big < small ? 1 : 0.5);
      } else if (!flat && d < 1 + STAIN) {
        s.mat = MAT.stain;
        s.aux = 1 - (d - 1) / STAIN;
        h -= SEEP.depth * 0.1 * s.aux;
      }
      break;
    }
    default:
      break;
  }

  // 3. The river.
  const low = (model.armsNear[own] ?? []).length > 0 ? river(model, own, wx, wy, minWave, flat, s) : 0;
  if (s.mat === MAT.water || s.mat === MAT.shallows) h = -RIVER_DEPTH * (0.4 + 0.6 * s.aux);
  else if (low > 0) h -= RIVER_DEPTH * low;
  s.height = flat ? 0 : h;
}

/** Normalised distance from a seep's middle (1 on its rim), with a ragged, lopsided outline. */
function seepValue(dx: number, dy: number, rx: number, ry: number, wx: number, wy: number, minWave: number, flat: boolean): number {
  // A second lobe to the left makes it lopsided: never a round pool.
  const lobe = Math.hypot((dx + rx * 0.55) / (rx * 0.5), (dy - ry * 0.15) / (ry * 0.75));
  const main = Math.hypot(dx / rx, dy / ry);
  const d = Math.min(main, lobe);
  return flat ? d : d + fbm(wx * 7, wy * 7, NOISE.tar, 3, minWave) * 0.22;
}

/** Sets the river's material at a point, if any; returns how low the land lies there (0 far away, 1 at the water). */
function river(model: GroundModel, own: number, wx: number, wy: number, minWave: number, flat: boolean, s: Sample): number {
  let best = Infinity;
  let tx = 1;
  let ty = 0;
  for (const arm of model.armsNear[own] ?? []) {
    const p = arm.pts;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i] as number;
      const ay = p[i + 1] as number;
      const bx = p[i + 2] as number;
      const by = p[i + 3] as number;
      const ex = bx - ax;
      const ey = by - ay;
      const len2 = ex * ex + ey * ey || 1e-9;
      const t = Math.min(1, Math.max(0, ((wx - ax) * ex + (wy - ay) * ey) / len2));
      const qx = ax + ex * t - wx;
      const qy = ay + ey * t - wy;
      const d = qx * qx + qy * qy;
      if (d < best) {
        best = d;
        const len = Math.sqrt(len2);
        tx = ex / len;
        ty = ey / len;
      }
    }
  }
  const d = Math.sqrt(best);
  // Arms run outwards from each hex's middle; give the flow one sense everywhere (towards +x, or +y
  // where it runs straight down), so that textures along it do not flip where two arms meet.
  if (tx < -1e-6 || (Math.abs(tx) <= 1e-6 && ty < 0)) {
    tx = -tx;
    ty = -ty;
  }
  // A ford widens the river over a stretch along the flow, not in a round pool.
  let ford = 0;
  for (const f of model.fordsNear[own] ?? []) {
    const along = Math.abs((wx - f.x) * tx + (wy - f.y) * ty);
    const across = Math.abs(-(wx - f.x) * ty + (wy - f.y) * tx);
    if (across < 0.5) ford = Math.max(ford, 1 - along / FORD_REACH);
  }
  ford = smoothstep(0, 0.5, ford);
  const half = WATER_HALF + FORD_WIDEN * ford + (flat ? 0 : fbm(wx * 5, wy * 5, NOISE.water, 2, minWave) * 0.02);
  const low = flat ? 0 : smoothstep(half + BANK + 0.12, half, d);
  if (d < half) {
    s.aux = 1 - d / half;
    // Ripples only where they are several pixels long and wide; at small sizes they would read as specks.
    // Textures in the water come from plain world-space noise: coordinates along the flow would jump
    // where two arms meet. Gating by the distance to the bank stretches them along the river anyway.
    const fine = Math.min(9, 1 / (minWave * 2));
    s.aux2 = flat || minWave > 4 / RIPPLE_MIN_SCALE ? 0 : smoothstep(0.35, 0.7, fbm(wx * fine, wy * fine, NOISE.ripple, 2)) * smoothstep(0.1, 0.4, s.aux);
    // A ford fades in and out along the river: no edge is drawn across the water.
    s.mat = MAT.water;
    s.shoal = ford;
    // Sand bars lie along the banks and the flow, never across the water, with soft edges.
    s.bar = flat ? 0 : ford * smoothstep(0.55, 0.15, s.aux) * smoothstep(0.05, 0.35, fbm(wx * 3, wy * 3, NOISE.ripple + 5, 3));
  } else if (!flat && d < half + WET_EDGE) {
    s.mat = MAT.wet;
    s.aux = 1 - (d - half) / WET_EDGE;
  } else if (!flat && d < half + BANK * (0.6 + 0.6 * fbm(wx * 6, wy * 6, NOISE.water + 3, 2, minWave))) {
    s.mat = MAT.sand;
  }
  return low;
}

// ----- Colour -----

/** A colour as three floats 0–255. */
type Triple = [number, number, number];

const unpack = (c: Rgb): Triple => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const tone = (name: ColourName, t: 'deep' | 'shade' | 'base' | 'light' | 'pale' = 'base'): Triple => unpack(PALETTE[name][t]);

const PAPER = unpack(PALETTE.paper.base);
const DUSK = unpack(PALETTE.dusk.base);
const HAZE = tone('sky', 'light');

const C = {
  meadow: tone('meadow'),
  meadowWarm: tone('crop', 'light'),
  forest: tone('forestFloor'),
  litter: tone('earth', 'shade'),
  hill: tone('hill'),
  earth: tone('earth', 'light'),
  soil: tone('soil'),
  clay: tone('clay'),
  site: tone('clay', 'light'),
  waterShallow: tone('water', 'light'),
  water: tone('water'),
  waterDeep: tone('water', 'shade'),
  ripple: tone('water', 'pale'),
  shallows: tone('shallows'),
  sand: tone('sand'),
  wet: tone('sand', 'deep'),
  tar: tone('tar'),
  gloss: tone('tar', 'pale'),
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

/**
 * The colour of a sample: its material's texture, then the light (`light`, a ramp step, negative in
 * shade), then the haze of distance (`haze`, 0 near to about 0.1 far). Writes r, g, b into `out` at `o`.
 * `slope` is the steepness of the ground there (0 flat).
 */
export function shadeSample(s: Sample, wx: number, wy: number, scale: number, flat: boolean, light: number, slope: number, haze: number, out: Uint8ClampedArray, o: number): void {
  const minWave = 4 / scale;
  const col = scratch;
  let step = 0;
  const grain = flat ? 0 : fbm(wx * 14, wy * 14, NOISE.grassFine, 2, minWave);
  switch (s.mat) {
    case MAT.meadow: {
      mixInto(col, C.meadow, C.meadowWarm, flat ? 0 : smoothstep(0.15, 0.6, fbm(wx * 1.3, wy * 1.3, NOISE.grass, 3)) * 0.35);
      if (!flat) step = fbm(wx * 5, wy * 5, NOISE.grass + 1, 3, minWave) * 0.16 + grain * 0.08;
      break;
    }
    case MAT.forest:
      mixInto(col, C.forest, C.litter, flat ? 0 : smoothstep(0.1, 0.6, fbm(wx * 4, wy * 4, NOISE.grass + 2, 3, minWave)) * 0.45);
      step = grain * 0.12 - 0.04;
      break;
    case MAT.hill:
      mixInto(col, C.hill, C.earth, flat ? 0 : smoothstep(0.5, 1.2, slope) * 0.6);
      step = grain * 0.1 + Math.min(0.15, s.height * 0.5);
      break;
    case MAT.soil:
      mixInto(col, C.soil, C.soil, 0);
      step = s.aux * 0.14 + grain * 0.08;
      break;
    case MAT.clay:
      mixInto(col, C.clay, C.clay, 0);
      step = grain * 0.1;
      break;
    case MAT.site:
      mixInto(col, C.site, C.site, 0);
      step = (flat ? 0 : fbm(wx * 1.5, wy * 30, NOISE.soil + 3, 1)) * 0.05;
      break;
    case MAT.water:
      if (flat) mixInto(col, C.water, C.water, 0);
      else if (s.aux < 0.5) mixInto(col, C.waterShallow, C.water, s.aux * 2);
      else mixInto(col, C.water, C.waterDeep, (s.aux - 0.5) * 2);
      mixInto(col, col, C.shallows, s.shoal * 0.85);
      mixInto(col, col, C.ripple, s.aux2 * 0.4 * (1 - s.bar));
      mixInto(col, col, C.sand, s.bar);
      break;
    case MAT.shallows:
      mixInto(col, C.shallows, C.sand, (1 - s.aux) * 0.35);
      mixInto(col, col, C.ripple, s.aux2 * 0.35);
      break;
    case MAT.wet:
      mixInto(col, C.sand, C.wet, 0.4 + s.aux * 0.5);
      break;
    case MAT.sand:
      mixInto(col, C.sand, C.sand, 0);
      step = grain * 0.1;
      break;
    case MAT.tar: {
      // A dull gloss: broken streaks, strongest on the side that faces the light.
      const gloss = flat ? 0 : smoothstep(0.25, 0.65, fbm(wx * 5, wy * 12, NOISE.tar + 1, 2, minWave)) * smoothstep(0.1, 0.6, s.aux);
      mixInto(col, C.tar, C.gloss, gloss * 0.45);
      break;
    }
    case MAT.stain:
      mixInto(col, C.stain, C.tar, s.aux * 0.5);
      step = grain * 0.08;
      break;
  }
  rampInto(col, step + light);
  mixInto(col, col, HAZE, haze);
  out[o] = col[0];
  out[o + 1] = col[1];
  out[o + 2] = col[2];
  out[o + 3] = 255;
}
