import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Vector3 } from 'three';
import type { CameraRig, CameraState } from '../../../src/render/camera.ts';
import type { InputTarget } from '../../../src/render/gesture.ts';

/**
 * input.ts at the level of DOM events, without a browser: a stand-in element (an EventTarget with a bounding
 * rectangle) receives pointer events that carry their own time stamps, as the browser's do.
 *
 * input.ts is type-checked with the DOM's types (tsconfig.app.json); the unit tests' project has no DOM library,
 * so the module is loaded from a computed address and its constructor is typed here by hand.
 */
const INPUT_MODULE = new URL('../../../src/render/input.ts', import.meta.url).href;
type MapInputCtor = new (el: unknown, target: InputTarget) => { dispose(): void };

/** A pointer event as the browser gives it: its own time stamp, not the time it is handled. */
class FakePointer extends Event {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly button: number;
  readonly clientX: number;
  readonly clientY: number;
  private readonly stamp: number;
  constructor(type: string, at: { x: number; y: number; t: number; id?: number; kind?: string; button?: number }) {
    super(type);
    this.button = at.button ?? 0;
    this.pointerId = at.id ?? 1;
    this.pointerType = at.kind ?? 'touch';
    this.clientX = at.x;
    this.clientY = at.y;
    this.stamp = at.t;
  }
  override get timeStamp(): number {
    return this.stamp;
  }
}

/** The map's canvas, 20 px from the left and 10 px from the top of the page; counts its layout reads. */
class FakeCanvas extends EventTarget {
  readonly isConnected = true;
  rectReads = 0;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    this.rectReads++;
    return { left: 20, top: 10, width: 800, height: 600 };
  }
  setPointerCapture(): void {}
}

/** The clock a handler could read: moved on by hand, to stand for a stall of the page. */
let clock = 0;

/** A key event as the browser gives it on the window: its key, whether it repeats, its own time stamp. */
class FakeKey extends Event {
  readonly key: string;
  readonly repeat: boolean;
  readonly ctrlKey = false;
  readonly metaKey = false;
  readonly altKey = false;
  private readonly stamp: number;
  constructor(type: string, key: string, t: number, repeat = false) {
    super(type, { cancelable: true });
    this.key = key;
    this.repeat = repeat;
    this.stamp = t;
  }
  override get timeStamp(): number {
    return this.stamp;
  }
}

interface Mounted {
  el: FakeCanvas;
  taps: { x: number; y: number }[];
  /** The camera's states set at once (gestures, and the keys' steps where motion is reduced). */
  jumps: CameraState[];
  /** The steady turns asked for: direction and time. */
  spins: { dir: number; t: number }[];
}

async function mount(reduced = false, canTurn = true): Promise<Mounted> {
  const { MapInput } = (await import(INPUT_MODULE)) as { MapInput: MapInputCtor };
  const el = new FakeCanvas();
  const taps: { x: number; y: number }[] = [];
  const jumps: CameraState[] = [];
  const spins: { dir: number; t: number }[] = [];
  const state: CameraState = { x: 0, z: 0, dist: 10, yaw: 0 };
  const rig = {
    clamp: (s: CameraState) => s,
    holding: (s: CameraState) => s,
    turn: (s: CameraState, d: number) => ({ ...s, yaw: (s.yaw ?? 0) + d }),
    size: { width: 800, height: 600 },
  } as unknown as CameraRig;
  new MapInput(el, {
    rig,
    state: () => state,
    jump: (s) => jumps.push(s),
    glide: () => {},
    anchor: () => ({ x: 0, y: 0, z: 0 }) as Vector3,
    tap: (x, y) => taps.push({ x, y }),
    canTurn,
    reduced: () => reduced,
    spin: (dir, t) => spins.push({ dir, t }),
  });
  return { el, taps, jumps, spins };
}

beforeEach(() => {
  clock = 0;
  vi.stubGlobal('window', new EventTarget());
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the map input, from DOM events', () => {
  it('passes each event its own time stamp: a stall of a second between the handlers does not lose a short tap', async () => {
    const { el, taps } = await mount();
    clock = 5000;
    el.dispatchEvent(new FakePointer('pointerdown', { x: 420, y: 310, t: 4900 }));
    clock = 6000;
    el.dispatchEvent(new FakePointer('pointerup', { x: 420, y: 310, t: 4980 }));
    expect(taps).toEqual([{ x: 400, y: 300 }]);
  });

  it('a finger held down too long by its own time stamps is no tap, however fast it was handled', async () => {
    const { el, taps } = await mount();
    clock = 5000;
    el.dispatchEvent(new FakePointer('pointerdown', { x: 420, y: 310, t: 5000 }));
    clock = 5001;
    el.dispatchEvent(new FakePointer('pointerup', { x: 420, y: 310, t: 5900 }));
    expect(taps).toEqual([]);
  });

  it('events without a time stamp are timed when they are handled', async () => {
    const { el, taps } = await mount();
    clock = 5000;
    el.dispatchEvent(new FakePointer('pointerdown', { x: 420, y: 310, t: 0 }));
    clock = 5100;
    el.dispatchEvent(new FakePointer('pointerup', { x: 420, y: 310, t: 0 }));
    expect(taps).toHaveLength(1);
    clock = 6000;
    el.dispatchEvent(new FakePointer('pointerdown', { x: 420, y: 310, t: 0 }));
    clock = 7000;
    el.dispatchEvent(new FakePointer('pointerup', { x: 420, y: 310, t: 0 }));
    expect(taps).toHaveLength(1);
  });

  it('a mouse that only hovers costs no layout read, and its release outside a press does nothing', async () => {
    const { el, taps } = await mount();
    for (let i = 0; i < 5; i++) el.dispatchEvent(new FakePointer('pointermove', { x: 100 + i, y: 100, t: i, kind: 'mouse' }));
    el.dispatchEvent(new FakePointer('pointerup', { x: 105, y: 100, t: 10, kind: 'mouse' }));
    el.dispatchEvent(new FakePointer('lostpointercapture', { x: 105, y: 100, t: 10, kind: 'mouse' }));
    expect(el.rectReads).toBe(0);
    expect(taps).toEqual([]);
  });
});

describe('turning the view from the mouse and the keyboard, where it may turn (`?turn=1`)', () => {
  const key = (type: string, k: string, t: number, repeat = false): FakeKey => {
    const e = new FakeKey(type, k, t, repeat);
    (globalThis as unknown as { window: EventTarget }).window.dispatchEvent(e);
    return e;
  };

  it('E held turns the view to the right and Q to the left, steadily, until let go; a repeat of a held key asks nothing new', async () => {
    const { spins } = await mount();
    const down = key('keydown', 'e', 100);
    expect(down.defaultPrevented).toBe(true);
    key('keydown', 'e', 130, true);
    key('keyup', 'e', 400);
    key('keydown', 'Q', 500);
    key('keyup', 'q', 900);
    expect(spins).toEqual([
      { dir: 1, t: 100 },
      { dir: 0, t: 400 },
      { dir: -1, t: 500 },
      { dir: 0, t: 900 },
    ]);
  });

  it('both keys held cancel out; letting one go turns the other way; losing the focus stops the turn', async () => {
    const { spins } = await mount();
    key('keydown', 'q', 100);
    key('keydown', 'e', 150);
    key('keyup', 'q', 300);
    clock = 450;
    (globalThis as unknown as { window: EventTarget }).window.dispatchEvent(new Event('blur'));
    expect(spins.map((s) => s.dir)).toEqual([-1, 0, 1, 0]);
  });

  it('where motion is reduced each press turns the view by a step at once, and nothing turns steadily', async () => {
    const { jumps, spins } = await mount(true);
    key('keydown', 'e', 100);
    key('keydown', 'e', 130, true);
    key('keyup', 'e', 200);
    key('keydown', 'q', 300);
    expect(spins).toEqual([]);
    expect(jumps.map((s) => Math.round(((s.yaw ?? 0) * 180) / Math.PI))).toEqual([15, 15, -15]);
  });

  it('the right mouse button turns the view by a drag and opens no context menu over the map', async () => {
    const { el, jumps, taps } = await mount();
    const menu = new Event('contextmenu', { cancelable: true });
    el.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    el.dispatchEvent(new FakePointer('pointerdown', { x: 420, y: 310, t: 100, kind: 'mouse', button: 2 }));
    el.dispatchEvent(new FakePointer('pointermove', { x: 470, y: 310, t: 120, kind: 'mouse', button: 2 }));
    el.dispatchEvent(new FakePointer('pointerup', { x: 470, y: 310, t: 130, kind: 'mouse', button: 2 }));
    expect(jumps).toHaveLength(1);
    expect((jumps[0]?.yaw ?? 0) > 0).toBe(true);
    expect(taps).toEqual([]);
  });

  it('the middle mouse button does nothing on the map', async () => {
    const { el, jumps, taps } = await mount();
    el.dispatchEvent(new FakePointer('pointerdown', { x: 420, y: 310, t: 100, kind: 'mouse', button: 1 }));
    el.dispatchEvent(new FakePointer('pointermove', { x: 470, y: 310, t: 120, kind: 'mouse', button: 1 }));
    el.dispatchEvent(new FakePointer('pointerup', { x: 470, y: 310, t: 130, kind: 'mouse', button: 1 }));
    expect(jumps).toEqual([]);
    expect(taps).toEqual([]);
  });
});

describe('where the view may not turn (no `?turn=1`)', () => {
  const key = (type: string, k: string, t: number): FakeKey => {
    const e = new FakeKey(type, k, t);
    (globalThis as unknown as { window: EventTarget }).window.dispatchEvent(e);
    return e;
  };

  it('Q and E do nothing and are left to the page, also where motion is reduced', async () => {
    for (const reduced of [false, true]) {
      const { jumps, spins } = await mount(reduced, false);
      for (const k of ['q', 'e', 'Q', 'E']) {
        expect(key('keydown', k, 100).defaultPrevented).toBe(false);
        key('keyup', k, 200);
      }
      expect(spins).toEqual([]);
      expect(jumps).toEqual([]);
    }
  });

  it('a right-drag does nothing on the map, as before, and still opens no context menu', async () => {
    const { el, jumps, taps } = await mount(false, false);
    const menu = new Event('contextmenu', { cancelable: true });
    el.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    el.dispatchEvent(new FakePointer('pointerdown', { x: 420, y: 310, t: 100, kind: 'mouse', button: 2 }));
    el.dispatchEvent(new FakePointer('pointermove', { x: 470, y: 330, t: 120, kind: 'mouse', button: 2 }));
    el.dispatchEvent(new FakePointer('pointerup', { x: 470, y: 330, t: 130, kind: 'mouse', button: 2 }));
    expect(jumps).toEqual([]);
    expect(taps).toEqual([]);
  });
});
