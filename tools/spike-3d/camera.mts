/**
 * A tilted map camera, written for the study (no viewport library).
 * - wheel and trackpad pinch zoom towards the cursor; two fingers zoom towards their midpoint;
 * - one finger or the mouse drags the map, keeping the grabbed ground point under the pointer;
 * - a short tap or click that does not move selects and never pans;
 * - arrow keys pan and + / - zoom, eased unless the device asks for reduced motion;
 * - zoom limits: the whole sample at the far end, a single hex at the near end. The view tilts
 *   lower as it comes closer, which is where the depth of 3D shows.
 */
import * as THREE from 'three';
import { SAMPLE_RECT } from './world.mts';

const FOV = 30;
const PITCH_NEAR = (34 * Math.PI) / 180;
const PITCH_FAR = (58 * Math.PI) / 180;
const TAP_SLOP = 7;
const TAP_TIME = 600;
const GROUND_Y = 0.05;

export interface CameraState {
  x: number;
  z: number;
  dist: number;
}

export class MapCamera {
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 200);
  readonly state: CameraState;
  private goal: CameraState | null = null;
  private dMin = 2;
  private dMax = 40;
  private readonly ray = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -GROUND_Y);
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private mode: 'none' | 'press' | 'drag' | 'pinch' = 'none';
  private press = { x: 0, y: 0, t: 0 };
  private anchor: THREE.Vector3 | null = null;
  private pinchDist = 1;

  private readonly canvas: HTMLCanvasElement;
  private readonly changed: () => void;
  private readonly tapped: (clientX: number, clientY: number) => void;
  private readonly reducedMotion: () => boolean;

  constructor(canvas: HTMLCanvasElement, changed: () => void, tapped: (clientX: number, clientY: number) => void, reducedMotion: () => boolean) {
    this.canvas = canvas;
    this.changed = changed;
    this.tapped = tapped;
    this.reducedMotion = reducedMotion;
    this.state = { x: (SAMPLE_RECT.x0 + SAMPLE_RECT.x1) / 2, z: (SAMPLE_RECT.z0 + SAMPLE_RECT.z1) / 2, dist: 30 };
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e, true));
    canvas.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    window.addEventListener('keydown', (e) => this.key(e));
    // Safari's own pinch gestures would zoom the page.
    for (const name of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(name, (e) => e.preventDefault(), { passive: false });
  }

  get limits(): { min: number; max: number } {
    return { min: this.dMin, max: this.dMax };
  }

  /** 0 at the closest zoom, 1 at the farthest. */
  get zoom(): number {
    return Math.min(1, Math.max(0, Math.log(this.state.dist / this.dMin) / Math.log(this.dMax / this.dMin)));
  }

  pitchFor(dist: number): number {
    const t = Math.min(1, Math.max(0, Math.log(dist / this.dMin) / Math.log(this.dMax / this.dMin)));
    return PITCH_NEAR + (PITCH_FAR - PITCH_NEAR) * Math.pow(t, 0.6);
  }

  private place(cam: THREE.PerspectiveCamera, s: CameraState): void {
    const p = this.pitchFor(s.dist);
    cam.position.set(s.x, GROUND_Y + s.dist * Math.sin(p), s.z + s.dist * Math.cos(p));
    cam.lookAt(s.x, GROUND_Y, s.z);
    cam.updateMatrixWorld();
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const probe = this.camera.clone();
    const fits = (dist: number, pts: THREE.Vector3[], s: CameraState, room: number): boolean => {
      this.place(probe, { ...s, dist });
      return pts.every((p) => {
        const v = p.clone().project(probe);
        return Math.abs(v.x) <= room && Math.abs(v.y) <= room;
      });
    };
    const search = (pts: THREE.Vector3[], s: CameraState, room: number): number => {
      let lo = 0.5;
      let hi = 200;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (fits(mid, pts, s, room)) hi = mid;
        else lo = mid;
      }
      return hi;
    };
    const cx = (SAMPLE_RECT.x0 + SAMPLE_RECT.x1) / 2;
    const cz = (SAMPLE_RECT.z0 + SAMPLE_RECT.z1) / 2;
    const corners = [
      new THREE.Vector3(SAMPLE_RECT.x0, 0, SAMPLE_RECT.z0),
      new THREE.Vector3(SAMPLE_RECT.x1, 0, SAMPLE_RECT.z0),
      new THREE.Vector3(SAMPLE_RECT.x0, 0, SAMPLE_RECT.z1),
      new THREE.Vector3(SAMPLE_RECT.x1, 0, SAMPLE_RECT.z1),
    ];
    // The pitch depends on the distance, which depends on the limits: settle in a few rounds.
    for (let round = 0; round < 4; round++) {
      this.dMax = search(corners, { x: cx, z: cz, dist: 0 }, 0.98);
      const hex = [
        new THREE.Vector3(cx - 0.87, 0, cz),
        new THREE.Vector3(cx + 0.87, 0, cz),
        new THREE.Vector3(cx, 0, cz - 1),
        new THREE.Vector3(cx, 0, cz + 1),
      ];
      this.dMin = search(hex, { x: cx, z: cz, dist: 0 }, 0.8);
    }
    this.state.dist = Math.min(this.dMax, Math.max(this.dMin, this.state.dist));
    this.clamp(this.state);
    this.apply();
  }

  private clamp(s: CameraState): void {
    s.dist = Math.min(this.dMax, Math.max(this.dMin, s.dist));
    const cx = (SAMPLE_RECT.x0 + SAMPLE_RECT.x1) / 2;
    const cz = (SAMPLE_RECT.z0 + SAMPLE_RECT.z1) / 2;
    // The farther out, the closer to the middle the view must stay, so the sample always fills it.
    const t = Math.log(s.dist / this.dMin) / Math.log(this.dMax / this.dMin);
    const free = Math.min(1, Math.max(0, (1 - t) * 1.6));
    const hx = ((SAMPLE_RECT.x1 - SAMPLE_RECT.x0) / 2) * free;
    const hz = ((SAMPLE_RECT.z1 - SAMPLE_RECT.z0) / 2) * free;
    s.x = Math.min(cx + hx, Math.max(cx - hx, s.x));
    s.z = Math.min(cz + hz, Math.max(cz - hz, s.z));
  }

  apply(): void {
    this.place(this.camera, this.state);
    this.changed();
  }

  /** Jump to a view without easing (for the screenshots). */
  set(s: CameraState): void {
    this.goal = null;
    Object.assign(this.state, s);
    this.clamp(this.state);
    this.apply();
  }

  /** The ground point under a client position (on the plane at ground level). */
  hit(clientX: number, clientY: number, cam: THREE.Camera = this.camera): THREE.Vector3 | null {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(ndc, cam);
    const out = new THREE.Vector3();
    return this.ray.ray.intersectPlane(this.plane, out);
  }

  /** The ray through a client position, for picking against the relief. */
  rayAt(clientX: number, clientY: number): THREE.Raycaster {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    return this.ray;
  }

  /** Zoom by a factor, keeping the ground point under (clientX, clientY) where it is. */
  zoomAt(factor: number, clientX: number, clientY: number): void {
    this.goal = null;
    const before = this.hit(clientX, clientY);
    this.state.dist = Math.min(this.dMax, Math.max(this.dMin, this.state.dist * factor));
    this.place(this.camera, this.state);
    const after = this.hit(clientX, clientY);
    if (before && after) {
      this.state.x += before.x - after.x;
      this.state.z += before.z - after.z;
    }
    this.clamp(this.state);
    this.apply();
  }

  /** Keep `anchor` under the client position (dragging and the pinch midpoint). */
  private holdAnchor(clientX: number, clientY: number): void {
    if (!this.anchor) return;
    this.place(this.camera, this.state);
    const now = this.hit(clientX, clientY);
    if (!now) return;
    this.state.x += this.anchor.x - now.x;
    this.state.z += this.anchor.z - now.z;
    this.clamp(this.state);
    this.apply();
  }

  private down(e: PointerEvent): void {
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // A pointer that is already gone cannot be captured; the gesture still works without it.
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.goal = null;
    if (this.pointers.size === 1) {
      this.mode = 'press';
      this.press = { x: e.clientX, y: e.clientY, t: performance.now() };
      this.anchor = this.hit(e.clientX, e.clientY);
    } else if (this.pointers.size === 2) {
      this.mode = 'pinch';
      const [a, b] = [...this.pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      this.pinchDist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      this.anchor = this.hit((a.x + b.x) / 2, (a.y + b.y) / 2);
    }
  }

  private move(e: PointerEvent): void {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.mode === 'press') {
      if (Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > TAP_SLOP) this.mode = 'drag';
      else return;
    }
    if (this.mode === 'drag') {
      this.holdAnchor(e.clientX, e.clientY);
    } else if (this.mode === 'pinch' && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      this.state.dist = Math.min(this.dMax, Math.max(this.dMin, (this.state.dist * this.pinchDist) / d));
      this.pinchDist = d;
      this.holdAnchor((a.x + b.x) / 2, (a.y + b.y) / 2);
    }
  }

  private up(e: PointerEvent, cancelled = false): void {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    if (this.mode === 'press' && !cancelled && performance.now() - this.press.t < TAP_TIME) this.tapped(e.clientX, e.clientY);
    if (this.pointers.size === 1) {
      // One finger stays after a pinch: it drags on from where it is, without a jump.
      const [rest] = [...this.pointers.values()] as [{ x: number; y: number }];
      this.mode = 'drag';
      this.anchor = this.hit(rest.x, rest.y);
    } else if (this.pointers.size === 0) {
      this.mode = 'none';
      this.anchor = null;
    }
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    // A trackpad pinch arrives as a wheel event with ctrlKey set, in small steps.
    const k = e.ctrlKey ? 0.012 : 0.0015;
    this.zoomAt(Math.exp(e.deltaY * scale * k), e.clientX, e.clientY);
  }

  private key(e: KeyboardEvent): void {
    const s = this.goal ?? { ...this.state };
    const step = s.dist * 0.18;
    let handled = true;
    if (e.key === 'ArrowLeft') s.x -= step;
    else if (e.key === 'ArrowRight') s.x += step;
    else if (e.key === 'ArrowUp') s.z -= step;
    else if (e.key === 'ArrowDown') s.z += step;
    else if (e.key === '+' || e.key === '=') s.dist *= 0.72;
    else if (e.key === '-' || e.key === '_') s.dist /= 0.72;
    else handled = false;
    if (!handled) return;
    e.preventDefault();
    this.clamp(s);
    if (this.reducedMotion()) {
      Object.assign(this.state, s);
      this.goal = null;
      this.apply();
    } else {
      this.goal = s;
      this.changed();
    }
  }

  /** Advances easing; returns true while the camera still moves. */
  step(dt: number): boolean {
    if (!this.goal) return false;
    const k = 1 - Math.exp(-dt / 0.09);
    const g = this.goal;
    this.state.x += (g.x - this.state.x) * k;
    this.state.z += (g.z - this.state.z) * k;
    this.state.dist *= Math.pow(g.dist / this.state.dist, k);
    if (Math.abs(g.x - this.state.x) < 1e-3 && Math.abs(g.z - this.state.z) < 1e-3 && Math.abs(g.dist / this.state.dist - 1) < 1e-3) {
      Object.assign(this.state, g);
      this.goal = null;
    }
    this.place(this.camera, this.state);
    return this.goal !== null;
  }
}
