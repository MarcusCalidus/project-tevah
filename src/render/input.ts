/**
 * Pointer, wheel, key and gesture input of the map, turned into camera moves and taps:
 * - the mouse wheel and a trackpad pinch (a wheel event with ctrlKey, or Safari's gesture events)
 *   zoom towards the cursor; two fingers zoom towards their midpoint and move with it;
 * - one finger or the mouse drags the map, keeping the grabbed ground point under the pointer;
 * - a short tap or click that does not move is a tap: it selects and never pans (judged in
 *   gesture.ts by the events' own time stamps and positions, never by when they are handled);
 * - arrow keys pan and + / - zoom, eased unless the device asks for reduced motion;
 * - the right mouse button dragged sideways, two fingers twisted, and Q and E turn the view round its
 *   ground point (gesture.ts): Q to the left (the heading from north towards west), E to the right
 *   (from north towards east), steadily while the key is held; for reduced motion each press (and
 *   each repeat of a held key) turns it by KEY_TURN_STEP at once. All of it only where the view may
 *   turn (`InputTarget.canTurn`, the page's `?turn=1`): otherwise those buttons and keys do nothing.
 * Every gesture on the map is kept from the page: pinching never zooms the page, and nothing
 * scrolls it (the canvas has `touch-action: none`; wheel and gesture events are cancelled), and a
 * right-drag opens no context menu.
 */

import type { CameraState } from './camera.ts';
import { eventTime, Gestures } from './gesture.ts';
import type { InputTarget, PointerAt } from './gesture.ts';

/** How far a press of Q or E turns the view where motion is reduced (radians: 15 degrees). */
export const KEY_TURN_STEP = (15 * Math.PI) / 180;

/** The turning keys, by the letter they carry (either case: Shift does not change them). */
const TURN_KEYS: Readonly<Record<string, -1 | 1>> = { q: -1, e: 1 };

export class MapInput {
  private readonly el: HTMLElement;
  private readonly target: InputTarget;
  /** The pointers' gestures (gesture.ts): taps are judged there by the events' own time stamps and positions. */
  private readonly gestures: Gestures;
  private gestureScale = 1;
  /** The turning keys held down now (Q, E). */
  private readonly held = new Set<string>();
  private readonly off: (() => void)[] = [];

  constructor(el: HTMLElement, target: InputTarget) {
    this.el = el;
    this.target = target;
    this.gestures = new Gestures(target);
    const on = <K extends keyof HTMLElementEventMap>(node: HTMLElement | Window, name: K | string, fn: (e: Event) => void, opts?: AddEventListenerOptions): void => {
      node.addEventListener(name, fn, opts);
      this.off.push(() => node.removeEventListener(name, fn, opts));
    };
    on(el, 'pointerdown', (e) => this.down(e as PointerEvent));
    on(el, 'pointermove', (e) => this.tracked(e as PointerEvent, (at) => this.gestures.move(at)));
    on(el, 'pointerup', (e) => this.tracked(e as PointerEvent, (at) => this.gestures.up(at, false)));
    on(el, 'pointercancel', (e) => this.tracked(e as PointerEvent, (at) => this.gestures.up(at, true)));
    on(el, 'lostpointercapture', (e) => this.tracked(e as PointerEvent, (at) => this.gestures.up(at, true)));
    on(el, 'wheel', (e) => this.wheel(e as WheelEvent), { passive: false });
    on(el, 'contextmenu', (e) => e.preventDefault());
    // Safari's own pinch: zoom the map with it, never the page.
    on(el, 'gesturestart', (e) => this.gesture(e, 'start'), { passive: false });
    on(el, 'gesturechange', (e) => this.gesture(e, 'change'), { passive: false });
    on(el, 'gestureend', (e) => this.gesture(e, 'end'), { passive: false });
    on(window, 'keydown', (e) => this.key(e as KeyboardEvent));
    on(window, 'keyup', (e) => this.keyUp(e as KeyboardEvent));
    // A key let go while the page had no focus sends no keyup: the steady turn stops with the focus.
    on(window, 'blur', () => this.stopSpin(performance.now()));
  }

  private local(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.el.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  }

  /** The event as the gestures read it: where it is in the view, and its own time stamp (when the finger did it, not when it is handled). */
  private at(e: PointerEvent): PointerAt {
    const p = this.local(e.clientX, e.clientY);
    return { id: e.pointerId, type: e.pointerType, x: p.x, y: p.y, t: eventTime(e.timeStamp, performance.now()), button: e.button };
  }

  /** Hands on an event of a pointer that is down on the map; a mouse that only hovers costs no layout read. */
  private tracked(e: PointerEvent, fn: (at: PointerAt) => void): void {
    if (this.gestures.has(e.pointerId)) fn(this.at(e));
  }

  private down(e: PointerEvent): void {
    // The main button drags and taps, the right one turns the view where it may turn; the others do nothing on the map.
    if (e.pointerType === 'mouse' && e.button !== 0 && !(e.button === 2 && this.target.canTurn === true)) return;
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      // A pointer that is already gone cannot be captured; the gesture works without it.
    }
    this.gestures.down(this.at(e));
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    // A trackpad pinch arrives as a wheel event with ctrlKey set, in small steps.
    const k = e.ctrlKey ? 0.011 : 0.0016;
    const factor = Math.min(2, Math.max(0.5, Math.exp(e.deltaY * unit * k)));
    const p = this.local(e.clientX, e.clientY);
    const s = this.target.state();
    this.target.jump(this.target.rig.zoomAt(s, factor, p.x, p.y, this.target.anchor(p.x, p.y)));
  }

  private gesture(e: Event, phase: 'start' | 'change' | 'end'): void {
    e.preventDefault();
    const g = e as Event & { scale?: number; clientX?: number; clientY?: number };
    if (phase === 'start') {
      this.gestureScale = 1;
      return;
    }
    // On a touch screen the two fingers' pointer events already zoom.
    if (phase === 'end' || this.gestures.count >= 2 || typeof g.scale !== 'number' || g.scale <= 0) return;
    const factor = this.gestureScale / g.scale;
    this.gestureScale = g.scale;
    const r = this.el.getBoundingClientRect();
    const p = g.clientX !== undefined && g.clientY !== undefined ? this.local(g.clientX, g.clientY) : { x: r.width / 2, y: r.height / 2 };
    const s = this.target.state();
    this.target.jump(this.target.rig.zoomAt(s, factor, p.x, p.y, this.target.anchor(p.x, p.y)));
  }

  private key(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(t.tagName))) return;
    if (!this.el.isConnected) return;
    const rig = this.target.rig;
    const s = this.target.state();
    const { width, height } = rig.size;
    const turn = this.target.canTurn === true ? TURN_KEYS[e.key.toLowerCase()] : undefined;
    if (turn !== undefined) {
      e.preventDefault();
      if (this.target.reduced()) {
        // No steady movement: each press, and each repeat of a held key, turns the view by a step at once.
        this.target.jump(rig.turn(s, turn * KEY_TURN_STEP));
        return;
      }
      if (e.repeat && this.held.has(e.key.toLowerCase())) return;
      this.held.add(e.key.toLowerCase());
      this.target.spin(this.spinDir(), eventTime(e.timeStamp, performance.now()));
      return;
    }
    let next: CameraState;
    switch (e.key) {
      case 'ArrowLeft':
        next = rig.panBy(s, -0.2, 0);
        break;
      case 'ArrowRight':
        next = rig.panBy(s, 0.2, 0);
        break;
      case 'ArrowUp':
        next = rig.panBy(s, 0, -0.2);
        break;
      case 'ArrowDown':
        next = rig.panBy(s, 0, 0.2);
        break;
      case '+':
      case '=':
        next = rig.zoomAt(s, 0.7, width / 2, height / 2);
        break;
      case '-':
      case '_':
        next = rig.zoomAt(s, 1 / 0.7, width / 2, height / 2);
        break;
      default:
        return;
    }
    e.preventDefault();
    this.target.glide(next);
  }

  /** Which way the held keys turn the view: both held cancel out. */
  private spinDir(): -1 | 0 | 1 {
    let d = 0;
    for (const k of this.held) d += TURN_KEYS[k] ?? 0;
    return d < 0 ? -1 : d > 0 ? 1 : 0;
  }

  private keyUp(e: KeyboardEvent): void {
    const k = e.key.toLowerCase();
    if (!this.held.delete(k)) return;
    this.target.spin(this.spinDir(), eventTime(e.timeStamp, performance.now()));
  }

  private stopSpin(t: number): void {
    if (this.held.size === 0) return;
    this.held.clear();
    this.target.spin(0, t);
  }

  dispose(): void {
    this.stopSpin(performance.now());
    for (const f of this.off) f();
    this.off.length = 0;
  }
}
