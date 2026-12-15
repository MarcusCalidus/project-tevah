import { describe, expect, it } from 'vitest';
import { getMap, rt } from '../../../../src/sim/index.ts';
import type { RtPoint, RtView } from '../../../../src/sim/index.ts';
import { FIELD_ZONE_REACH_MM, HAUL_ZONE_REACH_MM, TAR_ZONE_REACH_MM, WOOD_ZONE_REACH_MM } from '../../../../src/sim/data/rt.ts';
import { KEY_STEP_MAX_MM, KEY_STEP_MIN_MM, keyStep, rtMapAdapter, stepAt } from '../../../../src/app/rt/map-port.ts';
import type { RtMapContainer, RtMapKey, RtMapSurface, RtMapTap } from '../../../../src/app/rt/map-port.ts';
import type { RtController } from '../../../../src/app/rt/index.ts';
import { harness, started } from './helpers.ts';

/**
 * Step 29b: the adapter that is the play screen's `RtMapPort` over the renderer's `MapView`, against a fake map that records what it is
 * told and answers taps and figures as a test sets them.
 */

interface FakeMap extends RtMapSurface {
  readonly calls: string[];
  readonly views: { view: RtView; time: { readonly running: boolean; readonly speed: number } }[];
  zone: { readonly centre: RtPoint; readonly reachMm: number } | null;
  aim: { x: number; y: number } | null;
  follows: string | null;
  /** What `figureAt` answers. */
  figure: (x: number, y: number, touch: boolean) => string | null;
  /** The figure asked for last: [x, y, touch]. */
  asked: [number, number, boolean] | null;
  tap(tap: RtMapTap): void;
  yawNow: number;
}

function fakeMap(): FakeMap {
  const taps = new Set<(tap: RtMapTap) => void>();
  const fake: FakeMap = {
    calls: [],
    views: [],
    zone: null,
    aim: null,
    follows: null,
    figure: () => null,
    asked: null,
    yawNow: 0,
    tap: (tap) => {
      for (const fn of taps) fn(tap);
    },
    setRtView: (view, time) => {
      fake.views.push({ view, time });
    },
    followMemberMark: (key) => {
      fake.follows = key;
      fake.calls.push(`follow ${key}`);
    },
    setZoneMark: (zone) => {
      fake.zone = zone;
      fake.calls.push(`zone ${zone ? `${zone.centre.x},${zone.centre.y},${zone.reachMm}` : 'none'}`);
    },
    setAimMark: (point) => {
      fake.aim = point;
      fake.calls.push(`aim ${point ? `${point.x},${point.y}` : 'none'}`);
    },
    onTap: (fn) => {
      taps.add(fn);
      return () => taps.delete(fn);
    },
    figureAt: (x, y, touch) => {
      fake.asked = [x, y, touch];
      return fake.figure(x, y, touch);
    },
    // The middle of the map lies over the ground at home; one millimetre is a hundredth of a pixel on the screen.
    pickPoint: () => ({ point: rt.centreOf(getMap().home), hex: getMap().home }),
    screenOfPoint: (p) => ({ x: p.x / 100, y: p.y / 100, visible: true }),
    moveTo: (hex, options) => void fake.calls.push(`moveTo ${hex} ${JSON.stringify(options ?? {})}`),
    holdTurn: (held: boolean) => void fake.calls.push(`holdTurn ${String(held)}`),
    get yaw() {
      return fake.yawNow;
    },
    facingNorth: true,
    turnNorth: () => void fake.calls.push('turnNorth'),
    onCameraChanged: () => () => undefined,
  };
  return fake;
}

/** A container that is on the screen (the adapter only adds and removes a class and measures it). */
function fakeContainer(): RtMapContainer {
  const classes = new Set<string>();
  return {
    isConnected: true,
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    classList: { add: (c: string) => void classes.add(c), remove: (c: string) => void classes.delete(c) },
    parentElement: null,
  };
}

/** A key press, with what the adapter did to it. */
function key(name: string, target?: unknown): RtMapKey & { prevented: boolean; stopped: boolean } {
  const k = {
    key: name,
    target,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    prevented: false,
    stopped: false,
    preventDefault: () => void (k.prevented = true),
    stopPropagation: () => void (k.stopped = true),
  };
  return k;
}

async function setup(): Promise<{
  controller: RtController;
  map: FakeMap;
  press: (name: string, target?: unknown) => RtMapKey & { prevented: boolean; stopped: boolean };
  adapter: ReturnType<typeof rtMapAdapter<RtMapContainer>>;
}> {
  const controller = await started(harness(), 12);
  const map = fakeMap();
  let onKey: ((event: RtMapKey) => void) | null = null;
  const adapter = rtMapAdapter({
    map,
    controller,
    container: fakeContainer(),
    keys: (fn) => {
      onKey = fn;
      return () => (onKey = null);
    },
    shown: () => true,
  });
  const press = (name: string, target?: unknown): RtMapKey & { prevented: boolean; stopped: boolean } => {
    const k = key(name, target);
    onKey?.(k);
    return k;
  };
  return { controller, map, press, adapter };
}

const home = (): RtPoint => rt.centreOf(getMap().home);

/** A focused element as a key event names it: `closest` answers for the selectors it matches (a stand-in for the DOM's). */
function focused(matches: (selector: string) => boolean, editable = false): { closest(selector: string): object | null; isContentEditable: boolean } {
  const node = { closest: (selector: string) => (matches(selector) ? node : null), isContentEditable: editable };
  return node;
}
/** A button: no control of its own for the arrows. */
const aButton = focused(() => false);

/** Whether a picking has ended (its promise settled) by now. */
async function settled(pick: Promise<RtPoint | null>): Promise<{ done: boolean; point: RtPoint | null }> {
  let out: { done: boolean; point: RtPoint | null } = { done: false, point: null };
  void pick.then((point) => (out = { done: true, point }));
  await Promise.resolve();
  await Promise.resolve();
  return out;
}

describe('the map behind the play screen of the game in real time (step 29b)', () => {
  it('feeds the map the view and the time at once, on every change and on every tick with nothing else changed; the screen’s own setView adds nothing', async () => {
    const { controller, map, adapter } = await setup();
    expect(map.views).toHaveLength(1);
    expect(map.views[0]?.view).toBe(controller.view());
    expect(map.views[0]?.time).toEqual({ running: false, speed: 1 });
    // A tick reported through `subscribeTime` alone (only time moved): the map is fed, the eight walk.
    await controller.dispatch({ type: 'set_role', member: 'ham', role: 'farmer' });
    const before = map.views.length;
    await controller.step(1);
    expect(map.views.length).toBeGreaterThan(before);
    expect(map.views.at(-1)?.view.tick).toBe(1);
    const n = map.views.length;
    adapter.port.setView(controller.view() as RtView);
    expect(map.views).toHaveLength(n);
    // After the adapter is let go, nothing more is fed.
    adapter.dispose();
    await controller.step(1);
    expect(map.views).toHaveLength(n);
  });

  it('the member’s diamond follows the figure as the map draws it (not the tick’s point); null takes it away', async () => {
    const { map, adapter } = await setup();
    adapter.port.markMember('shem');
    expect(map.follows).toBe('shem');
    adapter.port.markMember(null);
    expect(map.follows).toBeNull();
  });

  it('draws a zone with the reach the simulation gives the role, never a table of its own', async () => {
    const { map, adapter } = await setup();
    const at = rt.centreOf(350);
    const expected = { feller: WOOD_ZONE_REACH_MM, tar_gatherer: TAR_ZONE_REACH_MM, farmer: FIELD_ZONE_REACH_MM, hauler: HAUL_ZONE_REACH_MM } as const;
    for (const role of rt.ROLES) {
      adapter.port.markZone({ point: at, role });
      const reach = rt.zoneReachOf(role);
      if (role in expected) expect(reach).toBe(expected[role as keyof typeof expected]);
      expect(map.zone).toEqual(reach === null ? null : { centre: at, reachMm: reach });
    }
    adapter.port.markZone(null);
    expect(map.zone).toBeNull();
    adapter.port.markAim(at);
    expect(map.aim).toEqual(at);
    adapter.port.markAim(null);
    expect(map.aim).toBeNull();
  });

  it('a tap on a member’s figure chooses that member: on the body with a mouse, within 22 px with a finger; the nearer of two is the map’s answer', async () => {
    const { map, adapter } = await setup();
    const chosen: string[] = [];
    adapter.port.onMemberTapped((member) => chosen.push(member));
    map.figure = () => 'japheth';
    map.tap({ x: 300, y: 200, touch: false, ground: null });
    expect(map.asked).toEqual([300, 200, false]);
    map.tap({ x: 310, y: 210, touch: true, ground: null });
    expect(map.asked).toEqual([310, 210, true]);
    expect(chosen).toEqual(['japheth', 'japheth']);
  });

  it('a tap on the Nephilim, on bare ground or beyond the reach of any figure chooses nothing and gives no order', async () => {
    const { controller, map, adapter } = await setup();
    const chosen: string[] = [];
    adapter.port.onMemberTapped((member) => chosen.push(member));
    const before = controller.view();
    for (const answer of ['neph:far_uplands:0', null]) {
      map.figure = () => answer;
      map.tap({ x: 100, y: 100, touch: true, ground: { point: home(), hex: getMap().home } });
      map.tap({ x: 100, y: 100, touch: false, ground: null });
    }
    expect(chosen).toEqual([]);
    expect(controller.view()).toBe(before);
  });

  it('a picking resolves on a tap on the land with exactly its point, not off the land; Escape’s way (cancelPick) ends it with null', async () => {
    const { map, adapter } = await setup();
    const chosen: string[] = [];
    adapter.port.onMemberTapped((member) => chosen.push(member));
    map.figure = () => 'ham';
    const picked = adapter.port.pickPoint();
    let done: RtPoint | null | undefined;
    void picked.then((p) => (done = p));
    // Off the land: nothing, and the picking goes on. A member under the tap is not chosen while a place is picked.
    map.tap({ x: 1, y: 1, touch: false, ground: null });
    await Promise.resolve();
    expect(done).toBeUndefined();
    // A point on land nobody has explored: handed on as it is, with nothing the map knows of it.
    const far = rt.centreOf(getMap().hexes.length - 1);
    map.tap({ x: 2, y: 2, touch: true, ground: { point: far, hex: getMap().hexes.length - 1 } });
    expect(await picked).toEqual(far);
    expect(chosen).toEqual([]);
    // A drag gives no tap at all (gesture.ts), so it picks nothing; cancelPick ends a picking with null.
    const second = adapter.port.pickPoint();
    adapter.port.cancelPick();
    expect(await second).toBeNull();
    // A new picking ends one still under way.
    const third = adapter.port.pickPoint();
    const fourth = adapter.port.pickPoint();
    expect(await third).toBeNull();
    adapter.port.dispose();
    expect(await fourth).toBeNull();
  });

  it('from the keyboard: the first arrow shows the aim, the next move it in steps that follow the zoom; Enter takes it; the screen is told each point', async () => {
    const { map, adapter, press } = await setup();
    const told: RtPoint[] = [];
    const picked = adapter.port.pickPoint({ aimed: (p) => told.push(p) });
    // Without a pick under way the keys are not the adapter's.
    const first = press('ArrowUp');
    expect(first.prevented && first.stopped).toBe(true);
    const start = home();
    expect(map.aim).toEqual(start);
    press('ArrowUp');
    // The fake screen shows 100 mm a pixel: 40 px is 4 m.
    const step = stepAt(map, start, 0);
    expect(step).toBe(4000);
    expect(map.aim).toEqual({ x: start.x, y: start.y - step });
    press('ArrowRight');
    expect(map.aim).toEqual({ x: start.x + step, y: start.y - step });
    expect(told).toHaveLength(3);
    // Enter takes the point and never presses what has the focus.
    const enter = press('Enter');
    expect(enter.prevented).toBe(true);
    expect(await picked).toEqual({ x: start.x + step, y: start.y - step });
    // The keyboard's aim goes with the picking.
    expect(map.aim).toBeNull();
    const after = press('ArrowUp');
    expect(after.prevented).toBe(false);
  });

  it('Enter before an arrow has set an aim is not the map’s: the focused button keeps it, and the picking goes on', async () => {
    const { map, adapter, press } = await setup();
    const picked = adapter.port.pickPoint();
    const enter = press('Enter', aButton);
    expect(enter.prevented || enter.stopped).toBe(false);
    expect(await settled(picked)).toEqual({ done: false, point: null });
    expect(map.aim).toBeNull();
    // Once an arrow has set an aim, Enter takes it.
    press('ArrowUp', aButton);
    const take = press('Enter', aButton);
    expect(take.prevented && take.stopped).toBe(true);
    expect(await picked).toEqual(home());
  });

  it('under a panel over the screen the map takes no arrow and no Enter; the picking and its aim stay, and go on when the panel closes', async () => {
    const { map, adapter, press } = await setup();
    let cover = false;
    adapter.port.coveredBy(() => cover);
    const told: RtPoint[] = [];
    const picked = adapter.port.pickPoint({ aimed: (p) => told.push(p) });
    press('ArrowUp');
    const start = home();
    expect(map.aim).toEqual(start);
    // A pause's panel opens over the picking: its buttons keep the arrows and Enter.
    cover = true;
    for (const name of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter']) {
      const k = press(name, aButton);
      expect(k.prevented || k.stopped, name).toBe(false);
    }
    expect(map.aim).toEqual(start);
    expect(told).toHaveLength(1);
    expect(await settled(picked)).toEqual({ done: false, point: null });
    // The panel closes: the arrows go on from the aim that was kept, and Enter takes it.
    cover = false;
    press('ArrowRight');
    const step = stepAt(map, start, 0);
    expect(map.aim).toEqual({ x: start.x + step, y: start.y });
    press('Enter');
    expect(await picked).toEqual({ x: start.x + step, y: start.y });
  });

  it('a field, a list box, a slider or a select that has the focus keeps its arrows, and its Enter with or without an aim', async () => {
    const { map, adapter, press } = await setup();
    const picked = adapter.port.pickPoint();
    const controls = [
      focused((s) => s.includes('input')),
      focused((s) => s.includes('textarea')),
      focused((s) => s.includes('select')),
      focused((s) => s.includes('[role="listbox"]')),
      focused((s) => s.includes('[role="slider"]')),
      focused(() => false, true),
    ];
    for (const control of controls) {
      for (const name of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter']) {
        const k = press(name, control);
        expect(k.prevented || k.stopped, name).toBe(false);
      }
    }
    expect(map.aim).toBeNull();
    expect(await settled(picked)).toEqual({ done: false, point: null });
    // On a plain button the arrows are the map's.
    expect(press('ArrowUp', aButton).prevented).toBe(true);
    expect(map.aim).toEqual(home());
    // With an aim set, Enter in a field or a list box is still the control's, and the picking goes on.
    for (const control of controls) {
      const enter = press('Enter', control);
      expect(enter.prevented || enter.stopped).toBe(false);
    }
    expect(await settled(picked)).toEqual({ done: false, point: null });
    adapter.port.cancelPick();
  });

  it('Escape always ends a picking: with no aim, with an aim, from a field, and under a panel; it is left to the screen and the panel', async () => {
    const { map, adapter, press } = await setup();
    let cover = false;
    adapter.port.coveredBy(() => cover);
    const cases: { readonly name: string; readonly before: () => void; readonly target?: unknown }[] = [
      { name: 'no aim', before: () => undefined },
      { name: 'an aim', before: () => void press('ArrowUp') },
      { name: 'a field', before: () => void press('ArrowUp'), target: focused((s) => s.includes('input')) },
      {
        name: 'under a panel',
        before: () => {
          press('ArrowUp');
          cover = true;
        },
      },
    ];
    for (const c of cases) {
      cover = false;
      const picked = adapter.port.pickPoint();
      c.before();
      const escape = press('Escape', c.target);
      expect(escape.prevented || escape.stopped, c.name).toBe(false);
      expect(await settled(picked), c.name).toEqual({ done: true, point: null });
      expect(map.aim, c.name).toBeNull();
    }
    // Without a picking, Escape is not the map's at all.
    const idle = press('Escape');
    expect(idle.prevented || idle.stopped).toBe(false);
  });

  it('the keyboard’s steps follow the screen after a turn: up is the way the view faces', () => {
    const at = { x: 500_000, y: 500_000 };
    expect(keyStep(at, 1, 0, 0, 1000)).toEqual({ x: 500_000, y: 499_000 });
    expect(keyStep(at, 0, 1, 0, 1000)).toEqual({ x: 501_000, y: 500_000 });
    // Facing east: up on the screen is east, right is south (the map's y grows to the south).
    expect(keyStep(at, 1, 0, Math.PI / 2, 1000)).toEqual({ x: 501_000, y: 500_000 });
    expect(keyStep(at, 0, 1, Math.PI / 2, 1000)).toEqual({ x: 500_000, y: 501_000 });
    // Facing south: up is south, left is east.
    expect(keyStep(at, 1, 0, Math.PI, 1000)).toEqual({ x: 500_000, y: 501_000 });
    expect(keyStep(at, 0, -1, Math.PI, 1000)).toEqual({ x: 501_000, y: 500_000 });
    // The step's length: 40 px of the screen in whole metres, within its bounds.
    const scale = (mmPerPx: number): Pick<RtMapSurface, 'screenOfPoint'> => ({ screenOfPoint: (p) => ({ x: p.x / mmPerPx, y: p.y / mmPerPx, visible: true }) });
    expect(stepAt(scale(100), at, 0)).toBe(4000);
    expect(stepAt(scale(1000), at, 0)).toBe(40_000);
    expect(stepAt(scale(1), at, 0)).toBe(KEY_STEP_MIN_MM);
    expect(stepAt(scale(100_000), at, 0)).toBe(KEY_STEP_MAX_MM);
  });

  it('a turned view steps the keyboard’s aim the way the screen shows', async () => {
    const { map, adapter, press } = await setup();
    map.yawNow = Math.PI / 2;
    const picked = adapter.port.pickPoint();
    press('ArrowUp');
    const start = map.aim as RtPoint;
    press('ArrowUp');
    expect((map.aim as RtPoint).x).toBeGreaterThan(start.x);
    expect((map.aim as RtPoint).y).toBe(start.y);
    adapter.port.cancelPick();
    expect(await picked).toBeNull();
  });

  it('the camera moves only when the screen asks, and the port lets the screen go without the map', async () => {
    const { map, adapter } = await setup();
    expect(map.calls.filter((c) => c.startsWith('moveTo'))).toEqual([]);
    adapter.port.moveTo(rt.centreOf(350), { instant: true });
    expect(map.calls.filter((c) => c.startsWith('moveTo'))).toEqual([`moveTo ${rt.hexAt(rt.centreOf(350))} {"instant":true}`]);
    adapter.port.markMember('noah');
    adapter.port.markZone({ point: rt.centreOf(350), role: 'feller' });
    adapter.port.dispose();
    expect(map.follows).toBeNull();
    expect(map.zone).toBeNull();
    expect(map.aim).toBeNull();
  });
});
