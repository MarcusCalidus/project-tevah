import { MathUtils, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraDriver, CameraRig, CLEARANCE, facesNorth, OpeningView, TURN_TIME, wrapYaw, YawTurn, yawDelta, yawOf } from '../../../src/render/camera.ts';
import type { CameraState } from '../../../src/render/camera.ts';
import { hexCentre, mapRect } from '../../../src/render/coords.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { groundHit, pickHex } from '../../../src/render/pick.ts';
import { getMap, neighbours } from '../../../src/sim/index.ts';

/**
 * The camera that turns round its ground point (decision 162; plan section 5, "Camera"): the camera's
 * place on its circle, panning and zooming in the screen's directions at every yaw, the pan's bounds,
 * the land kept under the camera, the eased turn back to north, and that nothing turns the view
 * without the player's input (decision 127).
 */

const map = getMap();
const rect = mapRect(map);
const MARGIN = 2;
const land = { x0: rect.x0 - MARGIN, z0: rect.z0 - MARGIN, x1: rect.x1 + MARGIN, z1: rect.z1 + MARGIN };
const VIEWPORTS = [
  [1440, 900],
  [1180, 820],
  [844, 390],
] as const;
const deg = MathUtils.degToRad;
/** North, east, south, west and an odd angle. */
const YAWS = [0, 90, 180, 270, 137.3].map(deg);

/** The map's land as drawn, every hex shown (the hills at their full height). */
const heights = ((): HeightGrid => {
  const g = HeightGrid.forMap(map, land, 0.1);
  g.reveal(map, () => true);
  return g;
})();

function rig(width: number, height: number, level: (x: number, z: number) => number = () => 0, ground?: (x: number, z: number) => number): CameraRig {
  // The map's camera, which turns (decision 162); facing north it is held to the numbers of before step 23 in camera-north.test.ts.
  const r = new CameraRig(rect, level, { landRect: land, ...(ground ? { land: ground } : {}) });
  r.resize(width, height);
  return r;
}

/** The view's across (right on screen) and forward (up on screen) directions on the ground at a yaw. */
function frame(yaw: number): { right: { x: number; z: number }; forward: { x: number; z: number } } {
  return { right: { x: Math.cos(yaw), z: Math.sin(yaw) }, forward: { x: Math.sin(yaw), z: -Math.cos(yaw) } };
}

describe('the camera on its circle round the ground point', () => {
  it('stands on the circle at every yaw, behind the ground point from where it faces, at the tilt of its zoom, with the ground point in the middle of the view', () => {
    const r = rig(1180, 820);
    for (const zoom of [0, 0.15, 0.4, 0.7, 0.9]) {
      for (let d = 0; d < 360; d += 22.5) {
        const yaw = deg(d);
        const s: CameraState = { x: 11, z: 7, dist: r.distOf(zoom), yaw };
        const p = r.pitchOf(s.dist);
        r.place(s);
        const eye = r.camera.position;
        // On the circle: as far from the ground point as the distance says, at the tilt of the zoom.
        expect(eye.distanceTo(new Vector3(11, 0, 7))).toBeCloseTo(s.dist, 9);
        expect(eye.y).toBeCloseTo(s.dist * Math.sin(p), 9);
        // Behind the ground point, from where the view faces.
        const { forward, right } = frame(yaw);
        const back = s.dist * Math.cos(p);
        expect(eye.x).toBeCloseTo(11 - forward.x * back, 9);
        expect(eye.z).toBeCloseTo(7 - forward.z * back, 9);
        // The ground point stays in the middle of the view; a point to the view's right shows to the right, one ahead shows higher.
        const mid = r.project(new Vector3(11, 0, 7));
        expect(mid.x).toBeCloseTo(590, 6);
        expect(mid.y).toBeCloseTo(410, 6);
        const toRight = r.project(new Vector3(11 + right.x * 0.3, 0, 7 + right.z * 0.3));
        expect(toRight.x).toBeGreaterThan(590);
        expect(toRight.y).toBeCloseTo(410, 6);
        const ahead = r.project(new Vector3(11 + forward.x * 0.3, 0, 7 + forward.z * 0.3));
        expect(ahead.y).toBeLessThan(410);
        expect(ahead.x).toBeCloseTo(590, 6);
        // No roll: the view's across axis stays level.
        const across = new Vector3(1, 0, 0).applyQuaternion(r.camera.quaternion);
        expect(across.y).toBeCloseTo(0, 12);
      }
    }
  });

  it('keeps the ground point and the distance where they are when it turns', () => {
    const r = rig(1440, 900);
    const s = r.clamp({ x: 12, z: 6.5, dist: r.distOf(0.35), yaw: 0 });
    let t = s;
    for (let i = 0; i < 40; i++) {
      t = r.turn(t, deg(23));
      expect(t.x).toBe(s.x);
      expect(t.z).toBe(s.z);
      expect(t.dist).toBe(s.dist);
    }
    // Forty turns of 23 degrees: two and a half turns round, no limit.
    expect(MathUtils.radToDeg(yawOf(t))).toBeCloseTo((40 * 23) % 360, 6);
  });

  it('reads a state without a yaw as facing north, and keeps every yaw within one turn', () => {
    expect(yawOf({ x: 0, z: 0, dist: 3 })).toBe(0);
    expect(wrapYaw(-deg(10))).toBeCloseTo(deg(350), 12);
    expect(wrapYaw(deg(725))).toBeCloseTo(deg(5), 12);
    expect(wrapYaw(-0)).toBe(0);
    expect(yawDelta(deg(350), 0)).toBeCloseTo(deg(10), 12);
    expect(yawDelta(deg(10), 0)).toBeCloseTo(-deg(10), 12);
    expect(facesNorth(deg(0.3))).toBe(true);
    expect(facesNorth(deg(359.7))).toBe(true);
    expect(facesNorth(deg(1))).toBe(false);
  });

  it('shows the whole map at the farthest zoom at every yaw, straight down, in the planning view, and stays there as it turns', () => {
    for (const [w, h] of VIEWPORTS) {
      const r = rig(w, h);
      let s = r.clamp({ x: 0, z: 0, dist: 1e6, yaw: 0 });
      for (let d = 0; d < 360; d += 15) {
        if (d > 0) s = r.turn(s, deg(15));
        expect(s.dist).toBeCloseTo(r.limitsAt(deg(d)).max, 9);
        expect(r.planningOf(s.dist)).toBe(1);
        expect(r.pitchOf(s.dist)).toBeCloseTo(Math.PI / 2, 9);
        for (const corner of [new Vector3(rect.x0, 0, rect.z0), new Vector3(rect.x1, 0, rect.z0), new Vector3(rect.x0, 0, rect.z1), new Vector3(rect.x1, 0, rect.z1)]) {
          const p = r.project(corner, s);
          expect(p.x).toBeGreaterThanOrEqual(-1);
          expect(p.x).toBeLessThanOrEqual(w + 1);
          expect(p.y).toBeGreaterThanOrEqual(-1);
          expect(p.y).toBeLessThanOrEqual(h + 1);
        }
      }
      // Facing north at the farthest zoom the map fills the view as it did before the camera could turn.
      expect(r.limitsAt(0).max).toBeCloseTo(r.distOf(1), 9);
    }
  });
});

describe('panning and zooming at every yaw', () => {
  it.each(VIEWPORTS)('at %i × %i a drag moves the ground point by the same land distance, in the screen’s direction, and holds the grabbed point under the pointer', (w, h) => {
    const r = rig(w, h);
    const base = { x: 11, z: 6.8, dist: r.distOf(0.3) };
    const drag = { from: { x: w * 0.45, y: h * 0.55 }, to: { x: w * 0.3, y: h * 0.4 } };
    let northMove: { across: number; forward: number } | null = null;
    for (const yaw of YAWS) {
      const s = { ...base, yaw };
      const grab = r.onPlane(s, drag.from.x, drag.from.y, 0) as Vector3;
      const moved = r.holding(s, grab, drag.to.x, drag.to.y);
      const at = r.project(grab, moved);
      expect(at.x).toBeCloseTo(drag.to.x, 3);
      expect(at.y).toBeCloseTo(drag.to.y, 3);
      expect(yawOf(moved)).toBeCloseTo(yaw, 12);
      // The move in the view's own directions is the same at every yaw.
      const { right, forward } = frame(yaw);
      const dx = moved.x - s.x;
      const dz = moved.z - s.z;
      const move = { across: dx * right.x + dz * right.z, forward: dx * forward.x + dz * forward.z };
      northMove ??= move;
      expect(move.across).toBeCloseTo(northMove.across, 6);
      expect(move.forward).toBeCloseTo(northMove.forward, 6);
      // Dragged left and up: the view goes right and back (the land follows the pointer).
      expect(move.across).toBeGreaterThan(0);
      expect(move.forward).toBeLessThan(0);
    }
  });

  it.each(VIEWPORTS)('at %i × %i the arrow keys pan in the screen’s directions at every yaw', (w, h) => {
    const r = rig(w, h);
    for (const yaw of YAWS) {
      const s = r.clamp({ x: 11, z: 6.8, dist: r.distOf(0.3), yaw });
      const mid = r.onPlane(s, w / 2, h / 2, 0) as Vector3;
      const right = r.panBy(s, 0.2, 0);
      const down = r.panBy(s, 0, 0.2);
      // Panned right: the middle's ground point moves a fifth of the width to the left, not up or down.
      const a = r.project(mid, right);
      expect(a.x).toBeCloseTo(w / 2 - 0.2 * w, -1);
      expect(a.y).toBeCloseTo(h / 2, 6);
      // Panned down: it moves up the screen, not sideways.
      const b = r.project(mid, down);
      expect(b.y).toBeLessThan(h / 2 - 0.1 * h);
      expect(b.x).toBeCloseTo(w / 2, 6);
      expect(yawOf(right)).toBeCloseTo(yaw, 12);
    }
  });

  it.each(VIEWPORTS)('at %i × %i the zoom keeps the ground point under the cursor at every yaw', (w, h) => {
    for (const slope of [0, 0.05]) {
      const r = rig(w, h, (x, z) => slope * (x * 0.3 + z * 0.2));
      for (const yaw of YAWS) {
        let s: CameraState = r.clamp({ x: 10, z: 7, dist: r.distOf(0.4), yaw });
        for (const [px, py, factor] of [
          [w * 0.3, h * 0.6, 0.8],
          [w * 0.7, h * 0.4, 1.25],
          [w * 0.2, h * 0.2, 0.9],
        ] as const) {
          const anchor = r.onPlane(s, px, py, 0.05) as Vector3;
          const next = r.zoomAt(s, factor, px, py, anchor);
          const on = r.project(anchor, next);
          expect(Math.abs(on.x - px)).toBeLessThan(0.5);
          expect(Math.abs(on.y - py)).toBeLessThan(0.5);
          expect(next.dist).toBeCloseTo(s.dist * factor, 6);
          expect(yawOf(next)).toBeCloseTo(yaw, 12);
          s = next;
        }
      }
    }
  });

  it.each(VIEWPORTS)('at %i × %i the pan’s bounds show no more of the void at any yaw than facing north, but where the map itself is narrower than the view', (w, h) => {
    const r = rig(w, h);
    const c = { x: (rect.x0 + rect.x1) / 2, z: (rect.z0 + rect.z1) / 2 };
    for (const zoom of [0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9]) {
      const dist = r.distOf(zoom);
      // The most of the void facing north, anywhere the pan reaches (far beyond the map in every direction, and in between).
      const reach = [-1, -0.5, 0, 0.5, 1];
      const worst = (yaw: number): number => {
        let m = 0;
        for (const fx of reach) for (const fz of reach) {
          const s = r.clamp({ x: c.x + fx * 100, z: c.z + fz * 100, dist, yaw });
          m = Math.max(m, r.voidShare(s.x, s.z, dist, yaw));
        }
        return m;
      };
      const north = worst(0);
      for (let d = 15; d < 360; d += 15) {
        const yaw = deg(d);
        // From the map's middle: a wide map turned across a wide view leaves the void at the sides whatever the pan.
        const middle = r.voidShare(c.x, c.z, dist, yaw);
        expect(worst(yaw)).toBeLessThanOrEqual(Math.max(north, middle) + 1e-9);
      }
    }
  });

  it('pans as far as facing north wherever turning shows no more of the void', () => {
    const r = rig(1440, 900);
    const dist = r.distOf(0.05);
    const north = r.clamp({ x: 100, z: 100, dist, yaw: 0 });
    // Close up the view is small against the map: facing south the pan reaches the same corner.
    const south = r.clamp({ x: 100, z: 100, dist, yaw: Math.PI });
    expect(south.x).toBeCloseTo(north.x, 9);
    expect(south.z).toBeCloseTo(north.z, 9);
  });
});

describe('the land under the camera', () => {
  it('keeps the camera clear of the map’s hills at every yaw and zoom it can reach', () => {
    const level = heights.smoothed();
    for (const [w, h] of VIEWPORTS) {
      const r = rig(
        w,
        h,
        (x, z) => level.at(x, z),
        (x, z) => heights.at(x, z),
      );
      for (const zoom of [0, 0.05, 0.1, 0.2, 0.4, 0.7, 1]) {
        for (let d = 0; d < 360; d += 30) {
          for (let x = rect.x0; x <= rect.x1; x += 1.5) {
            for (let z = rect.z0; z <= rect.z1; z += 1.5) {
              const s = r.clamp({ x, z, dist: r.distOf(zoom), yaw: deg(d) });
              const e = r.eye(s);
              const flat = 1 - r.planningOf(s.dist);
              expect(e.y).toBeGreaterThanOrEqual(heights.at(e.x, e.z) * flat + CLEARANCE - 1e-9);
              // Looking down at the land, never up at its underside.
              expect(e.pitch).toBeGreaterThan(deg(20));
            }
          }
        }
      }
    }
  });

  it('rises over a hill that stands behind its ground point, from whichever side it looks', () => {
    // A steep hill two hexes high east of the ground point: facing west, the camera would stand in it.
    const hill = (x: number, z: number): number => Math.max(0, 2 - Math.hypot(x - 12.6, z - 7) * 1.5);
    const r = rig(1180, 820, () => 0, hill);
    const dist = r.distOf(0.1);
    for (let d = 0; d < 360; d += 10) {
      const s = { x: 11, z: 7, dist, yaw: deg(d) };
      const e = r.eye(s);
      for (let a = 0; a < 8; a++) {
        const q = { x: e.x + Math.cos((a / 8) * Math.PI * 2) * 0.15, z: e.z + Math.sin((a / 8) * Math.PI * 2) * 0.15 };
        expect(e.y).toBeGreaterThanOrEqual(hill(q.x, q.z) + CLEARANCE - 1e-9);
      }
      expect(e.y).toBeGreaterThanOrEqual(hill(e.x, e.z) + CLEARANCE - 1e-9);
      // Still looking at its ground point, in the middle of the view.
      r.place(s);
      const mid = r.project(new Vector3(11, 0, 7));
      expect(mid.x).toBeCloseTo(590, 4);
      expect(mid.y).toBeCloseTo(410, 4);
    }
    // Facing west the hill is behind the camera's place on its circle: without the lift it would stand inside it.
    const west = r.eye({ x: 11, z: 7, dist, yaw: deg(270) });
    expect(dist * Math.sin(r.pitchOf(dist))).toBeLessThan(hill(west.x, west.z));
  });
});

describe('picking at every yaw', () => {
  it('finds the land point under a screen point and shows it there again, and picks the hex it shows', () => {
    const level = heights.smoothed();
    for (const [w, h] of VIEWPORTS) {
      const r = rig(
        w,
        h,
        (x, z) => level.at(x, z),
        (x, z) => heights.at(x, z),
      );
      const home = hexCentre(map, map.home);
      for (const zoom of [0.05, 0.4, 0.7]) {
        for (const yaw of [...YAWS, deg(45), deg(300)]) {
          const s = r.clamp({ x: home.x, z: home.z, dist: r.distOf(zoom), yaw });
          for (const [fx, fy] of [
            [0.5, 0.5],
            [0.2, 0.3],
            [0.8, 0.7],
          ] as const) {
            const hit = groundHit(r.ray(s, fx * w, fy * h), (x, z) => heights.at(x, z)) as Vector3;
            expect(hit).not.toBeNull();
            const back = r.project(hit, s);
            expect(back.x).toBeCloseTo(fx * w, 1);
            expect(back.y).toBeCloseTo(fy * h, 1);
          }
          for (const hex of [map.home, map.ark, ...neighbours(map.home)]) {
            const c = hexCentre(map, hex);
            const p = r.project(new Vector3(c.x, heights.at(c.x, c.z), c.z), s);
            if (!p.inFront || p.x < 0 || p.y < 0 || p.x > w || p.y > h) continue;
            expect(pickHex(map, r.ray(s, p.x, p.y), (x, z) => heights.at(x, z))).toBe(hex);
          }
        }
      }
    }
  });
});

describe('turning back to north (YawTurn)', () => {
  /** Every yaw of an eased turn, frame by frame at 60 frames a second, and the time it took. */
  function run(from: number, to: number): { yaws: number[]; time: number } {
    const turn = new YawTurn(from, to);
    const yaws: number[] = [];
    let time = 0;
    for (let i = 0; i < 600; i++) {
      const step = turn.step(1 / 60);
      time += 1 / 60;
      yaws.push(step.yaw);
      if (step.done) break;
    }
    return { yaws, time };
  }

  it('takes the shorter way from 350 degrees, never through the far side, and ends exactly at north', () => {
    const { yaws, time } = run(deg(350), 0);
    for (const y of yaws) expect(yawDelta(0, y)).toBeGreaterThanOrEqual(-deg(10) - 1e-12);
    for (const y of yaws) expect(yawDelta(0, y)).toBeLessThanOrEqual(1e-12);
    expect(yaws.at(-1)).toBe(0);
    expect(time).toBeGreaterThanOrEqual(0.4);
  });

  it('takes the shorter way from 10 degrees, and ends exactly at north', () => {
    const { yaws, time } = run(deg(10), 0);
    for (const y of yaws) expect(y).toBeGreaterThanOrEqual(0);
    for (const y of yaws) expect(y).toBeLessThanOrEqual(deg(10) + 1e-12);
    expect(yaws.at(-1)).toBe(0);
    expect(time).toBeGreaterThanOrEqual(0.4);
  });

  it('eases in and out without a jump, over at least four tenths of a second even for a small turn', () => {
    for (const from of [deg(2), deg(90), deg(179), deg(200)]) {
      const { yaws, time } = run(from, 0);
      expect(time).toBeGreaterThanOrEqual(TURN_TIME);
      let prev = from;
      // No frame at 60 a second turns by more than an eighth of the way round it has to go (the fastest, in the middle, is about a ninth).
      for (const y of yaws) {
        expect(Math.abs(yawDelta(prev, y))).toBeLessThanOrEqual(Math.abs(yawDelta(from, 0)) / 8 + 1e-9);
        prev = y;
      }
    }
  });

  it('is immediate where motion is reduced or the map is still', () => {
    const turn = new YawTurn(deg(200), 0, true);
    expect(turn.step(0)).toEqual({ yaw: 0, done: true });
    const r = rig(1180, 820);
    const d = new CameraDriver(r, r.clamp({ x: 11, z: 7, dist: r.distOf(0.3), yaw: deg(123) }));
    d.turnTo(0, true);
    expect(d.yaw).toBe(0);
    expect(d.busy).toBe(false);
  });

  it('runs in the camera’s frames, eased, to exactly north, with the ground point and distance kept', () => {
    const r = rig(1180, 820);
    const start = r.clamp({ x: 11, z: 7, dist: r.distOf(0.3), yaw: deg(350) });
    const d = new CameraDriver(r, start);
    d.turnTo(0, false);
    let now = 1000;
    let frames = 0;
    while (d.step(1 / 60, (now += 1000 / 60)) && frames < 200) {
      frames++;
      expect(Math.abs(yawDelta(0, d.yaw))).toBeLessThanOrEqual(deg(10) + 1e-12);
    }
    expect(d.yaw).toBe(0);
    expect(d.state.x).toBe(start.x);
    expect(d.state.z).toBe(start.z);
    expect(d.state.dist).toBe(start.dist);
    expect(frames).toBeGreaterThanOrEqual(23);
  });
});

describe('nothing turns the view by itself (decision 127)', () => {
  it('a long run of frames with pans, zooms, glides, resizes and easing leaves the yaw where the player left it', () => {
    const r = rig(1440, 900);
    const yaw = deg(123.4);
    const opening = new OpeningView(r, { x: 11, z: 7, zoom: 0.53 });
    const d = new CameraDriver(r, opening.opening());
    // The player turned the view (the only change of yaw in this run).
    opening.release();
    d.jump(r.turn(d.state, yaw));
    expect(d.yaw).toBeCloseTo(yaw, 12);
    const held = d.yaw;
    let now = 0;
    for (let i = 0; i < 3000; i++) {
      const s = d.state;
      switch (i % 7) {
        case 0: {
          const grab = r.onPlane(s, 500, 400, 0);
          if (grab) d.jump(r.clamp(r.holding(s, grab, 520 + (i % 50), 380)));
          break;
        }
        case 1:
          d.jump(r.zoomAt(s, i % 2 ? 0.9 : 1.1, 700, 300));
          break;
        case 2:
          d.glide(r.panBy(s, i % 3 ? 0.2 : -0.2, i % 5 ? -0.2 : 0.2), false);
          break;
        case 3:
          d.glide(r.zoomAt(s, i % 4 ? 0.7 : 1 / 0.7, 720, 450), i % 2 === 0);
          break;
        case 4:
          r.resize(i % 2 ? 1180 : 1440, i % 2 ? 820 : 900);
          d.set(opening.afterResize(d.state));
          break;
        case 5:
          d.glide({ x: 3 + (i % 20), z: 2 + (i % 11), dist: r.distOf((i % 10) / 10) }, false);
          break;
        default:
          break;
      }
      d.step(1 / 60, (now += 1000 / 60));
      expect(d.yaw).toBe(held);
    }
    // A key held and let go is input: without one, the frames never turn the view.
    expect(d.busy || d.yaw === held).toBe(true);
  });

  it('a glide to a place given without a yaw keeps the view turned', () => {
    const r = rig(1180, 820);
    const d = new CameraDriver(r, r.clamp({ x: 11, z: 7, dist: r.distOf(0.3), yaw: deg(200) }));
    d.glide({ x: 6, z: 5, dist: r.distOf(0.5) }, true);
    expect(MathUtils.radToDeg(d.yaw)).toBeCloseTo(200, 9);
  });

  it('a key held turns the view steadily, and stops when it is let go', () => {
    const r = rig(1180, 820);
    const d = new CameraDriver(r, r.clamp({ x: 11, z: 7, dist: r.distOf(0.3), yaw: 0 }));
    d.spin(1, 1000);
    let now = 1000;
    for (let i = 0; i < 30; i++) d.step(1 / 60, (now += 1000 / 60));
    // Half a second at a quarter turn a second: 45 degrees to the right (towards east).
    expect(MathUtils.radToDeg(d.yaw)).toBeCloseTo(45, 6);
    d.spin(0, now);
    const stopped = d.yaw;
    for (let i = 0; i < 30; i++) expect(d.step(1 / 60, (now += 1000 / 60))).toBe(false);
    expect(d.yaw).toBe(stopped);
    d.spin(-1, now);
    for (let i = 0; i < 60; i++) d.step(1 / 60, (now += 1000 / 60));
    expect(MathUtils.radToDeg(yawDelta(0, d.yaw))).toBeCloseTo(-45, 6);
  });
});
