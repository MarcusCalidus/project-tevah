import { describe, expect, it } from "vitest";
import {
  CameraDriver,
  CameraRig,
  OpeningView,
  yawOf,
} from "../../../src/render/camera.ts";
import type { CameraState } from "../../../src/render/camera.ts";
import { mapRect } from "../../../src/render/coords.ts";
import { HeightGrid } from "../../../src/render/heights.ts";
import { getMap } from "../../../src/sim/index.ts";
import { Gestures } from "../../../src/render/gesture.ts";
import type { PointerAt } from "../../../src/render/gesture.ts";

/**
 * Where the view may not turn (no `?turn=1`, the default until step 26), the camera behaves exactly as
 * it did before it could turn. The numbers below were taken from the camera of the commit before
 * step 23 (a097798), with the same input: the limits, the opening view, the pan's box and the arrow
 * keys on every window (the upright tablet too), and the camera after a run of two-finger gestures
 * and a drag. Here the same run has right-drags, presses of Q and E and turns to north mixed in,
 * which must change nothing.
 */

const map = getMap();
const rect = mapRect(map);
const grid = HeightGrid.forMap(
  map,
  { x0: rect.x0 - 2, z0: rect.z0 - 2, x1: rect.x1 + 2, z1: rect.z1 + 2 },
  0.1,
);
grid.reveal(map, () => true);
const level = grid.smoothed();

/** The camera before step 23, per window: its limits, the opening view (home at zoom 0.53), the pan's box at a corner and at the farthest zoom, and an arrow-key pan. */
const BEFORE: Record<
  string,
  {
    min: number;
    max: number;
    open: CameraState;
    corner: CameraState;
    far: CameraState;
    pan: CameraState;
  }
> = {
  "1440x900": {
    min: 1.9380570737298255,
    max: 29.45723092314371,
    open: {
      x: 11,
      z: 6.93,
      dist: 7.682515021724102,
    },
    corner: {
      x: 24,
      z: -0.5773502691896262,
      dist: 3.979867556031355,
    },
    far: {
      x: 11.750000000000002,
      z: 6.495190528383289,
      dist: 29.45723092314371,
    },
    pan: {
      x: 12.317455165383002,
      z: 5.781030113959253,
      dist: 7.682515021724102,
    },
  },
  "1180x820": {
    min: 1.9380570737298255,
    max: 32.752446585732585,
    open: {
      x: 11,
      z: 6.93,
      dist: 8.055477594438479,
    },
    corner: {
      x: 24,
      z: -0.5773502691896262,
      dist: 4.055042523020656,
    },
    far: {
      x: 11.75,
      z: 6.495190528383291,
      dist: 32.752446585732585,
    },
    pan: {
      x: 12.242429895107618,
      z: 5.725251145293738,
      dist: 8.055477594438479,
    },
  },
  "844x390": {
    min: 1.2727786395412268,
    max: 27.21142432489281,
    open: {
      x: 11,
      z: 6.93,
      dist: 7.414919218831453,
    },
    corner: {
      x: 24,
      z: -0.5773502691896262,
      dist: 3.924558967204123,
    },
    far: {
      x: 11.75,
      z: 6.495190528383291,
      dist: 27.21142432489281,
    },
    pan: {
      x: 12.719874301983534,
      z: 5.821050799670266,
      dist: 7.414919218831453,
    },
  },
  "820x1180": {
    min: 2.772552670621409,
    max: 67.82347802792071,
    open: {
      x: 11,
      z: 6.93,
      dist: 13.640340522335448,
    },
    corner: {
      x: 24,
      z: -0.5773502691896262,
      dist: 6.222400317786359,
    },
    far: {
      x: 11.75,
      z: 6.495190528383291,
      dist: 67.82347802792071,
    },
    pan: {
      x: 12.015943371696661,
      z: 4.889998717713205,
      dist: 13.640340522335448,
    },
  },
};

/** The camera before step 23 after a twist, a pinch with one finger left dragging, and a mouse drag (the run below without its right-drags and keys). */
const GESTURES_BEFORE: readonly CameraState[] = [
  {
    x: 9.897169611205829,
    z: 6.999335777640986,
    dist: 5.245710257451274,
  },
  {
    x: 9.666172860650002,
    z: 6.957086191368443,
    dist: 2.760900135500671,
  },
  {
    x: 9.972258675884015,
    z: 7.159163312738375,
    dist: 2.760900135500671,
  },
];

function same(a: CameraState, b: CameraState): void {
  expect(a.x).toBeCloseTo(b.x, 10);
  expect(a.z).toBeCloseTo(b.z, 10);
  expect(a.dist).toBeCloseTo(b.dist, 10);
  expect(yawOf(a)).toBe(0);
}

describe("the camera where the view may not turn (the default)", () => {
  it.each(Object.keys(BEFORE))(
    "at %s has the limits, opening view, pan’s box and arrow keys it had before it could turn",
    (size) => {
      const [w, h] = size.split("x").map(Number) as [number, number];
      const want = BEFORE[size] as (typeof BEFORE)[string];
      const r = new CameraRig(rect, (x, z) => level.at(x, z));
      r.resize(w, h);
      expect(r.turns).toBe(false);
      expect(r.limits.min).toBeCloseTo(want.min, 10);
      expect(r.limits.max).toBeCloseTo(want.max, 10);
      // At every yaw asked for: the same limits, and the view faces north.
      for (const yaw of [0.7, 2, 4.5])
        expect(r.limitsAt(yaw).max).toBe(r.limits.max);
      const open = new OpeningView(r, { x: 11, z: 6.93, zoom: 0.53 }).opening();
      same(open, want.open);
      same(
        r.clamp({ x: 100, z: -100, dist: r.distOf(0.3), yaw: 1.2 }),
        want.corner,
      );
      same(r.clamp({ x: 100, z: -100, dist: 1e6, yaw: 2.5 }), want.far);
      same(r.panBy({ ...open, yaw: 3 }, 0.2, -0.2), want.pan);
      // A turn asked of the rig changes nothing.
      same(r.turn(open, 1.3), want.open);
    },
  );

  it("a run of twists, pinches and drags gives the camera it gave before; right-drags, Q, E and a turn to north mixed in change nothing", () => {
    const r = new CameraRig(rect, (x, z) => level.at(x, z));
    r.resize(1180, 820);
    const driver = new CameraDriver(
      r,
      r.clamp({ x: 10, z: 7, dist: r.distOf(0.4) }),
    );
    const cam = (): CameraState => driver.state;
    const g = new Gestures({
      rig: r,
      state: cam,
      jump: (s) => driver.jump(s),
      glide: () => {},
      anchor: (px, py) => r.onPlane(cam(), px, py, r.target(cam()).y),
      tap: () => {},
      canTurn: false,
      reduced: () => false,
      spin: (dir, t) => driver.spin(dir, t),
    });
    let t = 100;
    let now = 0;
    /** What the player does with the right button and the turning keys between gestures: here nothing may come of it. */
    const tryToTurn = (): void => {
      const right = (x: number, y: number): PointerAt => ({
        id: 9,
        type: "mouse",
        x,
        y,
        t: (t += 8),
        button: 2,
      });
      g.down(right(400, 400));
      for (let i = 1; i <= 10; i++) g.move(right(400 + 25 * i, 400 + 3 * i));
      g.up(right(650, 430), false);
      driver.spin(1, (now += 16));
      for (let i = 0; i < 30; i++) driver.step(1 / 60, (now += 16));
      driver.spin(-1, (now += 16));
      for (let i = 0; i < 30; i++) driver.step(1 / 60, (now += 16));
      driver.spin(0, (now += 16));
      driver.turnTo(0, false);
      driver.turnTo(2, true);
      for (let i = 0; i < 60; i++) driver.step(1 / 60, (now += 16));
      expect(driver.yaw).toBe(0);
      expect(driver.busy).toBe(false);
    };
    const fingers = (
      cx: number,
      cy: number,
      span: number,
      a: number,
    ): [{ x: number; y: number }, { x: number; y: number }] => [
      { x: cx - (Math.cos(a) * span) / 2, y: cy - (Math.sin(a) * span) / 2 },
      { x: cx + (Math.cos(a) * span) / 2, y: cy + (Math.sin(a) * span) / 2 },
    ];
    const touch = (id: number, p: { x: number; y: number }): PointerAt => ({
      id,
      type: "touch",
      x: p.x,
      y: p.y,
      t: (t += 8),
    });
    const states: CameraState[] = [];

    tryToTurn();
    // A twist of 60 degrees, its span breathing: before the camera could turn, the breathing zoomed and the twist did nothing.
    let [a, b] = fingers(590, 410, 240, 0);
    g.down(touch(1, a));
    g.down(touch(2, b));
    for (let i = 1; i <= 30; i++) {
      [a, b] = fingers(
        590 + i,
        410,
        240 * (1 + 0.05 * Math.sin(i * 0.7)),
        (2 * i * Math.PI) / 180,
      );
      g.move(touch(1, a));
      g.move(touch(2, b));
    }
    g.up(touch(1, a), false);
    g.up(touch(2, b), false);
    states.push(cam());
    tryToTurn();
    // A pinch with its line wobbling, then one finger left dragging.
    [a, b] = fingers(500, 400, 200, 0);
    t += 42;
    g.down(touch(3, a));
    t -= 3;
    g.down(touch(4, b));
    for (let i = 1; i <= 20; i++) {
      [a, b] = fingers(
        500,
        400 - i,
        200 + 9 * i,
        ((8 * Math.PI) / 180) * Math.sin(i),
      );
      g.move(touch(3, a));
      g.move(touch(4, b));
    }
    g.up(touch(4, b), false);
    g.move(touch(3, { x: a.x + 40, y: a.y + 25 }));
    g.up(touch(3, { x: a.x + 40, y: a.y + 25 }), false);
    states.push(cam());
    tryToTurn();
    // A mouse drag with the main button.
    const mouse = (x: number, y: number): PointerAt => ({
      id: 5,
      type: "mouse",
      x,
      y,
      t: (t += 8),
      button: 0,
    });
    g.down(mouse(590, 410));
    g.move(mouse(510, 380));
    g.move(mouse(430, 350));
    g.up(mouse(430, 350), false);
    states.push(cam());
    tryToTurn();

    expect(states).toHaveLength(GESTURES_BEFORE.length);
    states.forEach((s, i) => same(s, GESTURES_BEFORE[i] as CameraState));
    same(cam(), GESTURES_BEFORE.at(-1) as CameraState);
  });
});
