/**
 * The play screen: the map fills the window, and the interface lies over it, anchored to the edges and corners: a strip on
 * top, the tracker, the family row, the selection panel, "this season" and the round button that ends the season, and a panel
 * for what must be read. The failure, the closing
 * and the return to an earlier year are screens of the shell.
 *
 * It keeps only what the interface itself needs (`UiState`): what is open and who is chosen. The game is read from
 * the controller after every change, and orders go back to it as actions.
 */
import type { Action, Controller, ShortSound } from '../../app/controller-interface.ts';
import { t } from '../../i18n/index.ts';
import type { MemberId, PlayerView } from '../../sim/index.ts';
import { h, redraw } from '../dom.ts';
import { refusalAnnouncement } from '../../i18n/keys.ts';
import { refusalText } from '../refusal.ts';
import type { AnyRefusal } from '../refusal.ts';
import { createCompass } from './compass.ts';
import type { Ctx, MapPort, UiState } from './ctx.ts';
import { buildHud } from './hud.ts';
import { buildReport } from './report.ts';
import { layoutFor, seasonEndSound, stepHex } from './logic.ts';
import type { ArrowKey } from './logic.ts';
import { commissionTextIds, placeText, regionTexts, sameOrder } from './places.ts';
import { contentIdOfEvent } from './logic.ts';
import { getMap } from '../../sim/index.ts';

export interface PlayScreenOptions {
  readonly host: Controller;
  /** Mounts the map into the element and hands back its port. */
  readonly mountMap: (container: HTMLElement) => MapPort;
  readonly arkSketch: (design: PlayerView['design']) => string;
  /** Opens one of the other screens of the shell. */
  readonly openScreen: (name: 'design' | 'notes' | 'skills' | 'menu' | 'restore' | 'complete') => void;
  readonly language: () => 'en' | 'de' | 'xx';
  /** Test hook `panel=none`: the plan closed, no start texts, and the finished ark looked at directly. */
  readonly quiet?: boolean;
  /** The test hooks `hex=` or `zoom=` say where the camera is to be: the closing does not move it. */
  readonly keepCamera?: boolean;
  /** Called after the screen has been drawn again: what texts stand on it may have changed (`PlayScreen.texts`). */
  readonly onChange?: () => void;
  /** A short sound for something that happened (the controller decides whether it sounds). */
  readonly sound?: (id: ShortSound) => void;
}

/** The texts on the play screen, as ids (never as words): for the sound, which plays a piece under some of them. */
export interface PlayTexts {
  /** The content ids of the texts in the panel that is up (`src/content/items.ts`). */
  readonly texts: readonly string[];
  /** The ids of the report's lines in the panel that is up. */
  readonly lines: readonly string[];
}

export interface PlayScreen {
  readonly root: HTMLElement;
  refresh(): void;
  /** The texts that the panel over the map shows now: the commission's text of the moment, or the report's events and lines. None if no panel is up. */
  texts(): PlayTexts;
  /** False while another screen covers this one: the keys then belong to that screen. */
  setActive(active: boolean): void;
  /** The closing's panels are over the map: the bar is hidden. When they go, the camera frames the ark in the whole window. */
  setClosing(on: boolean): void;
  /** Moves the camera so that the whole finished ark stands in the part of the map that `panel` does not cover (all of it without a panel). */
  frameArk(panel: HTMLElement | null): void;
  dispose(): void;
}

/** The window's size decides the layout; these queries tell the screen when it changes. */
const QUERIES = ['(max-height: 500px)', '(min-height: 600px)', '(min-height: 740px)', '(min-width: 1100px)', '(min-width: 700px)'] as const;

export function mountPlayScreen(options: PlayScreenOptions): PlayScreen {
  const { host } = options;
  const root = h('main', 'screen map-screen play-screen');
  const mapHost = h('div', 'map-view');
  const hudHost = h('div', 'hud');
  const live = h('div', 'visually-hidden');
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('role', 'status');
  // A refusal's notice stands at the edge, away from the focus: it is announced politely from a region of its own.
  // (A status role is polite by itself; the hex announcement above keeps the explicit attribute that the closing's test reads.)
  const noticeLive = h('div', 'visually-hidden');
  noticeLive.setAttribute('role', 'status');
  noticeLive.dataset['live'] = 'notices';
  const overlay = h('div', 'overlay');
  const dialog = h('div', 'dialog');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  overlay.append(dialog);
  mapHost.tabIndex = 0;
  mapHost.dataset['focus'] = 'map';
  mapHost.setAttribute('role', 'group');
  mapHost.setAttribute('aria-label', t('ui.map.label'));
  root.append(mapHost, hudHost, overlay, live, noticeLive);

  const ui: UiState = {
    hexOpen: false,
    hex: null,
    member: 'noah',
    picking: null,
    popover: null,
    reportOpen: false,
    commissionOpen: false,
    commissionSeen: false,
    commissionStep: 0,
    opener: null,
    confirmEnd: false,
    completeOpen: false,
    notice: null,
  };

  const queries = QUERIES.map((query) => window.matchMedia(query));
  let active = true;
  let closing = false;
  let wasReport = false;
  let lastTurn = -1;
  let lastStatus = '';
  let lastViewKey = '';
  let lastPlanKey = '';
  let lastSelection: number | null | undefined;
  let lastPathKey = '';
  let mountedKey = '';
  let stripWatch: ResizeObserver | undefined;

  const map = options.mountMap(mapHost);
  // The compass: the view turns wherever the player moves and zooms the map (decision 162).
  const compass = createCompass(map);

  /**
   * A card that hangs from the strip and scrolls inside itself: `data-more` says whether there is more below (a soft fade at its lower edge, in CSS),
   * and the season card never ends on a label whose control is out of sight: it is made a little lower, to end between two fields.
   */
  function settleCard(card: HTMLElement | null): void {
    if (!card) return;
    card.style.maxHeight = '';
    const mark = (): void => {
      card.dataset['more'] = String(card.scrollHeight - card.scrollTop - card.clientHeight > 2);
    };
    if (card.classList.contains('popover-season') && card.scrollTop === 0 && card.scrollHeight > card.clientHeight + 1) {
      const box = card.getBoundingClientRect();
      for (const field of card.querySelectorAll<HTMLElement>('.field')) {
        const r = field.getBoundingClientRect();
        if (r.top < box.bottom - 2 && r.bottom > box.bottom + 2) {
          const lower = Math.round(r.top - box.top - 6);
          if (lower >= 120) card.style.maxHeight = `${lower}px`;
          break;
        }
      }
    }
    mark();
    card.addEventListener('scroll', mark, { passive: true });
    requestAnimationFrame(mark);
  }

  function viewNow(): PlayerView | null {
    return host.view();
  }

  const ctx: Ctx = {
    host,
    compass,
    ui,
    get layout() {
      return layoutFor(window.innerWidth, window.innerHeight);
    },
    viewing: false,
    arkSketch: options.arkSketch,
    render,
    closeOverlay,
    act,
    openHex,
    closeHex,
    showOnMap,
    startPicking,
    selectMember,
    openScreen: (name) => {
      // What hung from the bar is closed when a screen opens; it is not there when the screen closes.
      ui.popover = null;
      options.openScreen(name);
    },
    refusalText: (id: AnyRefusal) => refusalText(id),
    language: options.language,
    sound: (id) => options.sound?.(id),
  };

  /** Notes what has the focus, to give it back when the panel that is opening closes. */
  function rememberOpener(): void {
    if (ui.opener !== null) return;
    const active = document.activeElement;
    ui.opener = active instanceof HTMLElement && root.contains(active) ? (active.dataset['focus'] ?? null) : null;
  }

  function restoreFocus(): void {
    const key = ui.opener;
    ui.opener = null;
    if (key) root.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  }

  function closeOverlay(): void {
    render();
    restoreFocus();
  }

  async function act(action: Action): Promise<string | null> {
    // A finished game is only looked at: no order, no setting, nothing is sent.
    if (host.status().kind === 'complete') return null;
    const before = action.type === 'set_order' ? host.plan().orders[action.member] : undefined;
    const result = await host.dispatch(action);
    if (!result.ok) {
      ui.notice = refusalText(result.refusal);
      render();
      return ui.notice;
    }
    ui.notice = null;
    // An order given (not one taken back, and not one that was refused) and the end of the season each have a short sound.
    // (The same order given again is no new order.)
    if (action.type === 'set_order' && !sameOrder(before, action.order)) options.sound?.('sound.order_given');
    if (action.type === 'end_season') {
      const ending = seasonEndSound(host.status().kind);
      if (ending) options.sound?.(ending);
    }
    if (action.type === 'end_season') {
      ui.confirmEnd = false;
      const status = host.status().kind;
      ui.reportOpen = status === 'playing' || status === 'complete';
      ui.hexOpen = false;
      ui.hex = null;
      ui.picking = null;
      ui.popover = null;
    }
    render();
    return null;
  }

  function openHex(hex: number, member?: MemberId): void {
    if (!ui.hexOpen) rememberOpener();
    ui.hex = hex;
    ui.hexOpen = true;
    ui.notice = null;
    ui.popover = null;
    if (ui.picking) {
      ui.member = ui.picking;
      ui.picking = null;
    }
    if (member) ui.member = member;
    render();
  }

  function closeHex(): void {
    ui.hexOpen = false;
    ui.hex = null;
    ui.notice = null;
    render();
    restoreFocus();
  }

  function showOnMap(hex: number): void {
    ui.hex = hex;
    ui.hexOpen = false;
    render();
    map.moveTo(hex);
  }

  function startPicking(member: MemberId): void {
    ui.picking = member;
    ui.member = member;
    ui.hexOpen = false;
    ui.hex = null;
    render();
  }

  /** A tile of the family row: the member gets the orders, and the selection panel opens (or closes, for the one that is open). */
  function selectMember(member: MemberId): void {
    if (ui.hexOpen && ui.member === member) {
      ui.hexOpen = false;
      ui.notice = null;
      render();
      restoreFocus();
      return;
    }
    if (!ui.hexOpen) rememberOpener();
    ui.member = member;
    ui.hexOpen = true;
    ui.notice = null;
    ui.popover = null;
    ui.picking = null;
    render();
  }

  map.onHexTapped((hex) => {
    if (host.status().kind === 'complete') return;
    // A tap is not a key press: the focus goes back to the map when the panel closes.
    ui.opener ??= 'map';
    openHex(hex);
  });

  // The keyboard reaches any hex: with the map focused, the arrow keys move the selection and Enter or Space opens it.
  mapHost.addEventListener('keydown', (event) => {
    if (event.target !== mapHost || event.ctrlKey || event.metaKey || event.altKey) return;
    const view = viewNow();
    if (!view || host.status().kind !== 'playing') return;
    const arrow = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key);
    if (arrow) {
      event.preventDefault();
      event.stopPropagation();
      const from = ui.hex ?? getMap().home;
      const moved = ui.hex === null ? { hex: from } : { hex: stepHex(from, event.key as ArrowKey) };
      ui.hex = moved.hex;
      ui.hexOpen = false;
      render();
      map.moveTo(moved.hex);
      const region = regionTexts(view, moved.hex);
      live.textContent = region ? t('ui.hex.announce', { place: placeText(view, moved.hex), state: region.state }) : '';
    } else if ((event.key === 'Enter' || event.key === ' ') && ui.hex !== null) {
      event.preventDefault();
      ui.opener = 'map';
      openHex(ui.hex);
    }
  });

  /** Mounts what the overlay shows (the commission or the report); returns false when there is none. */
  function renderOverlay(view: PlayerView): boolean {
    let key = '';
    let nodes: HTMLElement[] = [];
    if (ui.commissionOpen) {
      key = 'commission';
      nodes = buildReport(ctx, view, true);
    } else if (ui.reportOpen) {
      key = `report:${view.turn}`;
      nodes = buildReport(ctx, view, false);
    }
    if (key === '') {
      if (mountedKey !== '') {
        mountedKey = '';
        queueMicrotask(restoreFocus);
      }
      dialog.replaceChildren();
      overlay.hidden = true;
      return false;
    }
    overlay.hidden = false;
    dialog.setAttribute('aria-label', t('ui.play.dialog'));
    dialog.dataset['kind'] = key.split(':')[0] ?? '';
    redraw(dialog, () => nodes);
    if (key !== mountedKey) {
      if (mountedKey === '') rememberOpener();
      mountedKey = key;
      queueMicrotask(() => dialog.querySelector<HTMLElement>('.btn-primary')?.focus({ preventScroll: true }));
    }
    return true;
  }

  /** The texts of the panel over the map, as ids: the commission's text of the moment, or the events and lines of the report. */
  function texts(): PlayTexts {
    const view = viewNow();
    if (!view) return { texts: [], lines: [] };
    if (ui.commissionOpen) {
      const ids = commissionTextIds(view.lastEvents);
      const at = ids[Math.min(ui.commissionStep, Math.max(0, ids.length - 1))];
      return { texts: at !== undefined ? [at] : [], lines: [] };
    }
    if (ui.reportOpen) {
      const report = host.report();
      return { texts: report.events.filter((event) => event.id !== 'complete').map(contentIdOfEvent), lines: report.entries.map((entry) => entry.id) };
    }
    return { texts: [], lines: [] };
  }

  // ------------------------------------------------------------ Drawing

  function syncMap(view: PlayerView): void {
    // The orders given so far this season reach the map with the view (decision 128: the member goes
    // and works there); a change of the orders alone moves only the family's figures.
    const orders = host.plan().orders;
    const viewKey = JSON.stringify(view);
    const planKey = JSON.stringify(orders);
    if (viewKey !== lastViewKey) {
      lastViewKey = viewKey;
      lastPlanKey = planKey;
      map.setView(view, orders);
    } else if (planKey !== lastPlanKey) {
      lastPlanKey = planKey;
      map.setPlan(orders);
    }
    const selected = ui.hex;
    if (selected !== lastSelection) {
      lastSelection = selected;
      map.setSelection(selected);
    }
    const path = selected !== null ? (host.pathTo(selected)?.path ?? null) : null;
    const pathKey = path ? path.join(',') : '';
    if (pathKey !== lastPathKey) {
      lastPathKey = pathKey;
      map.setPath(path);
    }
  }

  function render(): void {
    const view = viewNow();
    const status = host.status().kind;
    if (!view) return;
    ctx.viewing = status === 'complete';
    // The map's label tells what the keys do now: select a hex while playing, move the view once the ark is only looked at.
    const label = t(status === 'complete' ? 'ui.map.label_look' : 'ui.map.label');
    if (mapHost.getAttribute('aria-label') !== label) {
      mapHost.setAttribute('aria-label', label);
      // What was announced about a selection is no longer true.
      if (status === 'complete') live.textContent = '';
    }
    if (view.turn !== lastTurn) {
      if (view.turn === 0 && lastTurn !== 0) ui.commissionSeen = false;
      if (lastTurn !== -1) ui.confirmEnd = false;
      lastTurn = view.turn;
    }
    if (status !== lastStatus) {
      if (status === 'complete' && options.quiet !== true) ui.completeOpen = true;
      lastStatus = status;
    }
    if (status === 'playing' && view.turn === 0 && !ui.commissionSeen && options.quiet !== true) {
      ui.commissionSeen = true;
      ui.commissionOpen = true;
      ui.commissionStep = 0;
      // When the start texts close, the focus goes to the map.
      ui.opener = 'map';
    }
    if (status === 'playing' && view.turn !== 0) ui.commissionOpen = false;
    const failed = status === 'failed';
    const viewing = status === 'complete';

    root.dataset['status'] = status;
    root.dataset['turn'] = String(view.turn);
    root.dataset['layout'] = ctx.layout;
    const noticeSaid = refusalAnnouncement(ui.notice);
    if (noticeLive.textContent !== noticeSaid) noticeLive.textContent = noticeSaid;
    root.dataset['closing'] = String(closing);
    root.dataset['viewing'] = String(viewing);
    // Where the selection panel is open the tracker steps aside on a window with little room (see play.css).
    root.dataset['panel'] = String(ui.hexOpen && !failed && !viewing);
    root.dataset['popover'] = String(ui.popover !== null);
    root.dataset['season'] = String(ui.popover === 'season');
    root.dataset['selection'] = String(ui.hexOpen && ui.hex !== null && !failed && !viewing);

    if (failed) ui.popover = null;
    redraw(hudHost, () => (failed ? [] : buildHud(ctx, view)));
    // The strip may be one row or (with the longest texts) two: what hangs under it starts where it ends.
    const strip = hudHost.querySelector<HTMLElement>('.hud-top');
    // The notices hang under it; the right column (the place panel, the plan) ends below them, never over them.
    const notices = hudHost.querySelector<HTMLElement>('.hud-notices');
    const head = hudHost.querySelector<HTMLElement>('.hud-head');
    const dock = hudHost.querySelector<HTMLElement>('.hud-dock');
    const setStripHeight = (): void => {
      hudHost.style.setProperty('--strip-h', `${strip?.offsetHeight ?? 56}px`);
      hudHost.style.setProperty('--notices-h', `${notices?.offsetHeight ?? 0}px`);
      // Where the dock is one column at the bottom (a narrower window), it ends under the strip and the tracker, and a card that hangs from the strip ends above it.
      hudHost.style.setProperty('--head-h', `${head?.offsetHeight ?? 0}px`);
      hudHost.style.setProperty('--dock-h', `${dock?.offsetHeight ?? 0}px`);
      // A card that hangs under the strip at the right (unity, the season) pushes the notices down: it never lies over one.
      const hanging = hudHost.querySelector<HTMLElement>('.hud-popover-host[data-side="right"] .popover')?.offsetHeight ?? 0;
      hudHost.style.setProperty('--popover-h', hanging > 0 ? `${hanging + 8}px` : '0px');
    };
    settleCard(hudHost.querySelector<HTMLElement>('.popover'));
    setStripHeight();
    stripWatch?.disconnect();
    if (strip && typeof ResizeObserver !== 'undefined') {
      stripWatch = new ResizeObserver(setStripHeight);
      stripWatch.observe(strip);
      if (notices) stripWatch.observe(notices);
      if (head) stripWatch.observe(head);
      if (dock) stripWatch.observe(dock);
    }

    const covered = renderOverlay(view);
    root.dataset['overlay'] = covered ? (dialog.dataset['kind'] ?? '') : '';
    // Under a panel (the commission, the instruction panels, the report), under the closing's panels and after a failure the map is a
    // picture behind something: the player's input does not turn it, and the compass is under the panel or gone with the interface.
    map.holdTurn(!active || closing || covered || failed);
    // The season's report opens and closes with a short sound (the commission and the instruction panels do not). The close is
    // sounded before the sound is told that the panel is gone, the open after it is told that it is there.
    const reportNow = root.dataset['overlay'] === 'report';
    if (wasReport && !reportNow) options.sound?.('sound.panel_close');
    syncMap(view);
    // The finished ark: the report is read first, then the closing screen.
    if (status === 'complete' && ui.completeOpen && !covered) {
      ui.completeOpen = false;
      queueMicrotask(() => options.openScreen('complete'));
    }
    options.onChange?.();
    if (reportNow && !wasReport) {
      options.sound?.('sound.panel_open');
      if (host.report().entries.some((entry) => entry.id === 'skill_learned')) options.sound?.('sound.skill_learned');
    }
    wasReport = reportNow;
  }

  /** Zooms tried, nearest first (0 closest, 1 the planning view); the first at which the whole ark fits is used. */
  const ARK_ZOOMS = [0.62, 0.7, 0.78, 0.86, 0.94] as const;

  /** Frames the ark once the map has drawn its first frame (before that its own opening view would take the camera back). */
  function frameArk(panel: HTMLElement | null, tries = 0): void {
    if (options.keepCamera === true) return;
    if (tries === 0) root.dataset['arkFramed'] = '0';
    if (mapHost.dataset['mapReady'] !== '1' && tries < 200) {
      window.setTimeout(() => frameArk(panel, tries + 1), 50);
      return;
    }
    if (panel && !panel.isConnected) return;
    placeArk(panel);
    markFramed(Number(mapHost.dataset['frames'] ?? '0'));
  }

  /**
   * Says on the screen's root that the map has drawn a frame since the camera was put on the ark. A slow
   * renderer can take seconds for that frame; a test waits for this mark and only then times the camera.
   */
  function markFramed(framesBefore: number, tries = 0): void {
    if (Number(mapHost.dataset['frames'] ?? '0') > framesBefore || tries >= 1200) {
      root.dataset['arkFramed'] = '1';
      return;
    }
    window.setTimeout(() => markFramed(framesBefore, tries + 1), 50);
  }

  function placeArk(panel: HTMLElement | null): void {
    const row = getMap().arkRow;
    const mid = row[Math.floor(row.length / 2)];
    if (mid === undefined) return;
    const width = mapHost.clientWidth;
    const height = mapHost.clientHeight;
    const frame = mapHost.getBoundingClientRect();
    // The part of the map that is free: below the bar, and beside or above the panel.
    const free = { x0: 0, y0: closing ? 0 : (hudHost.querySelector<HTMLElement>('.hud-top')?.offsetHeight ?? 0), x1: width, y1: height };
    if (panel) {
      const r = panel.getBoundingClientRect();
      // A panel that is as tall as the window stands at the side; otherwise it stands low.
      if (r.height < height * 0.8) free.y1 = Math.max(free.y0 + 40, r.top - frame.top);
      else free.x1 = Math.max(40, r.left - frame.left);
    }
    const spans = (zoom: number): { w: number; h: number } => {
      map.moveTo(mid, { zoom, instant: true });
      const points = row.map((hex) => map.screenOf(hex)).filter((p): p is { x: number; y: number; visible: boolean } => p !== null);
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    };
    const room = { w: free.x1 - free.x0 - 100, h: free.y1 - free.y0 - 100 };
    let zoom: number = ARK_ZOOMS[ARK_ZOOMS.length - 1] ?? 0.94;
    for (const candidate of ARK_ZOOMS) {
      const span = spans(candidate);
      if (span.w <= room.w && span.h <= room.h) {
        zoom = candidate;
        break;
      }
    }
    // Which hex to put in the middle of the window, so that the ark ends up in the middle of the free part. (The camera
    // cannot always centre the ark, near the edge of the map, so where the ark stands now is measured, not assumed.) The camera
    // can only stand on a hex, so the ark may end up a half hex to one side: when an end of the row would then lie outside the free
    // part, the next zoom (farther away) is tried.
    const centreOn = (at: number): number => {
      spans(at);
      const centre = { x: width / 2, y: height / 2 };
      const aim = { x: (free.x0 + free.x1) / 2, y: (free.y0 + free.y1) / 2 };
      const now = map.screenOf(mid) ?? centre;
      const want = { x: now.x + centre.x - aim.x, y: now.y + centre.y - aim.y };
      let best = mid;
      let bestD = Infinity;
      for (const hex of getMap().hexes) {
        const p = map.screenOf(hex.index);
        if (!p) continue;
        const d = Math.hypot(p.x - want.x, p.y - want.y);
        if (d < bestD) {
          bestD = d;
          best = hex.index;
        }
      }
      return best;
    };
    const holds = (at: number, hex: number): boolean => {
      map.moveTo(hex, { zoom: at, instant: true });
      return row.every((index) => {
        const p = map.screenOf(index);
        return p !== null && p.visible && p.x >= free.x0 + 6 && p.x <= free.x1 - 6 && p.y >= free.y0 + 6 && p.y <= free.y1 - 6;
      });
    };
    let best = centreOn(zoom);
    for (const farther of ARK_ZOOMS.filter((candidate) => candidate > zoom)) {
      if (holds(zoom, best)) break;
      zoom = farther;
      best = centreOn(zoom);
    }
    map.moveTo(best, { zoom });
  }

  // ------------------------------------------------------------ Keys

  function onKey(event: KeyboardEvent): void {
    if (!active) return;
    if (event.key === 'Tab' && !overlay.hidden) {
      const items = [...dialog.querySelectorAll<HTMLElement>('button, a[href], select')].filter((node) => node.getAttribute('aria-disabled') !== 'true');
      const first = items[0];
      const last = items[items.length - 1];
      if (first && last) {
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        } else if (!dialog.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
      }
      return;
    }
    if (event.key !== 'Escape') return;
    if (host.status().kind === 'failed') return;
    else if (ui.commissionOpen) ui.commissionOpen = false;
    else if (ui.reportOpen) ui.reportOpen = false;
    else if (ui.popover) {
      ui.opener = ui.popover;
      ui.popover = null;
    } else if (ui.picking) ui.picking = null;
    else if (ui.hexOpen) {
      ui.hexOpen = false;
      ui.hex = null;
    } else return;
    event.preventDefault();
    render();
    restoreFocus();
  }

  document.addEventListener('keydown', onKey);
  const stop = host.subscribe(() => render());
  const onQuery = (): void => render();
  for (const query of queries) query.addEventListener('change', onQuery);
  window.addEventListener('resize', onQuery);
  render();

  return {
    root,
    refresh: render,
    texts,
    setActive(next) {
      active = next;
      root.hidden = !next;
      // Under another screen the map is not seen: nothing turns it (a turn held by a key stops).
      if (!next) map.holdTurn(true);
      if (next) render();
    },
    setClosing(on) {
      if (closing === on) return;
      closing = on;
      render();
      // The panels are gone: the ark is framed again in the whole window.
      if (!on && host.status().kind === 'complete') {
        frameArk(null);
        // The arrow keys and + and - belong to the map's own panning and zoom: they work with the focus on the map, not on a button.
        mapHost.focus({ preventScroll: true });
      }
    },
    frameArk: (panel) => frameArk(panel),
    dispose() {
      stop();
      stripWatch?.disconnect();
      compass.dispose();
      document.removeEventListener('keydown', onKey);
      for (const query of queries) query.removeEventListener('change', onQuery);
      window.removeEventListener('resize', onQuery);
      map.dispose();
      root.remove();
    },
  };
}
