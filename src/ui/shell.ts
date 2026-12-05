/**
 * The shell of the interface: the page around the screens. It chooses which screen shows from the controller's
 * status and from one piece of interface state (the screen that is open, reflected in `location.hash` as
 * `#play`, `#design`, `#notes`, `#skills` or `#menu`), keeps the play screen (and so the map) alive while another
 * screen covers it, and holds the registry of the screens that another part of the interface supplies
 * (`./slots.ts`). The title screen, notes, skills and the three panels are stand-ins until the real ones are put
 * into `SLOTS`.
 */
import type { Controller } from '../app/controller-interface.ts';
import { getLanguage, t } from '../i18n/index.ts';
import type { Language } from '../i18n/index.ts';
import type { PlayerView } from '../sim/index.ts';
import { loadNoticeKey, raisedNoticeKey } from './controller-keys.ts';
import { mountDesignScreen } from './design/screen.ts';
import type { DesignScreen } from './design/screen.ts';
import { h } from './dom.ts';
import type { MapPort } from './play/ctx.ts';
import { parseHash, screenFor } from './play/logic.ts';
import type { ScreenName } from './play/logic.ts';
import { mountPlayScreen } from './play/screen.ts';
import type { PlayScreen } from './play/screen.ts';
import { refusalText } from './refusal.ts';
import type { Mounted, Slots } from './slots.ts';
import { completeStandin, failureStandin, restoreStandin } from './standins/panels.ts';
import { notesStandin } from './standins/notes.ts';
import { skillsStandin } from './standins/skills.ts';
import { titleStandin } from './standins/title.ts';
import './design/design.css';
import './play/play.css';

export type { MapPort } from './play/ctx.ts';
export type { ScreenName } from './play/logic.ts';

/** The registry: swap a stand-in for the real screen here (or pass `slots` to `mountShell`). */
export const SLOTS: Slots = {
  title: titleStandin,
  notes: notesStandin,
  skills: skillsStandin,
  failure: failureStandin,
  complete: completeStandin,
  restore: restoreStandin,
};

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
  readonly slots?: Partial<Slots>;
}

export interface Shell {
  /** Draws again, for example after the language changed. */
  refresh(): void;
  dispose(): void;
}

export function mountShell(app: HTMLElement, deps: ShellDeps): Shell {
  const { controller } = deps;
  const slots: Slots = { ...SLOTS, ...deps.slots };
  const palette = document.createElement('style');
  palette.textContent = deps.paletteCss;
  document.head.append(palette);
  document.documentElement.classList.add('map-page');

  const rotate = h('div', 'screen rotate-screen', t('ui.rotate_device'));
  rotate.setAttribute('role', 'status');
  const slot = h('div', 'shell-slot');
  app.replaceChildren(slot, rotate);

  let open: ScreenName = deps.initialScreen ?? parseHash(window.location.hash) ?? 'play';
  let play: PlayScreen | null = null;
  let other: { key: string; node: HTMLElement; mounted: Mounted | DesignScreen } | null = null;

  const language = (): Language => getLanguage();

  function go(name: ScreenName): void {
    open = name;
    if (window.location.hash !== `#${name}`) window.history.replaceState(null, '', `#${name}`);
    render();
  }

  function closeOther(): void {
    if (!other) return;
    if ('dispose' in other.mounted) other.mounted.dispose();
    else other.mounted.destroy();
    other.node.remove();
    other = null;
  }

  function titleDeps(status: ReturnType<Controller['status']>): Parameters<Slots['title']>[1] {
    const stored = controller.stored();
    const raised = controller.notice();
    const notice = status.kind === 'no_campaign' && status.notice ? t(loadNoticeKey(status.notice)) : raised ? t(raisedNoticeKey(raised.id)) : null;
    const playing = status.kind !== 'no_campaign';
    return {
      hasGame: playing,
      canLoad: stored.state === 'present',
      notice,
      language: language(),
      onLanguage: (next) => {
        deps.setLanguage(next);
        refresh();
      },
      onNewGame: async () => {
        const result = await controller.dispatch({
          type: 'new_campaign',
          seed: deps.newSeed(),
          replace: playing,
          token: stored.state === 'present' ? stored.token : undefined,
        });
        if (!result.ok) return refusalText(result.refusal);
        go('play');
        return null;
      },
      onContinue: () => go('play'),
      onLoad: async () => {
        const result = await controller.dispatch({ type: 'load_save', replace: playing });
        if (!result.ok) return refusalText(result.refusal);
        go('play');
        return null;
      },
    };
  }

  function mountOther(screen: ScreenName, status: ReturnType<Controller['status']>): void {
    const skills = controller.skillStatus() ?? [];
    const focus = controller.plan().focusSkill;
    const key = `${screen}:${language()}:${screen === 'skills' ? JSON.stringify([skills, focus]) : screen === 'menu' ? JSON.stringify([status, controller.stored(), controller.notice()]) : ''}`;
    if (other && other.key === key) return;
    closeOther();
    const node = h('main', `screen game-screen ${screen === 'design' ? 'design-screen' : 'standin-screen'}${screen === 'menu' ? ' title-screen' : ''}`);
    node.dataset['screen'] = screen;
    slot.append(node);
    let mounted: Mounted | DesignScreen;
    if (screen === 'design') {
      document.documentElement.classList.add('design-page');
      mounted = mountDesignScreen(node, { host: controller, plan: deps.arkSketch, onClose: () => go('play') });
    } else if (screen === 'notes') {
      mounted = slots.notes(node, { onClose: () => go('play') });
    } else if (screen === 'skills') {
      mounted = slots.skills(node, {
        skills,
        focus,
        onFocus: async (skill) => {
          const result = await controller.dispatch({ type: 'set_focus', skill });
          return result.ok ? null : refusalText(result.refusal);
        },
        onClose: () => go('play'),
      });
    } else {
      mounted = slots.title(node, titleDeps(status));
    }
    other = { key, node, mounted };
  }

  function render(): void {
    document.title = t('ui.game_title');
    document.documentElement.lang = getLanguage() === 'xx' ? 'en' : getLanguage();
    const status = controller.status();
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
          slots,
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
