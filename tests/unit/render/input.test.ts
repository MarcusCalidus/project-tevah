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
  readonly button = 0;
  readonly clientX: number;
  readonly clientY: number;
  private readonly stamp: number;
  constructor(type: string, at: { x: number; y: number; t: number; id?: number; kind?: string }) {
    super(type);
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

async function mount(): Promise<{ el: FakeCanvas; taps: { x: number; y: number }[] }> {
  const { MapInput } = (await import(INPUT_MODULE)) as { MapInput: MapInputCtor };
  const el = new FakeCanvas();
  const taps: { x: number; y: number }[] = [];
  const state: CameraState = { x: 0, z: 0, dist: 10 };
  const rig = { clamp: (s: CameraState) => s, holding: (s: CameraState) => s } as unknown as CameraRig;
  new MapInput(el, {
    rig,
    state: () => state,
    jump: () => {},
    glide: () => {},
    anchor: () => ({ x: 0, y: 0, z: 0 }) as Vector3,
    tap: (x, y) => taps.push({ x, y }),
  });
  return { el, taps };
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
