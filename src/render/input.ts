/**
 * Pointer, wheel, key and gesture input of the map, turned into camera moves and taps:
 * - the mouse wheel and a trackpad pinch (a wheel event with ctrlKey, or Safari's gesture events)
 *   zoom towards the cursor; two fingers zoom towards their midpoint and move with it;
 * - one finger or the mouse drags the map, keeping the grabbed ground point under the pointer;
 * - a short tap or click that does not move is a tap: it selects and never pans;
 * - arrow keys pan and + / - zoom, eased unless the device asks for reduced motion.
 * Every gesture on the map is kept from the page: pinching never zooms the page, and nothing
 * scrolls it (the canvas has `touch-action: none`; wheel and gesture events are cancelled).
 */

import type { Vector3 } from 'three';
import type { CameraRig, CameraState } from './camera.ts';

/** How far a pointer may move and still tap (CSS pixels), for a mouse and for a finger; how long a tap may last. */
const TAP_SLOP_MOUSE = 6;
const TAP_SLOP_TOUCH = 12;
const TAP_TIME = 700;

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

interface Pointer {
  x: number;
  y: number;
  readonly type: string;
}

export class MapInput {
  private readonly el: HTMLElement;
  private readonly target: InputTarget;
  private readonly pointers = new Map<number, Pointer>();
  private mode: 'none' | 'press' | 'drag' | 'pinch' = 'none';
  private press = { x: 0, y: 0, t: 0, id: -1, type: 'mouse' };
  private anchor: Vector3 | null = null;
  private pinch = { span: 1 };
  private gestureScale = 1;
  private readonly off: (() => void)[] = [];

  constructor(el: HTMLElement, target: InputTarget) {
    this.el = el;
    this.target = target;
    const on = <K extends keyof HTMLElementEventMap>(node: HTMLElement | Window, name: K | string, fn: (e: Event) => void, opts?: AddEventListenerOptions): void => {
      node.addEventListener(name, fn, opts);
      this.off.push(() => node.removeEventListener(name, fn, opts));
    };
    on(el, 'pointerdown', (e) => this.down(e as PointerEvent));
    on(el, 'pointermove', (e) => this.move(e as PointerEvent));
    on(el, 'pointerup', (e) => this.up(e as PointerEvent, false));
    on(el, 'pointercancel', (e) => this.up(e as PointerEvent, true));
    on(el, 'lostpointercapture', (e) => this.up(e as PointerEvent, true));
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

  private down(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      // A pointer that is already gone cannot be captured; the gesture works without it.
    }
    const p = this.local(e.clientX, e.clientY);
    this.pointers.set(e.pointerId, { x: p.x, y: p.y, type: e.pointerType });
    if (this.pointers.size === 1) {
      this.mode = 'press';
      this.press = { x: p.x, y: p.y, t: performance.now(), id: e.pointerId, type: e.pointerType };
      this.anchor = this.target.anchor(p.x, p.y);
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

  private move(e: PointerEvent): void {
    const ptr = this.pointers.get(e.pointerId);
    if (!ptr) return;
    const p = this.local(e.clientX, e.clientY);
    ptr.x = p.x;
    ptr.y = p.y;
    if (this.mode === 'press') {
      const slop = this.press.type === 'mouse' ? TAP_SLOP_MOUSE : TAP_SLOP_TOUCH;
      if (Math.hypot(p.x - this.press.x, p.y - this.press.y) <= slop) return;
      this.mode = 'drag';
    }
    const rig = this.target.rig;
    if (this.mode === 'drag' && this.anchor) {
      this.target.jump(rig.clamp(rig.holding(this.target.state(), this.anchor, p.x, p.y)));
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

  private up(e: PointerEvent, cancelled: boolean): void {
    if (!this.pointers.has(e.pointerId)) return;
    const p = this.local(e.clientX, e.clientY);
    this.pointers.delete(e.pointerId);
    if (this.mode === 'press' && !cancelled && e.pointerId === this.press.id && performance.now() - this.press.t < TAP_TIME) {
      this.target.tap(p.x, p.y);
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
    if (phase === 'end' || this.pointers.size >= 2 || typeof g.scale !== 'number' || g.scale <= 0) return;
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
