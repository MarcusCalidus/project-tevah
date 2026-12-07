/**
 * The map camera's mathematics, written for this game (no camera library). No DOM: the input
 * module (input.ts) turns pointer, wheel and key events into calls of these functions.
 *
 * - A fixed tilted view with north up and no rotation, ever. Only the tilt changes with the zoom:
 *   lower close up, where the relief shows, steeper further out, and straight down at the farthest
 *   zoom, where the flat planning view takes over.
 * - The state is the ground point the camera looks at (x, z) and its distance from it.
 * - Zooming keeps the ground point under the cursor (or under the middle of two fingers) where it
 *   is on screen; dragging keeps the grabbed ground point under the pointer.
 * - Limits: at the farthest zoom the whole map fits the view; at the closest one hex fills most of
 *   the view's shorter side, close enough to see single build steps on the ark hex.
 */

import { MathUtils, PerspectiveCamera, Plane, Ray, Vector2, Vector3 } from 'three';
import type { Rect } from './coords.ts';

export interface CameraState {
  readonly x: number;
  readonly z: number;
  readonly dist: number;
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
const PITCH_CLOSE = MathUtils.degToRad(26);
/** The share of the zoom range (from 0) that the stretch below the old closest zoom takes. */
export const ZOOM_CLOSE = 0.15;
/** A person's height, world units (1.7 m; a hex is 20 m). */
const PERSON = 1.7 / 20;
/** At the farthest zoom the map fills this share of the view. */
const FAR_ROOM = 0.97;

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export class CameraRig {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.02, 200);
  private width = 1;
  private height = 1;
  private dMin = 1.5;
  /** The old closest distance (one hex filling CLOSE_SHARE of the view): where the people's stretch begins. */
  private dRef = 3;
  private dMax = 40;
  private readonly bounds: Rect;
  /** Height of the point the camera looks at, at a ground position: a smoothed relief, so that the camera rides over hills. */
  private readonly groundLevel: (x: number, z: number) => number;
  private readonly probe = new PerspectiveCamera(FOV, 1, 0.02, 200);

  constructor(bounds: Rect, groundLevel: (x: number, z: number) => number = () => 0) {
    this.bounds = bounds;
    this.groundLevel = groundLevel;
  }

  get limits(): { readonly min: number; readonly max: number } {
    return { min: this.dMin, max: this.dMax };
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

  /** Puts a camera where the state says. */
  place(state: CameraState, cam: PerspectiveCamera = this.camera): void {
    const p = this.pitchOf(state.dist);
    const y = this.groundLevel(state.x, state.z) * (1 - this.planningOf(state.dist));
    cam.position.set(state.x, y + state.dist * Math.sin(p), state.z + state.dist * Math.cos(p));
    // North stays up: only a turn about the east-west axis, never about the vertical.
    cam.rotation.set(-p, 0, 0, 'YXZ');
    cam.updateMatrixWorld(true);
  }

  /** The point the camera looks at, with its height. */
  target(state: CameraState): Vector3 {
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
    // Farthest: straight down, the whole map in view.
    const corners = [new Vector3(b.x0, 0, b.z0), new Vector3(b.x1, 0, b.z0), new Vector3(b.x0, 0, b.z1), new Vector3(b.x1, 0, b.z1)];
    this.dMax = this.search(corners, cx, cz, PITCH_FAR, FAR_ROOM);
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
    const dist = Math.min(this.dMax, Math.max(this.dMin, state.dist));
    const b = this.bounds;
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    const free = Math.min(1, Math.max(0, (1 - this.zoomOf(dist)) * 1.9));
    const hx = ((b.x1 - b.x0) / 2) * free;
    const hz = ((b.z1 - b.z0) / 2) * free;
    return { x: Math.min(cx + hx, Math.max(cx - hx, state.x)), z: Math.min(cz + hz, Math.max(cz - hz, state.z)), dist };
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
      s = { x: s.x + dx, z: s.z + dz, dist: s.dist };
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
    const dist = Math.min(this.dMax, Math.max(this.dMin, state.dist * factor));
    const next = { x: state.x, z: state.z, dist };
    if (!a) return this.clamp(next);
    return this.clamp(this.holding(next, a, px, py));
  }

  /** Moves the view by a share of its size (arrow keys): 1 is the whole width or height. */
  panBy(state: CameraState, sx: number, sy: number): CameraState {
    const p = this.pitchOf(state.dist);
    const span = 2 * state.dist * Math.tan(MathUtils.degToRad(FOV / 2));
    const dx = sx * span * (this.width / this.height);
    const dz = (sy * span) / Math.max(0.3, Math.sin(p));
    return this.clamp({ x: state.x + dx, z: state.z + dz, dist: state.dist });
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

/** One step of easing from `from` towards `goal` over `dt` seconds; returns the new state and whether it arrived. */
export function easeTowards(from: CameraState, goal: CameraState, dt: number, time = 0.1): { state: CameraState; done: boolean } {
  const k = 1 - Math.exp(-dt / time);
  const state = {
    x: from.x + (goal.x - from.x) * k,
    z: from.z + (goal.z - from.z) * k,
    dist: from.dist * Math.pow(goal.dist / from.dist, k),
  };
  const done = Math.abs(goal.x - state.x) < 1e-3 && Math.abs(goal.z - state.z) < 1e-3 && Math.abs(goal.dist / state.dist - 1) < 1e-3;
  return { state: done ? { ...goal } : state, done };
}

/**
 * The opening view, held until the camera is first moved: the map's host may change its size after
 * the map is mounted (the play screen's phone layout does), and the opening zoom and place belong to
 * the size the player sees, not to the first one measured. Once the camera has been moved (input,
 * `moveTo`, any call that sets it), a resize keeps its distance.
 */
export class OpeningView {
  private readonly rig: CameraRig;
  private readonly start: { readonly x: number; readonly z: number; readonly zoom: number };
  private held = true;

  constructor(rig: CameraRig, start: { readonly x: number; readonly z: number; readonly zoom: number }) {
    this.rig = rig;
    this.start = start;
  }

  /** The opening camera at the rig's current size. */
  opening(): CameraState {
    return this.rig.clamp({ x: this.start.x, z: this.start.z, dist: this.rig.distOf(this.start.zoom) });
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
