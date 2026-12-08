/**
 * The game in real time (step 25b, round 2): where the work of the building ground and the tar pit is
 * done, so that the movement says what is done (CONTRIBUTING section 4). The turn-based layout
 * (art/ark.ts `siteWork` spots, art/family.ts `placesAt`) stays as the published map draws it; these
 * places replace three of its spots in the real-time path only:
 *
 * - **Hewing** (`hewSpot`; joining before the walls have places is hewing at a trestle, with the adze): the layout stands a hewer off the end of a trestle's log, looking along it,
 *   so that the blade comes down on the ground short of the log's end (and two hewers at two trestles
 *   stand back to back in the gap between them). Here a hewer stands beside the log, on the side the
 *   map's usual view sees, facing it: the two of a trestle at its two halves, 2.4 m apart, so that
 *   neither stands in the other's swing.
 * - **Gathering tar** (`tarSpot`): the layout's ring round a seep follows the stained hollow's radii,
 *   and its outer ring stands the gatherer on the grass several metres off the tar. Here a gatherer
 *   stands at the edge of the tar as the ground paints it, on its far side as the usual view sees it
 *   (so that the pool lies before the figure, below its head), facing it.
 */

import type { GameMap } from '../sim/index.ts';
import type { GearPlace, SiteWork } from '../art/ark.ts';
import { groundModel, MAT, newSample, sampleGround, SEEP } from '../art/ground.ts';
import { worldCentre } from '../art/hex.ts';

/** Scene units per metre. */
const M = 1 / 20;

/**
 * How far along a trestle's log from its middle each of its two hewers stands, metres: between the
 * trestles (at ±2.2 m), each at one half of the log (models_ark_gear.py `hewing`: the chips lie south
 * of the hewn half, 1.2 m from the middle).
 */
export const HEW_ALONG = 1.2;
/** How far from the log's line a hewer stands, metres (the log's radius is 0.32 m; the blade reaches about half a metre). */
export const HEW_OFF = 0.85;

/** A place to work: where, facing which way (it looks along (sin, cos) in x and y). */
export interface WorkPlace {
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
}

/** A hewing trestle: the gear that stands, or a station's (drawn unturned, art/ark.ts `withBusy`, whether or not someone works there yet). */
type Trestle = Pick<GearPlace, 'x' | 'y' | 'rotation' | 'halfX' | 'halfY'>;

/** The hewing trestle that a layout's hewer's spot (at a trestle's end) belongs to, and at which end. */
function trestleOf(site: SiteWork, x: number, y: number): { gear: Trestle; side: number } | null {
  let best: { gear: Trestle; side: number } | null = null;
  let bestD = Infinity;
  const trestles: Trestle[] = [...site.gear.filter((g) => g.kind === 'hewing'), ...site.stations.filter((q) => q.kind === 'hewing').map((q) => ({ x: q.x, y: q.y, rotation: 0, halfX: q.halfX, halfY: q.halfY }))];
  for (const g of trestles) {
    const c = Math.cos(g.rotation);
    const s = Math.sin(g.rotation);
    const dx = x - g.x;
    const dy = y - g.y;
    const lx = dx * c + dy * s;
    const lz = -dx * s + dy * c;
    if (Math.abs(lz) > g.halfY + 0.02 || Math.abs(lx) > g.halfX + 0.08) continue;
    // The layout's spots stand on the log's line, just off its end.
    const d = Math.abs(lz) + Math.abs(Math.abs(lx) - g.halfX);
    if (d < 0.07 && d < bestD) {
      bestD = d;
      best = { gear: g, side: lx >= 0 ? 1 : -1 };
    }
  }
  return best;
}

/**
 * A hewer's place beside the log of the trestle at whose end the layout put them (`x`, `y`): on the
 * trestle's south side (the side the usual view sees), at the half of the log of that end, facing the
 * log. Null when the spot belongs to no trestle that stands.
 */
export function hewSpot(site: SiteWork, x: number, y: number): WorkPlace | null {
  const t = trestleOf(site, x, y);
  if (!t) return null;
  const g = t.gear;
  const lx = t.side * Math.min(HEW_ALONG * M, g.halfX * 0.6);
  const lz = HEW_OFF * M;
  const c = Math.cos(g.rotation);
  const s = Math.sin(g.rotation);
  // The trestle is turned by −rotation about the vertical (render/ark.ts): local (x, z) to the map.
  return { x: g.x + lx * c - lz * s, y: g.y + lx * s + lz * c, rotation: Math.PI - g.rotation };
}

/** The round a figure keeps from a trestle's log, at every half metre along it, metres (the log is 0.64 m thick, the trestles' legs splay to 0.42 m). */
export const TRESTLE_KEEP = 0.5;

/**
 * What a walking figure keeps clear of at the building ground (art/family.ts `figureBlocks`), with each
 * long thing (a hewing trestle, a stack of beams or planks: longer than twice its depth) as a row of
 * rounds along it, each as deep as the thing, instead of one round as wide as it is long; and every
 * station's trestle so, whether or not its gear stands yet. A hewer stands beside the log, inside the
 * one wide round, and a station's room may reach into a stack's.
 */
export function trestleBlocks(site: SiteWork, list: readonly { readonly x: number; readonly y: number; readonly r: number }[]): { x: number; y: number; r: number }[] {
  const long = (g: Trestle): boolean => g.halfX > 2 * g.halfY;
  const wide = (b: { x: number; y: number; r: number }): boolean => site.gear.some((g) => g.kind !== 'scaffold' && long(g) && g.x === b.x && g.y === b.y && Math.abs(b.r - Math.max(g.halfX, g.halfY) * 0.75) < 1e-12);
  const out = list.filter((b) => !wide(b));
  const things: (Trestle & { kind: string })[] = [...site.gear.filter((g) => g.kind !== 'scaffold' && long(g)), ...site.stations.filter((q) => q.kind === 'hewing').map((q) => ({ kind: 'hewing', x: q.x, y: q.y, rotation: 0, halfX: q.halfX, halfY: q.halfY }))];
  for (const g of things) {
    // A trestle: its log and legs; a stack: as deep as it is (its half depth, the beams' 0.7 m at most).
    const r = g.kind === 'hewing' ? TRESTLE_KEEP * M : Math.max(TRESTLE_KEEP * M, Math.min(g.halfY, 0.7 * M));
    const c = Math.cos(g.rotation);
    const s = Math.sin(g.rotation);
    const n = Math.max(1, Math.round((2 * g.halfX) / (TRESTLE_KEEP * M)));
    for (let k = 0; k <= n; k++) {
      const lx = -g.halfX + (2 * g.halfX * k) / n;
      out.push({ x: g.x + lx * c, y: g.y + lx * s, r });
    }
  }
  return out;
}

/** How far outside the tar's painted edge a gatherer stands, scene units (25 cm: the stooping hand reaches over it). */
export const TAR_OUT = 0.0125;
/** The directions from the seep's middle along which gatherers stand, radians off north, in the order they are taken. */
const TAR_FANS = [0, -0.45, 0.45, -0.9, 0.9, -1.25, 1.25, -1.5];

const sample = newSample();

/**
 * Gatherer `k`'s place at the tar pit `hex`: on a line from the seep's middle out through its north
 * side (fanned out for each further gatherer), just past where the ground stops being tar, facing the
 * seep's middle. Null when the hex holds no tar there.
 */
export function tarSpot(map: GameMap, hex: number, k: number): WorkPlace | null {
  const h = map.hexes[hex];
  if (!h || h.terrain !== 'tarpit') return null;
  const c = worldCentre(h.col, h.row);
  const sx = c.x + SEEP.x;
  const sy = c.y + SEEP.y;
  const a = TAR_FANS[k % TAR_FANS.length] as number;
  // North is −y on the map.
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  const model = groundModel(map);
  let r = 0;
  for (; r < SEEP.rx * 1.6; r += 0.004) {
    sampleGround(model, sx + dx * r, sy + dy * r, 64, sample);
    if (sample.mat !== MAT.tar) break;
  }
  if (r === 0) return null;
  const x = sx + dx * (r + TAR_OUT);
  const y = sy + dy * (r + TAR_OUT);
  return { x, y, rotation: Math.atan2(sx - x, sy - y) };
}
