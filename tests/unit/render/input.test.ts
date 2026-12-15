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
type MapInputCtor = new (el: unknown, target: InputTarget) => { dispose(): void; cancelTouchClicks(on: boolean): void };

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
  /** The events listened to now, by name, as many times as a listener is added. */
  readonly listening: string[] = [];
  override addEventListener(...args: Parameters<EventTarget['addEventListener']>): void {
    const [type] = args;
    this.listening.push(type);
    super.addEventListener(...args);
  }
  override removeEventListener(...args: Parameters<EventTarget['removeEventListener']>): void {
    const [type] = args;
    const at = this.listening.indexOf(type);
    if (at >= 0) this.listening.splice(at, 1);
    super.removeEventListener(...args);
  }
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
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  private readonly stamp: number;
  private readonly at: unknown;
  constructor(type: string, key: string, t: number, repeat = false, mods: { ctrl?: boolean; meta?: boolean; alt?: boolean } = {}, at?: unknown) {
    super(type, { cancelable: true });
    this.key = key;
    this.repeat = repeat;
    this.stamp = t;
    this.ctrlKey = mods.ctrl === true;
    this.metaKey = mods.meta === true;
    this.altKey = mods.alt === true;
    this.at = at;
  }
  override get timeStamp(): number {
    return this.stamp;
  }
  /** What has the focus, where a test says (else the window the event is dispatched on). */
  override get target(): EventTarget | null {
    return (this.at as EventTarget | undefined) ?? super.target;
  }
}

/** An element with the focus, as the map's keys read it: its tag, and whether it lies inside a dialog (`closest`). */
function focused(tagName: string, inDialog: boolean): unknown {
  return { tagName, isContentEditable: false, closest: (selector: string) => (inDialog && selector.includes('dialog') ? {} : null) };
}

interface Mounted {
  el: FakeCanvas;
  input: InstanceType<MapInputCtor>;
  taps: { x: number; y: number }[];
  /** The camera's states set at once (gestures, and the keys' steps where motion is reduced). */
  jumps: CameraState[];
  /** The steady turns asked for: direction and time. */
  spins: { dir: number; t: number }[];
}

/** `held`: something covers the map (`MapView.holdTurn`). */
async function mount(reduced = false, held = false): Promise<Mounted> {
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
    panBy: (s: CameraState) => s,
    zoomAt: (s: CameraState) => s,
    size: { width: 800, height: 600 },
  } as unknown as CameraRig;
  const input = new MapInput(el, {
    rig,
    state: () => state,
    jump: (s) => jumps.push(s),
    glide: () => {},
    anchor: () => ({ x: 0, y: 0, z: 0 }) as Vector3,
    tap: (x, y) => taps.push({ x, y }),
    turnHeld: () => held,
    reduced: () => reduced,
    spin: (dir, t) => spins.push({ dir, t }),
  });
  return { el, input, taps, jumps, spins };
}

/** The page's document, as far as the map's input reads it: whether it is shown, and its visibilitychange. */
class FakeDocument extends EventTarget {
  visibilityState: 'visible' | 'hidden' = 'visible';
}

beforeEach(() => {
  clock = 0;
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', new FakeDocument());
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

describe('the click after a finger’s tap (step 29b)', () => {
  const touchEnd = (): Event => new Event('touchend', { cancelable: true });

  it('is left alone where no tap handler asks otherwise (the turn-based page): the map listens to no touchend at all', async () => {
    const { el } = await mount();
    const end = touchEnd();
    el.dispatchEvent(end);
    expect(end.defaultPrevented).toBe(false);
    expect(el.listening).not.toContain('touchend');
    // The events the map listens to, as before step 29b.
    expect([...new Set(el.listening)].sort()).toEqual(['contextmenu', 'gesturechange', 'gestureend', 'gesturestart', 'lostpointercapture', 'pointercancel', 'pointerdown', 'pointermove', 'pointerup', 'wheel']);
  });

  it('is kept from happening while a tap handler asks for it, and happens again once it lets go; dispose lets go too', async () => {
    const { el, input } = await mount();
    input.cancelTouchClicks(true);
    input.cancelTouchClicks(true);
    expect(el.listening.filter((name) => name === 'touchend')).toHaveLength(1);
    const kept = touchEnd();
    el.dispatchEvent(kept);
    expect(kept.defaultPrevented).toBe(true);
    input.cancelTouchClicks(false);
    expect(el.listening).not.toContain('touchend');
    const free = touchEnd();
    el.dispatchEvent(free);
    expect(free.defaultPrevented).toBe(false);
    input.cancelTouchClicks(true);
    input.dispose();
    const after = touchEnd();
    el.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
    // A tap handler let go after dispose (it asks again while others stay) puts no listener back on the dead canvas.
    input.cancelTouchClicks(true);
    expect(el.listening).not.toContain('touchend');
    const late = touchEnd();
    el.dispatchEvent(late);
    expect(late.defaultPrevented).toBe(false);
  });
});

describe('turning the view from the mouse and the keyboard (on every map since step 26k)', () => {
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

  it('where motion is reduced each press turns the view by a step at once; a held key’s repeats do nothing, and nothing turns steadily', async () => {
    const { jumps, spins } = await mount(true);
    key('keydown', 'e', 100);
    // A key held down: the system repeats it about thirty times a second. One step for the press, none for the repeats.
    for (let i = 1; i <= 30; i++) expect(key('keydown', 'e', 100 + 33 * i, true).defaultPrevented).toBe(true);
    key('keyup', 'e', 1200);
    key('keydown', 'q', 1300);
    key('keydown', 'q', 1340, true);
    key('keyup', 'q', 1400);
    key('keydown', 'e', 1500);
    expect(spins).toEqual([]);
    expect(jumps.map((s) => Math.round(((s.yaw ?? 0) * 180) / Math.PI))).toEqual([15, -15, 15]);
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

describe('while something covers the map (MapView.holdTurn: a panel, the closing, another screen)', () => {
  const key = (type: string, k: string, t: number): FakeKey => {
    const e = new FakeKey(type, k, t);
    (globalThis as unknown as { window: EventTarget }).window.dispatchEvent(e);
    return e;
  };

  it('Q and E do nothing and are left to the page, also where motion is reduced', async () => {
    for (const reduced of [false, true]) {
      const { jumps, spins } = await mount(reduced, true);
      for (const k of ['q', 'e', 'Q', 'E']) {
        expect(key('keydown', k, 100).defaultPrevented).toBe(false);
        key('keyup', k, 200);
      }
      expect(spins).toEqual([]);
      expect(jumps).toEqual([]);
    }
  });

  it('a right-drag does nothing on the map, and still opens no context menu', async () => {
    const { el, jumps, taps } = await mount(false, true);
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

describe('the map\'s keys do nothing while a field, a button or a dialog has the focus', () => {
  const key = (k: string, t: number, at: unknown): FakeKey => {
    const e = new FakeKey('keydown', k, t, false, {}, at);
    (globalThis as unknown as { window: EventTarget }).window.dispatchEvent(e);
    return e;
  };

  it('Q, E, the arrows and + and - are left to a text field, a button and anything inside a dialog; with the focus elsewhere they are the map\'s', async () => {
    for (const reduced of [false, true]) {
      const { jumps, spins } = await mount(reduced);
      for (const at of [focused('INPUT', false), focused('TEXTAREA', false), focused('BUTTON', false), focused('DIV', true), focused('A', true), focused('H2', true)]) {
        for (const k of ['q', 'e', 'ArrowLeft', '+', '-']) expect(key(k, 100, at).defaultPrevented).toBe(false);
      }
      expect(spins).toEqual([]);
      expect(jumps).toEqual([]);
      // The same keys with the focus on the map (or on nothing inside a dialog) are taken.
      expect(key('e', 200, focused('CANVAS', false)).defaultPrevented).toBe(true);
      expect(key('ArrowLeft', 210, focused('DIV', false)).defaultPrevented).toBe(true);
      expect(key('+', 220, focused('DIV', false)).defaultPrevented).toBe(true);
    }
  });
});

describe('a steady turn never outlives its key (decision 127)', () => {
  const win = (): EventTarget => (globalThis as unknown as { window: EventTarget }).window;
  const key = (type: string, k: string, t: number, repeat = false, mods: { ctrl?: boolean; meta?: boolean; alt?: boolean } = {}): FakeKey => {
    const e = new FakeKey(type, k, t, repeat, mods);
    win().dispatchEvent(e);
    return e;
  };
  /** Whether the view is turning after the events so far: the last turn asked for. */
  const turning = (spins: { dir: number }[]): number => spins.at(-1)?.dir ?? 0;

  it('a key held on its own turns steadily for as long as it is held, through its repeats and other keys', async () => {
    const { spins } = await mount();
    key('keydown', 'e', 100);
    for (let i = 1; i <= 20; i++) key('keydown', 'e', 100 + 33 * i, true);
    key('keydown', 'Shift', 900);
    key('keyup', 'Shift', 950);
    expect(spins).toEqual([{ dir: 1, t: 100 }]);
    expect(turning(spins)).toBe(1);
    key('keyup', 'e', 1000);
    expect(turning(spins)).toBe(0);
  });

  it('E down, Cmd down, E let go without a keyup (as macOS does), Cmd up: the turn has stopped', async () => {
    const { spins } = await mount();
    key('keydown', 'e', 100);
    expect(turning(spins)).toBe(1);
    key('keydown', 'Meta', 300, false, { meta: true });
    expect(turning(spins)).toBe(0);
    // No keyup for E comes; Cmd is let go.
    key('keyup', 'Meta', 600);
    expect(turning(spins)).toBe(0);
    // Pressed again, E turns again, and its keyup stops it.
    key('keydown', 'e', 800);
    expect(turning(spins)).toBe(1);
    key('keyup', 'e', 900);
    expect(turning(spins)).toBe(0);
  });

  it('E down, then Cmd + E, Ctrl or Alt: each stops the turn', async () => {
    for (const mods of [{ meta: true }, { ctrl: true }, { alt: true }]) {
      const { spins } = await mount();
      key('keydown', 'e', 100);
      key('keydown', 'e', 200, true, mods);
      expect(turning(spins)).toBe(0);
    }
    for (const k of ['Control', 'Alt']) {
      const { spins } = await mount();
      key('keydown', 'q', 100);
      key('keydown', k, 200);
      expect(turning(spins)).toBe(0);
    }
  });

  it('E down, Cmd down and E up while Cmd is down: a keyup with a modifier also stops it', async () => {
    const { spins } = await mount();
    key('keydown', 'e', 100);
    key('keyup', 'e', 300, false, { meta: true });
    expect(turning(spins)).toBe(0);
  });

  it('E down, the page hidden: the turn has stopped', async () => {
    const { spins } = await mount();
    key('keydown', 'e', 100);
    const doc = (globalThis as unknown as { document: FakeDocument }).document;
    doc.visibilityState = 'hidden';
    clock = 400;
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(spins.at(-1)).toEqual({ dir: 0, t: 400 });
  });

  it('E down, a pointer down anywhere on the page: the turn has stopped', async () => {
    const { spins } = await mount();
    key('keydown', 'e', 100);
    win().dispatchEvent(new FakePointer('pointerdown', { x: 10, y: 10, t: 350, kind: 'mouse' }));
    expect(spins.at(-1)).toEqual({ dir: 0, t: 350 });
  });

  it('E down, the window loses the focus: the turn has stopped', async () => {
    const { spins } = await mount();
    key('keydown', 'e', 100);
    clock = 500;
    win().dispatchEvent(new Event('blur'));
    expect(spins.at(-1)).toEqual({ dir: 0, t: 500 });
  });
});
