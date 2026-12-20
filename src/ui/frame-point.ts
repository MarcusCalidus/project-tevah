/**
 * "Show on the map" (the game in real time, decision 258): the player asks, and the view moves so that one ground point (a member's
 * figure) lies in the middle of the part of the map that nothing covers. Shared by the play screen (which measures what covers the map) and
 * the map's port (which moves the camera). No DOM: the caller hands in the boxes. The zoom and the yaw stay the player's: only the camera's
 * place changes, so that this holds in the planning view too.
 */
import type { ArkFrameMap, FreeBox } from './frame-ark.ts';

/** A box on the screen, CSS pixels of the map's container. */
export interface Cover {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The part a free box must be at least this wide and this high (CSS px); under it the whole map below the top bar is used. */
const LEAST_PX = 60;

/** A cover touches the edge of what is already cut if it lies within this many CSS px of it (the family's column, then the card beside it). */
const TOUCH_PX = 24;

/**
 * The part of a map of `size` that the `covers` leave free. A cover that spans most of the width, or a low one at the top or the bottom edge (the time bar), is a band: by its middle it cuts the top
 * or the bottom. Any other is swept in from the left and the right edge: one that touches what is cut already (the family's column, then
 * the card that stands beside it) cuts at its inner edge. One that touches neither (a bar low in the middle) cuts the top or the bottom by
 * its middle. Where nothing is left, the map below `top` is free.
 */
export function freeAmong(size: { readonly width: number; readonly height: number }, covers: readonly Cover[], top: number): FreeBox {
  const free: FreeBox = { x0: 0, y0: top, x1: size.width, y1: size.height };
  const cut = (c: Cover): void => {
    if ((c.top + c.bottom) / 2 < size.height / 2) free.y0 = Math.max(free.y0, c.bottom);
    else free.y1 = Math.min(free.y1, c.top);
  };
  const real = covers.filter((c) => c.right > c.left && c.bottom > c.top);
  const sides: Cover[] = [];
  for (const c of real) {
    const bar = c.bottom - c.top <= size.height * 0.25 && (c.top <= top + TOUCH_PX || c.bottom >= size.height - TOUCH_PX);
    if (c.right - c.left >= size.width * 0.6 || bar) cut(c);
    else sides.push(c);
  }
  let left = [...sides].sort((a, b) => a.left - b.left);
  for (let moved = true; moved; ) {
    moved = false;
    for (const c of left) {
      if (c.left <= free.x0 + TOUCH_PX && c.right > free.x0) {
        free.x0 = c.right;
        moved = true;
      }
    }
  }
  left = left.filter((c) => !(c.left <= free.x0 + TOUCH_PX));
  for (let moved = true; moved; ) {
    moved = false;
    for (const c of left) {
      if (c.right >= free.x1 - TOUCH_PX && c.left < free.x1) {
        free.x1 = c.left;
        moved = true;
      }
    }
  }
  for (const c of left) if (!(c.right >= free.x1 - TOUCH_PX) && c.left >= free.x0 - TOUCH_PX && c.right <= free.x1 + TOUCH_PX) cut(c);
  return free.x1 - free.x0 < LEAST_PX || free.y1 - free.y0 < LEAST_PX ? { x0: 0, y0: top, x1: size.width, y1: size.height } : free;
}

type Screen = { readonly x: number; readonly y: number; readonly visible: boolean } | null;

/** What the move needs of a map: the framing's, with the screen place of a ground point (millimetres). */
export interface PointMap extends ArkFrameMap {
  screenOfPoint(point: { readonly x: number; readonly y: number }): Screen;
  /** Notes where the camera stands and returns what puts it back at once. Without it the measuring leaves the camera where it last measured. */
  holdCamera?(): () => void;
}

/** How many hexes nearest the wanted spot are tried by measuring. */
const TRIED = 14;

/**
 * Moves the camera so that `point` stands in the middle of `free`, at the zoom the view has. The camera can only stand on a hex's middle:
 * the hex whose middle puts the point nearest the wanted spot is found by measuring (instant moves). The camera is then put back where
 * it stood and makes one eased move from there, so that the player sees where the map goes (the map goes at once for reduced motion).
 * Returns the screen place the point ends at, or null where the map cannot say; then the camera stays where it stood.
 */
export function showPointIn(map: PointMap, hexes: number, hexOf: (point: { readonly x: number; readonly y: number }) => number, point: { readonly x: number; readonly y: number }, free: FreeBox): { readonly x: number; readonly y: number } | null {
  const aim = { x: (free.x0 + free.x1) / 2, y: (free.y0 + free.y1) / 2 };
  const home = hexOf(point);
  const back = map.holdCamera?.();
  map.moveTo(home, { instant: true });
  const at = map.screenOfPoint(point);
  const middle = map.screenOf(home);
  if (!at || !middle) {
    back?.();
    return null;
  }
  // With the camera on hex H the point stands at `middle + (at - screenOf(H))`: it stands at `aim` where screenOf(H) = middle + at - aim.
  const want = { x: middle.x + at.x - aim.x, y: middle.y + at.y - aim.y };
  const near: { hex: number; d: number }[] = [];
  for (let hex = 0; hex < hexes; hex++) {
    const s = map.screenOf(hex);
    if (s) near.push({ hex, d: Math.hypot(s.x - want.x, s.y - want.y) });
  }
  near.sort((a, b) => a.d - b.d);
  let best = { hex: home, d: Infinity, x: at.x, y: at.y };
  // The first measured place is the point's own hex, with the camera where it stands now.
  for (const { hex } of near.slice(0, TRIED)) {
    map.moveTo(hex, { instant: true });
    const p = map.screenOfPoint(point);
    if (!p) continue;
    // A place inside the free part beats any outside it (a narrow strip beside a card is easy to miss by a hex); then the nearer to the middle.
    const outside = Math.max(free.x0 - p.x, 0, p.x - free.x1) + Math.max(free.y0 - p.y, 0, p.y - free.y1);
    const d = outside * 100 + Math.hypot(p.x - aim.x, p.y - aim.y);
    if (d < best.d) best = { hex, d, x: p.x, y: p.y };
  }
  back?.();
  map.moveTo(best.hex);
  return { x: best.x, y: best.y };
}
