/**
 * The play screen of the game in real time (docs/rtwp-plan.md section 6), without the map: the strip, the family, a member's panel or
 * the drawer, the notices, the time bar, and the panels that stand while the game is paused for them. Built once: `subscribe` (anything
 * but time changed) updates each part from its inputs, `subscribeTime` changes only the texts and attributes that time drives, so that
 * the focus, a scrolled card and an open list survive every tick. The interface keeps no game of its own: it reads the controller and
 * sends actions to it.
 */
import { RT_CONTROLLER_REFUSALS } from '../../app/rt-interface.ts';
import type { Pause, RtController, RtControllerAction, RtControllerRefusal, TickedEvent } from '../../app/rt-interface.ts';
import { t } from '../../i18n/index.ts';
import { rtActRefusalKey } from '../../i18n/rt-keys.ts';
import type { RtRefusalTable } from '../../i18n/rt-keys.ts';
import { regionInKey, seasonKey } from '../../i18n/keys.ts';
import { rt } from '../../sim/index.ts';
import type { MemberId, RegionId, RtView } from '../../sim/index.ts';
import { h, redraw } from '../dom.ts';
import { layoutFor } from '../play/logic.ts';
import type { Layout } from '../play/logic.ts';
import { noMap } from './ctx.ts';
import type { RtCtx, RtMapPort, RtUiState } from './ctx.ts';
import { buildDrawer, drawerKey } from './drawer.ts';
import { rtControllerRefusalKey, say } from './keys.ts';
import { pauseLine } from './logic.ts';
import { buildMemberPanel, memberPanelKey } from './member.ts';
import { buildNotices } from './notices.ts';
import type { NoticeAction, NoticeModel } from './notices.ts';
import { buildPanel, panelFor, panelKey, pauseId } from './panels.ts';
import { buildRoster } from './roster.ts';
import { buildSide } from './side.ts';
import { buildStrip } from './strip.ts';
import { buildTimeBar } from './timebar.ts';

export interface RtScreenDeps {
  readonly controller: RtController;
  /** The map behind the interface (step 29b); without it, a screen with an empty stage. */
  readonly map?: RtMapPort;
  /** The window's size, for the layout (tests give their own). */
  readonly size?: () => { readonly width: number; readonly height: number };
}

export interface RtScreen {
  /** The screen's root (`main.play-screen`). */
  readonly root: HTMLElement;
  /** Draws again (after the language changed). */
  refresh(): void;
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
export function refusalText(action: RtControllerAction, reason: string): string {
  if ((RT_CONTROLLER_REFUSALS as readonly string[]).includes(reason)) return t(rtControllerRefusalKey(reason as RtControllerRefusal));
  const table = refusalTable(action);
  return t(table ? rtActRefusalKey(table, reason) : 'ui.controller_refusal.internal');
}

/** Whether a key press belongs to the control that has the focus (a button takes Space, a field takes digits). */
function controlTakes(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.closest('input, textarea, select')) return true;
  if (key === ' ') return target.closest('button, a[href], summary, [role="button"], [role="switch"], [role="checkbox"]') !== null;
  return false;
}

export function mountRtScreen(host: HTMLElement, deps: RtScreenDeps): RtScreen {
  const { controller } = deps;
  const map = deps.map ?? noMap();
  const size = deps.size ?? (() => ({ width: window.innerWidth, height: window.innerHeight }));

  const root = h('main', 'screen map-screen play-screen rt-play');
  const stage = h('div', 'rt-stage');
  stage.setAttribute('aria-hidden', 'true');
  const hud = h('div', 'hud rt-hud');
  const overlay = h('div', 'overlay rt-overlay');
  overlay.hidden = true;
  const dialog = h('div', 'dialog');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'rt-panel-title');
  overlay.append(dialog);
  // What paused the game and the notices that came, said politely; never that time passes.
  const live = h('div', 'visually-hidden');
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  live.dataset['live'] = 'rt';
  root.append(stage, hud, overlay, live);
  host.append(root);

  const ui: RtUiState = {
    side: null,
    popover: null,
    question: null,
    refusal: null,
    note: null,
    closed: new Set(),
    dismissed: new Set(),
    events: [...controller.seasonEvents().running],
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

  const ctx: RtCtx = {
    host: controller,
    map,
    ui,
    layout: () => layout,
    refresh: () => update(true),
    act: async (action) => {
      const result = await controller.dispatch(action);
      if (!result.ok) {
        ui.refusal = refusalText(action, result.reason);
        announce(ui.refusal);
      } else if (action.type === 'return_to') {
        const view = controller.view();
        if (view) announce(t('ui.rt.failure.now_at', { year: view.year, season: t(seasonKey(view.season)) }));
      }
      update(true);
      return result.ok;
    },
    open: (change) => {
      const sideBefore = JSON.stringify(ui.side);
      openers.push(focusOf() ?? '');
      change();
      update(true);
      if (JSON.stringify(ui.side) !== sideBefore && ui.side) focusOn(ui.side.kind === 'member' && ui.side.list ? 'list-title' : 'side-title');
    },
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

  const strip = buildStrip(ctx);
  const roster = buildRoster(ctx, () => (ui.side?.kind === 'drawer' ? ctx.close(() => (ui.side = null)) : ctx.open(() => (ui.side = { kind: 'drawer' }))));
  const side = buildSide(ctx, {
    key: (view) => (ui.side === null ? '' : ui.side.kind === 'drawer' ? drawerKey(view) : memberPanelKey(ctx, view, ui.side.member, ui.side.list)),
    build: (view) => (ui.side === null ? null : ui.side.kind === 'drawer' ? buildDrawer(ctx, view) : buildMemberPanel(ctx, view, ui.side.member, ui.side.list)),
  });
  const notices = buildNotices(ctx, onNotice);
  const timebar = buildTimeBar(ctx);
  const head = h('div', 'hud-head rt-head');
  head.append(strip.node);
  const dock = h('div', 'rt-dock');
  dock.append(roster.node, side.node);
  // In the order of the screen: the strip, the family and the side card, the notices at the right edge, the time bar.
  hud.append(head, dock, notices.node, timebar.node);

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
        ctx.open(() => (ui.reading = action.event));
        return;
      case 'smith': {
        const member: MemberId = ui.lastMember ?? 'noah';
        ctx.open(() => (ui.side = { kind: 'member', member, list: { kind: 'order', order: 'visit_smith', sets: ['felling', 'shaping'] } }));
        return;
      }
      case 'carried_pause':
        void ctx.act({ type: 'set_option', option: 'pause_at_season_end', on: !controller.options().pause_at_season_end });
        return;
      case 'dismiss':
        if (notice.kind === 'note') ui.note = null;
        else if (notice.kind === 'carried') void ctx.act({ type: 'dismiss', notice: 'carried_over' });
        else ui.dismissed.add(notice.id);
        update(true);
        focusOn('time-toggle');
        return;
    }
  }

  // ---- The panel over the screen.
  let panelShown = '';
  let panelEscape: (() => void) | null = null;
  function renderPanel(): void {
    const reading = ui.reading;
    const panel = panelFor(controller.clock(), controller.failure(), ui.question, reading, ui.closed);
    const key = panelKey(panel, ui.commissionStep);
    if (key === panelShown) return;
    const opening = panelShown === '' && key !== '';
    const closing = panelShown !== '' && key === '';
    panelShown = key;
    root.dataset['panel'] = panel?.kind ?? '';
    if (!panel) {
      overlay.hidden = true;
      dialog.replaceChildren();
      delete dialog.dataset['kind'];
      hud.inert = false;
      panelEscape = null;
      if (closing) {
        const back = openers.pop();
        if (!focusOn(back)) focusOn('time-toggle');
      }
      return;
    }
    if (opening) openers.push(focusOf() ?? '');
    const done = (): void => {
      if (panel.kind === 'question') ui.question = null;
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

  // ---- Saying what paused the game and what came, once each.
  const said = new Set<string>();
  function announce(text: string): void {
    // A new text in the region is read out; the same text twice is set again so that it is read again.
    live.textContent = '';
    queueMicrotask(() => (live.textContent = text));
  }
  function announcePauses(pauses: readonly Pause[]): void {
    for (const pause of pauses) {
      const id = pauseId(pause);
      if (said.has(id)) continue;
      said.add(id);
      announce(say(pauseLine(pause)));
    }
  }

  function noticeInputs(view: RtView) {
    if (view.focus !== null) ui.dismissed.delete('focus');
    return {
      view,
      refusal: ui.refusal,
      note: ui.note,
      carried: controller.rtNotice() === 'carried_over',
      carriedPause: controller.options().pause_at_season_end,
      events: ui.events,
      dismissed: ui.dismissed,
    };
  }

  function update(full: boolean): void {
    const view = controller.view();
    if (!view) return;
    const nextLayout = layoutFor(size().width, size().height);
    if (nextLayout !== layout) {
      layout = nextLayout;
      root.dataset['layout'] = layout;
    }
    map.setView(view);
    if (full && ui.side?.kind === 'member') map.markMember(ui.side.member);
    else if (full) map.markMember(null);
    root.dataset['side'] = ui.side?.kind ?? '';
    root.dataset['popover'] = String(ui.popover !== null);
    root.dataset['tick'] = String(view.tick);
    strip.update(view);
    timebar.update(view);
    roster.update(view);
    side.update(view, full);
    notices.update(noticeInputs(view));
    renderPanel();
    if (full) {
      const clock = controller.clock();
      if (!clock.running) announcePauses(clock.pausedBy);
    }
  }

  // ---- Keys: Space pauses and resumes, 1, 2 and 3 choose a speed, Escape closes what is open.
  function onKey(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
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
  document.addEventListener('keydown', onKey);
  const onResize = (): void => update(true);
  window.addEventListener('resize', onResize);

  const stops = [
    controller.subscribe(() => update(true)),
    controller.subscribeTime(() => update(false)),
    controller.subscribeEvents((events: readonly TickedEvent[]) => {
      for (const ticked of events) {
        // A season that begins starts the notices' list afresh: what came before is the season's panel's.
        const last = ui.events[ui.events.length - 1];
        if (last && rt.seasonIndexOf(last.tick) !== rt.seasonIndexOf(ticked.tick)) ui.events = [];
        ui.events.push(ticked);
        if (ticked.event.id === 'region_threatened') announce(t('ui.report.region_threatened', { region_in: t(regionInKey(ticked.event.params['region'] as RegionId)) }));
      }
    }),
  ];

  update(true);
  root.dataset['layout'] = layout;
  root.dataset['ready'] = '1';

  return {
    root,
    refresh: () => update(true),
    dispose: () => {
      for (const stop of stops) stop();
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      map.dispose();
      root.remove();
    },
  };
}
