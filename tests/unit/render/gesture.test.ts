import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Vector3 } from 'three';
import { CameraRig } from '../../../src/render/camera.ts';
import type { CameraState } from '../../../src/render/camera.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { getMap } from '../../../src/sim/index.ts';
import { eventTime, Gestures, TAP_TIME } from '../../../src/render/gesture.ts';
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

/** The real camera over the real map at the tablet's size, with the gestures driving it as the map does (index.ts). */
function onRealRig(): { g: Gestures; rig: CameraRig; cam: () => CameraState; taps: number[]; anchors: { x: number; y: number }[] } {
  const rig = new CameraRig(mapRect(getMap()));
  rig.resize(1180, 820);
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
    // The fingers spread from 200 px to 300 px apart and their middle goes 40 px to the right.
    g.move(at(290, 300, 130, 1));
    g.move(at(590, 300, 140, 2));
    const after = cam();
    expect(after.dist / before.dist).toBeCloseTo(200 / 300, 5);
    const p = shown(rig, after, between);
    expect(p.x).toBeCloseTo(440, 0);
    expect(p.y).toBeCloseTo(300, 0);
    // Pinched together again: the camera goes back out, by the same rule.
    g.move(at(390, 300, 160, 1));
    g.move(at(490, 300, 170, 2));
    expect(cam().dist / after.dist).toBeCloseTo(300 / 100, 5);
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
