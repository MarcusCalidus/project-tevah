import { describe, expect, it } from 'vitest';
import { Mesh, Vector3 } from 'three';
import type { ShaderMaterial } from 'three';
import { CameraRig, TURN } from '../../../src/render/camera.ts';
import { mapRect } from '../../../src/render/coords.ts';
import type { Rect } from '../../../src/render/coords.ts';
import { SKIRT_UNDER, skirtMesh, skirtRect } from '../../../src/render/skirt.ts';
import { getMap } from '../../../src/sim/index.ts';

/**
 * The land's skirt (step 26k, round 2). Turned to a diagonal at the farthest zooms of the 3D view, the view's corners reached past the
 * end of the land as drawn: a wedge of background with a straight edge. The skirt carries the margin's tone on beyond the far plane.
 */

const map = getMap();
const rect = mapRect(map);
/** The land as drawn: the map and its margin (index.ts MARGIN, 2). */
const MARGIN = 2;
const land: Rect = { x0: rect.x0 - MARGIN, z0: rect.z0 - MARGIN, x1: rect.x1 + MARGIN, z1: rect.z1 + MARGIN };
const WINDOWS = [
  [1440, 900],
  [1180, 820],
  [844, 390],
  [820, 1180],
  [500, 800],
  [320, 1180],
  [390, 844],
  [1280, 650],
  [1366, 650],
  [1100, 600],
] as const;

/** Within r, `eps` world units of slack (the mesh's positions are stored at 32 bits). */
const inside = (r: Rect, x: number, z: number, eps = 0): boolean => x >= r.x0 - eps && x <= r.x1 + eps && z >= r.z0 - eps && z <= r.z1 + eps;

/** The farthest distance at a yaw at which the view is still wholly 3D (the planning view has not begun). */
function farthest3d(r: CameraRig, yaw: number): number {
  let lo = r.distOf(0.5);
  let hi = r.maxAt(yaw);
  if (r.planningOf(hi) === 0) return hi;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (r.planningOf(mid) === 0) lo = mid;
    else hi = mid;
  }
  return lo;
}

describe('the skirt', () => {
  it('is one mesh with one material, unlit and unfogged, a ring from under the margin out past the far plane, every face looking up', () => {
    const mesh = skirtMesh(land, -0.3);
    expect(mesh).toBeInstanceOf(Mesh);
    const material = mesh.material as ShaderMaterial;
    expect(Array.isArray(mesh.material)).toBe(false);
    expect(material.fog).toBe(false);
    expect(material.toneMapped).toBe(false);
    const pos = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.getIndex();
    expect(index).not.toBeNull();
    const { hole, outer } = skirtRect(land);
    expect(hole.x0).toBeCloseTo(land.x0 + SKIRT_UNDER, 9);
    // Every face looks up, and lies between the hole and the outer edge.
    let area = 0;
    for (let i = 0; i < index!.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(pos, index!.getX(i + k)));
      const n = new Vector3().subVectors(b!, a!).cross(new Vector3().subVectors(c!, a!));
      expect(n.y).toBeGreaterThan(0);
      area += n.y / 2;
      for (const p of [a!, b!, c!]) {
        expect(p.y).toBeCloseTo(-0.3, 6);
        expect(inside(outer, p.x, p.z, 1e-4)).toBe(true);
      }
    }
    // The faces cover the ring exactly: the outer rectangle less the hole.
    const ring = (outer.x1 - outer.x0) * (outer.z1 - outer.z0) - (hole.x1 - hole.x0) * (hole.z1 - hole.z0);
    expect(area / ring).toBeCloseTo(1, 6);
    // It reaches past the camera's far plane from wherever the camera stands over the land.
    const r = new CameraRig(rect);
    expect(Math.min(land.x0 - outer.x0, outer.x1 - land.x1, land.z0 - outer.z0, outer.z1 - land.z1)).toBeGreaterThan(r.camera.far);
  });

  for (const [w, h] of WINDOWS) {
    it(`at ${w} x ${h}, at every yaw and the farthest 3D zoom, the four corner rays of the view hit the land as drawn or the skirt, never the sky`, () => {
      const r = new CameraRig(rect);
      r.resize(w, h);
      const { hole, outer } = skirtRect(land);
      let pastLand = 0;
      for (let deg = 0; deg < 360; deg += 5) {
        const yaw = (deg / 360) * TURN;
        const dist = farthest3d(r, yaw);
        expect(r.planningOf(dist)).toBe(0);
        // The view's middle and the four ends of the pan box at that distance and yaw.
        const mid = r.clamp({ x: (rect.x0 + rect.x1) / 2, z: (rect.z0 + rect.z1) / 2, dist, yaw });
        const states = [mid, ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => r.clamp({ x: mid.x + sx * 50, z: mid.z + sz * 50, dist, yaw })))];
        for (const state of states) {
          for (const [px, py] of [
            [0, 0],
            [w, 0],
            [0, h],
            [w, h],
          ] as const) {
            const ray = r.ray(state, px, py);
            expect(ray.direction.y, `${deg}°: the corner ray (${px}, ${py}) looks down`).toBeLessThan(0);
            const hit = r.onPlane(state, px, py, 0)!;
            expect(hit.distanceTo(ray.origin), `${deg}°: within the far plane`).toBeLessThan(r.camera.far);
            // On the land as drawn, or on the skirt (the ring from the hole out to its outer edge).
            const onLand = inside(land, hit.x, hit.z);
            const onSkirt = inside(outer, hit.x, hit.z) && !inside(hole, hit.x, hit.z);
            expect(onLand || onSkirt, `${deg}°: corner (${px}, ${py}) at (${hit.x.toFixed(2)}, ${hit.z.toFixed(2)})`).toBe(true);
            if (!onLand) pastLand++;
          }
        }
      }
      // The case is real on the wide windows: there a corner reaches past the land as drawn, where only the skirt keeps the sky out.
      if (w > h) expect(pastLand).toBeGreaterThan(0);
    });
  }
});
