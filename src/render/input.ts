/**
 * Pointer, wheel, key and gesture input of the map, turned into camera moves and taps:
 * - the mouse wheel and a trackpad pinch (a wheel event with ctrlKey, or Safari's gesture events)
 *   zoom towards the cursor; two fingers zoom towards their midpoint and move with it;
 * - one finger or the mouse drags the map, keeping the grabbed ground point under the pointer;
 * - a short tap or click that does not move is a tap: it selects and never pans (judged in
 *   gesture.ts by the events' own time stamps and positions, never by when they are handled);
 * - arrow keys pan and + / - zoom, eased unless the device asks for reduced motion.
 * Every gesture on the map is kept from the page: pinching never zooms the page, and nothing
 * scrolls it (the canvas has `touch-action: none`; wheel and gesture events are cancelled).
 */

import type { CameraState } from './camera.ts';
import { eventTime, Gestures } from './gesture.ts';
import type { InputTarget, PointerAt } from './gesture.ts';

export class MapInput {
  private readonly el: HTMLElement;
  private readonly target: InputTarget;
  /** The pointers' gestures (gesture.ts): taps are judged there by the events' own time stamps and positions. */
  private readonly gestures: Gestures;
  private gestureScale = 1;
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
  }

  private local(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.el.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  }

  /** The event as the gestures read it: where it is in the view, and its own time stamp (when the finger did it, not when it is handled). */
  private at(e: PointerEvent): PointerAt {
    const p = this.local(e.clientX, e.clientY);
    return { id: e.pointerId, type: e.pointerType, x: p.x, y: p.y, t: eventTime(e.timeStamp, performance.now()) };
  }

  /** Hands on an event of a pointer that is down on the map; a mouse that only hovers costs no layout read. */
  private tracked(e: PointerEvent, fn: (at: PointerAt) => void): void {
    if (this.gestures.has(e.pointerId)) fn(this.at(e));
  }

  private down(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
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

  dispose(): void {
    for (const f of this.off) f();
    this.off.length = 0;
  }
}
