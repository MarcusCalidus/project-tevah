import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig, easeTowards, OpeningView, pitchAtZoom, PLAN_FULL } from '../../../src/render/camera.ts';
import type { CameraState } from '../../../src/render/camera.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { getMap } from '../../../src/sim/index.ts';

const map = getMap();
const rect = mapRect(map);
const VIEWPORTS = [
  [1440, 900],
  [1180, 820],
  [844, 390],
] as const;

/** A rig over the real map, with a gently sloping land under the camera (the rig follows a smoothed relief). */
function rig(width: number, height: number, slope = 0): CameraRig {
  const r = new CameraRig(rect, (x, z) => slope * (x * 0.3 + z * 0.2));
  r.resize(width, height);
  return r;
}

function screenOf(r: CameraRig, s: CameraState, p: Vector3): { x: number; y: number } {
  return r.project(p, s);
}

describe('the map camera', () => {
  it.each(VIEWPORTS)('at %i × %i keeps the ground point under the cursor where it is when zooming', (w, h) => {
    for (const slope of [0, 0.05]) {
      const r = rig(w, h, slope);
      let s: CameraState = r.clamp({ x: 10, z: 7, dist: r.distOf(0.4) });
      for (const [px, py, factor] of [
        [w * 0.3, h * 0.6, 0.8],
        [w * 0.7, h * 0.4, 1.25],
        [w * 0.5, h * 0.5, 0.6],
        [w * 0.2, h * 0.2, 0.9],
      ] as const) {
        const anchor = r.onPlane(s, px, py, 0.05);
        expect(anchor).not.toBeNull();
        const next = r.zoomAt(s, factor, px, py, anchor);
        // Away from the limits, nothing is clamped and the point stays under the cursor.
        const on = screenOf(r, next, anchor as Vector3);
        expect(Math.abs(on.x - px)).toBeLessThan(0.5);
        expect(Math.abs(on.y - py)).toBeLessThan(0.5);
        expect(next.dist).toBeCloseTo(s.dist * factor, 6);
        s = next;
      }
    }
  });

  it('keeps the grabbed ground point under the pointer when dragging', () => {
    const r = rig(1180, 820, 0.04);
    const s = r.clamp({ x: 9, z: 7, dist: r.distOf(0.3) });
    const grab = r.onPlane(s, 400, 300, 0.1) as Vector3;
    const moved = r.holding(s, grab, 520, 380);
    const on = screenOf(r, moved, grab);
    expect(Math.abs(on.x - 520)).toBeLessThan(0.5);
    expect(Math.abs(on.y - 380)).toBeLessThan(0.5);
    // Dragging to the right moves the view to the west (the map follows the pointer).
    expect(moved.x).toBeLessThan(s.x);
  });

  it('holds its zoom limits: the whole map at the far end, one hex filling most of the short side at the near end', () => {
    for (const [w, h] of VIEWPORTS) {
      const r = rig(w, h);
      const { min, max } = r.limits;
      expect(r.clamp({ x: 10, z: 7, dist: max * 10 }).dist).toBe(max);
      expect(r.clamp({ x: 10, z: 7, dist: min / 10 }).dist).toBe(min);
      // Farthest: every corner of the map is in view.
      const far: CameraState = r.clamp({ x: 0, z: 0, dist: max });
      for (const corner of [new Vector3(rect.x0, 0, rect.z0), new Vector3(rect.x1, 0, rect.z0), new Vector3(rect.x0, 0, rect.z1), new Vector3(rect.x1, 0, rect.z1)]) {
        const p = screenOf(r, far, corner);
        expect(p.x).toBeGreaterThanOrEqual(-1);
        expect(p.x).toBeLessThanOrEqual(w + 1);
        expect(p.y).toBeGreaterThanOrEqual(-1);
        expect(p.y).toBeLessThanOrEqual(h + 1);
      }
      // Closest: a hex width at the middle is more than half the short side, so single build steps show.
      const near: CameraState = { x: 10, z: 7, dist: min };
      const a = screenOf(r, near, new Vector3(9.5, 0, 7));
      const b = screenOf(r, near, new Vector3(10.5, 0, 7));
      expect(b.x - a.x).toBeGreaterThan(Math.min(w, h) * 0.6);
      // A zoom past the limits stays at the limit.
      expect(r.zoomAt(near, 0.5, w / 2, h / 2).dist).toBeCloseTo(min, 9);
      expect(r.zoomAt(far, 2, w / 2, h / 2).dist).toBeCloseTo(max, 9);
    }
  });

  it('keeps the view on the map, the more so the farther out, and centres it at the farthest zoom', () => {
    const r = rig(1440, 900);
    const near = r.clamp({ x: -50, z: -50, dist: r.limits.min });
    expect(near.x).toBeCloseTo(rect.x0, 6);
    expect(near.z).toBeCloseTo(rect.z0, 6);
    const far = r.clamp({ x: -50, z: 80, dist: r.limits.max });
    expect(far.x).toBeCloseTo((rect.x0 + rect.x1) / 2, 6);
    expect(far.z).toBeCloseTo((rect.z0 + rect.z1) / 2, 6);
  });

  it('pans with the arrow keys by a share of the view, north up and east right', () => {
    const r = rig(1440, 900);
    const s = r.clamp({ x: 10, z: 7, dist: r.distOf(0.3) });
    const right = r.panBy(s, 0.2, 0);
    const down = r.panBy(s, 0, 0.2);
    expect(right.x).toBeGreaterThan(s.x);
    expect(right.z).toBeCloseTo(s.z, 9);
    expect(down.z).toBeGreaterThan(s.z);
    expect(down.x).toBeCloseTo(s.x, 9);
    // A point at the middle of the view moves by about a fifth of the width on screen.
    const mid = r.onPlane(s, 720, 450, 0) as Vector3;
    expect(screenOf(r, right, mid).x).toBeCloseTo(720 - 0.2 * 1440, -1);
  });

  it('facing north (yaw 0, and a state without a yaw) keeps north up at every zoom; the tilt rises to straight down for the planning view', () => {
    const r = rig(1180, 820);
    let last = 0;
    for (let z = 0; z <= 1.0001; z += 0.05) {
      const s = r.clamp({ x: 10, z: 7, dist: r.distOf(z) });
      expect(s.yaw).toBe(0);
      r.place(s);
      expect(r.camera.rotation.y).toBe(0);
      expect(r.camera.rotation.z).toBe(0);
      const p = pitchAtZoom(z);
      expect(p).toBeGreaterThanOrEqual(last);
      last = p;
      // A point north of another is higher on screen.
      const a = r.project(new Vector3(10, 0, 6.5));
      const b = r.project(new Vector3(10, 0, 7.5));
      expect(a.y).toBeLessThan(b.y);
    }
    expect(pitchAtZoom(PLAN_FULL)).toBeCloseTo(Math.PI / 2, 6);
    expect(r.planningOf(r.limits.max)).toBe(1);
    expect(r.planningOf(r.distOf(0.5))).toBe(0);
  });

  it('eases towards a goal and arrives', () => {
    let s: CameraState = { x: 0, z: 0, dist: 10 };
    const goal = { x: 3, z: -2, dist: 5 };
    let done = false;
    for (let i = 0; i < 200 && !done; i++) ({ state: s, done } = easeTowards(s, goal, 1 / 60));
    expect(done).toBe(true);
    // The place and the distance arrive; the yaw is never eased here (a state without one faces north).
    expect(s).toEqual({ ...goal, yaw: 0 });
  });
});

describe('the opening view across a resize (OpeningView)', () => {
  const home = { x: 11, z: 6.93, zoom: 0.53 };

  it('sets the opening zoom and place again for the new size until the camera is moved', () => {
    const r = rig(844, 390);
    const open = new OpeningView(r, home);
    let cam = open.afterResize({ x: 0, z: 0, dist: 10 });
    expect(r.zoomOf(cam.dist)).toBeCloseTo(0.53, 6);
    // The host shrinks after the mount (the play screen's phone layout), and grows back.
    for (const [w, h] of [
      [800, 380],
      [844, 390],
      [1440, 900],
    ] as const) {
      r.resize(w, h);
      cam = open.afterResize(cam);
      expect(r.zoomOf(cam.dist)).toBeCloseTo(0.53, 6);
      expect(cam).toEqual(r.clamp({ x: home.x, z: home.z, dist: r.distOf(0.53) }));
    }
    expect(open.holding).toBe(true);
  });

  it('keeps the distance once the camera has been moved', () => {
    const r = rig(844, 390);
    const open = new OpeningView(r, home);
    let cam = open.afterResize({ x: 0, z: 0, dist: 10 });
    cam = { ...cam, x: cam.x - 0.4, dist: r.distOf(0.3) };
    open.release();
    const dist = cam.dist;
    r.resize(800, 380);
    cam = open.afterResize(cam);
    expect(cam.dist).toBeCloseTo(dist, 9);
    expect(cam.x).toBeCloseTo(home.x - 0.4, 9);
  });
});
