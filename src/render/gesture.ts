/**
 * What the pointers on the map do, without the DOM: the input module (input.ts) turns each pointer
 * event into a `PointerAt` and hands it here.
 * - one finger or the mouse drags the map, keeping the grabbed ground point under the pointer;
 * - two fingers zoom towards their midpoint and move with it;
 * - a short tap or click that does not move is a tap: it selects and never pans.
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

export interface InputTarget {
  readonly rig: CameraRig;
  state(): CameraState;
  /** Sets the camera at once (a gesture follows the finger without easing). */
  jump(s: CameraState): void;
  /** Moves the camera, eased unless reduced motion asks otherwise. */
  glide(s: CameraState): void;
  /** The ground point under a view pixel, if any. */
  anchor(px: number, py: number): Vector3 | null;
  tap(px: number, py: number): void;
}

/** One pointer event: its pointer, its kind (`mouse`, `touch`, `pen`), where it is in the view and the event's own time stamp (ms). */
export interface PointerAt {
  readonly id: number;
  readonly type: string;
  readonly x: number;
  readonly y: number;
  readonly t: number;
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
  private mode: 'none' | 'press' | 'drag' | 'pinch' = 'none';
  private press = { x: 0, y: 0, t: 0, id: -1, type: 'mouse' };
  private anchor: Vector3 | null = null;
  private pinch = { span: 1 };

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
    this.pinch = { span: Math.max(8, Math.hypot(a.x - b.x, a.y - b.y)) };
    this.anchor = this.target.anchor((a.x + b.x) / 2, (a.y + b.y) / 2);
  }

  move(e: PointerAt): void {
    const ptr = this.pointers.get(e.id);
    if (!ptr) return;
    ptr.x = e.x;
    ptr.y = e.y;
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
      const s = this.target.state();
      const dist = Math.min(rig.limits.max, Math.max(rig.limits.min, (s.dist * this.pinch.span) / span));
      this.pinch.span = span;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const next = { x: s.x, z: s.z, dist };
      this.target.jump(rig.clamp(this.anchor ? rig.holding(next, this.anchor, mid.x, mid.y) : next));
    }
  }

  /** A pointer comes up (`cancelled`: the browser took it away, or the capture was lost). */
  up(e: PointerAt, cancelled: boolean): void {
    if (!this.pointers.has(e.id)) return;
    this.pointers.delete(e.id);
    if (this.mode === 'press' && !cancelled && e.id === this.press.id && e.t - this.press.t < TAP_TIME) {
      this.target.tap(e.x, e.y);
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
