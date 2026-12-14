/**
 * Which figure a tap or a click lies on (step 29b): the eight of the family and the figures of the
 * Nephilim, each seen on the screen as a line from its feet to its head with a body's breadth round
 * it. A tap counts for a figure when it lies on the body or within `slop` CSS pixels of it: a few
 * pixels for a mouse, 22 for a finger (CONTRIBUTING section 4, "Devices": a target smaller than 44 px
 * is chosen by the nearest within reach). Where two lie within reach the nearer to the tap wins, and
 * on a tie the nearer to the camera. Pure: the map hands in where each figure is on the screen.
 */

/** One figure as the screen shows it: its feet and its head (CSS pixels of the map), its half breadth in pixels, its depth (smaller is nearer). */
export interface ScreenFigure {
  readonly key: string;
  readonly feet: { readonly x: number; readonly y: number };
  readonly head: { readonly x: number; readonly y: number };
  readonly halfWidth: number;
  readonly depth: number;
}

/** How far from a figure's body a tap may lie and still be on it, CSS pixels: with a mouse, and with a finger or a pen. */
export const MOUSE_SLOP_PX = 4;
export const TOUCH_SLOP_PX = 22;

/** The distance from a point to the segment a–b, in the same units. */
export function segmentDistance(px: number, py: number, a: { readonly x: number; readonly y: number }, b: { readonly x: number; readonly y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len2)) : 0;
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

/** How far a tap lies from a figure's body (0 on it), CSS pixels. */
export function bodyDistance(px: number, py: number, f: ScreenFigure): number {
  return Math.max(0, segmentDistance(px, py, f.feet, f.head) - f.halfWidth);
}

/** The key of the figure the tap lies on or nearest to within `slop`, or null where none is that near. */
export function figureNearest(figures: readonly ScreenFigure[], px: number, py: number, slop: number): string | null {
  let best: ScreenFigure | null = null;
  let bestDistance = Infinity;
  for (const f of figures) {
    const d = bodyDistance(px, py, f);
    if (d > slop) continue;
    if (d < bestDistance - 1e-6 || (Math.abs(d - bestDistance) <= 1e-6 && best !== null && f.depth < best.depth)) {
      best = f;
      bestDistance = d;
    }
  }
  return best?.key ?? null;
}
