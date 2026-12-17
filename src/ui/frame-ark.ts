/**
 * The closing frames the finished ark: the camera is moved and zoomed so that every hex of the ark's row stands inside the part of the
 * map that the closing's panel (or the bar) leaves free. Shared by the turn-based play screen (`play/screen.ts`) and the map's port of the
 * game in real time (`src/app/rt/map-port.ts`, step 32b). No DOM: the caller measures the free part and hands it in.
 *
 * The view's direction stays the player's: the map's `moveTo` keeps the yaw, and every distance here is measured on the screen at that
 * yaw, never assumed for a view that faces north.
 */
import { getMap, rt } from '../sim/index.ts';

type ScreenPoint = { readonly x: number; readonly y: number; readonly visible: boolean } | null;

/**
 * What the framing needs of a map: move the camera to a hex at a zoom (keeping its yaw), and say where a hex is on the screen; where it
 * can also say where a ground point is (millimetres), the search measures the ark's ends and its height too.
 */
export interface ArkFrameMap {
  moveTo(hex: number, options?: { zoom?: number; instant?: boolean }): void;
  screenOf(hex: number): ScreenPoint;
  screenOfPoint?(point: { readonly x: number; readonly y: number }): ScreenPoint;
}

/** A part of the map, CSS pixels of the map's container. */
export interface FreeBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Where the ark may stand, CSS pixels of the map's container: below `top` (the bar, or 0), and clear of the panel's box where one stands. */
export interface ArkRoom {
  readonly top: number;
  readonly panel: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number } | null;
}

/** Zooms tried, nearest first (0 closest, 1 the planning view); the first at which the whole ark fits is used. */
export const ARK_ZOOMS = [0.62, 0.7, 0.78, 0.86, 0.94] as const;

/**
 * The zooms the search tries, nearest first: the same reach as `ARK_ZOOMS` (no nearer, no farther), in finer steps. In a turned view the
 * camera's reach over the land changes with the zoom, and the best place may lie between two of the published steps (step 32b: in a window
 * 500 px wide at a quarter turn no place holds the ark with its height, and 0.64 gives the most room for the row and both of its ends).
 */
const SEARCH_ZOOMS: readonly number[] = Array.from({ length: 17 }, (_, i) => Math.round((0.62 + i * 0.02) * 100) / 100);

/**
 * The part of a map of `size` that a panel at `panel` (its box, in the container's pixels; null: none) leaves free below `top`: a panel
 * that is as tall as the map stands at the side, otherwise it stands low.
 */
export function freeBeside(size: { readonly width: number; readonly height: number }, top: number, panel: { readonly left: number; readonly top: number; readonly height: number } | null): FreeBox {
  const free = { x0: 0, y0: top, x1: size.width, y1: size.height };
  if (panel) {
    if (panel.height < size.height * 0.8) free.y1 = Math.max(free.y0 + 40, panel.top);
    else free.x1 = Math.max(40, panel.left);
  }
  return free;
}

/**
 * Puts the camera on the whole ark inside `free`. The last move eases (unless the map moves at once for reduced motion); the moves
 * before it are instant measurements, and the last of them already stands where the eased one ends.
 *
 * `search` (the game in real time, step 32b): the room the ark may stand in (below the bar, clear of the panel, beside it too). Where the
 * published way leaves the ark's hexes less than `ROOM_WANTED_PX` of it, which happens in a view the player has turned (the camera is
 * held over the land, and the farther it is the nearer the middle of the map it stays, so the hex that would centre the ark may be out of
 * its reach; and a long ark standing upright on the screen leans its far end up), every hex is tried as the camera's at each zoom
 * (`searchArk`), and its answer is taken where it gives that room, or where the published way left the ark partly outside. The
 * turn-based page frames as it always has.
 */
export function frameArkIn(map: ArkFrameMap, size: { readonly width: number; readonly height: number }, free: FreeBox, options: { readonly search?: ArkRoom } = {}): void {
  const row = getMap().arkRow;
  const mid = row[Math.floor(row.length / 2)];
  if (mid === undefined) return;
  const { width, height } = size;
  const spans = (zoom: number): { w: number; h: number } => {
    map.moveTo(mid, { zoom, instant: true });
    const points = row.map((hex) => map.screenOf(hex)).filter((p): p is { x: number; y: number; visible: boolean } => p !== null);
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  };
  const room = { w: free.x1 - free.x0 - 100, h: free.y1 - free.y0 - 100 };
  let zoom: number = ARK_ZOOMS[ARK_ZOOMS.length - 1] ?? 0.94;
  for (const candidate of ARK_ZOOMS) {
    const span = spans(candidate);
    if (span.w <= room.w && span.h <= room.h) {
      zoom = candidate;
      break;
    }
  }
  // Which hex to put in the middle of the window, so that the ark ends up in the middle of the free part. (The camera
  // cannot always centre the ark, near the edge of the map, so where the ark stands now is measured, not assumed.) The camera
  // can only stand on a hex, so the ark may end up a half hex to one side: when an end of the row would then lie outside the free
  // part, the next zoom (farther away) is tried.
  const centreOn = (at: number): number => {
    spans(at);
    const centre = { x: width / 2, y: height / 2 };
    const aim = { x: (free.x0 + free.x1) / 2, y: (free.y0 + free.y1) / 2 };
    const now = map.screenOf(mid) ?? centre;
    const want = { x: now.x + centre.x - aim.x, y: now.y + centre.y - aim.y };
    let best = mid;
    let bestD = Infinity;
    for (const hex of getMap().hexes) {
      const p = map.screenOf(hex.index);
      if (!p) continue;
      const d = Math.hypot(p.x - want.x, p.y - want.y);
      if (d < bestD) {
        bestD = d;
        best = hex.index;
      }
    }
    return best;
  };
  const holds = (at: number, hex: number): boolean => {
    map.moveTo(hex, { zoom: at, instant: true });
    return row.every((index) => {
      const p = map.screenOf(index);
      return p !== null && p.visible && p.x >= free.x0 + 6 && p.x <= free.x1 - 6 && p.y >= free.y0 + 6 && p.y <= free.y1 - 6;
    });
  };
  let best = centreOn(zoom);
  for (const farther of ARK_ZOOMS.filter((candidate) => candidate > zoom)) {
    if (holds(zoom, best)) break;
    zoom = farther;
    best = centreOn(zoom);
  }
  const space = options.search;
  if (space) {
    // The published way's place, measured in the room: where it leaves the ark less room than wanted, the search may find more.
    map.moveTo(best, { zoom, instant: true });
    const at = roomOf(map, size, space);
    if (at.room < ROOM_WANTED_PX) {
      const found = searchArk(map, size, free, space);
      // Taken where it gives the room wanted; where the published place left the ark partly outside, where it keeps more of the ark in, or
      // its row and ends where the published place did not.
      const better = found.room >= at.room || (found.ground >= ROOM_LEAST_PX && at.ground < ROOM_LEAST_PX);
      if (found.room >= ROOM_WANTED_PX || (at.room < ROOM_LEAST_PX && better)) ({ zoom, hex: best } = found);
    }
    map.moveTo(best, { zoom, instant: true });
  }
  map.moveTo(best, { zoom });
}

/** How much room a ground point of the ark has: its distance in from the map's edges and the bar, and out from the panel's box (below 0 inside it). */
function clearance(p: { readonly x: number; readonly y: number; readonly visible: boolean } | null, size: { readonly width: number; readonly height: number }, room: ArkRoom): number {
  if (p === null || !p.visible) return -Infinity;
  const edges = Math.min(p.x, size.width - p.x, p.y - room.top, size.height - p.y);
  const c = room.panel;
  if (c === null) return edges;
  const dx = Math.max(c.left - p.x, p.x - c.right);
  const dy = Math.max(c.top - p.y, p.y - c.bottom);
  // Outside the box: how far from it; inside: as far as the nearest way out (below 0).
  const panel = dx > 0 || dy > 0 ? Math.hypot(Math.max(0, dx), Math.max(0, dy)) : Math.max(dx, dy);
  return Math.min(edges, panel);
}

/** The room the ark's points keep at least, and the least that will do. */
const ROOM_WANTED_PX = 50;
const ROOM_LEAST_PX = 6;

/**
 * How far past the middles of the row's end hexes the search keeps room (half a hex), and how tall it takes the ark to be on the screen:
 * a long ark that stands upright on the screen leans its far end and its roof up. A presentation allowance, about the commanded height
 * with its roof, no rule of the game.
 */
const ARK_END_MM = 10_000;
const ARK_TALL_MM = 14_000;

/** The room the ark has where the camera stands now: all its points (`room`), and its row and ends on the ground alone (`ground`). */
function roomOf(map: ArkFrameMap, size: { readonly width: number; readonly height: number }, space: ArkRoom): { room: number; ground: number; rooms: number[]; points: ScreenPoint[] } {
  const { points, ground } = arkPoints(map);
  const rooms = points.map((p) => clearance(p, size, space));
  return { room: Math.min(...rooms), ground: Math.min(...rooms.slice(0, ground)), rooms, points };
}

/**
 * The points of the ark that the search keeps in the room: the row's hexes; and where the map can say where a ground point is, the two
 * ends half a hex further out, and every one of those lifted by the ark's height at the scale of the screen there (as far as 14 m on the
 * ground spans at most, across or along: more than a tilted view shows, never less). `ground`: how many of the first points lie on the
 * ground (the row and its ends); the rest are the lifted ones.
 */
function arkPoints(map: ArkFrameMap): { points: ScreenPoint[]; ground: number } {
  const row = getMap().arkRow;
  const ground = row.map((index) => map.screenOf(index));
  const first = row[0];
  const last = row[row.length - 1];
  if (!map.screenOfPoint || first === undefined || last === undefined) return { points: ground, ground: ground.length };
  const a = rt.centreOf(first);
  const b = rt.centreOf(last);
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const at = (p: { x: number; y: number }, along: number, across: number): { x: number; y: number } => ({ x: Math.round(p.x + u.x * along - u.y * across), y: Math.round(p.y + u.y * along + u.x * across) });
  const ends = [map.screenOfPoint(at(a, -ARK_END_MM, 0)), map.screenOfPoint(at(b, ARK_END_MM, 0))];
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const m = map.screenOfPoint(middle);
  const spans = [map.screenOfPoint(at(middle, ARK_TALL_MM, 0)), map.screenOfPoint(at(middle, 0, ARK_TALL_MM))].map((p) => (p && m ? Math.hypot(p.x - m.x, p.y - m.y) : 0));
  const lift = Math.max(...spans);
  const base = [...ground, ...ends];
  return { points: [...base, ...base.map((p) => (p ? { x: p.x, y: p.y - lift, visible: p.visible } : null))], ground: base.length };
}

/**
 * Tries every hex as the camera's at each zoom, nearest first (`frameArkIn`'s `search`). At each zoom the place with the most room round
 * the ark (up to `ROOM_WANTED_PX`) and then the ark's middle nearest the free part's middle is the best; the first zoom whose best has that
 * room is taken, else the nearest zoom where the ark fits at all. Where it fits nowhere (a short window in a turned view, where the ark's
 * height leaned up does not fit), the place that keeps its row and both ends on the ground inside, with the most room for the rest, is
 * taken; where not even those fit, the place that leaves the fewest points outside, and those the least.
 */
function searchArk(map: ArkFrameMap, size: { readonly width: number; readonly height: number }, free: FreeBox, room: ArkRoom): { zoom: number; hex: number; room: number; ground: number } {
  const row = getMap().arkRow;
  const aim = { x: (free.x0 + free.x1) / 2, y: (free.y0 + free.y1) / 2 };
  let fits: { zoom: number; hex: number; room: number; ground: number } | null = null;
  let grounded: { zoom: number; hex: number; room: number; ground: number } | null = null;
  let fallback = { zoom: SEARCH_ZOOMS[SEARCH_ZOOMS.length - 1] ?? 0.94, hex: row[0] ?? 0, out: Infinity, short: Infinity, room: -Infinity, ground: -Infinity };
  for (const zoom of SEARCH_ZOOMS) {
    let best: { hex: number; room: number; off: number; ground: number } | null = null;
    for (const hex of getMap().hexes) {
      map.moveTo(hex.index, { zoom, instant: true });
      const { room: least, ground, rooms, points } = roomOf(map, size, room);
      if (least >= ROOM_LEAST_PX) {
        const xs = points.map((p) => p?.x ?? 0);
        const ys = points.map((p) => p?.y ?? 0);
        const off = Math.hypot((Math.min(...xs) + Math.max(...xs)) / 2 - aim.x, (Math.min(...ys) + Math.max(...ys)) / 2 - aim.y);
        const kept = Math.min(least, ROOM_WANTED_PX);
        if (best === null || kept > best.room || (kept === best.room && off < best.off)) best = { hex: hex.index, room: kept, off, ground };
      } else {
        if (ground >= ROOM_LEAST_PX && (grounded === null || least > grounded.room)) grounded = { zoom, hex: hex.index, room: least, ground };
        const out = rooms.filter((r) => r < ROOM_LEAST_PX).length;
        const short = rooms.reduce((sum, r) => sum + Math.max(0, ROOM_LEAST_PX - r), 0);
        if (out < fallback.out || (out === fallback.out && short < fallback.short)) fallback = { zoom, hex: hex.index, out, short, room: least, ground };
      }
    }
    if (best !== null && best.room >= ROOM_WANTED_PX) {
      fits = { zoom, hex: best.hex, room: best.room, ground: best.ground };
      break;
    }
    if (best !== null && fits === null) fits = { zoom, hex: best.hex, room: best.room, ground: best.ground };
  }
  const chosen = fits ?? grounded ?? fallback;
  return { zoom: chosen.zoom, hex: chosen.hex, room: chosen.room, ground: chosen.ground };
}
