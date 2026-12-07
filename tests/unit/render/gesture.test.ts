import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Vector3 } from 'three';
import type { CameraRig, CameraState } from '../../../src/render/camera.ts';
import { Gestures, TAP_TIME } from '../../../src/render/gesture.ts';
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
});
