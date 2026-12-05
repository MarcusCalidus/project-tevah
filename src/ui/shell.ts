/**
 * The shell of the interface: the page around the screens. It chooses which screen shows from the controller's
 * status and from one piece of interface state (the screen that is open, reflected in `location.hash` as
 * `#play`, `#design`, `#notes`, `#skills` or `#menu`), and keeps the play screen (and so the map) alive while
 * another screen covers it. The screens of the title, the menu, the notes, the skills and the panels for a failure,
 * the finished ark and a return to an earlier year are mounted here with `deps` made from the controller.
 */

import type { Controller } from '../app/controller-interface.ts';
import { getLanguage, t } from '../i18n/index.ts';
import type { PlayerView } from '../sim/index.ts';
import { seasonOf } from '../sim/index.ts';
import { mountDesignScreen } from './design/screen.ts';
import type { DesignScreen } from './design/screen.ts';
import { h } from './dom.ts';
import { mountNotes } from './notes/screen.ts';
import { mountComplete } from './panels/complete.ts';
import { mountFailure } from './panels/failure.ts';
import { mountRestore } from './panels/restore.ts';
import type { Mounted } from './panels/base.ts';
import type { MapPort } from './play/ctx.ts';
import { parseHash, screenFor } from './play/logic.ts';
import type { ScreenName } from './play/logic.ts';
import { mountPlayScreen } from './play/screen.ts';
import type { PlayScreen } from './play/screen.ts';
import { mountSkills } from './skills/screen.ts';
import { mountTitle } from './title/screen.ts';
import './design/design.css';
import './play/play.css';

export type { MapPort } from './play/ctx.ts';
export type { ScreenName } from './play/logic.ts';

export interface ShellDeps {
  readonly controller: Controller;
  /** Mounts the map (`mountMap` of `src/render`, with the page's options) into the element. */
  readonly mountMap: (container: HTMLElement) => MapPort;
  /** The palette as custom properties (`paletteCssText` of `src/art`); the shell puts it into the page. */
  readonly paletteCss: string;
  /** The sketch of the ark for a design, as SVG text (`arkPlan` of `src/art`). */
  readonly arkSketch: (design: PlayerView['design']) => string;
  /** Called once, at the first tap, click or key press (the place where sound will start). */
  readonly onFirstGesture?: () => void;
  /** A seed for a new game. */
  readonly newSeed: () => number;
  /** Changes the language and saves it as an option; the shell draws again afterwards. */
  readonly setLanguage: (language: 'en' | 'de') => void;
  /** The screen to open first, instead of the one `location.hash` names. */
  readonly initialScreen?: ScreenName;
}

export interface Shell {
  /** Draws again, for example after the language changed. */
  refresh(): void;
  dispose(): void;
}

export function mountShell(app: HTMLElement, deps: ShellDeps): Shell {
  const { controller } = deps;
  const palette = document.createElement('style');
  palette.textContent = deps.paletteCss;
  document.head.append(palette);
  document.documentElement.classList.add('map-page');

  const rotate = h('div', 'screen rotate-screen', t('ui.rotate_device'));
  rotate.setAttribute('role', 'status');
  const slot = h('div', 'shell-slot');
  app.replaceChildren(slot, rotate);

  let open: ScreenName = deps.initialScreen ?? parseHash(window.location.hash) ?? 'play';
  /** Where the earlier-years screen goes back to when it is closed without a return. */
  let restoreFrom: ScreenName = 'play';
  let sound = false;
  let play: PlayScreen | null = null;
  let other: { key: string; node: HTMLElement; mounted: Mounted | DesignScreen } | null = null;

  function go(name: ScreenName): void {
    if (name === 'restore' && open !== 'restore') restoreFrom = open;
    open = name;
    const hash = name === 'failure' || name === 'complete' || name === 'restore' ? 'play' : name;
    if (window.location.hash !== `#${hash}`) window.history.replaceState(null, '', `#${hash}`);
    render();
  }

  /** Back from a side screen: to the game, or to the title while there is none. */
  const back = (): void => go(controller.status().kind === 'no_campaign' ? 'menu' : 'play');

  function closeOther(): void {
    if (!other) return;
    if ('dispose' in other.mounted) other.mounted.dispose();
    else other.mounted.destroy();
    other.node.remove();
    other = null;
  }

  const spot = (): { year: number; season: PlayerView['season'] } | null => {
    const view = controller.view();
    return view ? { year: view.year, season: seasonOf(view.turn) } : null;
  };

  function mountSide(screen: ScreenName, node: HTMLElement): Mounted | DesignScreen {
    switch (screen) {
      case 'design':
        document.documentElement.classList.add('design-page');
        return mountDesignScreen(node, { host: controller, plan: deps.arkSketch, onClose: () => go('play') });
      case 'notes':
        return mountNotes(node, { onBack: back });
      case 'skills':
        return mountSkills(node, {
          skills: controller.skillStatus() ?? [],
          focus: controller.plan().focusSkill,
          onFocus: (skill) => void controller.dispatch({ type: 'set_focus', skill }),
          onBack: () => go('play'),
        });
      case 'failure': {
        const failure = controller.report().failure;
        if (!failure) return mountNotes(node, { onBack: back });
        return mountFailure(node, {
          failure,
          available: controller.available(),
          onRestart: () => void controller.dispatch({ type: 'restart_season' }),
          onReturn: () => go('restore'),
        });
      }
      case 'complete':
        return mountComplete(node, { onTitle: () => go('menu') });
      case 'restore': {
        const stored = controller.stored();
        return mountRestore(node, {
          years: controller.restoreYears() ?? [],
          token: controller.view()?.complete && stored.state === 'present' ? stored.token : undefined,
          onRestore: (year, token) => controller.dispatch({ type: 'return_to_year', year, token }),
          onCancel: () => go(restoreFrom === 'restore' ? 'play' : restoreFrom),
          onDone: () => go('play'),
        });
      }
      default:
        // The title (no game yet) and the menu (over a game).
        return mountTitle(node, {
          mode: controller.status().kind === 'no_campaign' ? 'start' : 'menu',
          current: spot,
          stored: () => controller.stored(),
          notice: () => controller.notice(),
          saving: () => controller.saving(),
          subscribe: (listener) => controller.subscribe(listener),
          sound,
          onSound: (on) => {
            sound = on;
          },
          onLanguage: (language) => {
            deps.setLanguage(language);
            refresh();
          },
          dispatch: (action) => controller.dispatch(action.type === 'new_campaign' ? { ...action, seed: deps.newSeed() } : action),
          onPlay: () => go('play'),
          onBack: () => go('play'),
          onRestore: () => go('restore'),
          onNotes: () => go('notes'),
        });
    }
  }

  function mountOther(screen: ScreenName, status: ReturnType<Controller['status']>): void {
    const state = screen === 'skills' ? JSON.stringify([controller.skillStatus(), controller.plan().focusSkill]) : screen === 'failure' ? JSON.stringify(controller.report().failure) : '';
    const key = `${screen}:${getLanguage()}:${status.kind}:${state}`;
    if (other && other.key === key) return;
    closeOther();
    const node = h('div', 'shell-side');
    node.dataset['screen'] = screen;
    if (screen === 'design') node.className = 'screen game-screen design-screen';
    slot.append(node);
    other = { key, node, mounted: mountSide(screen, node) };
  }

  function render(): void {
    document.title = t('ui.game_title');
    document.documentElement.lang = getLanguage() === 'xx' ? 'en' : getLanguage();
    const status = controller.status();
    if (open === 'failure' && status.kind !== 'failed') open = 'play';
    const screen = screenFor(status.kind, open);
    if (status.kind === 'no_campaign' && play) {
      play.dispose();
      play = null;
    }
    if (screen === 'play') {
      closeOther();
      if (!play) {
        play = mountPlayScreen({
          host: controller,
          mountMap: deps.mountMap,
          arkSketch: deps.arkSketch,
          openScreen: go,
          language: () => getLanguage(),
        });
        slot.prepend(play.root);
      }
      play.setActive(true);
    } else {
      play?.setActive(false);
      mountOther(screen, status);
    }
    if (screen !== 'design') document.documentElement.classList.remove('design-page');
  }

  function refresh(): void {
    // The language changed: what the screens built is in the old language, so they are built again.
    closeOther();
    rotate.textContent = t('ui.rotate_device');
    play?.refresh();
    render();
  }

  const stop = controller.subscribe(() => render());
  const onHash = (): void => {
    const next = parseHash(window.location.hash);
    if (next && next !== open) {
      open = next;
      render();
    }
  };
  window.addEventListener('hashchange', onHash);
  let gestured = false;
  const gesture = (): void => {
    if (gestured) return;
    gestured = true;
    window.removeEventListener('pointerdown', gesture, true);
    window.removeEventListener('keydown', gesture, true);
    deps.onFirstGesture?.();
  };
  window.addEventListener('pointerdown', gesture, true);
  window.addEventListener('keydown', gesture, true);

  render();

  return {
    refresh,
    dispose() {
      stop();
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('pointerdown', gesture, true);
      window.removeEventListener('keydown', gesture, true);
      closeOther();
      play?.dispose();
      palette.remove();
      app.replaceChildren();
    },
  };
}
