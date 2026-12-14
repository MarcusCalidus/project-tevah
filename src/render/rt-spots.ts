/**
 * The game in real time (step 25b, round 2): where the work of the building ground and the tar pit is
 * done, so that the movement says what is done (CONTRIBUTING section 4). The turn-based layout
 * (art/ark.ts `siteWork` spots, art/family.ts `placesAt`) stays as the published map draws it; these
 * places replace three of its spots in the real-time path only:
 *
 * - **Hewing** (`hewSpot`; joining before the walls have places is hewing at a trestle, with the
 *   adze): until step 26f the layout stood a hewer 0.9 m off the end of a trestle's log, looking along it,
 *   so that the blade came down short of the log's end; since its second round the layout's place is this
 *   one (art/ark.ts HEW_STAND, HEW_SIDE; rt-hew-cross.test.ts holds them equal). A hewer stands at the log's end, just aside of its
 *   axis, looking along it, close enough that the blade comes down within the log's last half metre (as
 *   near as the clip lets it: see `HEW_END`). Never beside the log facing it: from most directions the
 *   log would lie behind the shoulders and reach out on both sides of the body, an upright over a level
 *   bar (rules section 3), and from the usual view the hewer's back would hide the adze. The two of a
 *   trestle stand at its two ends, 8 m apart.
 * - **Gathering tar** (`tarSpot`): the layout's ring round a seep follows the stained hollow's radii,
 *   and its outer ring stands the gatherer on the grass several metres off the tar. Here a gatherer
 *   stands at the edge of the tar as the ground paints it, on its far side as the usual view sees it
 *   (so that the pool lies before the figure, below its head), facing it.
 * - **Storing at the ark** (`arkStore`): a short to and fro with the sack between a spot on the ground
 *   outside the entrance, past the foot of its ramp, and a spot up the ramp at the entrance; the ramp
 *   lifts a figure on it (`rampLift`). Before an entrance stands at the ground (the hull not yet built
 *   to it, or the entrance in the roof), the stores are laid down on the building ground beside the
 *   hull, where the entrance is planned, and the figure goes to and fro there, never on the hull's
 *   outline.
 */

import type { GameMap } from '../sim/index.ts';
import { arkPlan } from '../art/ark.ts';
import type { GearPlace, SiteWork } from '../art/ark.ts';
import type { GroundView } from '../art/ground-view.ts';
import { buildingGround } from '../art/site.ts';
import { groundModel, MAT, newSample, sampleGround, SEEP } from '../art/ground.ts';
import { worldCentre } from '../art/hex.ts';

/** Scene units per metre. */
const M = 1 / 20;

/**
 * How far past the end of a trestle's log a hewer stands, along its axis, metres. The hewing clip
 * (tools/blender/figures_moves.py `hew`) brings the adze's edge down 0.62 m in front of the feet, the
 * head 0.21 to 0.31 m in front of them, 1.27 to 1.48 m up (the eight members' figure files): standing
 * 0.4 m past the end (0.5 m until round 3 of step 26f), the edge comes down 0.22 m inside the log's end,
 * the toes stay 0.2 m short of it, and the round end keeps ROUND_CLEAR from the head on the screen
 * (tests/unit/render/rt-hew-cross.test.ts). The clip strikes at knee height, 0.46 m, and since step 26f the log lies low on the ground
 * with its hewn top at that height (tools/blender/models_ark_gear.py `hewing`: axis 0.27 m up, the hewn
 * half 0.38 m square, the round half 0.27 m across the half, its foot on the ground), so the edge comes down on its top; before,
 * the log lay on trestles from 0.85 to 1.49 m up and the edge came down under it.
 */
export const HEW_END = 0.4;
/**
 * How far to the side of the log's axis a hewer stands, metres, the axis on the hewer's right (the adze
 * is in the right hand, its edge 0.08 m right of the middle): the edge comes down 0.02 m beside the
 * axis, on the log's top, and the log seen end on reaches past one side of the body only. 0.2 m until
 * round 3 of step 26f: the nearer the axis, the further the log's round end lies from the head on the
 * screen from the turned views.
 */
export const HEW_ASIDE = 0.1;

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

/** The round a figure keeps from a trestle's log, at every half metre along it, metres (the log is 0.54 m thick and lies on the ground). */
export const TRESTLE_KEEP = 0.5;

/**
 * What a walking figure keeps clear of at the building ground (art/family.ts `figureBlocks`), with each
 * long thing (a hewing trestle, a stack of beams or planks: longer than twice its depth) as a row of
 * rounds along it, each as deep as the thing, instead of one round as wide as it is long; and every
 * station's trestle so, whether or not its gear stands yet. A hewer stands close to the log's end, and
 * a station's room may reach into a stack's. Every station's tar pot too, as the gear's round of a pot
 * (art/ark.ts `gearBlocks`, POT_KEEP of its half width), whether or not it stands: the layout the
 * blocks are made from has no gear of the stations in use (round 4: the boilers' pot was walked
 * through). Its boilers stand beside it, further out than that round.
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
  for (const q of site.stations) if (q.kind === 'tarPot') out.push({ x: q.x, y: q.y, r: Math.max(q.halfX, q.halfY) * POT_KEEP });
  return out;
}

/** A tar pot's round as a share of its half width (as art/ark.ts `gearBlocks` keeps the gear's). */
export const POT_KEEP = 0.75;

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

/** The entrance's ramp (models_ark.py `earth_ramp`): from 0.2 m to 4.8 m out from the wall, 4.2 m wide, 0.81 m high at the wall. */
const RAMP = { from: 0.2, to: 4.8, half: 2.1, top: 0.81 } as const;
/** Where a storer turns, metres out from the wall: past the ramp's foot, and up the ramp at the entrance. */
const STORE_OUT = 6.3;
const STORE_IN = 0.7;
/** Before an entrance stands at the ground: where the stores are laid down, metres out from the hull's wall (beyond the row of gear), and where the storer turns. */
const STORE_EDGE_OUT = 9;
const STORE_EDGE_IN = 6;
/**
 * The lanes of storers side by side, metres across the way in: five, 0.9 m apart, all on the ramp
 * (its half width is 2.1 m: the outer lanes' shoulders stay 0.08 m inside its edge). The sixth to
 * eighth storer each have a lane of their own too (step 29b: before, the fourth shared the first's): they
 * bring the stores from further out to the turn outside, a relay, in the three middle lanes, their
 * near turn `STORE_RELAY_GAP` short of the others' turn outside.
 */
export const STORE_LANES = [0, 0.9, -0.9, 1.8, -1.8] as const;
const RELAY_LANES = [0, 0.9, -0.9] as const;
/** The relay's turns, metres further out than the others' turn outside: near and far. */
const STORE_RELAY_GAP = 1.2;
const STORE_RELAY_FAR = 5;

/**
 * The way into the ark for the stores: where it meets the wall (scene units), the way out from the
 * wall, and whether an entrance with its ramp stands there (null: the place beside the hull where the
 * stores are laid down until then).
 */
export interface ArkStore {
  /** The wall at the entrance's middle, and the unit vector out from it. */
  readonly x: number;
  readonly y: number;
  readonly ox: number;
  readonly oy: number;
  /** Whether the entrance and its ramp stand. */
  readonly ramp: boolean;
}

/**
 * Where the stores go into the ark for a ground: at an entrance in the side (south wall, the entrance's
 * bay) or in the end (west wall) once the ark draws it, with its ramp; otherwise (no entrance drawn yet,
 * the entrance in the roof, or no design) beside the hull's south wall where the entrance is or will
 * be, and without a design at the building ground's south side. Null without a building ground.
 */
export function arkStore(map: GameMap, ground: GroundView): ArkStore | null {
  const g = buildingGround(map);
  if (!g) return null;
  const plan = arkPlan(map, ground);
  if (!plan) return { x: (g.x0 + g.x1) / 2, y: g.rowY, ox: 0, oy: 1, ramp: false };
  const shape = plan.shape;
  const at = ground.design.door_position;
  const doorX = shape.bayX[shape.doorBay] as number;
  if (at === 'end') {
    const drawn = plan.pieces.some((p) => p.node === 'door_end');
    if (drawn) return { x: shape.west, y: shape.rowY, ox: -1, oy: 0, ramp: true };
    return { x: shape.bayX[0] as number, y: shape.rowY + shape.halfWidth, ox: 0, oy: 1, ramp: false };
  }
  const drawn = at === 'side' && plan.pieces.some((p) => p.node === 'door_side');
  return { x: doorX, y: shape.rowY + shape.halfWidth, ox: 0, oy: 1, ramp: drawn };
}

/**
 * Storer `k`'s to and fro (scene units): from the turn outside to the turn at the entrance (or nearer
 * the hull); from the sixth storer on, the relay further out (`STORE_LANES`). Eight storers, eight lanes.
 */
export function arkStoreRoute(store: ArkStore, k: number): { x: number; y: number }[] {
  const relay = k >= STORE_LANES.length ? (k - STORE_LANES.length) % RELAY_LANES.length : -1;
  const lane = (relay >= 0 ? (RELAY_LANES[relay] as number) : (STORE_LANES[k] as number)) * M;
  // Across the way in: (−oy, ox).
  const cx = store.x - store.oy * lane;
  const cy = store.y + store.ox * lane;
  const outer = store.ramp ? STORE_OUT : STORE_EDGE_OUT;
  const out = (relay >= 0 ? outer + STORE_RELAY_FAR : outer) * M;
  const inn = (relay >= 0 ? outer + STORE_RELAY_GAP : store.ramp ? STORE_IN : STORE_EDGE_IN) * M;
  return [
    { x: cx + store.ox * out, y: cy + store.oy * out },
    { x: cx + store.ox * inn, y: cy + store.oy * inn },
  ];
}

/** How high the entrance's ramp lifts a figure standing at (x, y), scene units: 0 off the ramp. */
export function rampLift(store: ArkStore | null, x: number, y: number): number {
  if (!store?.ramp) return 0;
  const dx = x - store.x;
  const dy = y - store.y;
  const out = (dx * store.ox + dy * store.oy) / M;
  const across = Math.abs(-dx * store.oy + dy * store.ox) / M;
  if (across > RAMP.half || out < 0 || out > RAMP.to) return 0;
  return (RAMP.top * Math.min(1, (RAMP.to - out) / (RAMP.to - RAMP.from))) * M;
}
