/**
 * The building ground of the ark's footprint (decision 79): where it lies and where the ark stands
 * on it. A module of its own, so the worn paths (features.ts) can end at the ark without importing
 * the ground painter.
 */

import type { GameMap } from '../sim/index.ts';
import { worldCentre } from './hex.ts';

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
  /**
   * Where the ark stands (world x of its east end, next to home) and the strip along the ark's row
   * that is levelled for it too: the longest design (350 cubits) is longer than the rectangle, and
   * reaches as far as the ark's own row of hexes does.
   */
  readonly arkEast: number;
  readonly strip: { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number };
}

/** The longest hull of any design (cubits) and the widest (data/design.ts options), for the levelled strip. */
const LONGEST_HULL = 350;
const WIDEST_HULL = 60;
/** A cubit in world units (0.445 m; a hex is 20 m). */
const CUBIT_WORLD = 0.445 / 20;

/** How far the levelled ground eases back into the land round it (world units). */
export const BUILDING_FEATHER = 0.14;
/** How high the levelled ground lies (world units). */
export const BUILDING_LEVEL = 0.01;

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
    // The ark's own row: its hexes' west and east sides, with the ark set in the middle of what is left.
    const own = ark ? hexes.filter((h) => h.row === ark.row).map((h) => worldCentre(h.col, h.row).x) : [];
    const rowW = own.length > 0 ? Math.min(...own) - 0.5 : x0;
    const rowE = own.length > 0 ? Math.max(...own) + 0.5 : x1;
    const longest = LONGEST_HULL * CUBIT_WORLD;
    const arkEast = Math.min(rowE, rowE - Math.max(0, rowE - rowW - longest) / 2);
    const half = (WIDEST_HULL * CUBIT_WORLD) / 2 + 0.06;
    const strip = { x0: Math.min(x0 + BUILDING_FEATHER, arkEast - longest - 0.04), x1: Math.max(x1 - BUILDING_FEATHER, arkEast + 0.04), y0: rowY - half, y1: rowY + half };
    out = { x0: x0 + BUILDING_FEATHER, x1: x1 - BUILDING_FEATHER, y0: top + BUILDING_FEATHER, y1: bottom - BUILDING_FEATHER, rowY, eastX: x1 - BUILDING_FEATHER - 0.02, arkEast, strip };
  }
  grounds.set(map, out);
  return out;
}

/** Half the height of a hex's flat side (from the middle of a row to where the hex's sides end), world units. */
const HEX_SIDE_HALF = 0.2887;

// ----- Worn work tracks on the building ground -----

/**
 * The worn tracks of the work on the building ground (ground.ts paints them). A long track runs west
 * along the south side, where the gear stands, from near the ground's east edge (home lies east); a few
 * branches part from it at a slant and bend up to the hull's south wall; a shorter track runs along
 * the north side to the log pile there. Branches only part from the long track and never meet each
 * other or the north track, so no two tracks cross, and none meets another at a right angle.
 */
export interface SiteTracks {
  /** The long track and the north track: y = y + Σ a·sin(k·x + p), from x0 to x1 (world units). */
  readonly south: Wave;
  readonly north: Wave;
  /** The branches as polylines, each with its bounding box. */
  readonly branches: readonly { readonly pts: readonly { x: number; y: number }[]; readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number }[];
}

interface Wave {
  readonly x0: number;
  readonly x1: number;
  readonly y: number;
  readonly a: readonly [number, number];
  readonly k: readonly [number, number];
  readonly p: readonly [number, number];
}

/** Half width of a track's trodden middle and of its soft edge (world units). */
export const TRACK_HALF = 0.009;
export const TRACK_EDGE = 0.016;

const tracks = new WeakMap<BuildingGround, SiteTracks>();

/** A number in [0, 1) from integers (the tracks' own small hash; the same ground gives the same tracks). */
function unit(a: number, b: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x51, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

const waveY = (w: Wave, x: number): number => w.y + w.a[0] * Math.sin(w.k[0] * x + w.p[0]) + w.a[1] * Math.sin(w.k[1] * x + w.p[1]);
const waveSlope = (w: Wave, x: number): number => w.a[0] * w.k[0] * Math.cos(w.k[0] * x + w.p[0]) + w.a[1] * w.k[1] * Math.cos(w.k[1] * x + w.p[1]);

/** The work tracks of a building ground. */
export function siteTracks(g: BuildingGround): SiteTracks {
  const hit = tracks.get(g);
  if (hit) return hit;
  const seed = Math.round(g.x0 * 97 + g.y0 * 131);
  const wave = (x0: number, x1: number, y: number, salt: number, amp: number): Wave => ({
    x0,
    x1,
    y,
    a: [amp, amp * 0.4],
    k: [2.1 + unit(seed, salt) * 0.8, 5.3 + unit(seed, salt + 1) * 1.5],
    p: [unit(seed, salt + 2) * 6.28, unit(seed, salt + 3) * 6.28],
  });
  // The long track: between the hull's widest wall and the ground's south edge, fading out before
  // its east edge (so it never runs into the worn paths that come in from home).
  const southY = g.strip.y1 + 0.055;
  const south = wave(g.x0 + 0.25, g.x1 - 0.2, southY, 11, 0.028);
  // The north track: from the east edge to the log pile against the north edge (ark.ts `siteWork`).
  const north = wave(Math.min(g.x1 - 0.8, g.arkEast - 1.6), g.x1 - 0.2, (g.strip.y0 + g.y0) / 2 + 0.05, 21, 0.018);
  // Branches: part from the long track at a slant towards the west and bend up to the hull's south wall.
  const branches: SiteTracks['branches'][number][] = [];
  const span = south.x1 - 0.4 - (south.x0 + 0.6);
  const count = Math.max(1, Math.min(4, Math.floor(span / 1.4)));
  for (let i = 0; i < count; i++) {
    const xf = south.x0 + 0.6 + 0.42 + (span * (i + 0.15 + unit(seed, 31 + i) * 0.7)) / count;
    const y0 = waveY(south, xf);
    // The long track's heading here (towards the west), and the branch's: about 22° off it, to the north.
    const slope = waveSlope(south, xf);
    const len = Math.hypot(1, slope);
    const dx = -1 / len;
    const dy = -slope / len;
    const turn = 0.38 + unit(seed, 41 + i) * 0.12;
    const hx = dx * Math.cos(turn) - dy * Math.sin(turn);
    const hy = dx * Math.sin(turn) + dy * Math.cos(turn);
    const p1 = { x: xf + hx * 0.22, y: y0 + hy * 0.22 };
    const p2 = { x: xf - 0.36 - unit(seed, 51 + i) * 0.12, y: g.rowY + 0.5 };
    const pts: { x: number; y: number }[] = [];
    for (let k = 0; k <= 14; k++) {
      const t = k / 14;
      const u = 1 - t;
      pts.push({ x: u * u * xf + 2 * u * t * p1.x + t * t * p2.x, y: u * u * y0 + 2 * u * t * p1.y + t * t * p2.y });
    }
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const m = TRACK_HALF + TRACK_EDGE + 0.03;
    branches.push({ pts, x0: Math.min(...xs) - m, x1: Math.max(...xs) + m, y0: Math.min(...ys) - m, y1: Math.max(...ys) + m });
  }
  const out = { south, north, branches };
  tracks.set(g, out);
  return out;
}

/**
 * How far a point lies from the nearest work track's middle line (world units), and how much of the
 * track is there along its length (0–1: the tracks fade in and out at their ends).
 */
export function trackDistance(t: SiteTracks, wx: number, wy: number): { d: number; along: number } {
  let d = Infinity;
  let along = 0;
  for (const w of [t.south, t.north]) {
    if (wx < w.x0 - 0.05 || wx > w.x1 + 0.05) continue;
    const dw = Math.abs(wy - waveY(w, wx)) / Math.hypot(1, waveSlope(w, wx));
    if (dw < d) {
      d = dw;
      along = smooth(w.x0 - 0.05, w.x0 + 0.3, wx) * smooth(w.x1 + 0.05, w.x1 - 0.2, wx);
    }
  }
  for (const b of t.branches) {
    if (wx < b.x0 || wx > b.x1 || wy < b.y0 || wy > b.y1) continue;
    const n = b.pts.length;
    for (let i = 0; i + 1 < n; i++) {
      const p = b.pts[i] as { x: number; y: number };
      const q = b.pts[i + 1] as { x: number; y: number };
      const ex = q.x - p.x;
      const ey = q.y - p.y;
      const s = Math.max(0, Math.min(1, ((wx - p.x) * ex + (wy - p.y) * ey) / (ex * ex + ey * ey)));
      const dd = Math.hypot(wx - p.x - ex * s, wy - p.y - ey * s);
      if (dd < d) {
        d = dd;
        // A branch is worn as deep as the long track where it parts, and fades out at the wall.
        along = smooth(1, 0.55, (i + s) / (n - 1));
      }
    }
  }
  return { d, along };
}

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
