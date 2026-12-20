/**
 * The map, made only when the play screen is first seen (step 32c). The title of a freshly opened page stands without a map, as the
 * published turn-based page's does: no renderer, no WebGL context, no model or texture of the map is made while it stands, nor while the
 * notes, the credits or the options are opened from it. On a slow device the title is so ready about four times sooner (step 32c's
 * measurement). The map is made when the play screen first shows (a new game, "Continue", the earlier years, a fixture's address),
 * in the step after the screen said so, before anything is painted: what the player sees then is what the published page shows after
 * the click.
 *
 * Until it is made this port draws nothing and keeps what the play screen told it (the marks, whether the map is held, what the screen
 * listens to, the place it stands in), and hands all of it to the map's own port once it is made. A framing of the ark asked before that
 * waits for it: a map that does not exist is neither measured nor framed.
 */
import type { RtPoint } from '../../sim/index.ts';
import type { RtMapAdapterPort } from './map-port.ts';

/** The play screen's stage, as far as the port uses it (read structurally, as `map-port.ts` does: this module has no DOM types). */
type Stage<C> = Parameters<RtMapAdapterPort<C>['mount']>[0];
type ArkRoomOf<C> = Parameters<RtMapAdapterPort<C>['frameArk']>[0];

export interface LaterMapDeps<C> {
  /** Makes the map and returns its port: called once, when the play screen is first seen. */
  readonly make: () => RtMapAdapterPort<C>;
  /** Puts the map's container (empty until the map is made) into the play screen's stage. */
  readonly place: (stage: Stage<C>) => void;
  /** The view's yaw before the map is made (the address's `yaw=`, else north), for the compass. */
  readonly yaw: number;
  /** Whether that yaw faces north. */
  readonly facingNorth: boolean;
  /** Whether the map that was made shows whole (its marks, read by the page); a map that is made and has no way to say counts as whole. */
  readonly whole?: () => boolean;
  /** Runs a function after the step that is running (the shell builds a screen and hides it in one step); `queueMicrotask` by default. */
  readonly later?: (fn: () => void) => void;
}

/** The play screen's `RtMapPort` (src/ui/rt/ctx.ts), with `visible` (step 32c). */
export interface LaterMapPort<C> extends RtMapAdapterPort<C> {
  visible(shown: boolean): void;
  /** Whether the map has been made (for the tests). */
  made(): boolean;
  /** Whether the map shows whole (step 33): false until it is made, then what the page says of its marks. */
  whole(): boolean;
}

interface Listening<C> {
  /** Attaches to the map's port; `late`: the map was made after the screen began to listen. */
  readonly attach: (port: RtMapAdapterPort<C>, late: boolean) => (() => void) | undefined;
  stop: (() => void) | undefined;
  gone: boolean;
}

export function laterMapPort<C>(deps: LaterMapDeps<C>): LaterMapPort<C> {
  const later = deps.later ?? ((fn: () => void) => queueMicrotask(fn));
  let real: RtMapAdapterPort<C> | null = null;
  let visible = false;
  let asked = false;
  let stage: Stage<C> | null = null;
  // What the play screen told the port before the map was made (undefined: nothing told).
  let member: Parameters<RtMapAdapterPort<C>['markMember']>[0] | undefined;
  let zone: Parameters<RtMapAdapterPort<C>['markZone']>[0] | undefined;
  let aim: RtPoint | null | undefined;
  let held: boolean | undefined;
  let listening: Listening<C>[] = [];
  let framing: { readonly room: ArkRoomOf<C>; readonly resolve: (framed: boolean) => void } | null = null;

  const make = (): RtMapAdapterPort<C> => {
    if (real) return real;
    const port = deps.make();
    real = port;
    if (stage) port.mount(stage);
    if (held !== undefined) port.holdTurn(held);
    if (member !== undefined) port.markMember(member);
    if (zone !== undefined) port.markZone(zone);
    if (aim !== undefined) port.markAim(aim);
    for (const entry of listening) if (!entry.gone) entry.stop = entry.attach(port, true);
    listening = [];
    const waiting = framing;
    framing = null;
    if (waiting) void port.frameArk(waiting.room).then(waiting.resolve);
    return port;
  };

  /** A listener of the play screen: attached to the map's port at once when it is made, else once it is. */
  const listen = (attach: Listening<C>['attach']): (() => void) => {
    if (real) return attach(real, false) ?? (() => undefined);
    const entry: Listening<C> = { attach, stop: undefined, gone: false };
    listening.push(entry);
    return () => {
      entry.gone = true;
      entry.stop?.();
    };
  };

  return {
    made: () => real !== null,
    whole: () => real !== null && (deps.whole?.() ?? true),
    visible: (shown) => {
      visible = shown;
      if (!shown || real || asked) return;
      asked = true;
      later(() => {
        asked = false;
        if (visible && !real) make();
      });
    },
    mount: (where) => {
      stage = where;
      deps.place(where);
      real?.mount(where);
    },
    setView: (view) => real?.setView(view),
    markMember: (next) => {
      if (real) real.markMember(next);
      else member = next;
    },
    markZone: (next) => {
      if (real) real.markZone(next);
      else zone = next;
    },
    markAim: (next) => {
      if (real) real.markAim(next);
      else aim = next;
    },
    canPick: true,
    // Picking, moving and turning come from the player on a screen that shows, so the map is there; were it not, it is made for them.
    pickPoint: (options) => make().pickPoint(options),
    cancelPick: () => real?.cancelPick(),
    moveTo: (point, options) => make().moveTo(point, options),
    showMember: (member, free) => make().showMember(member, free),
    turnNorth: (options) => make().turnNorth(options),
    frameArk: (room) => {
      if (real) return real.frameArk(room);
      // A newer framing takes the place of one still waiting, which ends where it stands (as the map's own does).
      framing?.resolve(false);
      return new Promise<boolean>((resolve) => {
        framing = { room, resolve };
      });
    },
    holdTurn: (next) => {
      if (real) real.holdTurn(next);
      else held = next;
    },
    get yaw() {
      return real ? real.yaw : deps.yaw;
    },
    get facingNorth() {
      return real ? real.facingNorth : deps.facingNorth;
    },
    onCameraChanged: (fn) =>
      listen((port, late) => {
        const stop = port.onCameraChanged(fn);
        // Attached as the map is made: the compass hears the view the map starts with.
        if (late) fn({ yaw: port.yaw, north: port.facingNorth });
        return stop;
      }),
    onMemberTapped: (fn) => listen((port) => port.onMemberTapped(fn)),
    coveredBy: (test) => listen((port) => port.coveredBy(test)),
    dispose: () => {
      if (real) {
        real.dispose();
        return;
      }
      // The play screen lets the port go before the map was made: what it told and listened to goes with it.
      member = undefined;
      zone = undefined;
      aim = undefined;
      held = undefined;
      for (const entry of listening) entry.gone = true;
      listening = [];
      framing?.resolve(false);
      framing = null;
    },
  };
}
