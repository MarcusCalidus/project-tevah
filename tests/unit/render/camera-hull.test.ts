import { describe, expect, it } from 'vitest';
import { Box3, Ray, Vector3 } from 'three';
import { arkShape } from '../../../src/art/ark.ts';
import type { ArkView } from '../../../src/art/ark.ts';
import { CameraRig, HULL_EASE, TURN } from '../../../src/render/camera.ts';
import type { CameraState, HullBox } from '../../../src/render/camera.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { getMap } from '../../../src/sim/index.ts';

/**
 * The camera against the ark's hull (step 26k, round 2). Turned along the ark, the camera stood inside the hull or against it, and a
 * point beside the ark lay hidden behind it. Now the camera tilts up on its circle until its line to the point clears the hull, never
 * stands inside it, and over a point on the ark stands above it; the rise comes in over HULL_EASE, so nothing jumps.
 */

const map = getMap();
const rect = mapRect(map);
const M = 1 / 20;
/** The roof's rise over the hull's height, metres (render/ark.ts HULL_ROOF). */
const ROOF = 1.6;

/** The hull's box for a design, as render/ark.ts hullBox makes it (on level ground, base 0), with its top at a share of its height. */
function hullOf(length: number, width: number, height: number, share = 1): HullBox {
  const view = { design: { hull_length: length, hull_width: width, hull_height: height }, stages: [], currentStage: null } as unknown as ArkView;
  const s = arkShape(map, view);
  if (!s) throw new Error('no ark shape');
  return { x0: s.west - 0.03, z0: s.rowY - s.halfWidth - 0.03, x1: s.east + 0.03, z1: s.rowY + s.halfWidth + 0.03, top: (s.height + ROOF) * M * share };
}

/** Every option of each of the hull's three sizes (src/sim/data/design.ts), the others as commanded; and the commanded hull at the heights its build stages reach. */
const HULLS: readonly [string, HullBox][] = [
  ...[200, 250, 300, 350].map((l) => [`length ${l}`, hullOf(l, 50, 30)] as [string, HullBox]),
  ...[40, 60].map((w) => [`width ${w}`, hullOf(300, w, 30)] as [string, HullBox]),
  ...[20, 40].map((h) => [`height ${h}`, hullOf(300, 50, h)] as [string, HullBox]),
  ...[0.3, 0.65].map((k) => [`commanded, ${k * 100}% high`, hullOf(300, 50, 30, k)] as [string, HullBox]),
];
const ZOOMS = [0, 0.05, 0.1, 0.2, 0.35, 0.5, 0.7];

function rigWith(hull: HullBox | null, w = 1440, h = 900): CameraRig {
  const r = new CameraRig(rect);
  r.resize(w, h);
  r.setHull(hull);
  return r;
}

const insideFoot = (b: HullBox, x: number, z: number): boolean => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;
const box3 = (b: HullBox): Box3 => new Box3(new Vector3(b.x0, 0, b.z0), new Vector3(b.x1, b.top, b.z1));

/** Whether the straight line from the camera to the point it looks at passes through the hull. */
function hidden(r: CameraRig, b: HullBox, state: CameraState): boolean {
  const e = r.eye(state);
  const from = new Vector3(e.x, e.y, e.z);
  const to = new Vector3(state.x, e.target, state.z);
  const len = from.distanceTo(to);
  const hit = new Ray(from, to.clone().sub(from).normalize()).intersectBox(box3(b), new Vector3());
  // A hit at the point itself (on the ground at the hull's foot) does not hide it.
  return hit !== null && hit.distanceTo(from) < len - 1e-6;
}

describe('the camera keeps clear of the ark', () => {
  for (const [name, hull] of HULLS) {
    it(`${name}: at every 5 degrees, every zoom and every point round the ark, the camera stands outside the hull, and a point beside it is not hidden by it`, () => {
      const r = rigWith(hull);
      let checked = 0;
      for (let deg = 0; deg < 360; deg += 5) {
        const yaw = (deg / 360) * TURN;
        for (const zoom of ZOOMS) {
          const dist = r.distOf(zoom);
          for (let x = hull.x0 - 1.5; x <= hull.x1 + 1.5; x += 0.37)
            for (let z = hull.z0 - 1.5; z <= hull.z1 + 1.5; z += 0.19) {
              const state = { x, z, dist, yaw };
              const e = r.eye(state);
              expect(insideFoot(hull, e.x, e.z) && e.y < hull.top, `${deg}°, zoom ${zoom}, at (${x.toFixed(2)}, ${z.toFixed(2)}): the camera stands inside the hull`).toBe(false);
              if (insideFoot(hull, x, z)) continue;
              checked++;
              expect(hidden(r, hull, state), `${deg}°, zoom ${zoom}, at (${x.toFixed(2)}, ${z.toFixed(2)}): the point is hidden by the hull`).toBe(false);
            }
        }
      }
      expect(checked).toBeGreaterThan(10_000);
    });
  }

  it('without the hull, and far from it, the camera stands where it stood (every pin at yaw 0 away from the ark keeps)', () => {
    const hull = HULLS[2]![1];
    const r = rigWith(hull);
    const free = rigWith(null);
    for (let deg = 0; deg < 360; deg += 15) {
      const yaw = (deg / 360) * TURN;
      for (const zoom of ZOOMS) {
        const dist = r.distOf(zoom);
        // A point 2.5 hexes and more from the hull, with the camera's line nowhere near it.
        for (const [x, z] of [
          [hull.x0 - 4, hull.z0 - 4],
          [hull.x1 + 4, hull.z1 + 4],
          [hull.x0 - 4, hull.z1 + 4],
        ] as const) {
          const a = r.eye({ x, z, dist, yaw });
          const b = free.eye({ x, z, dist, yaw });
          if (Math.hypot(a.x - x, a.z - z) + 0.5 < Math.hypot((hull.x0 + hull.x1) / 2 - x, (hull.z0 + hull.z1) / 2 - z) - 4) {
            expect(a).toEqual(b);
          }
        }
      }
    }
  });

  it("over a point on the hull, turned along it, the camera looks at the hull from the zoom's distance, not from just over its roof; facing north on the ark's row (the ark scenes) it stands where it stood", () => {
    const hull = HULLS[2]![1];
    const r = rigWith(hull);
    const free = rigWith(null);
    const cx = (hull.x0 + hull.x1) / 2;
    const cz = (hull.z0 + hull.z1) / 2;
    let lifted = 0;
    for (const zoom of [0, 0.05, 0.12, 0.2, 0.35]) {
      const dist = r.distOf(zoom);
      // Turned along the ark at its middle: the camera stands over the hull, as high over its top as it would over the land.
      for (const deg of [90, 270]) {
        const state = { x: cx, z: cz, dist, yaw: (deg / 360) * TURN };
        const e = r.eye(state);
        const f = free.eye(state);
        // Only where the camera stands well over the hull (at the far zooms it stands beyond its end).
        if (!(f.x > hull.x0 + HULL_EASE && f.x < hull.x1 - HULL_EASE)) continue;
        lifted++;
        expect(e.target, `zoom ${zoom}, ${deg}°`).toBeCloseTo(hull.top, 9);
        expect(e.y - hull.top, `zoom ${zoom}, ${deg}°`).toBeGreaterThanOrEqual(f.y - f.target - 1e-9);
      }
      // Facing north at the ark's row anywhere along it, at the zooms of the ark scenes (tools/checkpoint/views.ts: 0.12, 0.62).
      for (const z of [0.12, 0.62]) {
        const d = r.distOf(z);
        for (let x = hull.x0 + 0.1; x < hull.x1; x += 0.5) expect(r.eye({ x, z: cz, dist: d, yaw: 0 })).toEqual(free.eye({ x, z: cz, dist: d, yaw: 0 }));
      }
    }
    expect(lifted).toBeGreaterThanOrEqual(6);
  });

  it('the camera moves smoothly while the view pans across the ark and turns round it: no step anywhere', () => {
    const hull = HULLS[2]![1];
    const r = rigWith(hull);
    const cx = (hull.x0 + hull.x1) / 2;
    const cz = (hull.z0 + hull.z1) / 2;
    /** The largest move of the camera from one sample to the next along a path, at a step and at half of it: a step does not halve. */
    const largest = (at: (t: number) => CameraState, n: number): number => {
      let most = 0;
      let last = r.eye(at(0));
      for (let i = 1; i <= n; i++) {
        const e = r.eye(at(i / n));
        most = Math.max(most, Math.hypot(e.x - last.x, e.y - last.y, e.z - last.z));
        last = e;
      }
      return most;
    };
    for (const zoom of [0, 0.1, 0.35, 0.6]) {
      const dist = r.distOf(zoom);
      for (let deg = 0; deg < 360; deg += 30) {
        const yaw = (deg / 360) * TURN;
        // Pans along the ark's width and its length, through its middle and along a line near its end.
        const paths: ((t: number) => CameraState)[] = [
          (t) => ({ x: cx, z: hull.z0 - 2 + t * (hull.z1 - hull.z0 + 4), dist, yaw }),
          (t) => ({ x: hull.x1 - 0.2, z: hull.z0 - 2 + t * (hull.z1 - hull.z0 + 4), dist, yaw }),
          (t) => ({ x: hull.x0 - 2 + t * (hull.x1 - hull.x0 + 4), z: cz, dist, yaw }),
          (t) => ({ x: hull.x0 - 2 + t * (hull.x1 - hull.x0 + 4), z: hull.z1 + 0.3, dist, yaw }),
        ];
        for (const path of paths) {
          const coarse = largest(path, 4000);
          const fine = largest(path, 8000);
          expect(fine, `zoom ${zoom}, ${deg}°`).toBeLessThan(coarse * 0.6 + 1e-9);
        }
      }
      // Turns round points beside the ark and on it.
      for (const [x, z] of [
        [cx, hull.z1 + 0.3],
        [cx, cz],
        [hull.x1 + 0.3, cz],
        [hull.x0 + 0.2, hull.z0 + 0.1],
      ] as const) {
        const turn = (t: number): CameraState => ({ x, z, dist, yaw: t * TURN });
        const coarse = largest(turn, 7200);
        const fine = largest(turn, 14400);
        expect(fine, `zoom ${zoom}, turning at (${x}, ${z})`).toBeLessThan(coarse * 0.6 + 1e-9);
      }
    }
  });
});
