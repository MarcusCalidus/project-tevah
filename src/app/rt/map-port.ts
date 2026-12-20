import { getMap, rt } from '../../sim/index.ts';
import type { MemberId, RtPoint, RtRoleId, RtView } from '../../sim/index.ts';
import type { RtController } from './types.ts';
import { frameArkIn, freeBeside } from '../../ui/frame-ark.ts';
import type { ArkRoom, FreeBox } from '../../ui/frame-ark.ts';
import { showPointIn } from '../../ui/frame-point.ts';

/*
 * Step 29b: the map of the game in real time behind its play screen. The play screen speaks to a map only through `RtMapPort`
 * (src/ui/rt/ctx.ts); this adapter is that port over the renderer's `MapView`, in the controller's layer, so that the interface never
 * imports the renderer and the renderer never imports the interface.
 *
 * - **The map is fed by the adapter itself**, with the view and the game's time on every change and on every tick the controller reports
 *   (`subscribe` and `subscribeTime`, as `?rtmap=1` feeds it), so the eight walk while nothing else on the screen changes. The play screen's
 *   own `setView` therefore does nothing: it would be a second path for the same view.
 * - **The marks** (decision 176): the selected member's diamond follows that member's figure as it is drawn (`followMemberMark`); a zone's
 *   outline has the reach the simulation gives the role (`rt.zoneReachOf`); the aim's diamond is where a list's entry or the keyboard aims.
 * - **A tap** outside a picking chooses one of the eight when it lies on the figure's body, or with a finger within 22 CSS px of it, the
 *   nearer of two (`figureAt`); on one of the Nephilim, or on anything else, it chooses nothing and gives no order. While a place is being
 *   picked, a tap on the land gives its point; a drag never taps, and a tap off the land picks nothing and the picking goes on.
 * - **From the keyboard**, while a place is being picked: the arrow keys move the aim's diamond in steps of about `KEY_STEP_PX` on the
 *   screen (so the step in metres follows the zoom), in the directions the screen shows after a turn; Enter takes its point; Escape is
 *   the play screen's (it closes the list, which ends the picking).
 * - **Nothing hidden**: the point picked is handed on as it is; the adapter reads the player's view and the map's ground point, never the
 *   kind of land under the mist.
 * - **The camera is the player's**: `moveTo` moves it only when the play screen asks. The one exception is the closing (step 32b, as the
 *   published game's closing): `frameArk` puts the camera on the whole finished ark in the part of the map the closing leaves free, at the
 *   yaw the view has (it never turns it), once the map has drawn its first frame; nothing else moves it afterwards.
 */

/*
 * The types below are written out rather than taken from `src/render` and `src/ui/rt`, so that this file and its unit test stand
 * without the DOM; `MapView` and `RtMapPort` fit them, which the page (src/app/rt/page.ts) checks where it joins the three.
 */

/** A ground point the map hands on: millimetres, and its hex. */
interface GroundPoint {
  readonly point: RtPoint;
  readonly hex: number;
}

/** A short tap or click on the map (`MapView.onTap`). */
export interface RtMapTap {
  readonly x: number;
  readonly y: number;
  readonly touch: boolean;
  readonly ground: GroundPoint | null;
}

/** What the adapter needs of the map. The renderer's `MapView` has all of it; the unit tests hand in a fake. */
export interface RtMapSurface {
  setRtView(view: RtView, time: { readonly running: boolean; readonly speed: 1 | 2 | 4 }): void;
  followMemberMark(key: string | null): void;
  /** The figures as they are drawn now (millimetres); the renderer's `MapView` has it. A fake without it: the view's points are used. */
  rtFigures?(): readonly { readonly key: string; readonly x: number; readonly y: number }[];
  setZoneMark(zone: { readonly centre: RtPoint; readonly reachMm: number } | null): void;
  setAimMark(point: RtPoint | null): void;
  onTap(fn: (tap: RtMapTap) => void): () => void;
  /** The figure under a tap: on its body, or with a finger (`touch`) within the map's reach for a finger; the nearer of two. */
  figureAt(x: number, y: number, touch: boolean): string | null;
  pickPoint(clientX: number, clientY: number): GroundPoint | null;
  screenOfPoint(point: RtPoint): { readonly x: number; readonly y: number; readonly visible: boolean } | null;
  moveTo(hex: number, options?: { zoom?: number; instant?: boolean }): void;
  /** Notes where the camera stands and returns what puts it back at once (the renderer's `MapView` has it; a fake may leave it out). */
  holdCamera?(): () => void;
  /** Where a hex's middle is on the screen, CSS pixels of the container (the closing frames the ark with it). */
  screenOf(hex: number): { readonly x: number; readonly y: number; readonly visible: boolean } | null;
  /** Something covers the map: the player's input does not turn the view while held. */
  holdTurn(held: boolean): void;
  readonly yaw: number;
  readonly facingNorth: boolean;
  turnNorth(options?: { instant?: boolean }): void;
  onCameraChanged(fn: (info: { readonly yaw: number; readonly north: boolean }) => void): () => void;
}

/** What the adapter does with the map's container: moves it into a stage, marks a picking on it, measures it. */
export interface RtMapContainer {
  readonly isConnected: boolean;
  readonly parentElement: unknown;
  getClientRects(): { readonly length: number };
  getBoundingClientRect(): { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
  readonly classList: { add(name: string): void; remove(name: string): void };
}

/** The port the adapter makes: the play screen's `RtMapPort` (src/ui/rt/ctx.ts), with `mount` taking the stage the container goes into. */
export interface RtMapAdapterPort<C> {
  setView(view: RtView): void;
  markMember(member: MemberId | null): void;
  markZone(zone: { readonly point: RtPoint; readonly role: RtRoleId } | null): void;
  markAim(point: RtPoint | null): void;
  readonly canPick: boolean;
  pickPoint(options?: { readonly aimed?: (point: RtPoint) => void }): Promise<RtPoint | null>;
  cancelPick(): void;
  moveTo(point: RtPoint, options?: { readonly instant?: boolean }): void;
  /** "Show on the map" (decision 258): the member's figure as drawn now goes to the middle of the free part; the zoom and the yaw stay. */
  showMember(member: MemberId, free: (frame: ArkFrameRect) => FreeBox | null): void;
  /** The closing: the camera on the whole ark in the room `room` names (`RtMapPort.frameArk`); true once the map has drawn it. */
  frameArk(room: (frame: ArkFrameRect) => ArkRoom | null): Promise<boolean>;
  /** Something covers the map (a panel over the game, the closing, another screen): the player's input does not turn the view while held. */
  holdTurn(held: boolean): void;
  readonly yaw: number;
  readonly facingNorth: boolean;
  turnNorth(options?: { readonly instant?: boolean }): void;
  onCameraChanged(fn: (info: { readonly yaw: number; readonly north: boolean }) => void): () => void;
  onMemberTapped(fn: (member: MemberId) => void): () => void;
  coveredBy(test: () => boolean): () => void;
  mount(stage: { append(node: C): void }): void;
  dispose(): void;
}

/** What the adapter reads of the controller: the view, the clock and the two subscriptions that say something changed. */
export type RtMapController = Pick<RtController, 'view' | 'clock' | 'subscribe' | 'subscribeTime'>;

/** A key press as the adapter reads it (a `KeyboardEvent` has all of it). */
export interface RtMapKey {
  readonly key: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey?: boolean;
  /** What has the focus (a `KeyboardEvent`'s target): a field or a control whose own arrow keys mean something keeps them. */
  readonly target?: unknown;
  preventDefault(): void;
  stopPropagation(): void;
}

export interface RtMapAdapterDeps<C extends RtMapContainer> {
  readonly map: RtMapSurface;
  readonly controller: RtMapController;
  /** The map's container: moved into the play screen's stage when the screen mounts the port. */
  readonly container: C;
  /** Listens to every key press before anything else on the page sees it; returns the way to stop (the page's window, capturing). */
  readonly keys: (fn: (event: RtMapKey) => void) => () => void;
  /** Whether the map is on the screen now (not under another screen); a hidden map takes no key. */
  readonly shown?: () => boolean;
  /** A zone's reach for a role, millimetres (the simulation's, `rt.zoneReachOf`; a test may hand in its own). */
  readonly reach?: (role: RtRoleId) => number | null;
  /**
   * Whether the map has drawn its first frame, and how many it has drawn (the renderer's `data-map-ready` and `data-frames` on the
   * container). The closing waits for the first frame, since the map's opening view would take the camera back before it. Without it the
   * map counts as drawn.
   */
  readonly drawn?: () => { readonly ready: boolean; readonly frames: number };
  /** The address put the camera somewhere (`?hex=` or `?zoom=` with a fixture, for pictures): the closing leaves it there. */
  readonly keepCamera?: boolean;
  /** Runs a function later (the page's `setTimeout`; a test hands in its own). */
  readonly later?: (fn: () => void, ms: number) => void;
}

/** The map's container on the screen when the closing frames the ark: client pixels. */
export interface ArkFrameRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface RtMapAdapter<C> {
  /** The port the play screen is mounted with. */
  readonly port: RtMapAdapterPort<C>;
  /** Stops feeding the map and listening to it (the map itself is the page's). */
  dispose(): void;
}

/** How far one press of an arrow key moves the aim, CSS pixels on the screen. */
export const KEY_STEP_PX = 40;
/** The step in whole metres is held within these (millimetres). */
export const KEY_STEP_MIN_MM = 2_000;
export const KEY_STEP_MAX_MM = 200_000;

/**
 * The controls whose own arrow keys mean something: a field to type in, a list box, a slider, a select and their kin. While one has the
 * focus, the arrows are left to it, even during a picking.
 */
const ARROW_CONTROLS =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="listbox"], [role="slider"], [role="spinbutton"], [role="combobox"], [role="menu"], [role="menubar"], [role="radiogroup"], [role="tablist"], [role="tree"], [role="grid"]';

/** Whether the focused element keeps the arrow keys for itself (read structurally: the adapter has no DOM types). */
export function arrowsBelongTo(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false;
  const node = target as { readonly isContentEditable?: unknown; readonly closest?: unknown };
  if (node.isContentEditable === true) return true;
  return typeof node.closest === 'function' && (node.closest as (selector: string) => unknown).call(target, ARROW_CONTROLS) != null;
}

/** The keys that move the aim: how far up and right on the screen. */
const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] };

/**
 * Where an arrow key moves the aim: `up` and `right` (each -1, 0 or 1) on the screen of a view that faces `yaw` (0 north, a quarter
 * turn east), by `stepMm`, in whole millimetres. The map's y grows to the south: facing north, up is -y; facing east, up is +x.
 */
export function keyStep(from: RtPoint, up: number, right: number, yaw: number, stepMm: number): RtPoint {
  const ux = Math.sin(yaw);
  const uy = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const ry = Math.sin(yaw);
  return { x: Math.round(from.x + (up * ux + right * rx) * stepMm), y: Math.round(from.y + (up * uy + right * ry) * stepMm) };
}

/** The ground a step of `KEY_STEP_PX` covers at a point, in whole metres (millimetres), from how far 10 m to the screen's right appears there. */
export function stepAt(map: Pick<RtMapSurface, 'screenOfPoint'>, at: RtPoint, yaw: number): number {
  const probe = 10_000;
  const a = map.screenOfPoint(at);
  const b = map.screenOfPoint(keyStep(at, 0, 1, yaw, probe));
  const px = a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  const raw = px > 0.01 ? (KEY_STEP_PX * probe) / px : 10_000;
  return Math.min(KEY_STEP_MAX_MM, Math.max(KEY_STEP_MIN_MM, Math.round(raw / 1000) * 1000));
}

/** The map's land in millimetres: the aim from the keyboard stays within the outermost hexes' centres. */
function landBox(): { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const hex of getMap().hexes) {
    const c = rt.centreOf(hex.index);
    x0 = Math.min(x0, c.x);
    y0 = Math.min(y0, c.y);
    x1 = Math.max(x1, c.x);
    y1 = Math.max(y1, c.y);
  }
  return { x0, y0, x1, y1 };
}

export function rtMapAdapter<C extends RtMapContainer>(deps: RtMapAdapterDeps<C>): RtMapAdapter<C> {
  const { map, controller, container } = deps;
  const reach = deps.reach ?? ((role: RtRoleId) => rt.zoneReachOf(role));
  const shown = deps.shown ?? (() => container.isConnected && container.getClientRects().length > 0);

  // ---- Feeding the map: every change and every tick.
  const feed = (): void => {
    const view = controller.view();
    if (!view) return;
    const clock = controller.clock();
    map.setRtView(view, { running: clock.running, speed: clock.speed });
  };
  const stops: (() => void)[] = [controller.subscribe(feed), controller.subscribeTime(feed)];
  feed();

  // ---- The marks.
  /** The aim the play screen set (a list's entry), and the aim the keyboard moves while a place is picked (it goes first). */
  let screenAim: RtPoint | null = null;
  let keyAim: RtPoint | null = null;
  /** The zone the screen shows (its point), where the keyboard's aim starts when no entry aims. */
  let zoneShown: RtPoint | null = null;
  const showAim = (): void => map.setAimMark(keyAim ?? screenAim);

  // ---- Picking a place.
  let picking: { readonly resolve: (point: RtPoint | null) => void; readonly aimed?: (point: RtPoint) => void } | null = null;
  const endPick = (point: RtPoint | null): void => {
    const pick = picking;
    if (!pick) return;
    picking = null;
    keyAim = null;
    container.classList.remove('is-picking');
    showAim();
    pick.resolve(point);
  };

  // ---- Taps: a member, or the point being picked.
  const memberTapped = new Set<(member: MemberId) => void>();
  const isMember = (key: string): key is MemberId => controller.view()?.members.some((m) => m.id === key) ?? false;
  const onTap = (tap: RtMapTap): void => {
    if (picking) {
      // On the land its point; off the land nothing, and the picking goes on.
      if (tap.ground) endPick({ x: tap.ground.point.x, y: tap.ground.point.y });
      return;
    }
    const key = map.figureAt(tap.x, tap.y, tap.touch);
    // One of the Nephilim, or nobody within reach: nothing is chosen.
    if (key === null || !isMember(key)) return;
    for (const fn of memberTapped) fn(key);
  };
  stops.push(map.onTap(onTap));

  // ---- Keys while a place is picked: the arrows move the aim, Enter takes it, Escape ends it. Nothing else is taken here.
  /**
   * The play screen's own test for something over it (a panel over the game, the closing, another screen). While it holds, the map takes
   * no key: the panel's buttons keep Enter and the arrows. A picking stays under such a panel and goes on when it closes (the list that
   * started it and its line stay open under it too); only Escape ends it there as everywhere.
   */
  let covered: () => boolean = () => false;
  const box = landBox();
  const clampToLand = (p: RtPoint): RtPoint => ({ x: Math.min(box.x1, Math.max(box.x0, p.x)), y: Math.min(box.y1, Math.max(box.y0, p.y)) });
  /** Where the keyboard's aim starts: where the screen aims (a list's entry), else the zone shown, else the ground in the middle of the map, else home. */
  const startAim = (): RtPoint => {
    if (screenAim) return screenAim;
    if (zoneShown) return zoneShown;
    const r = container.getBoundingClientRect();
    const middle = r.width > 1 && r.height > 1 ? map.pickPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
    return middle ? { x: middle.point.x, y: middle.point.y } : rt.centreOf(getMap().home);
  };
  const onKey = (event: RtMapKey): void => {
    if (!picking || event.altKey || event.ctrlKey || event.metaKey) return;
    // Escape ends a picking in every case: with or without an aim, wherever the focus is, under a panel too. It is not taken: the screen
    // closes the list with it as before, and a panel over the screen does what Escape does there.
    if (event.key === 'Escape') {
      endPick(null);
      return;
    }
    if (!shown() || covered()) return;
    const arrow = ARROWS[event.key];
    if (arrow) {
      if (arrowsBelongTo(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      const from = keyAim ?? startAim();
      const next = keyAim === null ? from : clampToLand(keyStep(from, arrow[0], arrow[1], map.yaw, stepAt(map, from, map.yaw)));
      keyAim = next;
      showAim();
      picking.aimed?.(next);
      return;
    }
    // Enter takes the aim once an arrow has set one; before that, and in a field or a control of its own, it does what it does there.
    if (event.key === 'Enter' && keyAim && !arrowsBelongTo(event.target)) {
      event.preventDefault();
      event.stopPropagation();
      endPick(keyAim);
    }
  };
  stops.push(deps.keys(onKey));

  /** What the play screen subscribed to through the port: dropped when the screen lets the port go. */
  let screenStops: (() => void)[] = [];

  // ---- The closing frames the ark (step 32b).
  const drawn = deps.drawn ?? (() => ({ ready: true, frames: Infinity }));
  const later = deps.later ?? ((fn: () => void, ms: number) => void setTimeout(fn, ms));
  /** The framing under way: a newer one, or the port let go, ends an older one where it stands. */
  let framing = 0;
  const frameArk = (room: (frame: ArkFrameRect) => ArkRoom | null): Promise<boolean> => {
    const token = ++framing;
    return new Promise<boolean>((resolve) => {
      if (deps.keepCamera === true) {
        resolve(false);
        return;
      }
      // After the camera was put on the ark, the mark waits until the map has drawn a frame with it (a slow renderer can take seconds).
      const settle = (before: number, tries: number): void => {
        if (token !== framing) resolve(false);
        else if (drawn().frames > before || tries >= 1200) resolve(true);
        else later(() => settle(before, tries + 1), 50);
      };
      const attempt = (tries: number): void => {
        if (token !== framing) {
          resolve(false);
          return;
        }
        if (!drawn().ready && tries < 200) {
          later(() => attempt(tries + 1), 50);
          return;
        }
        const r = container.getBoundingClientRect();
        const rect = { left: r.left, top: r.top, width: r.width, height: r.height };
        const where = room(rect);
        // The panel it was to stand beside is gone: nothing is moved.
        if (where === null || rect.width < 1 || rect.height < 1) {
          resolve(false);
          return;
        }
        // As the published closing frames it; at the yaw the view has, where that does not hold the whole ark in a turned view, every place
        // is tried.
        const c = where.panel;
        const free = freeBeside(rect, where.top, c ? { left: c.left, top: c.top, height: c.bottom - c.top } : null);
        frameArkIn(map, rect, free, { search: where });
        settle(drawn().frames, 0);
      };
      attempt(0);
    });
  };

  const port: RtMapAdapterPort<C> = {
    // The adapter feeds the map on every change and tick itself; the screen's view would be a second path for the same view.
    setView: () => undefined,
    markMember: (member) => map.followMemberMark(member),
    markZone: (zone) => {
      const mm = zone ? reach(zone.role) : null;
      zoneShown = zone && mm !== null ? { x: zone.point.x, y: zone.point.y } : null;
      map.setZoneMark(zone && mm !== null ? { centre: { x: zone.point.x, y: zone.point.y }, reachMm: mm } : null);
    },
    markAim: (point) => {
      screenAim = point ? { x: point.x, y: point.y } : null;
      showAim();
    },
    canPick: true,
    pickPoint: (options) => {
      // A picking still under way gives way to the new one.
      endPick(null);
      container.classList.add('is-picking');
      return new Promise<RtPoint | null>((resolve) => {
        picking = { resolve, ...(options?.aimed ? { aimed: options.aimed } : {}) };
      });
    },
    cancelPick: () => endPick(null),
    moveTo: (point, options) => map.moveTo(rt.hexAt(point), options?.instant ? { instant: true } : {}),
    showMember: (member, free) => {
      // Where the figure is drawn now, or, with no figure drawn, where the view puts the member.
      const drawn = map.rtFigures?.().find((f) => f.key === member);
      const fromView = controller.view()?.members.find((m) => m.id === member)?.point;
      const at = drawn ? { x: drawn.x, y: drawn.y } : fromView ? { x: fromView.x, y: fromView.y } : null;
      const r = container.getBoundingClientRect();
      const box = free({ left: r.left, top: r.top, width: r.width, height: r.height });
      if (!at || !box || r.width < 1 || r.height < 1) return;
      showPointIn(map, getMap().hexes.length, (p) => rt.hexAt(p), at, box);
    },
    frameArk,
    holdTurn: (held) => map.holdTurn(held),
    get yaw() {
      return map.yaw;
    },
    get facingNorth() {
      return map.facingNorth;
    },
    turnNorth: (options) => map.turnNorth(options?.instant ? { instant: true } : {}),
    onCameraChanged: (fn) => {
      const stop = map.onCameraChanged((info) => fn({ yaw: info.yaw, north: info.north }));
      screenStops.push(stop);
      return stop;
    },
    onMemberTapped: (fn) => {
      memberTapped.add(fn);
      const stop = (): void => void memberTapped.delete(fn);
      screenStops.push(stop);
      return stop;
    },
    coveredBy: (test) => {
      covered = test;
      const stop = (): void => {
        if (covered === test) covered = () => false;
      };
      screenStops.push(stop);
      return stop;
    },
    mount: (stage) => {
      if (container.parentElement !== stage) stage.append(container);
    },
    // The play screen lets the port go (a new game makes a new play screen): its picking ends and its marks go; the map stays.
    dispose: () => {
      endPick(null);
      framing++;
      for (const stop of screenStops) stop();
      screenStops = [];
      memberTapped.clear();
      screenAim = null;
      zoneShown = null;
      showAim();
      map.setZoneMark(null);
      map.followMemberMark(null);
    },
  };

  return {
    port,
    dispose: () => {
      port.dispose();
      for (const stop of stops) stop();
    },
  };
}
