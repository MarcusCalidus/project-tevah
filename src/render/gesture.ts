/**
 * What the pointers on the map do, without the DOM: the input module (input.ts) turns each pointer
 * event into a `PointerAt` and hands it here.
 * - one finger or the mouse drags the map, keeping the grabbed ground point under the pointer;
 * - two fingers move the map with their midpoint, zoom when they spread or close and turn the view
 *   when they twist, each round the point between them. Neither the zoom nor the turn starts before
 *   the fingers have done enough of it (PINCH_DEAD, TWIST_DEAD), so that a pinch does not turn the
 *   view by accident and a twist does not zoom it; once one has started the other needs more
 *   (PINCH_DEAD_LATE, TWIST_DEAD_LATE). What was done inside a dead zone before the last move is
 *   dropped, so nothing jumps by more than one move;
 * - the right mouse button held and dragged sideways turns the view round its ground point (TURN_PER_PX);
 * - a short tap or click that does not move is a tap: it selects and never pans.
 *
 * Turning (the twist, the right-drag and their dead zones) is there only where the map may turn
 * (`InputTarget.canTurn`, the page's `?turn=1` until step 26). Without it two fingers pinch and pan
 * as they always did, with no dead zone, and the right button does nothing.
 *
 * A tap is judged by what the finger or the mouse did: the distance between the events' own
 * positions and the time between their own time stamps (`PointerAt.t`, the event's `timeStamp`).
 * No clock is read here: on a slow device a long frame can fall between the press and the
 * release, and a short tap must not become a long press because the page handled its end late.
 */

import type { Vector3 } from 'three';
import type { CameraRig, CameraState } from './camera.ts';

/** How far a pointer may move and still tap (CSS pixels), for a mouse and for a finger; how long a tap may last (ms). */
export const TAP_SLOP_MOUSE = 6;
export const TAP_SLOP_TOUCH = 12;
export const TAP_TIME = 700;
/**
 * Two fingers: how much their span must change (as a share) before they zoom, and how far they must
 * twist (radians) before they turn the view; the LATE values once the other has started.
 */
export const PINCH_DEAD = Math.log(1.08);
export const PINCH_DEAD_LATE = Math.log(1.2);
export const TWIST_DEAD = (12 * Math.PI) / 180;
export const TWIST_DEAD_LATE = (25 * Math.PI) / 180;
/**
 * How far a right-drag turns the view per CSS pixel sideways (radians): a drag to the right turns the
 * view's heading clockwise (north towards east), so that the land in front of the camera follows
 * the mouse; 0.4 degrees a pixel, a whole turn for 900 pixels.
 */
export const TURN_PER_PX = (0.4 * Math.PI) / 180;

export interface InputTarget {
  readonly rig: CameraRig;
  state(): CameraState;
  /** Sets the camera at once (a gesture follows the finger without easing). */
  jump(s: CameraState): void;
  /** Moves the camera, eased unless reduced motion asks otherwise. */
  glide(s: CameraState): void;
  /** The ground point under a view pixel, if any. */
  anchor(px: number, py: number): Vector3 | null;
  /** A short tap or click at a view pixel; `type` is the pointer's kind as the browser names it (`mouse`, `touch`, `pen`). */
  tap(px: number, py: number, type?: string): void;
  /** Whether the view may turn (the page's `?turn=1`); without it nothing here turns it, and two fingers zoom with no dead zone. */
  readonly canTurn?: boolean;
  /** Whether the device asks for reduced motion (or the map is still): the keys turn the view by steps then. */
  reduced(): boolean;
  /** A steady turn while a key is held: -1 to the left (Q), 1 to the right (E), 0 to stop; `t` the key event's time (ms). */
  spin(dir: -1 | 0 | 1, t: number): void;
}

/**
 * One pointer event: its pointer, its kind (`mouse`, `touch`, `pen`), where it is in the view, the
 * event's own time stamp (ms), and for a mouse the button pressed (0 the main one, 2 the right one).
 */
export interface PointerAt {
  readonly id: number;
  readonly type: string;
  readonly x: number;
  readonly y: number;
  readonly t: number;
  readonly button?: number;
}

/** The shorter way from one angle to another, radians in (-π, π]. */
function angleStep(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * The time of a pointer event: its own time stamp, measured from the page's time origin as `performance.now()`
 * is. A stamp that is missing (0, as some synthetic events carry) or not a number is replaced by `now`, the
 * clock at handling, which has the same origin: such a tap is timed by when it is handled, and is not lost for a missing stamp.
 */
export function eventTime(stamp: number, now: number): number {
  return Number.isFinite(stamp) && stamp > 0 ? stamp : now;
}

interface Pointer {
  x: number;
  y: number;
}

export class Gestures {
  private readonly target: InputTarget;
  private readonly pointers = new Map<number, Pointer>();
  private mode: 'none' | 'press' | 'drag' | 'pinch' | 'turn' = 'none';
  private press = { x: 0, y: 0, t: 0, id: -1, type: 'mouse' };
  private anchor: Vector3 | null = null;
  /** Two fingers: their span and angle at the start and at the last move, and whether they zoom and turn yet. */
  private pinch = { span0: 1, angle0: 0, span: 1, angle: 0, zoom: false, twist: false };
  /** The right-drag: where the mouse was at the last move. */
  private turnX = 0;

  constructor(target: InputTarget) {
    this.target = target;
  }

  /** How many pointers are down on the map. */
  get count(): number {
    return this.pointers.size;
  }

  /** Whether this pointer is down on the map (a mouse that only hovers is not). */
  has(id: number): boolean {
    return this.pointers.has(id);
  }

  down(e: PointerAt): void {
    if (e.type === 'mouse' && e.button === 2) {
      // Where the view may not turn, the right button does nothing on the map, as before.
      if (this.target.canTurn !== true) return;
      // The right button turns the view; never while another pointer is down.
      if (this.pointers.size > 0) return;
      this.pointers.set(e.id, { x: e.x, y: e.y });
      this.mode = 'turn';
      this.turnX = e.x;
      this.anchor = null;
      return;
    }
    if (this.mode === 'turn') return;
    this.pointers.set(e.id, { x: e.x, y: e.y });
    if (this.pointers.size === 1) {
      this.mode = 'press';
      this.press = { x: e.x, y: e.y, t: e.t, id: e.id, type: e.type };
      this.anchor = this.target.anchor(e.x, e.y);
    } else if (this.pointers.size === 2) {
      this.startPinch();
    }
  }

  private startPinch(): void {
    const [a, b] = [...this.pointers.values()] as [Pointer, Pointer];
    this.mode = 'pinch';
    const span = Math.max(8, Math.hypot(a.x - b.x, a.y - b.y));
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    this.pinch = { span0: span, angle0: angle, span, angle, zoom: false, twist: false };
    this.anchor = this.target.anchor((a.x + b.x) / 2, (a.y + b.y) / 2);
  }

  move(e: PointerAt): void {
    const ptr = this.pointers.get(e.id);
    if (!ptr) return;
    ptr.x = e.x;
    ptr.y = e.y;
    if (this.mode === 'turn') {
      const dx = e.x - this.turnX;
      this.turnX = e.x;
      if (dx !== 0) this.target.jump(this.target.rig.turn(this.target.state(), dx * TURN_PER_PX));
      return;
    }
    if (this.mode === 'press') {
      const slop = this.press.type === 'mouse' ? TAP_SLOP_MOUSE : TAP_SLOP_TOUCH;
      if (Math.hypot(e.x - this.press.x, e.y - this.press.y) <= slop) return;
      this.mode = 'drag';
    }
    const rig = this.target.rig;
    if (this.mode === 'drag' && this.anchor) {
      this.target.jump(rig.clamp(rig.holding(this.target.state(), this.anchor, e.x, e.y)));
    } else if (this.mode === 'pinch' && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()] as [Pointer, Pointer];
      const span = Math.max(8, Math.hypot(a.x - b.x, a.y - b.y));
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const p = this.pinch;
      if (this.target.canTurn !== true) {
        // The view may not turn: the fingers zoom by the ratio of their spans at once, as they always did.
        const s = this.target.state();
        const dist = Math.min(rig.limits.max, Math.max(rig.limits.min, (s.dist * p.span) / span));
        p.span = span;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const next = { x: s.x, z: s.z, dist };
        this.target.jump(rig.clamp(this.anchor ? rig.holding(next, this.anchor, mid.x, mid.y) : next));
        return;
      }
      // Each starts once the fingers have done enough of it since they came down; the other needs more then.
      const zoom = p.zoom || Math.abs(Math.log(span / p.span0)) >= (p.twist ? PINCH_DEAD_LATE : PINCH_DEAD);
      const twist = p.twist || Math.abs(angleStep(p.angle0, angle)) >= (p.zoom ? TWIST_DEAD_LATE : TWIST_DEAD);
      const s = this.target.state();
      // Only what the fingers did since the last move, once it has started: what lay inside the dead zone is dropped.
      const factor = zoom ? p.span / span : 1;
      // Fingers twisted clockwise on screen turn the land with them: the view's heading turns the other way.
      const turned = twist ? -angleStep(p.angle, angle) : 0;
      p.span = span;
      p.angle = angle;
      p.zoom = zoom;
      p.twist = twist;
      const yaw = (s.yaw ?? 0) + turned;
      const limits = rig.limitsAt(yaw);
      const dist = Math.min(limits.max, Math.max(limits.min, s.dist * factor));
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const next = rig.clamp({ x: s.x, z: s.z, dist, yaw });
      this.target.jump(rig.clamp(this.anchor ? rig.holding(next, this.anchor, mid.x, mid.y) : next));
    }
  }

  /** A pointer comes up (`cancelled`: the browser took it away, or the capture was lost). */
  up(e: PointerAt, cancelled: boolean): void {
    if (!this.pointers.has(e.id)) return;
    this.pointers.delete(e.id);
    if (this.mode === 'turn') {
      this.mode = 'none';
      return;
    }
    if (this.mode === 'press' && !cancelled && e.id === this.press.id && e.t - this.press.t < TAP_TIME) {
      this.target.tap(e.x, e.y, e.type);
    }
    if (this.pointers.size === 1) {
      // One finger stays after a pinch: it drags on from where it is, without a jump, and is not a tap.
      const [rest] = [...this.pointers.values()] as [Pointer];
      this.mode = 'drag';
      this.anchor = this.target.anchor(rest.x, rest.y);
    } else if (this.pointers.size === 0) {
      this.mode = 'none';
      this.anchor = null;
    } else if (this.pointers.size >= 2) {
      this.startPinch();
    }
  }
}
