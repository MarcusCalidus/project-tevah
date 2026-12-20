/**
 * What the pointers on the map do, without the DOM: the input module (input.ts) turns each pointer
 * event into a `PointerAt` and hands it here.
 * - one finger or the mouse drags the map, keeping the grabbed ground point under the pointer;
 * - two fingers move the map with their midpoint, zoom when they spread or close and turn the view
 *   when they twist, each round the point between them. Neither the zoom nor the turn starts before
 *   the fingers have done enough of it (PINCH_DEAD, TWIST_DEAD), so that a pinch does not turn the
 *   view by accident and a twist does not zoom it; once one has started the other needs more
 *   (PINCH_DEAD_LATE, TWIST_DEAD_LATE). What was done inside a dead zone before the last move is
 *   dropped, so nothing jumps by more than one move. A move of both fingers comes as one event per finger, in either order, and is
 *   measured as a whole (TouchMove), so that fingers that end it at the span and angle they began it with change neither the zoom nor
 *   the turn, at a zoom limit too;
 * - the right mouse button held and dragged sideways turns the view round its ground point (TURN_PER_PX);
 * - a short tap or click that does not move is a tap: it selects and never pans.
 *
 * The view turns on every map the player moves and zooms (decision 162, opened in step 26k). While
 * something covers the map (`InputTarget.turnHeld`: a panel over the game, the closing's panels,
 * another screen) the right button does nothing on it and two fingers do not turn it; they still
 * pinch and pan, with the same dead zone for the pinch.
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
  /**
   * Whether something covers the map now (a panel over the game, the closing's panels, another screen): then the player's input does not
   * turn the view (the right button, the twist, Q and E do nothing). Not held when not given.
   */
  turnHeld?(): boolean;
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

/**
 * One touch move of two fingers. The browser hands the fingers' moves over one pointer at a time, so a move of both is two events, in
 * either order; it ends when a finger that has moved in it moves again. Within it the zoom and the turn are measured from where the move
 * began, not event by event, and the distance is clamped only where it is applied: a finger that runs ahead and one that catches up
 * then add up to what the two did together, even against a zoom limit. Before, each event was a step of its own, and at a limit the clamp
 * dropped the first finger's step while the second finger's was applied: two fingers panned together drifted the zoom (step 27b).
 */
interface TouchMove {
  /** The pointers that have moved in it. */
  readonly ids: Set<number>;
  /** The camera's distance and yaw where it began. */
  readonly dist: number;
  readonly yaw: number;
  /** The span and angle from which this move zooms and turns (null: not zooming or turning in it); what lay inside a dead zone before the event that crossed it is left out. */
  zoomFrom: number | null;
  twistFrom: number | null;
  /** Whether the fingers stood past a dead zone (or one had started) at the move's last event: only then does it go on into the next move. */
  zoomLast: boolean;
  twistLast: boolean;
}

export class Gestures {
  private readonly target: InputTarget;
  private readonly pointers = new Map<number, Pointer>();
  private mode: 'none' | 'press' | 'drag' | 'pinch' | 'turn' = 'none';
  private press = { x: 0, y: 0, t: 0, id: -1, type: 'mouse' };
  private anchor: Vector3 | null = null;
  /** Two fingers: their span and angle at the start and at the last event, and whether they zoom and turn yet (as of the last touch move that ended). */
  private pinch = { span0: 1, angle0: 0, span: 1, angle: 0, zoom: false, twist: false };
  /** The touch move under way (null: none yet since the fingers came down). */
  private touchMove: TouchMove | null = null;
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
      // While something covers the map, the right button does nothing on it.
      if (this.target.turnHeld?.() === true) return;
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
    this.touchMove = null;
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
      const held = this.target.turnHeld?.() === true;
      const s = this.target.state();
      // A finger that has moved in the touch move under way moves again: that move has ended, and a new one begins here (TouchMove).
      // Its zoom and turn go on only if the fingers stood past the dead zone at its end: a finger that ran ahead and was caught up starts nothing.
      let m = this.touchMove;
      if (!m || m.ids.has(e.id)) {
        if (m) {
          p.zoom = m.zoomLast;
          p.twist = m.twistLast;
        }
        m = { ids: new Set(), dist: s.dist, yaw: s.yaw ?? 0, zoomFrom: p.zoom ? p.span : null, twistFrom: p.twist ? p.angle : null, zoomLast: p.zoom, twistLast: p.twist };
        this.touchMove = m;
      }
      m.ids.add(e.id);
      // While something covers the map the twist never starts (a twist that had started stops turning too).
      if (held) m.twistFrom = null;
      // Each starts once the fingers have done enough of it since they came down; the other needs more then.
      const zoomOn = m.zoomFrom !== null;
      const twistOn = m.twistFrom !== null;
      const zoomPast = Math.abs(Math.log(span / p.span0)) >= (twistOn ? PINCH_DEAD_LATE : PINCH_DEAD);
      const twistPast = !held && Math.abs(angleStep(p.angle0, angle)) >= (zoomOn ? TWIST_DEAD_LATE : TWIST_DEAD);
      // Only what the fingers did from the last event on, once it has started: what lay inside the dead zone is dropped.
      if (!zoomOn && zoomPast) m.zoomFrom = p.span;
      if (!twistOn && twistPast) m.twistFrom = p.angle;
      m.zoomLast = p.zoom || zoomPast;
      m.twistLast = !held && (p.twist || twistPast);
      p.span = span;
      p.angle = angle;
      // Fingers twisted clockwise on screen turn the land with them: the view's heading turns the other way. Both are measured from where
      // the touch move began, so fingers back at its span and angle stand at its distance and yaw exactly; only what is applied is clamped.
      const yaw = m.twistFrom !== null ? m.yaw - angleStep(m.twistFrom, angle) : (s.yaw ?? 0);
      const want = m.zoomFrom !== null ? m.dist * (m.zoomFrom / span) : s.dist;
      const limits = rig.limitsAt(yaw);
      const dist = Math.min(limits.max, Math.max(limits.min, want));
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
