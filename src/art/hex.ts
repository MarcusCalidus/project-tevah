/**
 * Hex metrics of the map. Pointy-top hexes in the simulation's layout ("odd-r": odd rows are
 * shifted half a hex to the right, see src/sim/hex.ts). World units: one unit is one hex width; x runs
 * east, y runs south on the ground. Textures map world to pixels with one scale on both axes.
 *
 * Sizes are given by the hex's width in pixels (flat side to flat side). Drawing functions work in
 * "units" of one hex width, with the hex centre at (0, 0); `Pen` in pen.ts scales them.
 */

/**
 * Vertical squash of the 2D pictures. The map is shown in 3D (the scene's camera gives the tilt), so
 * every picture painted here (ground colour, roughness, planning view, overlays) is a flat texture
 * seen straight from above: 1.
 */
export const TILT = 1;

const SQRT3 = Math.sqrt(3);

/** Radius (centre to corner) of a hex of width 1, before the tilt. */
export const HEX_RADIUS = 1 / SQRT3;

/** The six directions of the simulation (axial, clockwise from east): E, NE, NW, W, SW, SE. */
export const DIRECTION_ANGLES: readonly number[] = [0, -60, -120, 180, 120, 60].map((d) => (d * Math.PI) / 180);

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** On-screen height of a hex (corner to corner) of width `width`. */
export function hexHeight(width: number): number {
  return 2 * HEX_RADIUS * width * TILT;
}

/** The six corners of a hex of width 1 round (0, 0), tilted, clockwise from the top. */
export const UNIT_CORNERS: readonly Point[] = [-90, -30, 30, 90, 150, 210].map((deg) => {
  const a = (deg * Math.PI) / 180;
  return { x: HEX_RADIUS * Math.cos(a), y: HEX_RADIUS * Math.sin(a) * TILT };
});

/** The hex outline as a flat list of points [x0, y0, x1, y1, …] round (cx, cy), for a hex of width `width`. */
export function hexOutline(cx: number, cy: number, width: number, scale = 1): number[] {
  const out: number[] = [];
  for (const c of UNIT_CORNERS) out.push(cx + c.x * width * scale, cy + c.y * width * scale);
  return out;
}

/**
 * Corner indices of the edge that faces direction `dir` (index into DIRECTION_ANGLES): the edge
 * runs from UNIT_CORNERS[a] to UNIT_CORNERS[b].
 */
export function edgeCorners(dir: number): readonly [number, number] {
  // E: corners 1-2, NE: 0-1, NW: 5-0, W: 4-5, SW: 3-4, SE: 2-3.
  const table: readonly (readonly [number, number])[] = [
    [1, 2],
    [0, 1],
    [5, 0],
    [4, 5],
    [3, 4],
    [2, 3],
  ];
  return table[((dir % 6) + 6) % 6] as readonly [number, number];
}

/** Is a ground point (units, tilted) inside the hex of width 1, kept `margin` units away from every edge? */
export function insideHex(p: Point, margin = 0): boolean {
  // Untilt, then test against the three pairs of edges of a pointy-top hex (apothem 0.5).
  const x = p.x;
  const y = p.y / TILT;
  const limit = 0.5 - margin;
  for (const deg of [0, 60, 120]) {
    const a = (deg * Math.PI) / 180;
    if (Math.abs(x * Math.cos(a) + y * Math.sin(a)) > limit) return false;
  }
  return true;
}

// ----- World coordinates of the whole map -----
//
// The terrain painter works in world units: one unit is one hex width, on the ground, untilted.
// The centre of hex (col, row) lies at x = col + (row odd ? ½ : 0), y = row × 1.5 × HEX_RADIUS.
// Map pixels at a scale of `scale` pixels per hex width put the left edge of column 0 and the top
// corner of row 0 at pixel 0.

/** World offset of the map's pixel origin from the centre of hex (0, 0). */
export const MAP_PAD: Point = { x: 0.5, y: HEX_RADIUS };

export function worldCentre(col: number, row: number): Point {
  return { x: col + (row & 1 ? 0.5 : 0), y: row * 1.5 * HEX_RADIUS };
}

/** Map pixel of a world point. */
export function worldToPixel(wx: number, wy: number, scale: number): Point {
  return { x: (wx + MAP_PAD.x) * scale, y: (wy + MAP_PAD.y) * scale * TILT };
}

/** World point of a map pixel. */
export function pixelToWorld(px: number, py: number, scale: number): Point {
  return { x: px / scale - MAP_PAD.x, y: py / (scale * TILT) - MAP_PAD.y };
}

/** Map pixel of the centre of hex (col, row). */
export function hexPixelCentre(col: number, row: number, scale: number): Point {
  const c = worldCentre(col, row);
  return worldToPixel(c.x, c.y, scale);
}

/** Size in pixels of the whole map's bounding rectangle. */
export function mapPixelSize(cols: number, rows: number, scale: number): { readonly width: number; readonly height: number } {
  return { width: Math.ceil((cols + 0.5) * scale), height: Math.ceil(((rows - 1) * 1.5 * HEX_RADIUS + 2 * HEX_RADIUS) * scale * TILT) };
}

/** The hex (col, row) under a map pixel at a scale: the picking of a hex. May lie outside the map. */
export function pixelToHex(px: number, py: number, scale: number): { col: number; row: number } {
  const w = pixelToWorld(px, py, scale);
  return hexAtWorld(w.x, w.y);
}

/** The hex (col, row) under a world point; may lie outside the map. */
export function hexAtWorld(wx: number, wy: number): { col: number; row: number } {
  // Axial coordinates of a pointy-top hex of width 1: x = q + r/2, y = 1.5 R r.
  const rf = wy / (1.5 * HEX_RADIUS);
  const qf = wx - rf / 2;
  const sf = -qf - rf;
  let q = Math.round(qf);
  let r = Math.round(rf);
  const s = Math.round(sf);
  const dq = Math.abs(q - qf);
  const dr = Math.abs(r - rf);
  const ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return { col: q + (r - (r & 1)) / 2, row: r };
}
