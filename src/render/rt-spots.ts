/**
 * The game in real time (step 25b, round 2): where the work of the building ground and the tar pit is
 * done, so that the movement says what is done (CONTRIBUTING section 4). The turn-based layout
 * (art/ark.ts `siteWork` spots, art/family.ts `placesAt`) stays as the published map draws it; these
 * places replace three of its spots in the real-time path only:
 *
 * - **Hewing** (`hewSpot`; joining before the walls have places is hewing at a trestle, with the
 *   adze): the layout stands a hewer 0.9 m off the end of a trestle's log, looking along it, so that the
 *   blade comes down short of the log's end. Here a hewer stands at the log's end, just aside of its
 *   axis, looking along it, close enough that the blade comes down within the log's last half metre (as
 *   near as the clip lets it: see `HEW_END`). Never beside the log facing it: from most directions the
 *   log would lie behind the shoulders and reach out on both sides of the body, an upright over a level
 *   bar (rules section 3), and from the usual view the hewer's back would hide the adze. The two of a
 *   trestle stand at its two ends, 8 m apart.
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
 * How far past the end of a trestle's log a hewer stands, along its axis, metres. The hewing clip
 * (tools/blender/figures_moves.py `hew`) brings the adze's edge down 0.62 m in front of the feet, the
 * spine stooped 38 degrees so that the head is about 0.45 m in front of them at 1.45 m: standing 0.5 m
 * past the end, the edge comes down 0.12 m inside the log's end, and the stooped head keeps clear of its
 * end face. (The clip strikes at knee height, 0.46 m; the trestle's log lies at 0.85 to 1.49 m: the
 * edge comes down under the log's end, never on its top. That is the art's to settle.)
 */
export const HEW_END = 0.5;
/**
 * How far to the side of the log's axis a hewer stands, metres, the axis on the hewer's right (the adze
 * is in the right hand, its edge 0.08 m right of the middle): the edge comes down 0.12 m beside the
 * axis, inside the log's round (0.32 m), and the log seen end on reaches past one side of the body only.
 */
export const HEW_ASIDE = 0.2;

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
 * A hewer's place at the end of the trestle's log at whose end the layout put them (`x`, `y`): `HEW_END`
 * past that end, `HEW_ASIDE` off the axis with the axis on the right, looking along the log. Null when
 * the spot belongs to no trestle that stands.
 */
export function hewSpot(site: SiteWork, x: number, y: number): WorkPlace | null {
  const t = trestleOf(site, x, y);
  if (!t) return null;
  const g = t.gear;
  const c = Math.cos(g.rotation);
  const s = Math.sin(g.rotation);
  // The log's local x along the map (the trestle is turned by −rotation about the vertical, render/ark.ts).
  const ax = c;
  const ay = s;
  // Looking along the log, towards its middle.
  const fx = -t.side * ax;
  const fy = -t.side * ay;
  // The figure's right, looking along (fx, fy): (−fy, fx) (three.js: forward × up).
  const rx = -fy;
  const ry = fx;
  const along = t.side * (g.halfX + HEW_END * M);
  const px = g.x + along * ax - rx * HEW_ASIDE * M;
  const py = g.y + along * ay - ry * HEW_ASIDE * M;
  return { x: px, y: py, rotation: Math.atan2(fx, fy) };
}

/** The round a figure keeps from a trestle's log, at every half metre along it, metres (the log is 0.64 m thick, the trestles' legs splay to 0.42 m). */
export const TRESTLE_KEEP = 0.5;

/**
 * What a walking figure keeps clear of at the building ground (art/family.ts `figureBlocks`), with each
 * long thing (a hewing trestle, a stack of beams or planks: longer than twice its depth) as a row of
 * rounds along it, each as deep as the thing, instead of one round as wide as it is long; and every
 * station's trestle so, whether or not its gear stands yet. A hewer stands close to the log's end, and
 * a station's room may reach into a stack's.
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
