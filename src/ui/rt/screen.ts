/**
 * The play screen of the game in real time (docs/rtwp-plan.md section 6), without the map: the strip, the family, a member's panel or
 * the drawer, the notices, the time bar, and the panels that stand while the game is paused for them. Built once: `subscribe` (anything
 * but time changed) updates each part from its inputs, `subscribeTime` changes only the texts and attributes that time drives, so that
 * the focus, a scrolled card and an open list survive every tick. The interface keeps no game of its own: it reads the controller and
 * sends actions to it.
 */
import { RT_CONTROLLER_REFUSALS } from '../../app/rt-interface.ts';
import type { Pause, RtController, RtControllerAction, RtControllerRefusal, ShortSound, TickedEvent } from '../../app/rt-interface.ts';
import { t } from '../../i18n/index.ts';
import { rtActRefusalKey } from '../../i18n/rt-keys.ts';
import type { RtRefusalTable } from '../../i18n/rt-keys.ts';
import { regionInKey, seasonKey } from '../../i18n/keys.ts';
import type { MemberId, RegionId, RtView, SectionId } from '../../sim/index.ts';
import { h, redraw } from '../dom.ts';
import { layoutFor } from '../play/logic.ts';
import type { Layout } from '../play/logic.ts';
import { createCompass } from '../play/compass.ts';
import { noMap } from './ctx.ts';
import type { RtCtx, RtMapPort, RtUiState } from './ctx.ts';
import { buildDrawer, drawerKey } from './drawer.ts';
import { rtControllerRefusalKey, said, say } from './keys.ts';
import type { Said } from './keys.ts';
import { foodLines, foodNotice, seasonId } from './food.ts';
import { eventLine, pauseLine } from './logic.ts';
import { MAP_FREE_GRID_PX, MAP_FREE_SETTLE_MS, mapFreeEnough, mapFreeOf } from './map-free.ts';
import { buildMemberPanel, memberPanelKey } from './member.ts';
import { buildNotices, eventNoticeId, eventNotices, EVENT_NOTICES } from './notices.ts';
import type { NoticeAction, NoticeModel } from './notices.ts';
import { buildPanel, failureId, panelFor, panelKey, pauseId, syncPanelTime } from './panels.ts';
import { buildRoster } from './roster.ts';
import { buildSide } from './side.ts';
import { orderStroke, panelTexts } from './sound.ts';
import { buildStrip } from './strip.ts';
import { freeAmong } from '../frame-point.ts';
import { stayLines } from './stay.ts';
import { buildTimeBar } from './timebar.ts';
import type { RtScreenName } from './shell-logic.ts';

export interface RtScreenDeps {
  readonly controller: RtController;
  /** The map behind the interface (step 29b); without it, a screen with an empty stage. */
  readonly map?: RtMapPort;
  /** The window's size, for the layout (tests give their own). */
  readonly size?: () => { readonly width: number; readonly height: number };
  /** Opens another screen over this one (the shell, `shell.ts`): the strip's round buttons, a notice's way to the design or the skills. */
  readonly openScreen?: (screen: RtScreenName, section?: SectionId) => void;
  /** Called after every update of the screen (the shell tells the sound what stands now). */
  readonly onUpdate?: () => void;
  /** A short sound for something that happened here (the stroke for an order taken). */
  readonly sound?: (id: ShortSound) => void;
  /** Whether `openScreen` would show that screen now (the shell's table); a button that opens a screen stands only while it would. */
  readonly canOpen?: (screen: RtScreenName) => boolean;
}

export interface RtScreen {
  /** The screen's root (`main.play-screen`). */
  readonly root: HTMLElement;
  /** Draws again: every part is built anew in the language now (after the language changed); what is open stays open. */
  refresh(): void;
  /** Shows the screen and takes its keys (true), or hides it under another screen (false): it stays alive with what was open. */
  setActive(active: boolean): void;
  /** The closing's panels stand over the screen (`data-closing`): the stage stays and the interface steps back (play.css). */
  setClosing(closing: boolean): void;
  /**
   * Puts the camera on the whole finished ark in the part of the map that `panel` (the closing's) leaves free, or below the strip without
   * one (step 32b, as the published game's closing), at the yaw the view has. `data-ark-framed` is "0" until the map has drawn it, then "1".
   */
  frameArk(panel: HTMLElement | null): void;
  /** The content ids of the texts its panel shows now, for the sound (`sound.ts`). */
  texts(): readonly string[];
  /**
   * Says the pauses that stand again to the screen reader (step 33): forgets the pauses said so far and says those that hold now. The shell
   * calls it when a play screen made while the title waited for the map can be reached, since the line it queued as it was made went into
   * a region that was out of reach.
   */
  sayPauses(): void;
  dispose(): void;
}

/** Which table a simulation action's refusal is read in. */
function refusalTable(action: RtControllerAction): RtRefusalTable | null {
  switch (action.type) {
    case 'set_role':
    case 'set_zone':
      return 'role';
    case 'order':
      return 'order';
    case 'recall':
      return 'recall';
    case 'talk':
    case 'comfort':
    case 'set_worship':
    case 'set_rest':
      return 'routine';
    case 'set_focus':
      return 'focus';
    case 'set_design':
      return 'design';
    default:
      return null;
  }
}

/** A refusal in words: the controller's own, or the simulation's, read in the table of the action that was refused. */
export function refusalText(action: RtControllerAction, reason: string): Said {
  if ((RT_CONTROLLER_REFUSALS as readonly string[]).includes(reason)) return said(rtControllerRefusalKey(reason as RtControllerRefusal));
  const table = refusalTable(action);
  return said(table ? rtActRefusalKey(table, reason) : 'ui.controller_refusal.internal');
}

/** Whether a field to type in takes every key (the screen has none today). */
function textTakes(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select') !== null);
}

/** Whether a key press belongs to the control that has the focus (a button takes Space, a field takes digits). */
function controlTakes(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (textTakes(target)) return true;
  if (key === ' ') return target.closest('button, a[href], summary, [role="button"], [role="switch"], [role="checkbox"]') !== null;
  return false;
}

/** Resolves after `n` animation frames (a timer where the document draws none). */
function afterNextFrames(n: number): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      setTimeout(resolve, 0);
      return;
    }
    const step = (left: number): void => {
      if (left <= 0) resolve();
      else requestAnimationFrame(() => step(left - 1));
    };
    step(n);
  });
}

export function mountRtScreen(host: HTMLElement, deps: RtScreenDeps): RtScreen {
  const { controller } = deps;
  const map = deps.map ?? noMap();
  const size = deps.size ?? (() => ({ width: window.innerWidth, height: window.innerHeight }));

  const root = h('main', 'screen map-screen play-screen rt-play');
  const stage = h('div', 'rt-stage');
  // The stage is not hidden from assistive technology: the map in it is a named group (`nameMap`), and what the canvas draws is told by the
  // interface's own parts.
  const hud = h('div', 'hud rt-hud');
  const overlay = h('div', 'overlay rt-overlay');
  overlay.hidden = true;
  const dialog = h('div', 'dialog');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'rt-panel-title');
  overlay.append(dialog);
  // What paused the game, that it runs again, and what every notice says when it comes, said politely; never that time passes.
  const live = h('div', 'visually-hidden');
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  live.dataset['live'] = 'rt';
  root.append(stage, hud, overlay, live);
  host.append(root);
  // The map lies in the stage, under the interface (step 29b); the compass stands over it, as the view turns wherever the player moves
  // and zooms the map (decision 162). It is the interface's last part, and lies under every other one (rt.css). A screen with no map
  // (`noMap`) has none.
  map.mount?.(stage);
  const compass = deps.map ? createCompass(map) : null;

  const ui: RtUiState = {
    side: null,
    popover: null,
    question: null,
    refusal: null,
    opened: new Set(),
    failureSeen: null,
    closed: new Set(),
    dismissed: new Set(),
    foodDismissed: null,
    foodDismissedAt: 0,
    events: controller.seasonEvents().running.filter((e) => EVENT_NOTICES.has(e.event.id)),
    commissionStep: 0,
    reading: null,
    lastMember: null,
  };
  let layout: Layout = 'full';
  /** What had the focus when something opened, innermost last. */
  const openers: string[] = [];

  const focusOf = (): string | undefined => (document.activeElement instanceof HTMLElement && root.contains(document.activeElement) ? document.activeElement.dataset['focus'] : undefined);
  const focusOn = (name: string | undefined): boolean => {
    if (!name) return false;
    const node = root.querySelector<HTMLElement>(`[data-focus="${CSS.escape(name)}"]`);
    if (!node || node.closest('[hidden]')) return false;
    node.focus({ preventScroll: true });
    return true;
  };

  /** True while `ctx.open` draws what it opened: a panel it opens has its opener pushed already. */
  let openingFromCtx = false;
  /** The list of places that stood at the last full update: whatever closes it ends a picking on the map that it started (step 29b). */
  let listShown = '';

  const stay = stayLines(controller);
  const ctx: RtCtx = {
    host: controller,
    stay,
    map,
    ui,
    layout: () => layout,
    refresh: () => update(true),
    act: async (action) => {
      const before = controller.view();
      const result = await controller.dispatch(action);
      // The stroke for an order: a role, a zone or a direct order that was taken and is new (none for one refused or taken back).
      if (result.ok && orderStroke(action, before)) deps.sound?.('sound.order_given');
      if (!result.ok) {
        ui.refusal = refusalText(action, result.reason);
        spokenRefusal = say(ui.refusal);
        announce(spokenRefusal, 'refusal');
      } else if (action.type === 'return_to') {
        announceWhere();
      }
      update(true);
      return result.ok;
    },
    announce: (text) => announce(text, 'state'),
    open: (change) => {
      const sideBefore = JSON.stringify(ui.side);
      openers.push(focusOf() ?? '');
      change();
      // A panel that this opens (a question, a text) takes this opener as its own: it gives the focus back to it when it closes.
      openingFromCtx = true;
      update(true);
      openingFromCtx = false;
      if (JSON.stringify(ui.side) !== sideBefore && ui.side) focusOn(ui.side.kind === 'member' && ui.side.list ? 'list-title' : 'side-title');
    },
    openScreen: (screen, section) => deps.openScreen?.(screen, section),
    // "Show on the map" (decision 258): the part of the map that the strip, the family, the open panel, the notices and the time bar leave free (the compass is small and stays over the map: it is not counted).
    showMember: (member) =>
      map.showMember?.(member, (frame) => {
        const covers = [head.getBoundingClientRect(), roster.node.getBoundingClientRect(), side.node.getBoundingClientRect(), notices.node.getBoundingClientRect(), timebar.node.getBoundingClientRect()].map((r) => ({
          left: r.left - frame.left,
          top: r.top - frame.top,
          right: r.right - frame.left,
          bottom: r.bottom - frame.top,
        }));
        return freeAmong(frame, covers, 0);
      }),
    close: (change) => {
      change();
      update(true);
      const back = openers.pop();
      if (!focusOn(back)) {
        if (ui.side?.kind === 'member') focusOn(`member:${ui.side.member}`);
        else focusOn('time-toggle');
      }
    },
  };

  /** The parts, built once, and built again only when the language changed (`refresh`). */
  function buildParts() {
    const strip = buildStrip(ctx);
    const roster = buildRoster(ctx, () => (ui.side?.kind === 'drawer' ? ctx.close(() => (ui.side = null)) : ctx.open(() => (ui.side = { kind: 'drawer' }))));
    const notices = buildNotices(ctx, onNotice);
    const side = buildSide(ctx, {
      key: (view) => (ui.side === null ? '' : ui.side.kind === 'drawer' ? drawerKey(view) : memberPanelKey(ctx, view, ui.side.member, ui.side.list)),
      build: (view) => (ui.side === null ? null : ui.side.kind === 'drawer' ? buildDrawer(ctx, view) : buildMemberPanel(ctx, view, ui.side.member, ui.side.list)),
      alerts: notices.sideAlerts,
    });
    const timebar = buildTimeBar(ctx);
    const head = h('div', 'hud-head rt-head');
    head.append(strip.node);
    const dock = h('div', 'rt-dock');
    dock.append(roster.node, side.node);
    // In the order of the screen: the strip, the family and the side card, the notices at the right edge, the time bar, the compass.
    hud.replaceChildren(head, dock, notices.node, timebar.node, ...(compass ? [compass.node] : []));
    return { strip, roster, notices, side, timebar, head };
  }
  let { strip, roster, notices, side, timebar, head } = buildParts();

  function onNotice(notice: NoticeModel, action: NoticeAction): void {
    switch (action.kind) {
      case 'recall':
        void ctx.act({ type: 'recall', region: action.region });
        return;
      case 'member':
        ctx.open(() => {
          ui.side = { kind: 'member', member: action.member, list: null };
          ui.lastMember = action.member;
        });
        return;
      case 'read':
        ui.opened.add(notice.id);
        ctx.open(() => (ui.reading = action.event));
        return;
      case 'smith': {
        // The set the event names, and no other: a second set costs more food.
        const member: MemberId = ui.lastMember ?? 'noah';
        ctx.open(() => (ui.side = { kind: 'member', member, list: { kind: 'order', order: 'visit_smith', sets: [action.set] } }));
        return;
      }
      case 'open':
        deps.openScreen?.(action.screen, action.section);
        return;
      case 'carried_pause':
        void ctx.act({ type: 'set_option', option: 'pause_at_season_end', on: !controller.options().pause_at_season_end });
        return;
      case 'dismiss':
        if (notice.kind === 'carried') void ctx.act({ type: 'dismiss', notice: 'carried_over' });
        else if (notice.kind === 'food') {
          const now = controller.view();
          if (now) {
            ui.foodDismissed = seasonId(now);
            ui.foodDismissedAt = now.tick;
          }
        } else ui.dismissed.add(notice.id);
        update(true);
        focusOn('time-toggle');
        return;
    }
  }

  // ---- The panel over the screen.
  let panelShown = '';
  /** The content ids of the texts the panel shows (`panelTexts`), set when the panel changes. */
  let shownTexts: readonly string[] = [];
  let panelEscape: (() => void) | null = null;
  function renderPanel(): void {
    const reading = ui.reading;
    const clock = controller.clock();
    const held = controller.failure();
    const panel = panelFor(clock, held, ui.question, reading, ui.closed, ui.failureSeen);
    const key = panelKey(panel, ui.commissionStep);
    if (key === panelShown) return;
    const opening = panelShown === '' && key !== '';
    const closing = panelShown !== '' && key === '';
    panelShown = key;
    shownTexts = panelTexts(panel, ui.commissionStep);
    root.dataset['panel'] = panel?.kind ?? '';
    if (!panel) {
      overlay.hidden = true;
      dialog.replaceChildren();
      delete dialog.dataset['kind'];
      hud.inert = false;
      panelEscape = null;
      if (closing) {
        const back = openers.pop();
        // The map is a tab stop again now that the panel is gone: in step before the focus goes back to it.
        holdMap();
        if (!focusOn(back)) focusOn('time-toggle');
      }
      return;
    }
    if (opening && !openingFromCtx) openers.push(focusOf() ?? '');
    const done = (): void => {
      if (panel.kind === 'failure') {
        // Staying where the game went back to: the failure stays held, the game paused, until the player resumes it. For a design that
        // does not match, the way on is the design itself, open at the section that must be corrected.
        ui.failureSeen = failureId(panel.held, clock);
        announceWhere();
        const section = panel.held.failure.id === 'design_mismatch' ? (panel.held.failure.params['section'] as SectionId | undefined) : undefined;
        if (section !== undefined && deps.openScreen && (deps.canOpen?.('design') ?? true)) {
          update(true);
          deps.openScreen('design', section);
          return;
        }
      } else if (panel.kind === 'question') ui.question = null;
      else if (panel.kind === 'reading') ui.reading = null;
      else if (panel.kind === 'commission' || panel.kind === 'event' || panel.kind === 'season') ui.closed.add(pauseId(panel.pause));
      update(true);
    };
    let focus = '';
    redraw(dialog, () => {
      const parts = buildPanel(ctx, panel, done);
      focus = parts.focus;
      panelEscape = parts.escape;
      return parts.nodes;
    });
    dialog.dataset['kind'] = panel.kind;
    overlay.hidden = false;
    hud.inert = true;
    focusOn(focus);
  }

  // ---- Saying what paused the game, what came and that it runs again. What comes in one moment is said together, in order: what
  // happened (an event, the alert) before the pause it caused.
  type Spoken = 'event' | 'refusal' | 'pause' | 'state';
  const ORDER: Readonly<Record<Spoken, number>> = { event: 0, refusal: 1, pause: 2, state: 3 };
  let pending: { readonly text: string; readonly kind: Spoken }[] = [];
  /** The words of the refusal last said, while it stands. */
  let spokenRefusal: string | null = null;
  function announce(text: string, kind: Spoken): void {
    if (pending.length === 0) {
      queueMicrotask(() => {
        const lines = [...pending].sort((a, b) => ORDER[a.kind] - ORDER[b.kind]).map((entry) => entry.text);
        pending = [];
        // A new text in the region is read out; the same text twice is set again (emptied first) so that it is read again.
        live.textContent = '';
        queueMicrotask(() => (live.textContent = lines.join('\n')));
      });
    }
    pending.push({ text, kind });
  }
  function announceWhere(): void {
    const view = controller.view();
    if (view) announce(t('ui.rt.failure.now_at', { year: view.year, season: t(seasonKey(view.season)) }), 'state');
  }
  /** The pauses said so far, while the game stands; a pause that comes again after time ran is said again. */
  let spokenPauses = new Set<string>();
  let wasRunning = controller.clock().running;
  function announceClock(): void {
    const clock = controller.clock();
    if (clock.running) {
      if (!wasRunning) announce(t('ui.rt.live.resumed'), 'state');
      spokenPauses = new Set();
    } else {
      for (const pause of clock.pausedBy) {
        const id = pauseId(pause);
        if (spokenPauses.has(id)) continue;
        spokenPauses.add(id);
        announce(say(pauseLine(pause)), 'pause');
      }
    }
    wasRunning = clock.running;
  }

  /** The id of the notice that holds the focus, if one does. */
  function focusedNotice(): string | null {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !notices.node.contains(active)) return null;
    return active.closest<HTMLElement>('[data-notice]')?.dataset['notice'] ?? null;
  }

  /** Whether the notice for food that will not last stood at the last update: a screen reader hears it once when it comes, not on every refresh. */
  let foodStood = false;
  function noticeInputs(view: RtView) {
    if (view.focus !== null) ui.dismissed.delete('focus');
    // The notice for food that will not last: the dismissal is forgotten as `foodNotice` says, and the notice is said when it comes.
    const food = foodNotice(view, ui.foodDismissed);
    ui.foodDismissed = food.dismissed;
    if (food.stands && !foodStood) for (const line of foodLines(view.food)) announce(say(line), 'event');
    foodStood = food.stands;
    const held = controller.failure();
    const inputs = {
      view,
      carried: controller.rtNotice() === 'carried_over',
      carriedPause: controller.options().pause_at_season_end,
      events: ui.events,
      dismissed: ui.dismissed,
      foodDismissed: ui.foodDismissed,
      failureSeen: held && ui.failureSeen === failureId(held, controller.clock()) ? held : null,
      focused: focusedNotice(),
      opened: ui.opened,
      ...(deps.canOpen ? { opens: deps.canOpen } : {}),
    };
    // What no longer stands is forgotten: the list of events stays as long as the notices it holds.
    const standing = new Set(eventNotices(view, ui.events, ui.dismissed, inputs.focused, ui.opened).map(eventNoticeId));
    ui.events = ui.events.filter((e) => standing.has(eventNoticeId(e)));
    return { ...inputs, events: ui.events };
  }

  /** The last tick shown: when the game goes back (a failure, a return to an earlier point), what the interface keeps of later goes. */
  let lastTick = -1;
  /**
   * The pause that began the game shown: a new game's start, a load, a carried-over game. The controller makes a new one each time it
   * begins to play a game, and keeps that same one while it stands (`pausedBy` keeps its entries until the player resumes): another one is
   * another game, also at the same tick and with the same name (a second load of the same save, a new game while the first one's start
   * stands). This is the one sign the controller gives of another game; it gives no campaign's name and no count of loads.
   */
  let begunBy: Pause | null = null;
  const BEGINS: ReadonlySet<string> = new Set(['start', 'loaded', 'carried_over']);
  /**
   * What the interface keeps by a name that can come again: the texts opened, the notices dismissed and the pauses whose panels were closed
   * (each named with its tick), the failure seen, how far the commission was read, the events a notice tells, a text being read and a
   * question. A notice or a pause that comes again comes with the same name, and must not stay hidden:
   * - another game drops all of it;
   * - when the game goes back to tick T, what lies after T goes (a dismissal of the food notice too): an event is named by the tick it was told in, the tick that leads from
   *   it to the next, so one told at T or later comes again; a pause is named by the tick after it, so one at T came before T and does
   *   not come again. What lies before T stays, unopened notices too.
   * (The failure seen goes once no failure is held: `update`.)
   */
  function forgetTheFuture(tick: number): void {
    const begun = controller.clock().pausedBy.find((pause) => BEGINS.has(pause.cause)) ?? null;
    // Another game: a beginning that was not standing at the last update (the first update of the screen excepted).
    const another = begun !== null && begun !== begunBy && lastTick >= 0;
    begunBy = begun;
    if (another) {
      ui.events = [];
      ui.opened.clear();
      ui.closed.clear();
      ui.dismissed.clear();
      ui.foodDismissed = null;
      foodStood = false;
      ui.failureSeen = null;
      ui.commissionStep = 0;
      ui.reading = null;
      ui.question = null;
      ui.refusal = null;
      spokenPauses = new Set();
      stay.forget();
      return;
    }
    if (tick >= lastTick) return;
    // A name holds its tick second: `event:<tick>:...` for a notice, `<cause>:<tick>:...` for a pause.
    const at = (name: string): number => Number(name.split(':')[1]);
    const eventLater = (name: string): boolean => name.startsWith('event:') && at(name) >= tick;
    ui.events = ui.events.filter((e) => e.tick < tick);
    // A dismissal of the food notice made at this tick or later lies in what the game has gone back over: the notice stands again.
    if (ui.foodDismissed !== null && ui.foodDismissedAt >= tick) ui.foodDismissed = null;
    if (ui.reading && ui.reading.tick >= tick) ui.reading = null;
    for (const name of [...ui.opened]) if (eventLater(name)) ui.opened.delete(name);
    for (const name of [...ui.dismissed]) if (eventLater(name)) ui.dismissed.delete(name);
    for (const name of [...ui.closed]) if (at(name) > tick) ui.closed.delete(name);
  }
  function update(full: boolean): void {
    const view = controller.view();
    if (!view) return;
    forgetTheFuture(view.tick);
    lastTick = view.tick;
    // A failure is seen only while it stands: once time ran again (or the game went back, or another came), the same failure that comes
    // again at the same tick, with the same name, shows its panel again (rules section 13).
    if (!controller.failure()) ui.failureSeen = null;
    const nextLayout = layoutFor(size().width, size().height);
    if (nextLayout !== layout) {
      layout = nextLayout;
      root.dataset['layout'] = layout;
      fitUnderStrip();
    }
    map.setView(view);
    if (full && ui.side?.kind === 'member') map.markMember(ui.side.member);
    else if (full) map.markMember(null);
    if (full) {
      // A list that closes, by whatever way (its own buttons, Escape, another tile, the drawer, a notice), ends a picking it started.
      const list = ui.side?.kind === 'member' && ui.side.list ? JSON.stringify([ui.side.member, ui.side.list]) : '';
      if (listShown !== '' && list !== listShown) {
        map.cancelPick();
        // Its marks go with it (a list that opens sets its own).
        map.markAim(null);
        map.markZone(null);
      }
      listShown = list;
    }
    // The member whose panel was opened last, by whatever way (a tile, a notice, the keyboard, a list): the worn tools' notice opens
    // the smith's errand for them (the event names no member).
    if (ui.side?.kind === 'member') ui.lastMember = ui.side.member;
    root.dataset['side'] = ui.side?.kind ?? '';
    root.dataset['popover'] = String(ui.popover !== null);
    root.dataset['tick'] = String(view.tick);
    // Once the ark is complete and only looked at, the strip keeps the way back to the closing, the notes and the menu (rt.css).
    root.dataset['complete'] = String(view.complete);
    nameMap(view.complete);
    strip.update(view);
    timebar.update(view);
    roster.update(view);
    side.update(view, full);
    notices.update(noticeInputs(view), ui.refusal);
    // A refusal taken away takes its words out of the live region with it, as on the turn page: the region holds no refusal that no longer stands.
    if (ui.refusal === null && spokenRefusal !== null) {
      if (live.textContent === spokenRefusal) live.textContent = '';
      spokenRefusal = null;
    }
    renderPanel();
    // Under a panel, the closing or another screen the map is a picture behind something: the player's input does not turn it.
    holdMap();
    // A panel that holds the game closes the strip's cards: under it one would look pressable and take no click (step 29c).
    if (panelShown !== '' && ui.popover !== null) {
      ui.popover = null;
      root.dataset['popover'] = 'false';
      strip.update(view);
    }
    if (panelShown !== '') syncPanelTime(dialog, controller.clock());
    if (full) announceClock();
    if (full) measureMapFree(false);
    stay.update(view);
    deps.onUpdate?.();
  }

  /**
   * The map's name and role (step 32b), on the map's container, the stage's one child. The map is a tab stop while it is free (`syncMapStop`): its
   * keys are the renderer's input on the window, which rests while a button has the focus. The name tells the keys of the state it is in: in play
   * the arrows move the view or, while a place is being chosen, that place; at "Look at the ark" they move the view only.
   */
  function nameMap(looking: boolean): void {
    const node = stage.firstElementChild;
    if (!node) return;
    syncMapStop(node);
    if (node.getAttribute('role') !== 'group') node.setAttribute('role', 'group');
    const label = t(looking ? 'ui.map.label_look' : 'ui.rt.map.label');
    if (node.getAttribute('aria-label') !== label) node.setAttribute('aria-label', label);
  }

  /** The map is a tab stop while it is free, so that a keyboard player can reach the renderer's keys (they rest while a button has the focus). */
  function syncMapStop(node: Element): void {
    if (covered()) {
      if (node.hasAttribute('tabindex')) node.removeAttribute('tabindex');
      if (node.getAttribute('data-focus') === 'map') node.removeAttribute('data-focus');
    } else {
      if (node.getAttribute('tabindex') !== '0') node.setAttribute('tabindex', '0');
      if (node.getAttribute('data-focus') !== 'map') node.setAttribute('data-focus', 'map');
    }
  }

  /** What covers the map changed: the port holds the turn, and the container is a tab stop or is not. */
  function holdMap(): void {
    map.holdTurn(covered());
    const node = stage.firstElementChild;
    if (node) syncMapStop(node);
  }

  /** Something covers the screen: another screen, the closing, or a panel over the game. The map takes no tap and no key under it. */
  function covered(): boolean {
    return !active || underClosing || panelShown !== '';
  }

  // ---- Whether the map is free beside an open list of places (step 29b, map-free.ts): measured when such a list opens and when the
  // window changes, never while something covers the screen. Where it is not, the list offers no choosing on the map (rt.css), and a
  // picking under way ends.
  let freeMeasured = '';
  function measureMapFree(again: boolean): void {
    const open = ui.side?.kind === 'member' ? ui.side.list : null;
    if (!map.canPick || !open || (open.kind !== 'role' && open.order !== 'explore')) {
      freeMeasured = '';
      delete root.dataset['mapFree'];
      delete root.dataset['mapFreeSide'];
      delete root.dataset['mapFreeShare'];
      return;
    }
    if (typeof document.elementFromPoint !== 'function') return;
    // Under a panel nothing is measured (it covers the map): a change asked for then is measured once the panel has gone.
    if (covered()) {
      if (again) freeMeasured = '';
      return;
    }
    // Once for each list that opens; again when the window changes (`onResize`) or the language does (`refresh`).
    if (!again && listShown === freeMeasured) return;
    freeMeasured = listShown;
    // Measured with the list as it is drawn with its button, so that the answer does not depend on the one before.
    const was = root.dataset['mapFree'];
    delete root.dataset['mapFree'];
    const box = stage.getBoundingClientRect();
    const cell = MAP_FREE_GRID_PX;
    const cols = Math.floor(box.width / cell);
    const rows = Math.floor(box.height / cell);
    const free: boolean[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const hit = document.elementFromPoint(box.left + (c + 0.5) * cell, box.top + (r + 0.5) * cell);
        free.push(hit !== null && hit !== stage && stage.contains(hit));
      }
    }
    const measured = mapFreeOf(free, cols, rows, cell);
    const enough = mapFreeEnough(measured);
    root.dataset['mapFree'] = enough ? '1' : '0';
    // What was measured, for tests and reports: the side of the largest free square and the share free.
    root.dataset['mapFreeSide'] = String(measured.side);
    root.dataset['mapFreeShare'] = measured.share.toFixed(3);
    if (!enough && was === '1') {
      // A picking under way (its line is shown) ends, and the player hears why, once.
      const picking = root.querySelector('.rt-pick-hint:not([hidden])') !== null;
      map.cancelPick();
      if (picking) announce(t('ui.rt.pick.ended'), 'state');
    }
  }
  /**
   * The measure after a change of the window, once it has settled: MAP_FREE_SETTLE_MS after the last resize event, and only while a list
   * of places is open (a drag of the window's edge sends many events, and each measure tries thousands of points).
   */
  let freeAfterResize: ReturnType<typeof setTimeout> | null = null;
  function measureMapFreeSoon(): void {
    if (freeAfterResize !== null) clearTimeout(freeAfterResize);
    freeAfterResize = null;
    if (!(ui.side?.kind === 'member' && ui.side.list)) return;
    freeAfterResize = setTimeout(() => {
      freeAfterResize = null;
      measureMapFree(true);
    }, MAP_FREE_SETTLE_MS);
  }

  // ---- Keys: Space pauses and resumes, 1, 2 and 3 choose a speed, Escape closes what is open.
  /**
   * A key held down presses once: the repeats of Enter and Space press nothing on this screen (no button, no row of a list, no pause key),
   * so that a held key that pressed a panel's button cannot go on to the button the focus returns to and start time. Taken before
   * anything else sees the key (the capturing phase); `onKey` then leaves it, as it leaves every key already taken. Nothing on the screen
   * needs a held key: a list's row is chosen with one press. A field to type in would keep its repeats; the screen has none.
   */
  function holdOnce(event: KeyboardEvent): void {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ') && !textTakes(event.target)) event.preventDefault();
  }
  function onKey(event: KeyboardEvent): void {
    // Under another screen the play screen takes no key: that screen has its own.
    if (!active || underClosing || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      if (panelShown !== '') {
        if (panelEscape) {
          event.preventDefault();
          panelEscape();
        }
        return;
      }
      if (ui.popover !== null) {
        event.preventDefault();
        ctx.close(() => (ui.popover = null));
      } else if (ui.side?.kind === 'member' && ui.side.list) {
        event.preventDefault();
        const member = ui.side.member;
        // (Closing the list ends a picking on the map that is under way: `ctx.close`.)
        ctx.close(() => (ui.side = { kind: 'member', member, list: null }));
      } else if (ui.side !== null) {
        event.preventDefault();
        ctx.close(() => (ui.side = null));
      } else if (ui.refusal !== null) {
        event.preventDefault();
        ui.refusal = null;
        update(true);
      }
      return;
    }
    // Under a question or a text, time may run: the pause key works there too, whatever holds the focus (the focus always lies on one
    // of the panel's buttons, and Space must not answer the question); Enter still presses the button. Nothing else gets through. Under
    // a pause's own panel (a failure, the commission, an event, the season in a few lines) nothing starts time but the panel's buttons.
    const underTime = panelShown !== '' && (dialog.dataset['kind'] === 'question' || dialog.dataset['kind'] === 'reading');
    if (underTime && event.key === ' ') {
      event.preventDefault();
      void ctx.act({ type: controller.clock().running ? 'pause' : 'resume' });
      return;
    }
    if (panelShown !== '') return;
    if (event.key === ' ' && !controlTakes(event.target, ' ')) {
      event.preventDefault();
      void ctx.act({ type: controller.clock().running ? 'pause' : 'resume' });
      return;
    }
    const speed = { '1': 1, '2': 2, '3': 4 }[event.key] as 1 | 2 | 4 | undefined;
    if (speed !== undefined && !controlTakes(event.target, event.key)) {
      event.preventDefault();
      void ctx.act({ type: 'set_speed', speed });
    }
  }
  document.addEventListener('keydown', holdOnce, true);
  document.addEventListener('keydown', onKey);
  const onResize = (): void => {
    update(true);
    fitUnderStrip();
    measureMapFreeSoon();
  };
  window.addEventListener('resize', onResize);

  /**
   * The family, the card and the notices stand 10 px under `--rt-strip`, which each layout sets for its strip. Where the strip has grown
   * past it (it wraps to two rows in the mid layout, and its lines are longer in German), they move down with it, so that nothing is
   * cut under the strip. Measured when the layout or the window changes, and whenever the strip's size changes.
   */
  function fitUnderStrip(): void {
    if (typeof getComputedStyle !== 'function') return;
    root.style.removeProperty('--rt-strip');
    const bottom = head.getBoundingClientRect().bottom - root.getBoundingClientRect().top;
    const strip = parseFloat(getComputedStyle(root).getPropertyValue('--rt-strip'));
    if (bottom > 0 && Number.isFinite(strip) && bottom > strip + 11) root.style.setProperty('--rt-strip', `${Math.ceil(bottom - 6)}px`);
  }
  const stripWatch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => fitUnderStrip()) : null;
  stripWatch?.observe(head);

  const stops = [
    // A tap on one of the eight on the map opens that member's panel, as a tap on their tile does (never while something covers the screen).
    map.onMemberTapped?.((member) => {
      if (covered() || (ui.side?.kind === 'member' && ui.side.member === member)) return;
      ctx.open(() => (ui.side = { kind: 'member', member, list: null }));
    }) ?? (() => undefined),
    map.coveredBy?.(covered) ?? (() => undefined),
    controller.subscribe(() => update(true)),
    controller.subscribeTime(() => update(false)),
    controller.subscribeEvents((events: readonly TickedEvent[]) => {
      let came = false;
      for (const ticked of events) {
        // Every notice says its line when it comes; the alert says its region.
        if (EVENT_NOTICES.has(ticked.event.id)) {
          ui.events.push(ticked);
          came = true;
        }
        if (ticked.event.id === 'region_threatened') {
          announce(t('ui.report.region_threatened', { region_in: t(regionInKey(ticked.event.params['region'] as RegionId)) }), 'event');
        } else if (EVENT_NOTICES.has(ticked.event.id)) {
          const line = eventLine(ticked.event);
          if (line) announce(say(line.line), 'event');
        }
      }
      if (came) update(true);
    }),
  ];

  let active = true;
  /** The closing stands over the screen (the shell's): its keys do nothing under it either. */
  let underClosing = false;

  /** The newest request to frame the ark: an older one that is still waiting neither asks the port nor writes the mark. */
  let framingGen = 0;
  /** The closing frames the ark (the map's port does it, once the map has drawn its first frame). */
  function frameArk(panel: HTMLElement | null): void {
    if (!map.frameArk) return;
    const gen = ++framingGen;
    root.dataset['arkFramed'] = '0';
    // The closing shows again over a map that was hidden (the menu was over it): hidden, the map has no size, and it measures its container
    // again only in the frame after it is shown. A framing asked before that is measured on a map without a size and ends at the farthest
    // zoom, away from the ark. So the ark is framed after that frame, not before.
    void afterNextFrames(2)
      .then((): Promise<boolean> | false =>
        gen !== framingGen ? false : map.frameArk!((frame) => {
        if (panel && !panel.isConnected) return null;
        // Below the strip, beside or above the panel while it stands. Unlike the turn page's, the strip stays over the map under the
        // closing too (its way back, the notes and the menu), so the ark is kept below it then as well (step 32b).
        const top = Math.max(0, head.getBoundingClientRect().bottom - frame.top);
        const r = panel?.getBoundingClientRect();
        return { top, panel: r ? { left: r.left - frame.left, top: r.top - frame.top, right: r.right - frame.left, bottom: r.bottom - frame.top } : null };
        }),
      )
      .then((framed) => {
        if (framed && gen === framingGen) root.dataset['arkFramed'] = '1';
      });
  }
  update(true);
  root.dataset['layout'] = layout;
  fitUnderStrip();
  root.dataset['ready'] = '1';
  // The screen stands: the map's port hears that it can be seen (the shell hides a screen it builds under another one in the same step).
  map.visible?.(true);

  return {
    root,
    refresh: () => {
      // Everything the parts wrote is in the old language: they are built again, and what is open (the interface's state) stays.
      const focused = focusOf();
      // The strip's box is a new node: its size is watched there from now on, and the parts under it are fitted to it again.
      stripWatch?.unobserve(head);
      ({ strip, roster, notices, side, timebar, head } = buildParts());
      stripWatch?.observe(head);
      compass?.refresh();
      panelShown = '';
      update(true);
      fitUnderStrip();
      measureMapFree(true);
      focusOn(focused);
    },
    setActive: (next) => {
      if (next === active) return;
      active = next;
      root.hidden = !next;
      map.visible?.(next);
      holdMap();
      if (!next) return;
      // A panel that stood while the screen was hidden is drawn again, so that it takes the focus now that it can be seen.
      panelShown = '';
      update(true);
      // The strip may have changed while the screen was hidden (another language, another window): hidden, it could not be measured.
      fitUnderStrip();
    },
    setClosing: (next) => {
      const was = underClosing;
      underClosing = next;
      root.dataset['closing'] = String(next);
      holdMap();
      // The closing's panels are gone and the ark is looked at: it is framed once more, in the whole map below the strip. Nothing moves the
      // camera after that.
      if (was && !next && controller.status().kind === 'complete') frameArk(null);
    },
    frameArk,
    texts: () => shownTexts,
    sayPauses: () => {
      spokenPauses = new Set();
      announceClock();
    },
    dispose: () => {
      stay.dispose();
      for (const stop of stops) stop();
      compass?.dispose();
      stripWatch?.disconnect();
      document.removeEventListener('keydown', holdOnce, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      if (freeAfterResize !== null) clearTimeout(freeAfterResize);
      map.dispose();
      root.remove();
    },
  };
}
