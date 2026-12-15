/**
 * The map camera's mathematics, written for this game (no camera library). No DOM: the input
 * module (input.ts) turns pointer, wheel and key events into calls of these functions.
 *
 * - A tilted view that turns all the way round its ground point (decision 162). The tilt changes
 *   with the zoom only: lower close up, where the relief shows, steeper further out, and straight
 *   down at the farthest zoom, where the flat planning view takes over (and turns with the camera).
 * - The state is the ground point the camera looks at (x, z), its distance from it, and the way the
 *   view faces (`yaw`). The camera stands on a circle round the ground point; turning moves it round
 *   that circle and leaves the ground point where it is.
 * - Zooming keeps the ground point under the cursor (or under the middle of two fingers) where it
 *   is on screen; dragging keeps the grabbed ground point under the pointer, whichever way the view faces.
 * - The camera stands clear of the land under and round it, so the view never shows the land's
 *   underside or looks through a hill.
 * - Limits: at the farthest zoom the whole map fits the view, at every yaw; at the closest one hex
 *   fills most of the view's shorter side, close enough to see single build steps on the ark hex.
 * - Nothing here turns the camera by itself (decision 127): the yaw changes only by `turn`, called for
 *   the player's own input, and by a `YawTurn` the player asked for (the compass's turn back to north).
 */

import { MathUtils, PerspectiveCamera, Plane, Ray, Vector2, Vector3 } from 'three';
import type { Rect } from './coords.ts';

export interface CameraState {
  readonly x: number;
  readonly z: number;
  readonly dist: number;
  /**
   * Which way the view faces, radians: 0 north, growing clockwise seen from above (a quarter turn
   * faces east). Read as 0 where it is missing (a state made before the camera could turn).
   */
  readonly yaw?: number;
}

/** A whole turn, radians. */
export const TURN = Math.PI * 2;

/** A yaw brought into [0, TURN). */
export function wrapYaw(a: number): number {
  if (!Number.isFinite(a)) return 0;
  const r = a % TURN;
  const w = r < 0 ? r + TURN : r + 0;
  return w >= TURN ? 0 : w;
}

/** The yaw of a state, in [0, TURN). */
export function yawOf(state: CameraState): number {
  return wrapYaw(state.yaw ?? 0);
}

/** The shorter way round from one yaw to another, radians in (-π, π]. */
export function yawDelta(from: number, to: number): number {
  const d = wrapYaw(to - from);
  return d > Math.PI ? d - TURN : d;
}

/** Within this of north, the view counts as facing north (radians; half a degree). */
export const NORTH_TOLERANCE = MathUtils.degToRad(0.5);

/** Whether a yaw faces north (within NORTH_TOLERANCE). */
export function facesNorth(yaw: number): boolean {
  return Math.abs(yawDelta(0, yaw)) <= NORTH_TOLERANCE;
}

/** Vertical field of view, degrees. */
export const FOV = 30;
/** Tilt (angle above the ground plane) at the closest zoom, where the planning view starts, and at the farthest. */
const PITCH_NEAR = MathUtils.degToRad(34);
const PITCH_MID = MathUtils.degToRad(57);
const PITCH_FAR = MathUtils.degToRad(90);
/** Zoom (0 closest, 1 farthest) where the tilt starts to rise to straight down, and where the planning view is complete. */
export const PLAN_START = 0.8;
export const PLAN_FULL = 0.96;
/**
 * Where the old closest zoom was: one hex width spans this share of the view's shorter side. The
 * zooms above it keep their tilt and their meaning; below it the camera comes on to the people's
 * scale (CLOSE_*).
 */
const CLOSE_SHARE = 0.72;
/**
 * The closest zoom: a person (1.7 m) at the view's middle stands this share of the view's shorter
 * side tall, but never less than CLOSE_PERSON_MIN CSS pixels nor more than CLOSE_PERSON_MAX
 * (about 67 px at 1440 × 900, 45 px on a phone held sideways), at a lower tilt so that doors and
 * yards show, not only roofs.
 */
const CLOSE_PERSON_SHARE = 0.075;
const CLOSE_PERSON_MIN = 45;
const CLOSE_PERSON_MAX = 80;
export const PITCH_CLOSE = MathUtils.degToRad(26);
/** The share of the zoom range (from 0) that the stretch below the old closest zoom takes. */
export const ZOOM_CLOSE = 0.15;
/** A person's height, world units (1.7 m; a hex is 20 m). */
const PERSON = 1.7 / 20;
/** At the farthest zoom the map fills this share of the view. */
const FAR_ROOM = 0.97;
/**
 * The camera stands at least this high over the land (world units: 2 m), and the land round it within
 * CLEAR_ROUND is read as well, so that the near edge of the view never cuts into a slope.
 */
export const CLEARANCE = 0.1;
const CLEAR_ROUND = 0.15;
/** The grid of rays over the view that measures how much of it shows no land (voidShare): columns and rows of gaps. */
const FOOT_COLS = 12;
const FOOT_ROWS = 8;

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * The ark's hull as the camera keeps clear of it (step 26k, round 2): its footprint on the ground (world x along its length, z across)
 * and the world height of its highest point. The camera never stands inside it, and its line to the point it looks at clears it.
 */
export interface HullBox {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  readonly top: number;
}

/** How far over the hull's top the line of sight and the camera keep (world units: 2 m). */
export const HULL_CLEAR = 0.1;
/**
 * The margin round the hull over which its effect comes in (world units: 5 m). A line of sight that comes within it of the hull is
 * lifted by part of what clearing it would take, fully once it reaches the hull, so that the camera never jumps when its line first
 * meets the box; the camera's height over the hull fades in over it as well.
 */
export const HULL_EASE = 0.25;
/** The steepest tilt the hull asks for: just short of straight down, so that the view's own up never turns over. */
const HULL_STEEPEST = MathUtils.degToRad(89.5);

/** How far a ground point lies inside a rectangle, by its nearest side: negative outside. */
function insetOf(r: HullBox, x: number, z: number): number {
  return Math.min(x - r.x0, r.x1 - x, z - r.z0, r.z1 - z);
}

/**
 * The deepest a ground segment from (x, z) along (dx, dz) (a unit direction) for `len` reaches into a rectangle (insetOf at its
 * deepest point; negative while it stays outside). The inset along a line is the least of four linear functions, so its greatest
 * value lies at an end or where two of them meet.
 */
export function deepestInset(r: HullBox, x: number, z: number, dx: number, dz: number, len: number): number {
  const a = [x - r.x0, r.x1 - x, z - r.z0, r.z1 - z];
  const c = [dx, -dx, dz, -dz];
  const at = (s: number): number => Math.min(a[0]! + c[0]! * s, a[1]! + c[1]! * s, a[2]! + c[2]! * s, a[3]! + c[3]! * s);
  let best = Math.max(at(0), at(len));
  for (let i = 0; i < 4; i++)
    for (let j = i + 1; j < 4; j++) {
      const dc = c[i]! - c[j]!;
      if (Math.abs(dc) < 1e-12) continue;
      const s = (a[j]! - a[i]!) / dc;
      if (s > 0 && s < len) best = Math.max(best, at(s));
    }
  return best;
}

/** Where a ground ray from (x, z) along (dx, dz) enters a rectangle and where it leaves it (slab method), or null when it misses. */
function slabs(r: HullBox, x: number, z: number, dx: number, dz: number): { readonly enter: number; readonly leave: number } | null {
  let enter = -Infinity;
  let leave = Infinity;
  for (const [p, d, lo, hi] of [
    [x, dx, r.x0, r.x1],
    [z, dz, r.z0, r.z1],
  ] as const) {
    if (Math.abs(d) < 1e-12) {
      if (p < lo || p > hi) return null;
      continue;
    }
    const t0 = (lo - p) / d;
    const t1 = (hi - p) / d;
    enter = Math.max(enter, Math.min(t0, t1));
    leave = Math.min(leave, Math.max(t0, t1));
  }
  return enter <= leave ? { enter, leave } : null;
}

/** A rectangle grown by `by` on every side. */
function grown(r: HullBox, by: number): HullBox {
  return { x0: r.x0 - by, z0: r.z0 - by, x1: r.x1 + by, z1: r.z1 + by, top: r.top };
}

/** Samples along the line's ground track (hullPitch): spaced as the square of their number, so densest next to the point. */
const HULL_SAMPLES = 64;

/**
 * The least tilt (radians above the ground) at which the camera's line to the ground point (x, z) at height `target`, coming from the
 * side `yaw` looks away from and `back` long on the ground, clears the hull (0 when the hull asks for nothing).
 *
 * The hull is drawn round with a soft rim HULL_EASE wide (`wide`). Each place on the line's ground track asks the line to stand
 * HULL_CLEAR over the hull's top there, in the share that the rim has risen to at that place: nothing where the track only touches the
 * rim, all of it on the hull itself, so the rise comes in smoothly as a line nears the hull and is whole wherever it crosses it. A point
 * in the rim measures the rim from its own place on (a track that leads out of the rim asks for nothing). A point on the hull cannot be
 * seen past it: there the camera is only kept above and outside it (floorAt), and the tilt asked for falls from straight down at the
 * hull's side that faces away from the camera to nothing HULL_EASE inside, so that a point crossing that side meets the same tilt from
 * both sides of it.
 */
export function hullPitch(hull: HullBox, x: number, z: number, target: number, yaw: number, back: number): number {
  const rise = hull.top + HULL_CLEAR - target;
  if (rise <= 0) return 0;
  const wide = grown(hull, HULL_EASE);
  // The ground track from the point back towards the camera.
  const bx = -Math.sin(yaw);
  const bz = Math.cos(yaw);
  if (deepestInset(wide, x, z, bx, bz, back) <= 0) return 0;
  const own = insetOf(wide, x, z);
  if (own >= HULL_EASE) {
    // On the hull: how far the point lies from its side the view looks towards (away from the camera).
    const s = slabs(hull, x, z, -bx, -bz);
    const v = s ? Math.max(0, s.leave) : Infinity;
    return HULL_STEEPEST * (1 - smoothstep(0, HULL_EASE, v));
  }
  const from = Math.max(0, own);
  const ask = (s: number): number => {
    const k = smoothstep(from, HULL_EASE, insetOf(wide, x + bx * s, z + bz * s));
    return k > 0 ? k * Math.atan2(rise, s) : 0;
  };
  let want = 0;
  for (let i = 1; i <= HULL_SAMPLES; i++) {
    const t = i / HULL_SAMPLES;
    want = Math.max(want, ask(back * t * t));
  }
  // Where the track meets the hull itself, exactly: there the whole rise is asked for.
  const h = slabs(hull, x, z, bx, bz);
  if (h && h.enter > 0 && h.enter <= back) want = Math.max(want, Math.atan2(rise, h.enter));
  return Math.min(HULL_STEEPEST, want);
}

/**
 * The height the camera looks at over a ground point (px, pz) on the hull, with the camera's ground position (cx, cz): the hull's top
 * where both lie well inside the hull, fading to nothing HULL_EASE in from its sides (0 where either lies outside). Where the camera
 * would stand outside the hull (as facing across it), nothing changes.
 */
export function hullLift(hull: HullBox, px: number, pz: number, cx: number, cz: number): number {
  const k = smoothstep(0, HULL_EASE, insetOf(hull, px, pz)) * smoothstep(0, HULL_EASE, insetOf(hull, cx, cz));
  return k > 0 ? hull.top * k : 0;
}

/** The camera's least height over a ground position because of the hull: HULL_CLEAR over its top over `wide`, fading out over HULL_EASE round it. */
export function hullFloor(hull: HullBox, x: number, z: number): number {
  const out = -insetOf(grown(hull, HULL_EASE), x, z);
  return (hull.top + HULL_CLEAR) * (1 - smoothstep(0, HULL_EASE, out));
}

export class CameraRig {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.02, 200);
  private width = 1;
  private height = 1;
  private dMin = 1.5;
  /** The old closest distance (one hex filling CLOSE_SHARE of the view): where the people's stretch begins. */
  private dRef = 3;
  /** The farthest zoom's distance, the same at every yaw: the least of maxAt over a whole turn. The zoom (0 to 1) is measured up to it. */
  private dMax = 40;
  /** The map's corners from its middle, for the farthest distance at a yaw. */
  private readonly corners: readonly { readonly x: number; readonly z: number }[];
  private readonly bounds: Rect;
  /** Height of the point the camera looks at, at a ground position: a smoothed relief, so that the camera rides over hills. */
  private readonly groundLevel: (x: number, z: number) => number;
  /** The land's own height (as drawn), which the camera stays clear of. */
  private readonly landLevel: (x: number, z: number) => number;
  private readonly probe = new PerspectiveCamera(FOV, 1, 0.02, 200);
  /** The ark's hull, which the camera keeps clear of (setHull), or null while none stands. */
  private hull: HullBox | null = null;

  /** The land as drawn (the map and the margin round it): what lies beyond it is the void the pan's bounds keep small. */
  private readonly landRect: Rect;
  /** The last footprint worked out (footprint): a drag or a turn asks for the same distance many times. */
  private foot: { dist: number; width: number; height: number; offsets: readonly ({ x: number; z: number } | null)[]; north: number } | null = null;

  /**
   * `groundLevel` gives the height of the point the camera looks at (a smoothed relief). Options:
   * `land`, the land as drawn, which the camera keeps clear of (the smoothed relief when not given);
   * `landRect`, how far the land goes on beyond the map (the map's bounds when not given).
   */
  constructor(bounds: Rect, groundLevel: (x: number, z: number) => number = () => 0, options: { readonly land?: (x: number, z: number) => number; readonly landRect?: Rect } = {}) {
    this.bounds = bounds;
    this.groundLevel = groundLevel;
    this.landLevel = options.land ?? groundLevel;
    this.landRect = options.landRect ?? bounds;
    const cx = (bounds.x0 + bounds.x1) / 2;
    const cz = (bounds.z0 + bounds.z1) / 2;
    this.corners = [
      { x: bounds.x0 - cx, z: bounds.z0 - cz },
      { x: bounds.x1 - cx, z: bounds.z0 - cz },
      { x: bounds.x0 - cx, z: bounds.z1 - cz },
      { x: bounds.x1 - cx, z: bounds.z1 - cz },
    ];
  }

  /** Sets the ark's hull the camera keeps clear of (null: none). Returns whether it changed. */
  setHull(hull: HullBox | null): boolean {
    const was = this.hull;
    if (was === hull || (was && hull && was.x0 === hull.x0 && was.z0 === hull.z0 && was.x1 === hull.x1 && was.z1 === hull.z1 && was.top === hull.top)) return false;
    this.hull = hull;
    this.foot = null;
    return true;
  }

  /** The closest distance, and the farthest at a yaw (north by default): limitsAt. */
  get limits(): { readonly min: number; readonly max: number } {
    return this.limitsAt(0);
  }

  /** The closest distance and the farthest one at a yaw, where the whole map just fits the view. */
  limitsAt(yaw: number): { readonly min: number; readonly max: number } {
    return { min: this.dMin, max: this.maxAt(yaw) };
  }

  /**
   * The farthest distance at a yaw: where the whole map fits the view turned to `yaw` (fitAt), and
   * never closer than the farthest facing north, so that facing north nothing changed when the view
   * could turn (step 26k): on an upright window the map turned across the view fits closer, and the
   * zoom's scale, measured up to the least of this over a turn, is north's again. It follows the yaw
   * smoothly (the greater of two smooth functions), so the map breathes in and out as the view turns
   * at the farthest zoom, without a step.
   */
  maxAt(yaw: number): number {
    return Math.max(this.fitAt(yaw), this.fitAt(0));
  }

  /**
   * The distance straight down from the map's middle at which the whole map fits FAR_ROOM of the
   * view with the view turned to `yaw`. Straight down, a point on the ground shows at its offset
   * along the view's right and up directions over the view's half size at that distance.
   */
  fitAt(yaw: number): number {
    const t = Math.tan(MathUtils.degToRad(FOV / 2)) * FAR_ROOM;
    const aspect = this.width / this.height;
    const sx = Math.sin(yaw);
    const cz = Math.cos(yaw);
    let d = 0;
    for (const c of this.corners) {
      // Across the view (right: east at yaw 0) and up it (forward: north at yaw 0).
      const across = c.x * cz + c.z * sx;
      const up = c.x * sx - c.z * cz;
      d = Math.max(d, Math.abs(across) / (t * aspect), Math.abs(up) / t);
    }
    return Math.max(d, 1e-3);
  }

  get size(): { readonly width: number; readonly height: number } {
    return { width: this.width, height: this.height };
  }

  /**
   * 0 at the closest zoom, 1 at the farthest. The first ZOOM_CLOSE of the range runs from the
   * people's scale up to the hex-filling distance (dRef); the rest is the zoom as it was.
   */
  zoomOf(dist: number): number {
    if (dist >= this.dRef) return Math.min(1, ZOOM_CLOSE + (1 - ZOOM_CLOSE) * Math.log(dist / this.dRef) / Math.log(this.dMax / this.dRef));
    return Math.max(0, (ZOOM_CLOSE * Math.log(dist / this.dMin)) / Math.log(this.dRef / this.dMin));
  }

  distOf(zoom: number): number {
    const z = Math.min(1, Math.max(0, zoom));
    if (z >= ZOOM_CLOSE) return this.dRef * Math.pow(this.dMax / this.dRef, (z - ZOOM_CLOSE) / (1 - ZOOM_CLOSE));
    return this.dMin * Math.pow(this.dRef / this.dMin, z / ZOOM_CLOSE);
  }

  /**
   * The distance of a zoom at a yaw: distOf, except that zoom 1 is the farthest distance at that yaw (maxAt), where the whole map is
   * in view however the view faces (step 26k). Facing north the two are the same.
   */
  distAt(zoom: number, yaw: number): number {
    return zoom >= 1 ? this.maxAt(yaw) : this.distOf(zoom);
  }

  /** The zoom of the range above the people's stretch (0 at the old closest, 1 at the farthest). */
  private upper(dist: number): number {
    return Math.max(0, (this.zoomOf(dist) - ZOOM_CLOSE) / (1 - ZOOM_CLOSE));
  }

  /** The tilt above the ground at a distance, radians: lower still on the people's stretch. */
  pitchOf(dist: number): number {
    const z = this.zoomOf(dist);
    if (z >= ZOOM_CLOSE) return pitchAtZoom(this.upper(dist));
    return PITCH_CLOSE + (PITCH_NEAR - PITCH_CLOSE) * smoothstep(0, 1, z / ZOOM_CLOSE);
  }

  /** CSS pixels that one world unit (a hex's width) across the view spans at its middle, at a distance. */
  pxPerUnit(dist: number): number {
    return this.height / (2 * dist * Math.tan(MathUtils.degToRad(FOV / 2)));
  }

  /** How far the flat planning view has taken over (0 none, 1 complete) at a distance. */
  planningOf(dist: number): number {
    return smoothstep(PLAN_START + (PLAN_FULL - PLAN_START) * 0.45, PLAN_FULL, this.upper(dist));
  }

  /**
   * Where the camera stands for a state: on the circle round the ground point at the state's
   * distance and tilt, on the side away from where the view faces, lifted where the land under or
   * round it would come within CLEARANCE. Also the tilt it then looks down at.
   */
  eye(state: CameraState): { x: number; y: number; z: number; pitch: number; target: number } {
    const yaw = yawOf(state);
    const flat = 1 - this.planningOf(state.dist);
    const target = this.groundLevel(state.x, state.z) * flat;
    let p = this.pitchOf(state.dist);
    // The ark's hull: the camera tilts up on its circle (the same distance) until its line to the point clears it (hullPitch).
    if (this.hull && flat > 0) p = Math.max(p, flat * hullPitch(this.hull, state.x, state.z, target, yaw, state.dist * Math.cos(p)));
    const back = state.dist * Math.cos(p);
    // The way the view faces on the ground: north (-z) at yaw 0, east (+x) at a quarter turn.
    const fx = Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const x = state.x - fx * back;
    const z = state.z - fz * back;
    // A point on the hull, with the camera over the hull too (turned along it): the camera looks at the hull's top above the point
    // from the zoom's distance, so the ark is seen as the land is elsewhere, not from just over its roof (hullLift).
    const looked = this.hull && flat > 0 ? Math.max(target, flat * hullLift(this.hull, state.x, state.z, x, z)) : target;
    const y = looked + state.dist * Math.sin(p);
    const floor = this.floorAt(x, z, flat);
    if (y >= floor) return { x, y, z, pitch: p, target: looked };
    return { x, y: floor, z, pitch: Math.atan2(floor - looked, back), target: looked };
  }

  /** The least height of the camera at a ground position: CLEARANCE over the highest land under it and round it. */
  floorAt(x: number, z: number, flat = 1): number {
    let top = this.landLevel(x, z);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TURN;
      top = Math.max(top, this.landLevel(x + Math.cos(a) * CLEAR_ROUND, z + Math.sin(a) * CLEAR_ROUND));
    }
    const land = top * flat + CLEARANCE;
    // Never inside the ark's hull: over it, HULL_CLEAR over its top (hullFloor).
    return this.hull ? Math.max(land, hullFloor(this.hull, x, z) * flat) : land;
  }

  /** Puts a camera where the state says. */
  place(state: CameraState, cam: PerspectiveCamera = this.camera): void {
    const e = this.eye(state);
    cam.position.set(e.x, e.y, e.z);
    // A turn about the vertical (the yaw), then the tilt down about the view's own across axis; never a roll.
    const yaw = yawOf(state);
    cam.rotation.set(-e.pitch, yaw === 0 ? 0 : -yaw, 0, 'YXZ');
    cam.updateMatrixWorld(true);
  }

  /** The point the camera looks at, with its height (over the ark's hull it may be the hull's top: eye). */
  target(state: CameraState): Vector3 {
    if (this.hull) return new Vector3(state.x, this.eye(state).target, state.z);
    return new Vector3(state.x, this.groundLevel(state.x, state.z) * (1 - this.planningOf(state.dist)), state.z);
  }

  /** Sets the view size in CSS pixels and works out the zoom limits for it. */
  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    for (const cam of [this.camera, this.probe]) {
      cam.aspect = this.width / this.height;
      cam.updateProjectionMatrix();
    }
    const b = this.bounds;
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    // Farthest: straight down, the whole map in view. The zoom is measured up to the least such
    // distance over a whole turn, so that the planning view is complete at every yaw; where the map
    // needs more room at a yaw (a wide map turned across a wide view), the camera may go out further
    // there (maxAt), still in the planning view.
    let far = Infinity;
    for (let i = 0; i < 360; i++) far = Math.min(far, this.maxAt((i / 360) * TURN));
    this.dMax = far;
    // Closest: one hex at the middle fills CLOSE_SHARE of the shorter side.
    const short = Math.min(this.width, this.height);
    const room = CLOSE_SHARE * (short / this.width);
    const roomY = CLOSE_SHARE * (short / this.height);
    const hex = [new Vector3(cx - 0.5, 0, cz), new Vector3(cx + 0.5, 0, cz)];
    const hexY = [new Vector3(cx, 0, cz - 0.577), new Vector3(cx, 0, cz + 0.577)];
    this.dRef = Math.max(this.search(hex, cx, cz, PITCH_NEAR, room, 'x'), this.search(hexY, cx, cz, PITCH_NEAR, roomY, 'y'));
    this.dRef = Math.min(this.dRef, this.dMax / 4);
    // Closest: a person at the middle stands CLOSE_PERSON_* tall on screen.
    const want = Math.min(CLOSE_PERSON_MAX, Math.max(CLOSE_PERSON_MIN, CLOSE_PERSON_SHARE * short));
    this.dMin = Math.min(this.dRef * 0.9, this.personDistance(cx, cz, want));
  }

  /** The distance at the closest tilt at which a person at (cx, cz) stands `px` CSS pixels tall. */
  private personDistance(cx: number, cz: number, px: number): number {
    const a = new Vector3();
    const b = new Vector3();
    let lo = 0.05;
    let hi = 400;
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      this.probe.position.set(cx, mid * Math.sin(PITCH_CLOSE), cz + mid * Math.cos(PITCH_CLOSE));
      this.probe.rotation.set(-PITCH_CLOSE, 0, 0, 'YXZ');
      this.probe.updateMatrixWorld(true);
      a.set(cx, 0, cz).project(this.probe);
      b.set(cx, PERSON, cz).project(this.probe);
      const tall = ((b.y - a.y) / 2) * this.height;
      if (tall > px) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  /** The least distance at which every point fits within `room` (in NDC, 1 = the edge) at a fixed pitch. */
  private search(points: Vector3[], cx: number, cz: number, pitch: number, room: number, axis: 'x' | 'y' | 'both' = 'both'): number {
    let lo = 0.05;
    let hi = 400;
    const v = new Vector3();
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      this.probe.position.set(cx, mid * Math.sin(pitch), cz + mid * Math.cos(pitch));
      this.probe.rotation.set(-pitch, 0, 0, 'YXZ');
      this.probe.updateMatrixWorld(true);
      const fits = points.every((p) => {
        v.copy(p).project(this.probe);
        const okX = Math.abs(v.x) <= room;
        const okY = Math.abs(v.y) <= room;
        return axis === 'x' ? okX : axis === 'y' ? okY : okX && okY;
      });
      if (fits) hi = mid;
      else lo = mid;
    }
    return hi;
  }

  /** Keeps a state within the limits: the distance, and the ground point within the map (tighter the further out). */
  clamp(state: CameraState): CameraState {
    const yaw = yawOf(state);
    const dist = Math.min(this.maxAt(yaw), Math.max(this.dMin, state.dist));
    const b = this.bounds;
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    const free = Math.min(1, Math.max(0, (1 - this.zoomOf(dist)) * 1.9));
    const k = this.boxShare(dist, yaw, free);
    const hx = ((b.x1 - b.x0) / 2) * free * k;
    const hz = ((b.z1 - b.z0) / 2) * free * k;
    return { x: Math.min(cx + hx, Math.max(cx - hx, state.x)), z: Math.min(cz + hz, Math.max(cz - hz, state.z)), dist, yaw };
  }

  /**
   * The share of the view that shows no land (beyond `landRect`), with the camera at a distance and
   * yaw looking at the ground point (x, z), measured on a grid of rays over the view as if the land
   * were level.
   */
  voidShare(x: number, z: number, dist: number, yaw: number): number {
    const f = this.footprint(dist);
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const r = this.landRect;
    let off = 0;
    for (const o of f.offsets) {
      if (!o) {
        off++;
        continue;
      }
      // The footprint at yaw 0, turned clockwise seen from above by the yaw.
      const px = x + o.x * c - o.z * sn;
      const pz = z + o.x * sn + o.z * c;
      if (px < r.x0 || px > r.x1 || pz < r.z0 || pz > r.z1) off++;
    }
    return off / f.offsets.length;
  }

  /** Where rays through a grid over the view meet level ground, from the point the camera looks at, at yaw 0 (null: above the horizon). */
  private footprint(dist: number): { offsets: readonly ({ x: number; z: number } | null)[]; north: number } {
    const f = this.foot;
    if (f && f.dist === dist && f.width === this.width && f.height === this.height) return f;
    const p = this.pitchOf(dist);
    this.probe.position.set(0, dist * Math.sin(p), dist * Math.cos(p));
    this.probe.rotation.set(-p, 0, 0, 'YXZ');
    this.probe.updateMatrixWorld(true);
    const origin = this.probe.position;
    const dir = new Vector3();
    const offsets: ({ x: number; z: number } | null)[] = [];
    for (let j = 0; j <= FOOT_ROWS; j++) {
      for (let i = 0; i <= FOOT_COLS; i++) {
        dir.set((2 * i) / FOOT_COLS - 1, 1 - (2 * j) / FOOT_ROWS, 0.5).unproject(this.probe).sub(origin);
        if (dir.y >= -1e-9) {
          offsets.push(null);
          continue;
        }
        const t = -origin.y / dir.y;
        offsets.push({ x: origin.x + dir.x * t, z: origin.z + dir.z * t });
      }
    }
    // The most of the void the view shows today's way, facing north, anywhere within the bounds of the pan at this distance.
    const fresh = { dist, width: this.width, height: this.height, offsets, north: 0 };
    this.foot = fresh;
    const free = Math.min(1, Math.max(0, (1 - this.zoomOf(dist)) * 1.9));
    fresh.north = this.worstVoid(dist, 0, free, 1);
    return fresh;
  }

  /** The most of the void shown at the corners, the middles of the sides and the middle of the pan's box (scaled by `k`) at a distance and yaw. */
  private worstVoid(dist: number, yaw: number, free: number, k: number): number {
    const b = this.bounds;
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    const hx = ((b.x1 - b.x0) / 2) * free * k;
    const hz = ((b.z1 - b.z0) / 2) * free * k;
    let worst = 0;
    for (const fx of [-1, 0, 1]) for (const fz of [-1, 0, 1]) worst = Math.max(worst, this.voidShare(cx + fx * hx, cz + fz * hz, dist, yaw));
    return worst;
  }

  /**
   * How much of the pan's box (as it is facing north) is left at a yaw: the largest share of it within
   * which the view shows no more of the void than it can facing north at the same distance, or than
   * it shows from the map's middle at this yaw, where a wide map turned across a wide view leaves the
   * void at the sides whatever the pan (the farther zooms). 1 facing north.
   */
  private boxShare(dist: number, yaw: number, free: number): number {
    if (free <= 0 || yaw === 0) return 1;
    const north = this.footprint(dist).north;
    const limit = Math.max(north, this.worstVoid(dist, yaw, free, 0)) + 1e-9;
    if (this.worstVoid(dist, yaw, free, 1) <= limit) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (this.worstVoid(dist, yaw, free, mid) <= limit) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  /**
   * Turns the view by `delta` radians round its ground point (positive: clockwise seen from above,
   * the view's heading going from north to east), within the limits. A view at the farthest zoom
   * stays at the farthest zoom of the new yaw, so that the whole map stays in view as it turns.
   */
  turn(state: CameraState, delta: number): CameraState {
    const yaw = yawOf(state);
    const next = wrapYaw(yaw + delta);
    const atFar = state.dist >= this.maxAt(yaw) * (1 - 1e-9);
    return this.clamp({ x: state.x, z: state.z, dist: atFar ? this.maxAt(next) : state.dist, yaw: next });
  }

  /** NDC of a point in CSS pixels of the view. */
  ndc(px: number, py: number): Vector2 {
    return new Vector2((px / this.width) * 2 - 1, -(py / this.height) * 2 + 1);
  }

  /** The ray from the camera through a view pixel, for a state. */
  ray(state: CameraState, px: number, py: number): Ray {
    this.place(state, this.probe);
    const n = this.ndc(px, py);
    const origin = new Vector3().setFromMatrixPosition(this.probe.matrixWorld);
    const dir = new Vector3(n.x, n.y, 0.5).unproject(this.probe).sub(origin).normalize();
    return new Ray(origin, dir);
  }

  /** Where the ray through a view pixel meets the level plane at height `y`. */
  onPlane(state: CameraState, px: number, py: number, y: number): Vector3 | null {
    const plane = new Plane(new Vector3(0, 1, 0), -y);
    return this.ray(state, px, py).intersectPlane(plane, new Vector3());
  }

  /**
   * A state in which the ground point `anchor` lies under view pixel (px, py), at the state's
   * distance. A few rounds, because the camera's height follows the relief under it.
   */
  holding(state: CameraState, anchor: Vector3, px: number, py: number): CameraState {
    let s = state;
    for (let round = 0; round < 4; round++) {
      const now = this.onPlane(s, px, py, anchor.y);
      if (!now) return s;
      const dx = anchor.x - now.x;
      const dz = anchor.z - now.z;
      s = { x: s.x + dx, z: s.z + dz, dist: s.dist, yaw: yawOf(s) };
      if (Math.abs(dx) + Math.abs(dz) < 1e-7) break;
    }
    return s;
  }

  /**
   * Zooms by `factor` (below 1 closer, above 1 further), keeping the ground point `anchor` (what is
   * under the pointer) where it is on screen. Without an anchor, the point on the plane at the
   * view's middle height under the pixel is used.
   */
  zoomAt(state: CameraState, factor: number, px: number, py: number, anchor?: Vector3 | null): CameraState {
    const a = anchor ?? this.onPlane(state, px, py, this.target(state).y);
    const dist = Math.min(this.maxAt(yawOf(state)), Math.max(this.dMin, state.dist * factor));
    const next = { x: state.x, z: state.z, dist, yaw: yawOf(state) };
    if (!a) return this.clamp(next);
    return this.clamp(this.holding(next, a, px, py));
  }

  /**
   * Moves the view by a share of its size (arrow keys), in the screen's directions whichever way the
   * view faces: 1 is the whole width or height; positive `sx` to the right, positive `sy` down.
   */
  panBy(state: CameraState, sx: number, sy: number): CameraState {
    const p = this.pitchOf(state.dist);
    const yaw = yawOf(state);
    const span = 2 * state.dist * Math.tan(MathUtils.degToRad(FOV / 2));
    const across = sx * span * (this.width / this.height);
    const back = (sy * span) / Math.max(0.3, Math.sin(p));
    // Right on screen is east at yaw 0, south at a quarter turn; down on screen is the way back from where the view faces.
    const rx = Math.cos(yaw);
    const rz = Math.sin(yaw);
    const fx = Math.sin(yaw);
    const fz = -Math.cos(yaw);
    return this.clamp({ x: state.x + across * rx - back * fx, z: state.z + across * rz - back * fz, dist: state.dist, yaw });
  }

  /** The view pixel of a scene point for the current camera, and whether it lies in front of it. */
  project(point: Vector3, state?: CameraState): { x: number; y: number; inFront: boolean } {
    const cam = state ? this.probe : this.camera;
    if (state) this.place(state, this.probe);
    const v = point.clone().applyMatrix4(cam.matrixWorldInverse);
    const inFront = v.z < 0;
    v.applyMatrix4(cam.projectionMatrix);
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height, inFront };
  }
}

/** The tilt at a zoom (0 closest, 1 farthest), radians. */
export function pitchAtZoom(zoom: number): number {
  // Low over the land through the middle zooms, where the relief and the shadows tell; rising faster towards the planning view.
  if (zoom <= PLAN_START) return PITCH_NEAR + (PITCH_MID - PITCH_NEAR) * Math.pow(zoom / PLAN_START, 1.15);
  return PITCH_MID + (PITCH_FAR - PITCH_MID) * smoothstep(PLAN_START, PLAN_FULL, zoom);
}

/**
 * One step of easing from `from` towards `goal` over `dt` seconds; returns the new state and whether
 * it arrived. Only the place and the distance ease here: the yaw stays `from`'s, as the player's own
 * turning and a YawTurn set it (a glide of the arrow keys never turns the view back).
 */
export function easeTowards(from: CameraState, goal: CameraState, dt: number, time = 0.1): { state: CameraState; done: boolean } {
  const k = 1 - Math.exp(-dt / time);
  const yaw = yawOf(from);
  const state = {
    x: from.x + (goal.x - from.x) * k,
    z: from.z + (goal.z - from.z) * k,
    dist: from.dist * Math.pow(goal.dist / from.dist, k),
    yaw,
  };
  const done = Math.abs(goal.x - state.x) < 1e-3 && Math.abs(goal.z - state.z) < 1e-3 && Math.abs(goal.dist / state.dist - 1) < 1e-3;
  return { state: done ? { x: goal.x, z: goal.z, dist: goal.dist, yaw } : state, done };
}

/** The least time of an eased turn (seconds), and what a half turn adds to it: nothing flashes or jumps (CONTRIBUTING section 4). */
export const TURN_TIME = 0.45;
export const TURN_TIME_HALF = 0.35;

/**
 * An eased turn of the view to a yaw the player asked for (the compass's turn back to north): the
 * shorter way round, smooth at both ends, over TURN_TIME and up to TURN_TIME_HALF more for a half
 * turn, ending exactly at the goal. With `instant` (reduced motion, `?still=1`) it is there at once.
 */
export class YawTurn {
  readonly from: number;
  readonly to: number;
  /** The way round, radians: never more than half a turn either way. */
  readonly delta: number;
  readonly time: number;
  private elapsed = 0;

  constructor(from: number, to: number, instant = false) {
    this.from = wrapYaw(from);
    this.to = wrapYaw(to);
    this.delta = yawDelta(this.from, this.to);
    this.time = instant ? 0 : TURN_TIME + TURN_TIME_HALF * (Math.abs(this.delta) / Math.PI);
  }

  /** Moves on by `dt` seconds; the yaw now, and whether the turn is done. */
  step(dt: number): { yaw: number; done: boolean } {
    this.elapsed += Math.max(0, dt);
    if (this.time <= 0 || this.elapsed >= this.time) return { yaw: this.to, done: true };
    const t = this.elapsed / this.time;
    const s = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    return { yaw: wrapYaw(this.from + this.delta * s), done: false };
  }
}

/**
 * The opening view, held until the camera is first moved: the map's host may change its size after
 * the map is mounted (the play screen's phone layout does), and the opening zoom and place belong to
 * the size the player sees, not to the first one measured. Once the camera has been moved (input,
 * `moveTo`, any call that sets it), a resize keeps its distance.
 */
export class OpeningView {
  private readonly rig: CameraRig;
  private readonly start: { readonly x: number; readonly z: number; readonly zoom: number; readonly yaw?: number };
  private held = true;

  constructor(rig: CameraRig, start: { readonly x: number; readonly z: number; readonly zoom: number; readonly yaw?: number }) {
    this.rig = rig;
    this.start = start;
  }

  /** The opening camera at the rig's current size. */
  opening(): CameraState {
    return this.rig.clamp({ x: this.start.x, z: this.start.z, dist: this.rig.distAt(this.start.zoom, this.start.yaw ?? 0), yaw: this.start.yaw ?? 0 });
  }

  /** The camera after the rig was resized: the opening view again while it is held, else the same state within the new limits. */
  afterResize(cam: CameraState): CameraState {
    return this.held ? this.opening() : this.rig.clamp(cam);
  }

  /** The camera was moved: from now on a resize keeps it. */
  release(): void {
    this.held = false;
  }

  get holding(): boolean {
    return this.held;
  }
}

/** How fast the view turns while Q or E is held (radians a second: a quarter turn). */
export const SPIN_RATE = Math.PI / 2;

/**
 * The camera as it moves from frame to frame: the state, the eased goal of a glide (the arrow and
 * zoom keys, `moveTo`), an eased turn the player asked for (YawTurn), and a steady turn while a key
 * is held. The yaw changes here only by `jump` (the player's gestures), `turnTo` and `spin`: no step
 * of a glide, no resize and nothing the renderer does by itself turns the view (decision 127).
 */
export class CameraDriver {
  private readonly rig: CameraRig;
  private cam: CameraState;
  private goal: CameraState | null = null;
  private turning: YawTurn | null = null;
  private spinDir: -1 | 0 | 1 = 0;
  /** The time the steady turn was last moved on (ms, the clock of events and frames). */
  private spinAt = 0;

  constructor(rig: CameraRig, start: CameraState) {
    this.rig = rig;
    this.cam = { ...start, yaw: yawOf(start) };
  }

  get state(): CameraState {
    return this.cam;
  }

  get yaw(): number {
    return yawOf(this.cam);
  }

  /** Whether anything is still under way (an easing, an eased turn, a held key). */
  get busy(): boolean {
    return this.goal !== null || this.turning !== null || this.spinDir !== 0;
  }

  /** Sets the camera at once (a gesture follows the finger without easing): a glide or an eased turn under way stops. */
  jump(s: CameraState): void {
    this.goal = null;
    this.turning = null;
    this.cam = { ...s, yaw: yawOf(s) };
  }

  /** Sets the state without stopping anything under way (a resize brings it within the new limits). */
  set(s: CameraState): void {
    this.cam = { ...s, yaw: yawOf(s) };
    if (this.goal) this.goal = this.rig.clamp({ ...this.goal, yaw: this.yaw });
  }

  /** Moves the camera's place and distance to `s`, eased unless `instant`; never its yaw. */
  glide(s: CameraState, instant: boolean): void {
    const to = this.rig.clamp({ ...s, yaw: this.yaw });
    if (instant) {
      this.goal = null;
      this.cam = to;
    } else this.goal = to;
  }

  /** Turns the view to `yaw` the shorter way round, eased unless `instant`. */
  turnTo(yaw: number, instant: boolean): void {
    const turn = new YawTurn(this.yaw, yaw, instant);
    if (instant || turn.delta === 0) {
      this.turning = null;
      this.cam = this.rig.turn(this.cam, yawDelta(this.yaw, turn.to));
      // Exactly the goal, not the goal reached by adding the way round to the yaw.
      this.cam = { ...this.cam, yaw: turn.to };
      return;
    }
    this.turning = turn;
  }

  /** A steady turn while a key is held (SPIN_RATE): -1 to the left, 1 to the right, 0 stops; `t` the key's time (ms). */
  spin(dir: -1 | 0 | 1, t: number): void {
    if (dir !== 0 && this.spinDir === 0) this.spinAt = t;
    this.spinDir = dir;
  }

  /** Moves everything under way on by `dt` seconds; `now` is the frame's time (ms). Returns whether anything is still under way. */
  step(dt: number, now: number): boolean {
    if (this.spinDir !== 0) {
      const t = Math.min(0.1, Math.max(0, (now - this.spinAt) / 1000));
      this.spinAt = now;
      this.cam = this.rig.turn(this.cam, this.spinDir * SPIN_RATE * t);
    }
    if (this.turning) {
      const turn = this.turning.step(dt);
      this.cam = this.rig.turn(this.cam, yawDelta(this.yaw, turn.yaw));
      if (turn.done) {
        this.cam = { ...this.cam, yaw: this.turning.to };
        this.turning = null;
      }
    }
    if (this.goal) {
      const step = easeTowards(this.cam, this.goal, dt);
      this.cam = step.state;
      if (step.done) this.goal = null;
    }
    return this.busy;
  }
}
