/**
 * The play screen: the map fills the window, and the interface lies over it. A bar on top, the plan (a sheet,
 * or beside the map on a wide window), the hex panel, a panel for what must be read, and the slots for the
 * screens of the other part of the interface (failure, complete, restore).
 *
 * It keeps only what the interface itself needs (`UiState`): what is open and who is chosen. The game is read from
 * the controller after every change, and orders go back to it as actions.
 */
import type { Action, Controller } from '../../app/controller-interface.ts';
import { t } from '../../i18n/index.ts';
import { describeFailure, lineText, memberKey } from '../../i18n/keys.ts';
import { contentItems } from '../../content/index.ts';
import type { MemberId, PlayerView } from '../../sim/index.ts';
import { button, h, redraw } from '../dom.ts';
import { refusalText } from '../refusal.ts';
import type { AnyRefusal } from '../refusal.ts';
import type { CompleteDeps, FailureDeps, Mounted, RestoreDeps, Slots, TextBlock } from '../slots.ts';
import { buildBar, buildPopover } from './bar.ts';
import type { Ctx, MapPort, UiState } from './ctx.ts';
import { buildHexPanel } from './hex-panel.ts';
import { linkOf, textBlockOf } from './places.ts';
import { buildPlanPanel } from './plan-panel.ts';
import { buildReport } from './report.ts';

export interface PlayScreenOptions {
  readonly host: Controller;
  readonly slots: Slots;
  /** Mounts the map into the element and hands back its port. */
  readonly mountMap: (container: HTMLElement) => MapPort;
  readonly arkSketch: (design: PlayerView['design']) => string;
  /** Opens one of the other screens of the shell. */
  readonly openScreen: (name: 'design' | 'notes' | 'skills' | 'menu') => void;
  readonly language: () => 'en' | 'de' | 'xx';
}

export interface PlayScreen {
  readonly root: HTMLElement;
  refresh(): void;
  /** False while another screen covers this one: the keys then belong to that screen. */
  setActive(active: boolean): void;
  dispose(): void;
}

const COMPACT = '(max-width: 959px), (max-height: 500px)';
const WIDE = '(min-width: 1100px) and (min-height: 600px)';

export function mountPlayScreen(options: PlayScreenOptions): PlayScreen {
  const { host, slots } = options;
  const root = h('main', 'screen map-screen play-screen');
  const mapHost = h('div', 'map-view');
  const barHost = h('div', 'bar-host');
  const stage = h('div', 'stage');
  const planHost = h('aside', 'sheet plan-sheet');
  const hexHost = h('aside', 'sheet hex-sheet');
  const popHost = h('div', 'popover-host');
  const bannerHost = h('div', 'banner-host');
  const overlay = h('div', 'overlay');
  const dialog = h('div', 'dialog');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  overlay.append(dialog);
  stage.append(planHost, hexHost, popHost, bannerHost);
  root.append(mapHost, barHost, stage, overlay);

  const ui: UiState = {
    planOpen: false,
    hexOpen: false,
    hex: null,
    member: 'noah',
    picking: null,
    expanded: null,
    popover: null,
    reportOpen: false,
    commissionOpen: false,
    commissionSeen: false,
    confirmEnd: false,
    completeOpen: false,
    restoreOpen: false,
    notice: null,
  };

  const compactQuery = window.matchMedia(COMPACT);
  const wideQuery = window.matchMedia(WIDE);
  let active = true;
  let lastTurn = -1;
  let lastStatus = '';
  let lastViewKey = '';
  let lastSelection: number | null | undefined;
  let lastPathKey = '';
  let mounted: Mounted | null = null;
  let mountedKey = '';

  const map = options.mountMap(mapHost);

  function viewNow(): PlayerView | null {
    return host.view();
  }

  const ctx: Ctx = {
    host,
    ui,
    get compact() {
      return compactQuery.matches;
    },
    get wide() {
      return wideQuery.matches;
    },
    slots,
    arkSketch: options.arkSketch,
    render,
    act,
    openHex,
    closeHex,
    showOnMap,
    startPicking,
    openScreen: (name) => options.openScreen(name),
    refusalText: (id: AnyRefusal) => refusalText(id),
    language: options.language,
  };

  async function act(action: Action): Promise<string | null> {
    const result = await host.dispatch(action);
    if (!result.ok) {
      ui.notice = refusalText(result.refusal);
      render();
      return ui.notice;
    }
    ui.notice = null;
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
    ui.hex = hex;
    ui.hexOpen = true;
    ui.notice = null;
    ui.popover = null;
    if (ui.picking) {
      ui.member = ui.picking;
      ui.picking = null;
    }
    if (member) ui.member = member;
    if (!ctx.wide) ui.planOpen = false;
    render();
  }

  function closeHex(): void {
    ui.hexOpen = false;
    ui.hex = null;
    ui.notice = null;
    render();
  }

  function showOnMap(hex: number): void {
    ui.hex = hex;
    ui.hexOpen = false;
    if (!ctx.wide) ui.planOpen = false;
    render();
    map.moveTo(hex);
  }

  function startPicking(member: MemberId): void {
    ui.picking = member;
    ui.member = member;
    ui.hexOpen = false;
    ui.hex = null;
    if (!ctx.wide) ui.planOpen = false;
    render();
  }

  map.onHexTapped((hex) => openHex(hex));

  // ------------------------------------------------------------ The slots

  function failureDeps(): FailureDeps | null {
    const failure = host.report().failure;
    if (!failure) return null;
    const [headline, ...lines] = describeFailure(failure);
    const available = host.available();
    return {
      headline: headline ? lineText(headline) : '',
      lines: lines.map(lineText),
      contentIds: ['failure.headline', `failure.${failure.id}`],
      canRestart: available.includes('restart_season'),
      canReturn: available.includes('return_to_year') && (host.restoreYears() ?? []).length > 0,
      onRestart: () => act({ type: 'restart_season' }),
      onReturn: () => {
        ui.restoreOpen = true;
        render();
      },
    };
  }

  function completeDeps(): CompleteDeps {
    const texts: TextBlock[] = [textBlockOf({ id: 'complete', params: {} })];
    for (const item of contentItems) {
      if (item.placement !== 'complete') continue;
      const [title, body] = item.textKeys;
      if (title === 'instruction.did_so.title' && body === 'instruction.did_so.body') {
        texts.push({ title: t(title), body: t(body), contentId: item.id, link: linkOf(item.id) });
      }
    }
    return {
      texts,
      canReturn: host.available().includes('return_to_year') && (host.restoreYears() ?? []).length > 0,
      onReturn: () => {
        ui.restoreOpen = true;
        render();
      },
      onClose: () => {
        ui.completeOpen = false;
        render();
      },
    };
  }

  function restoreDeps(): RestoreDeps {
    return {
      years: host.restoreYears() ?? [],
      onReturn: async (year) => {
        const stored = host.stored();
        const answer = await act({ type: 'return_to_year', year, token: stored.state === 'present' ? stored.token : undefined });
        if (answer === null) {
          ui.restoreOpen = false;
          ui.reportOpen = false;
          ui.completeOpen = false;
          ui.hexOpen = false;
          ui.hex = null;
          render();
        }
        return answer;
      },
      onClose: () => {
        ui.restoreOpen = false;
        render();
      },
    };
  }

  /** Mounts what the overlay shows; returns false when there is none. */
  function renderOverlay(view: PlayerView, status: string): boolean {
    let key = '';
    let build: (() => Mounted) | null = null;
    let mine: HTMLElement[] | null = null;
    if (ui.restoreOpen) {
      const deps = restoreDeps();
      key = `restore:${deps.years.join(',')}`;
      build = () => slots.restore(dialog, deps);
    } else if (status === 'failed') {
      const deps = failureDeps();
      if (deps) {
        key = `failure:${deps.headline}:${deps.lines.join('|')}:${String(deps.canRestart)}:${String(deps.canReturn)}`;
        build = () => slots.failure(dialog, deps);
      }
    } else if (ui.commissionOpen) {
      key = 'commission';
      mine = buildReport(ctx, view, true);
    } else if (ui.reportOpen) {
      key = `report:${view.turn}`;
      mine = buildReport(ctx, view, false);
    } else if (status === 'complete' && ui.completeOpen) {
      const deps = completeDeps();
      key = `complete:${deps.texts.map((text) => text.title).join('|')}:${String(deps.canReturn)}`;
      build = () => slots.complete(dialog, deps);
    }
    if (key === '') {
      mounted?.dispose();
      mounted = null;
      mountedKey = '';
      dialog.replaceChildren();
      overlay.hidden = true;
      return false;
    }
    overlay.hidden = false;
    dialog.setAttribute('aria-label', t('ui.play.dialog'));
    dialog.dataset['kind'] = key.split(':')[0] ?? '';
    if (mine) {
      if (key !== mountedKey) {
        mounted?.dispose();
        mounted = null;
      }
      const nodes = mine;
      redraw(dialog, () => nodes);
    } else if (build && key !== mountedKey) {
      mounted?.dispose();
      dialog.replaceChildren();
      mounted = build();
    }
    if (key !== mountedKey) {
      mountedKey = key;
      queueMicrotask(() => {
        const first = dialog.querySelector<HTMLElement>('.btn-primary') ?? dialog.querySelector<HTMLElement>('button, a[href], select');
        first?.focus({ preventScroll: true });
      });
    }
    return true;
  }

  // ------------------------------------------------------------ Drawing

  function syncMap(view: PlayerView): void {
    const viewKey = JSON.stringify(view);
    if (viewKey !== lastViewKey) {
      lastViewKey = viewKey;
      map.setView(view);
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
    if (view.turn !== lastTurn) {
      if (view.turn === 0 && lastTurn !== 0) ui.commissionSeen = false;
      if (lastTurn !== -1) ui.confirmEnd = false;
      lastTurn = view.turn;
    }
    if (status !== lastStatus) {
      if (status === 'complete') ui.completeOpen = true;
      lastStatus = status;
    }
    if (status === 'playing' && view.turn === 0 && !ui.commissionSeen) {
      ui.commissionSeen = true;
      ui.commissionOpen = true;
    }
    if (status === 'playing' && view.turn !== 0) ui.commissionOpen = false;
    const wide = ctx.wide;
    if (wide) ui.planOpen = true;
    const failed = status === 'failed';
    const compact = ctx.compact;

    root.dataset['status'] = status;
    root.dataset['turn'] = String(view.turn);
    root.dataset['compact'] = String(compact);
    root.dataset['wide'] = String(wide);

    redraw(barHost, () => [buildBar(ctx, view)]);
    const planShown = ui.planOpen && !failed;
    planHost.hidden = !planShown;
    if (planShown) redraw(planHost, () => buildPlanPanel(ctx, view));
    const hexShown = ui.hexOpen && ui.hex !== null && !failed;
    hexHost.hidden = !hexShown;
    if (hexShown) redraw(hexHost, () => buildHexPanel(ctx, view));
    else hexHost.replaceChildren();
    const popover = buildPopover(ctx, view);
    popHost.hidden = popover === null;
    redraw(popHost, () => (popover ? [popover] : []));

    redraw(bannerHost, () => {
      if (!ui.picking) return [];
      const banner = h('div', 'banner');
      banner.append(
        h('p', undefined, t('ui.plan.picking', { member: t(memberKey(ui.picking)) })),
        button(t('ui.play.cancel'), () => {
          ui.picking = null;
          render();
        }, { focus: 'cancel-pick' }),
      );
      return [banner];
    });

    const covered = renderOverlay(view, status);
    root.dataset['overlay'] = covered ? (dialog.dataset['kind'] ?? '') : '';
    syncMap(view);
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
    if (ui.restoreOpen) ui.restoreOpen = false;
    else if (host.status().kind === 'failed') return;
    else if (ui.commissionOpen) ui.commissionOpen = false;
    else if (ui.reportOpen) ui.reportOpen = false;
    else if (ui.completeOpen) ui.completeOpen = false;
    else if (ui.popover) ui.popover = null;
    else if (ui.picking) ui.picking = null;
    else if (ui.hexOpen) {
      ui.hexOpen = false;
      ui.hex = null;
    } else if (ui.planOpen && !ctx.wide) ui.planOpen = false;
    else return;
    event.preventDefault();
    render();
  }

  document.addEventListener('keydown', onKey);
  const stop = host.subscribe(() => render());
  const onQuery = (): void => render();
  compactQuery.addEventListener('change', onQuery);
  wideQuery.addEventListener('change', onQuery);
  render();

  return {
    root,
    refresh: render,
    setActive(next) {
      active = next;
      root.hidden = !next;
      if (next) render();
    },
    dispose() {
      stop();
      document.removeEventListener('keydown', onKey);
      compactQuery.removeEventListener('change', onQuery);
      wideQuery.removeEventListener('change', onQuery);
      mounted?.dispose();
      map.dispose();
      root.remove();
    },
  };
}
