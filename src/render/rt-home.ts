/**
 * The game in real time (step 25b, round 2): where the eight stand and sit at home, on open ground of
 * the yard, as the map draws the home.
 *
 * - **The houses as drawn.** With the model set, the home is `home_courtyard.glb` (its houses and its
 *   walled court) and `store_home.glb`, each fitted to the layout's footprint as objects.ts fits it
 *   (`fittedScale`): the courtyard model stands on far more ground than the layout's dwelling (about
 *   7.5 by 8.5 m against 8 by 4.8 m). A figure keeps off the larger of the two (`homeFootprints`), and
 *   never stands behind a house as the map's usual view sees it (north of it), where it would read as
 *   standing on the roof.
 * - **At ease** (`homeYard`): those who rest sit, and those who stay stand, in twos and threes along the
 *   house's front by the door and along its west wall, each facing out from the wall, so that no common
 *   middle is faced: a ring always means that the family has come together. Every place keeps 6 m from
 *   the chopping block (`ROUND_KEEP`).
 * - **Together** (`ringSeat`): the evening's ring (art/family.ts `homeSeat`) moved into the open yard,
 *   away from the chopping block: a round block behind a seated head reads as a ring round it
 *   (CONTRIBUTING section 3). The talk's ring of four is the same ring's seats.
 * - **Storing** (`storeRoute`): to and fro along the store's front with the sack.
 */

import type { GameMap, MemberId } from '../sim/index.ts';
import { homeSeat } from '../art/family.ts';
import { homeLayout } from '../art/placement.ts';
import type { BuildingPlace } from '../art/placement.ts';

/** Scene units per metre. */
const M = 1 / 20;

/** The bounds of a model of the home on the ground (metres, the model's own x and z: front +z), as the file has them. */
export interface ModelBounds {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
}

/** `home_courtyard.glb` (the dwelling's kind) and `store_home.glb`, measured from the files (rt-home.test.ts holds them to the files). */
export const HOME_MODELS: Readonly<Record<'dwelling' | 'store', ModelBounds & { readonly sx: number; readonly sz: number }>> = {
  dwelling: { x0: -4.4, x1: 4.42, z0: -5.17, z1: 4.81, sx: 8.82, sz: 9.98 },
  store: { x0: -2.08, x1: 2.1, z0: -1.87, z1: 2.14, sx: 4.18, sz: 4.01 },
};

/** The scale objects.ts gives a house model of size (sx, sz) metres on a layout footprint: it fits the footprint, within reason. */
export function fittedScale(b: Pick<BuildingPlace, 'width' | 'depth'>, sx: number, sz: number, kind: 'house' | 'dwelling' | 'store'): number {
  const fit = Math.min(b.width / (sx * M), b.depth / (sz * M));
  return kind === 'house' ? Math.min(1.15, Math.max(0.5, fit)) : Math.min(1.15, Math.max(0.85, fit));
}

/** A house's footprint at home: a rectangle in its own frame (x across, z out of its front), turned with the house. */
export interface Footprint {
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
}

/** How far a figure keeps from a wall, scene units (30 cm). */
export const WALL_KEEP = 0.015;
/** How far behind a house (north of it, as the usual view looks) a figure is still hidden by it or seen over its roof, scene units (6 m). */
const BEHIND = 0.3;

/** The houses at home as a figure keeps off them: the larger of the layout's footprint and the model set's. */
export function homeFootprints(map: GameMap): readonly Footprint[] {
  return homeLayout(map).buildings.map((b) => {
    const kind = b.role === 'store' ? 'store' : 'dwelling';
    const m = HOME_MODELS[kind];
    const s = fittedScale(b, m.sx, m.sz, kind) * M;
    return { x: b.x, y: b.y, rotation: b.rotation, x0: Math.min(-b.width / 2, m.x0 * s), x1: Math.max(b.width / 2, m.x1 * s), z0: Math.min(-b.depth / 2, m.z0 * s), z1: Math.max(b.depth / 2, m.z1 * s) };
  });
}

/** A point in a footprint's own frame (objects.ts turns a house by −rotation about the vertical). */
function local(f: Footprint, x: number, y: number): { x: number; z: number } {
  const dx = x - f.x;
  const dz = y - f.y;
  const c = Math.cos(f.rotation);
  const s = Math.sin(f.rotation);
  return { x: dx * c + dz * s, z: -dx * s + dz * c };
}

/** A point given in a footprint's own frame, on the map. */
function world(f: Footprint, x: number, z: number): { x: number; y: number } {
  const c = Math.cos(f.rotation);
  const s = Math.sin(f.rotation);
  return { x: f.x + x * c - z * s, y: f.y + x * s + z * c };
}

/** Whether a point lies in a footprint widened by `pad`. */
export function inFootprint(f: Footprint, x: number, y: number, pad: number): boolean {
  const p = local(f, x, y);
  return p.x > f.x0 - pad && p.x < f.x1 + pad && p.z > f.z0 - pad && p.z < f.z1 + pad;
}

/** Whether a point lies behind a house as the map's usual view sees it: north of it, within its width. */
export function behindHouse(f: Footprint, x: number, y: number): boolean {
  return x > f.x + f.x0 - WALL_KEEP && x < f.x + f.x1 + WALL_KEEP && y < f.y + f.z0 && y > f.y + f.z0 - BEHIND;
}

/** A place at home: where, facing which way (it looks along (sin, cos) in x and y). */
export interface HomeSpot {
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
}

/** How far round things a figure might stand before or behind (the chopping block) keep from every place at home, scene units (6 m). */
export const ROUND_KEEP = 0.3;

/** The round things of the home a figure keeps away from (the chopping block). */
export function homeRounds(map: GameMap): readonly { x: number; y: number }[] {
  return homeLayout(map)
    .props.filter((p) => p.kind === 'choppingBlock')
    .map((p) => ({ x: p.x, y: p.y }));
}

interface Yard {
  readonly spots: readonly HomeSpot[];
  readonly ringShift: { readonly x: number; readonly y: number };
  readonly store: readonly HomeSpot[];
}

const yards = new WeakMap<GameMap, Yard>();

function yardOf(map: GameMap): Yard {
  const hit = yards.get(map);
  if (hit) return hit;
  const layout = homeLayout(map);
  const prints = homeFootprints(map);
  const di = layout.buildings.findIndex((b) => b.role === 'dwelling');
  const d = prints[Math.max(0, di)] as Footprint;
  const door = layout.buildings[Math.max(0, di)]?.door ?? 0;
  const out = 0.035;
  const front = d.z1 + out;
  const doorX = Math.max(d.x0 + 0.06, Math.min(d.x1 - 0.12, door * d.x1));
  // Facing out from the wall (the house's front looks along +z: rotation 0 turned with the house).
  const facingOut = -d.rotation;
  const at = (x: number, z: number, turn: number): HomeSpot => ({ ...world(d, x, z), rotation: facingOut + turn });
  const spots: HomeSpot[] = [
    // Two by the door, to the west of it.
    at(doorX - 0.07, front, 0.25),
    at(doorX - 0.035, front, -0.1),
    // Two along the front, east of the door.
    at(doorX + 0.05, front, 0.1),
    at(doorX + 0.09, front, -0.2),
    // Two and two along the west wall, facing west.
    { ...world(d, d.x0 - out, d.z1 - 0.04), rotation: facingOut - Math.PI / 2 + 0.2 },
    { ...world(d, d.x0 - out, d.z1 - 0.09), rotation: facingOut - Math.PI / 2 - 0.1 },
    { ...world(d, d.x0 - out, d.z1 - 0.2), rotation: facingOut - Math.PI / 2 + 0.15 },
    { ...world(d, d.x0 - out, d.z1 - 0.25), rotation: facingOut - Math.PI / 2 - 0.2 },
  ];
  // The evening's ring, moved west along the front until every seat keeps clear of the round things and the houses.
  const rounds = homeRounds(map);
  const seats = [...Array(8).keys()].map((k) => homeSeat(map, 'noah', k, k, 8));
  let shift = { x: 0, y: 0 };
  for (let step = 0; step < 60; step++) {
    const ok = seats.every((q) => {
      const x = q.x + shift.x;
      const y = q.y + shift.y;
      return rounds.every((r) => Math.hypot(x - r.x, y - r.y) >= ROUND_KEEP) && prints.every((f) => !inFootprint(f, x, y, WALL_KEEP * 2));
    });
    if (ok) break;
    shift = step % 3 === 2 ? { x: shift.x, y: shift.y + 0.01 } : { x: shift.x - 0.01, y: shift.y };
  }
  // Storing: along the store's front, to and fro (each storer a little further out).
  const si = layout.buildings.findIndex((b) => b.role === 'store');
  const st = prints[si];
  const store = st
    ? [0, 1, 2].flatMap((k) => {
        const z = st.z1 + 0.03 + k * 0.03;
        // From clear of the dwelling's court (the two drawn houses meet at the store's west end) past the store's east end.
        return [{ ...world(st, st.x0 + 0.065, z), rotation: 0 }, { ...world(st, st.x1 + 0.02, z), rotation: 0 }];
      })
    : [];
  const yard: Yard = { spots, ringShift: shift, store };
  yards.set(map, yard);
  return yard;
}

/** Member `mi`'s place at ease in the yard (standing when staying, seated when resting). */
export function homeYard(map: GameMap, mi: number): HomeSpot {
  const spots = yardOf(map).spots;
  return spots[mi % spots.length] as HomeSpot;
}

/** Seat `k` of a ring of `n` at home, in the open yard (art/family.ts `homeSeat`, moved clear of the round things). */
export function ringSeat(map: GameMap, member: MemberId, mi: number, k: number, n: number): HomeSpot & { readonly move: 'sit_a' | 'sit_b'; readonly phase: number } {
  const s = homeSeat(map, member, mi, k, n);
  const shift = yardOf(map).ringShift;
  return { x: s.x + shift.x, y: s.y + shift.y, rotation: s.rotation, move: s.move === 'sit_b' ? 'sit_b' : 'sit_a', phase: s.phase };
}

/** The line storer `k` walks to and fro along the store's front. */
export function storeRoute(map: GameMap, k: number): readonly { x: number; y: number }[] {
  const store = yardOf(map).store;
  if (store.length < 2) return [];
  const i = (k % (store.length / 2)) * 2;
  return [store[i] as HomeSpot, store[i + 1] as HomeSpot].map((p) => ({ x: p.x, y: p.y }));
}
