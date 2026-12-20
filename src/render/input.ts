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
 *   (from north towards east), steadily while the key is held; for reduced motion each press turns
 *   it by KEY_TURN_STEP at once, and a held key's repeats do nothing. While something covers the map
 *   (`InputTarget.turnHeld`) those buttons and keys do nothing.
 * The map's keys do nothing while a field, a button or anything inside a dialog has the focus.
 * A steady turn never outlives its key (decision 127: the map never moves by itself). Browsers send
 * no keyup for a letter let go while Cmd is down, nor while the page is hidden or has lost the focus,
 * so the turn also stops on any key event that carries a modifier or is one (Meta, Control, Alt), on
 * the page being hidden, on the loss of focus, and on any pointer going down anywhere on the page.
 * There is no guard by time: a key held without repeats (repeat switched off in the system, or a
 * test's key) sends nothing while it is held, and a time limit would stop an honest hold.
 * Every gesture on the map is kept from the page: pinching never zooms the page, and nothing
 * scrolls it (the canvas has `touch-action: none`; wheel and gesture events are cancelled), and a
 * right-drag opens no context menu.
 */

import type { CameraState } from './camera.ts';
import { eventTime, Gestures } from './gesture.ts';
import type { InputTarget, PointerAt } from './gesture.ts';

/** How far a press of Q or E turns the view where motion is reduced (radians: 15 degrees). */
export const KEY_TURN_STEP = (15 * Math.PI) / 180;

/** Keys that are modifiers themselves: while one is down, a letter's keyup may never come. */
const MODIFIER_KEYS: ReadonlySet<string> = new Set(['Meta', 'Control', 'Alt', 'AltGraph', 'OS']);

/** Whether a key event carries a modifier (Cmd, Ctrl, Alt) or is one; Shift is not counted. */
function modified(e: KeyboardEvent): boolean {
  return e.ctrlKey || e.metaKey || e.altKey || MODIFIER_KEYS.has(e.key);
}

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
  /** The listener that keeps a finger's tap from making a click, while it is set (`cancelTouchClicks`). */
  private touchClicks: ((e: Event) => void) | null = null;
  private disposed = false;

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
    // A key let go while the page had no focus sends no keyup: the steady turn stops with the focus,
    // when the page is hidden, and when any pointer goes down anywhere (a click on the compass too).
    on(window, 'blur', () => this.stopSpin(performance.now()));
    on(window, 'pointerdown', (e) => this.stopSpin(eventTime(e.timeStamp, performance.now())), { capture: true });
    if (typeof document !== 'undefined') {
      const doc = document;
      doc.addEventListener('visibilitychange', this.onVisibility);
      this.off.push(() => doc.removeEventListener('visibilitychange', this.onVisibility));
    }
  }

  /**
   * Keeps a finger's tap on the map from making a click, or lets it make one again (step 29b). Set where the page reads the map's taps
   * itself (`MapView.onTap`, the game in real time): the click a browser makes after a tap is aimed at whatever lies under the finger by
   * then, such as a button that the tap itself brought there. Without it (the turn-based page) the map has no touchend listener at all,
   * as before.
   */
  cancelTouchClicks(on: boolean): void {
    // After dispose nothing is listened to again (a tap handler let go late must not put a listener back on a dead canvas).
    if (on === (this.touchClicks !== null) || (on && this.disposed)) return;
    if (on) {
      this.touchClicks = (e) => {
        if (e.cancelable) e.preventDefault();
      };
      this.el.addEventListener('touchend', this.touchClicks, { passive: false });
    } else if (this.touchClicks) {
      this.el.removeEventListener('touchend', this.touchClicks);
      this.touchClicks = null;
    }
  }

  private readonly onVisibility = (): void => {
    if (document.visibilityState === 'hidden') this.stopSpin(performance.now());
  };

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
    // The main button drags and taps, the right one turns the view unless something covers the map; the others do nothing on the map.
    if (e.pointerType === 'mouse' && e.button !== 0 && !(e.button === 2 && this.target.turnHeld?.() !== true)) return;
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
    if (modified(e)) {
      // With Cmd, Ctrl or Alt down the letter's keyup may never come: no steady turn goes on past it.
      this.stopSpin(eventTime(e.timeStamp, performance.now()));
      return;
    }
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(t.tagName))) return;
    // A dialog (a panel over the game) keeps its keys: the map behind it neither moves nor turns.
    if (t && typeof t.closest === 'function' && t.closest('[role="dialog"], dialog, [aria-modal="true"]') !== null) return;
    if (!this.el.isConnected) return;
    const rig = this.target.rig;
    const s = this.target.state();
    const { width, height } = rig.size;
    // While something covers the map Q and E do nothing, and are not taken from the page.
    const turn = this.target.turnHeld?.() === true ? undefined : TURN_KEYS[e.key.toLowerCase()];
    if (turn !== undefined) {
      e.preventDefault();
      if (this.target.reduced()) {
        // No steady movement: each press turns the view by a step at once; a held key's repeats do nothing.
        if (!e.repeat) this.target.jump(rig.turn(s, turn * KEY_TURN_STEP));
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
    if (modified(e)) {
      this.stopSpin(eventTime(e.timeStamp, performance.now()));
      return;
    }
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
    this.disposed = true;
    this.stopSpin(performance.now());
    this.cancelTouchClicks(false);
    for (const f of this.off) f();
    this.off.length = 0;
  }
}
