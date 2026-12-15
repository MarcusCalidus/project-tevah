import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Vector3 } from 'three';
import { CameraRig, yawDelta, yawOf } from '../../../src/render/camera.ts';
import type { CameraState } from '../../../src/render/camera.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { getMap } from '../../../src/sim/index.ts';
import { eventTime, Gestures, TAP_TIME, TURN_PER_PX, TWIST_DEAD } from '../../../src/render/gesture.ts';
import type { PointerAt } from '../../../src/render/gesture.ts';

/**
 * Taps on the map are judged by what the finger or the mouse did: the events' own time stamps and positions
 * (input.ts passes each event's `timeStamp` as `t`), not the moment the page got round to handling them. A long
 * frame on a slow device that falls between the press and the release must not lose a short tap: a browser test
 * lost one on a slow CI runner, and the same stall in one browser run reproduced it.
 */

/** The clock a handler could read: moved on by hand, to stand for a stall of the page. */
let clock = 0;

function setUp(): { g: Gestures; taps: { x: number; y: number }[]; jumps: CameraState[] } {
  const taps: { x: number; y: number }[] = [];
  const jumps: CameraState[] = [];
  const state: CameraState = { x: 0, z: 0, dist: 10 };
  const rig = {
    clamp: (s: CameraState) => s,
    holding: (s: CameraState, _a: Vector3, px: number) => ({ ...s, x: s.x + px }),
  } as unknown as CameraRig;
  const g = new Gestures({
    rig,
    state: () => state,
    jump: (s) => jumps.push(s),
    glide: () => {},
    anchor: () => ({ x: 0, y: 0, z: 0 }) as Vector3,
    tap: (x, y) => taps.push({ x, y }),
    reduced: () => false,
    spin: () => {},
  });
  return { g, taps, jumps };
}

const at = (x: number, y: number, t: number, id = 1, type = 'touch'): PointerAt => ({ id, type, x, y, t });

beforeEach(() => {
  clock = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a tap on the map', () => {
  it('stays a tap when the page stalls for a second between handling the press and the release', () => {
    const { g, taps } = setUp();
    clock = 5000;
    g.down(at(400, 300, 4900));
    // A long frame: the release reaches its handler a second after the press was handled.
    clock = 6000;
    g.up(at(400, 300, 4980), false);
    expect(taps).toEqual([{ x: 400, y: 300 }]);
  });

  it('is a long press, and selects nothing, when the finger itself stayed down too long, however fast the page was', () => {
    const { g, taps } = setUp();
    clock = 5000;
    g.down(at(400, 300, 5000));
    clock = 5001;
    g.up(at(400, 300, 5000 + TAP_TIME + 200), false);
    expect(taps).toEqual([]);
  });

  it('a short touch that moves a little is still a tap; one that moves further is a drag and selects nothing', () => {
    const { g, taps, jumps } = setUp();
    g.down(at(400, 300, 100));
    g.move(at(408, 304, 120));
    g.up(at(408, 304, 150), false);
    expect(taps).toEqual([{ x: 408, y: 304 }]);
    expect(jumps).toEqual([]);

    g.down(at(400, 300, 1000));
    g.move(at(440, 300, 1020));
    g.up(at(440, 300, 1050), false);
    expect(taps).toHaveLength(1);
    expect(jumps.length).toBeGreaterThan(0);
  });

  it('the mouse has the smaller slop: a click that moves 8 px is a drag', () => {
    const { g, taps } = setUp();
    g.down(at(400, 300, 100, 1, 'mouse'));
    g.move(at(408, 300, 120, 1, 'mouse'));
    g.up(at(408, 300, 150, 1, 'mouse'), false);
    expect(taps).toEqual([]);
  });

  it('a cancelled pointer selects nothing', () => {
    const { g, taps } = setUp();
    g.down(at(400, 300, 100));
    g.up(at(400, 300, 150), true);
    expect(taps).toEqual([]);
  });

  it('a second finger makes a pinch, and lifting the fingers selects nothing', () => {
    const { g, taps } = setUp();
    g.down(at(300, 300, 100, 1));
    g.down(at(500, 300, 110, 2));
    g.up(at(500, 300, 150, 2), false);
    g.up(at(300, 300, 160, 1), false);
    expect(taps).toEqual([]);
    expect(g.count).toBe(0);
  });

  it('an event without a usable time stamp is timed by the clock at handling, with the same origin', () => {
    expect(eventTime(4980, 6000)).toBe(4980);
    expect(eventTime(0, 6000)).toBe(6000);
    expect(eventTime(Number.NaN, 6000)).toBe(6000);
    // A synthetic press without a stamp and a real release a moment later still make a tap.
    const { g, taps } = setUp();
    g.down(at(400, 300, eventTime(0, 5000)));
    g.up(at(400, 300, eventTime(5040, 5100)), false);
    expect(taps).toHaveLength(1);
  });
});

/**
 * The real camera over the real map at the tablet's size (or another), with the gestures driving it as the map does (index.ts). The view
 * turns (decision 162, for everyone since step 26k); `held` stands for something covering the map (`MapView.holdTurn`).
 */
function onRealRig(held = false, width = 1180, height = 820): { g: Gestures; rig: CameraRig; cam: () => CameraState; taps: number[]; anchors: { x: number; y: number }[] } {
  const rig = new CameraRig(mapRect(getMap()), () => 0);
  rig.resize(width, height);
  let cam: CameraState = rig.clamp({ x: 10, z: 7, dist: rig.distOf(0.4) });
  const taps: number[] = [];
  const anchors: { x: number; y: number }[] = [];
  const g = new Gestures({
    rig,
    state: () => cam,
    jump: (s) => {
      cam = s;
    },
    glide: () => {},
    anchor: (px, py) => {
      anchors.push({ x: px, y: py });
      return rig.onPlane(cam, px, py, 0);
    },
    tap: () => taps.push(1),
    turnHeld: () => held,
    reduced: () => false,
    spin: () => {},
  });
  return { g, rig, cam: () => cam, taps, anchors };
}

/** Where a ground point shows on screen with the camera as it is. */
function shown(rig: CameraRig, cam: CameraState, p: Vector3 | null): { x: number; y: number } {
  if (!p) throw new Error('no ground point');
  const q = rig.project(p, cam);
  return { x: q.x, y: q.y };
}

describe('the gestures move the camera as the fingers do', () => {
  it('a drag keeps the grabbed ground point under the finger: the map moves as far as the finger and the same way', () => {
    const { g, rig, cam, taps } = onRealRig();
    const before = cam();
    const grabbed = rig.onPlane(before, 590, 410, 0);
    g.down(at(590, 410, 100));
    g.move(at(510, 380, 120));
    g.move(at(430, 350, 140));
    const after = cam();
    const p = shown(rig, after, grabbed);
    expect(p.x).toBeCloseTo(430, 0);
    expect(p.y).toBeCloseTo(350, 0);
    // Dragged to the left and up: the view goes east (north is up, never rotated) and the land comes up from the south.
    expect(after.x).toBeGreaterThan(before.x);
    expect(after.z).toBeGreaterThan(before.z);
    expect(after.dist).toBe(before.dist);
    g.up(at(430, 350, 160), false);
    expect(taps).toEqual([]);
  });

  it('a pinch zooms by the ratio of the spans between the fingers, round the point between them, and moves with them', () => {
    const { g, rig, cam, taps, anchors } = onRealRig();
    const before = cam();
    const between = rig.onPlane(before, 400, 300, 0);
    g.down(at(300, 300, 100, 1));
    g.down(at(500, 300, 110, 2));
    expect(anchors.at(-1)).toEqual({ x: 400, y: 300 });
    // The fingers spread from 200 px to 340 px apart and their middle goes 20 px to the right. The first move (to 250 px) is past the
    // pinch's dead zone at once (gesture.ts PINCH_DEAD, 8 %), so nothing of it is dropped (a pinch that starts inside it: below).
    g.move(at(250, 300, 130, 1));
    g.move(at(590, 300, 140, 2));
    const after = cam();
    expect(after.dist / before.dist).toBeCloseTo(200 / 340, 5);
    expect(yawOf(after)).toBe(0);
    const p = shown(rig, after, between);
    expect(p.x).toBeCloseTo(420, 0);
    expect(p.y).toBeCloseTo(300, 0);
    // Pinched together again: the camera goes back out, by the same rule.
    g.move(at(390, 300, 160, 1));
    g.move(at(490, 300, 170, 2));
    expect(cam().dist / after.dist).toBeCloseTo(340 / 100, 5);
    expect(yawOf(cam())).toBe(0);
    expect(taps).toEqual([]);
  });

  it('the finger left after a pinch drags on from where it is, without a jump, and selects nothing on release', () => {
    const { g, rig, cam, taps, anchors } = onRealRig();
    g.down(at(300, 300, 100, 1));
    g.down(at(500, 300, 110, 2));
    g.move(at(280, 300, 130, 1));
    g.move(at(520, 300, 140, 2));
    const atLift = cam();
    g.up(at(520, 300, 150, 2), false);
    // Lifting a finger does not move the camera, and the ground is grabbed again under the finger that stays.
    expect(cam()).toEqual(atLift);
    expect(anchors.at(-1)).toEqual({ x: 280, y: 300 });
    const underFinger = rig.onPlane(atLift, 280, 300, 0);
    // A move smaller than a tap's slop: the map follows it all the same, by that much and no more.
    g.move(at(284, 303, 160, 1));
    const p = shown(rig, cam(), underFinger);
    expect(p.x).toBeCloseTo(284, 0);
    expect(p.y).toBeCloseTo(303, 0);
    g.up(at(284, 303, 170, 1), false);
    expect(taps).toEqual([]);
    expect(g.count).toBe(0);
  });
});

/** Two fingers at `span` px apart round (cx, cy), along the angle `a` (radians, screen y down). */
function fingers(cx: number, cy: number, span: number, a: number): [{ x: number; y: number }, { x: number; y: number }] {
  const dx = (Math.cos(a) * span) / 2;
  const dy = (Math.sin(a) * span) / 2;
  return [
    { x: cx - dx, y: cy - dy },
    { x: cx + dx, y: cy + dy },
  ];
}

describe('two fingers: pinch, twist and pan apart (step 23; on every map since step 26k)', () => {
  it('a pinch zooms by the ratio of the spans after its dead zone, round the point between them', () => {
    const { g, rig, cam, taps } = onRealRig();
    const before = cam();
    const between = rig.onPlane(before, 400, 300, 0);
    g.down(at(300, 300, 100, 1));
    g.down(at(500, 300, 110, 2));
    g.move(at(290, 300, 130, 1));
    g.move(at(590, 300, 140, 2));
    const after = cam();
    // The first move (200 to 210 px apart) lies inside the pinch's dead zone and is dropped (gesture.ts PINCH_DEAD); the second zooms.
    expect(after.dist / before.dist).toBeCloseTo(210 / 300, 5);
    const p = shown(rig, after, between);
    expect(p.x).toBeCloseTo(440, 0);
    expect(p.y).toBeCloseTo(300, 0);
    expect(taps).toEqual([]);
  });

  it('a pinch with a little wobble of its angle zooms and does not turn the view', () => {
    const { g, cam, taps } = onRealRig();
    const before = cam();
    let t = 100;
    let [a, b] = fingers(590, 410, 200, 0);
    g.down(at(a.x, a.y, t, 1));
    g.down(at(b.x, b.y, (t += 5), 2));
    for (let i = 1; i <= 20; i++) {
      // Spread to twice the span, the fingers' line wobbling up to 8 degrees either way.
      [a, b] = fingers(590, 410, 200 + 10 * i, ((8 * Math.PI) / 180) * Math.sin(i));
      g.move(at(a.x, a.y, (t += 8), 1));
      g.move(at(b.x, b.y, (t += 8), 2));
    }
    expect(yawOf(cam())).toBe(0);
    expect(cam().dist).toBeLessThan(before.dist * 0.6);
    g.up(at(a.x, a.y, (t += 5), 1), false);
    g.up(at(b.x, b.y, t + 10, 2), false);
    expect(taps).toEqual([]);
  });

  it('a twist with a little change of its span turns the view round the point between the fingers and does not zoom', () => {
    const { g, rig, cam, taps } = onRealRig();
    const before = cam();
    const between = rig.onPlane(before, 590, 410, 0);
    let t = 100;
    let [a, b] = fingers(590, 410, 240, 0);
    g.down(at(a.x, a.y, t, 1));
    g.down(at(b.x, b.y, (t += 5), 2));
    // Twisted clockwise on screen by 60 degrees in steps of 2, the span breathing by up to 5 %.
    for (let i = 1; i <= 30; i++) {
      [a, b] = fingers(590, 410, 240 * (1 + 0.05 * Math.sin(i * 0.7)), ((2 * i) * Math.PI) / 180);
      g.move(at(a.x, a.y, (t += 8), 1));
      g.move(at(b.x, b.y, (t += 8), 2));
    }
    const after = cam();
    expect(after.dist).toBe(before.dist);
    // The land turns with the fingers: the view's heading turns the other way, by the twist less its dead zone.
    const turned = -yawDelta(0, yawOf(after));
    expect(turned).toBeGreaterThan((60 * Math.PI) / 180 - TWIST_DEAD - (4 * Math.PI) / 180);
    // (What lay inside the dead zone up to the move before the one that crossed it is dropped: a little less than the dead zone.)
    expect(turned).toBeLessThanOrEqual((60 * Math.PI) / 180 - TWIST_DEAD + (4 * Math.PI) / 180);
    // The ground point between the fingers stays between them.
    const p = shown(rig, after, between);
    expect(p.x).toBeCloseTo(590, 0);
    expect(p.y).toBeCloseTo(410, 0);
    g.up(at(a.x, a.y, (t += 5), 1), false);
    g.up(at(b.x, b.y, t + 10, 2), false);
    expect(taps).toEqual([]);
  });

  it('two fingers moved together pan the map with them, without zoom or turn', () => {
    const { g, rig, cam, taps } = onRealRig();
    const before = cam();
    const between = rig.onPlane(before, 590, 410, 0);
    let t = 100;
    g.down(at(490, 410, t, 1));
    g.down(at(690, 410, (t += 5), 2));
    for (let i = 1; i <= 10; i++) {
      g.move(at(490 - 6 * i, 410 + 3 * i, (t += 8), 1));
      g.move(at(690 - 6 * i, 410 + 3 * i, (t += 8), 2));
    }
    const after = cam();
    expect(after.dist).toBe(before.dist);
    expect(yawOf(after)).toBe(0);
    const p = shown(rig, after, between);
    expect(p.x).toBeCloseTo(530, 0);
    expect(p.y).toBeCloseTo(440, 0);
    expect(taps).toEqual([]);
  });

  it('a twist turned the other way after a pinch has started needs more before it turns the view', () => {
    const { g, cam } = onRealRig();
    let t = 100;
    let [a, b] = fingers(590, 410, 200, 0);
    g.down(at(a.x, a.y, t, 1));
    g.down(at(b.x, b.y, (t += 5), 2));
    // A pinch starts, then the fingers' line turns by 20 degrees: more than the first dead zone, less than the late one.
    for (let i = 1; i <= 10; i++) {
      [a, b] = fingers(590, 410, 200 + 12 * i, ((2 * i) * Math.PI) / 180);
      g.move(at(a.x, a.y, (t += 8), 1));
      g.move(at(b.x, b.y, (t += 8), 2));
    }
    expect(yawOf(cam())).toBe(0);
  });
});

describe('the pinch\'s dead zone (PINCH_DEAD, 8%; for every player since step 26k)', () => {
  it('a slow pinch: nothing until the fingers have spread 8%, then no jump (the zoom starts from the move that crossed it, not from the first span), and from there each move zooms exactly as the fingers spread', () => {
    const { g, cam } = onRealRig();
    const d0 = cam().dist;
    // Two fingers 200 px apart, spread by 1% of their span at each move.
    let span = 200;
    const put = (t: number): void => {
      g.move(at(590 - span / 2, 410, t, 1));
      g.move(at(590 + span / 2, 410, t, 2));
    };
    g.down(at(590 - span / 2, 410, 100, 1));
    g.down(at(590 + span / 2, 410, 100, 2));
    let t = 100;
    const dists: number[] = [];
    const spans: number[] = [];
    for (let i = 0; i < 20; i++) {
      span *= 1.01;
      put((t += 16));
      dists.push(cam().dist);
      spans.push(span);
    }
    // Inside the dead zone (under 8% since the fingers came down) nothing zooms.
    const crossed = spans.findIndex((s) => Math.log(s / 200) >= Math.log(1.08));
    expect(crossed).toBeGreaterThan(3);
    for (let i = 0; i < crossed; i++) expect(dists[i], `move ${i}`).toBe(d0);
    // The move that crosses it zooms by that move's own spread at most (a step of about 1%, never the 8% the fingers did before).
    const first = (dists[crossed] as number) / d0;
    expect(first).toBeLessThan(1);
    expect(first).toBeGreaterThan(1 / 1.0101);
    // From there on the zoom follows the fingers exactly: the distance shrinks by the span's ratio at every move.
    for (let i = crossed + 1; i < dists.length; i++) expect((dists[i] as number) / (dists[i - 1] as number)).toBeCloseTo((spans[i - 1] as number) / (spans[i] as number), 9);
  });
});

describe('the right mouse button turns the view', () => {
  it('a right-drag sideways turns the view round its ground point and does not move it; its release selects nothing', () => {
    const { g, cam, taps } = onRealRig();
    const before = cam();
    const right = (x: number, y: number, t: number): PointerAt => ({ id: 1, type: 'mouse', x, y, t, button: 2 });
    g.down(right(500, 400, 100));
    g.move(right(560, 430, 120));
    g.move(right(600, 380, 140));
    const after = cam();
    // A hundred pixels to the right: the heading turns clockwise (towards east) by 40 degrees.
    expect(yawDelta(0, yawOf(after))).toBeCloseTo(100 * TURN_PER_PX, 9);
    expect(after.x).toBe(before.x);
    expect(after.z).toBe(before.z);
    expect(after.dist).toBe(before.dist);
    g.move(right(450, 400, 160));
    expect(yawDelta(0, yawOf(cam()))).toBeCloseTo(-50 * TURN_PER_PX, 9);
    g.up(right(450, 400, 170), false);
    expect(taps).toEqual([]);
    expect(g.count).toBe(0);
  });

  it('a short right-click without a move selects nothing and moves nothing', () => {
    const { g, cam, taps } = onRealRig();
    const before = cam();
    g.down({ id: 1, type: 'mouse', x: 500, y: 400, t: 100, button: 2 });
    g.up({ id: 1, type: 'mouse', x: 500, y: 400, t: 150, button: 2 }, false);
    expect(taps).toEqual([]);
    expect(cam()).toEqual(before);
  });

  it('a left click still selects after a right-drag', () => {
    const { g, taps } = onRealRig();
    g.down({ id: 1, type: 'mouse', x: 500, y: 400, t: 100, button: 2 });
    g.move({ id: 1, type: 'mouse', x: 540, y: 400, t: 120, button: 2 });
    g.up({ id: 1, type: 'mouse', x: 540, y: 400, t: 130, button: 2 }, false);
    g.down({ id: 1, type: 'mouse', x: 500, y: 400, t: 200, button: 0 });
    g.up({ id: 1, type: 'mouse', x: 500, y: 400, t: 250, button: 0 }, false);
    expect(taps).toEqual([1]);
  });
});

describe('a plain pinch and a plain two-finger pan turn nothing, on the phone held sideways and on the tablet', () => {
  for (const [width, height] of [
    [844, 390],
    [1180, 820],
  ] as const) {
    it(`at ${width} x ${height}: the fingers' line never turns, so the yaw stays exactly 0`, () => {
      const mid = { x: width / 2, y: height / 2 };
      const pinch = onRealRig(false, width, height);
      const before = pinch.cam();
      let t = 100;
      let [a, b] = fingers(mid.x, mid.y, 120, 0.3);
      pinch.g.down(at(a.x, a.y, t, 1));
      pinch.g.down(at(b.x, b.y, (t += 5), 2));
      for (let i = 1; i <= 12; i++) {
        [a, b] = fingers(mid.x, mid.y, 120 + 12 * i, 0.3);
        pinch.g.move(at(a.x, a.y, (t += 8), 1));
        pinch.g.move(at(b.x, b.y, (t += 8), 2));
      }
      expect(pinch.cam().dist).toBeLessThan(before.dist);
      expect(yawOf(pinch.cam())).toBe(0);
      const pan = onRealRig(false, width, height);
      const start = pan.cam();
      t = 100;
      pan.g.down(at(mid.x - 80, mid.y, t, 1));
      pan.g.down(at(mid.x + 80, mid.y, (t += 5), 2));
      for (let i = 1; i <= 10; i++) {
        pan.g.move(at(mid.x - 80 - 7 * i, mid.y - 4 * i, (t += 8), 1));
        pan.g.move(at(mid.x + 80 - 7 * i, mid.y - 4 * i, (t += 8), 2));
      }
      expect(pan.cam().dist).toBe(start.dist);
      expect(pan.cam().x).not.toBe(start.x);
      expect(yawOf(pan.cam())).toBe(0);
    });
  }
});

describe('while something covers the map (MapView.holdTurn) the player\'s input does not turn it', () => {
  it('the right button does nothing on the map, and selects nothing', () => {
    const { g, cam, taps } = onRealRig(true);
    const before = cam();
    const right = (x: number, y: number, t: number): PointerAt => ({ id: 1, type: 'mouse', x, y, t, button: 2 });
    g.down(right(500, 400, 100));
    g.move(right(600, 400, 120));
    g.up(right(600, 400, 140), false);
    expect(cam()).toEqual(before);
    expect(taps).toEqual([]);
    expect(g.count).toBe(0);
  });

  it('two fingers twisted do not turn the view; they still pinch and pan', () => {
    const { g, cam } = onRealRig(true);
    const before = cam();
    let t = 100;
    let [a, b] = fingers(590, 410, 240, 0);
    g.down(at(a.x, a.y, t, 1));
    g.down(at(b.x, b.y, (t += 5), 2));
    for (let i = 1; i <= 30; i++) {
      [a, b] = fingers(590 + 2 * i, 410, 240 + 6 * i, ((2 * i) * Math.PI) / 180);
      g.move(at(a.x, a.y, (t += 8), 1));
      g.move(at(b.x, b.y, (t += 8), 2));
    }
    expect(yawOf(cam())).toBe(0);
    expect(cam().dist).toBeLessThan(before.dist);
  });
});
