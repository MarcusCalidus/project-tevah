/**
 * The shell of the interface: the page around the screens. It chooses which screen shows from the controller's
 * status and from one piece of interface state (the screen that is open, reflected in `location.hash` as
 * `#play`, `#design`, `#notes`, `#skills` or `#menu`), and keeps the play screen (and so the map) alive while
 * another screen covers it. The screens of the title, the menu, the notes, the skills and the panels for a failure,
 * the finished ark and a return to an earlier year are mounted here with `deps` made from the controller.
 */

import type { Controller, ShortSound, SoundPort } from '../app/controller-interface.ts';
import { getLanguage, t } from '../i18n/index.ts';
import type { PlayerView, SectionId } from '../sim/index.ts';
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
import { startTitleBackdrop } from './title/backdrop.ts';
import { keepReferencesWhole } from './references.ts';
import './design/design.css';
import './play/play.css';
import './panels/frames.css';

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
  /**
   * The sound: the player's switch, and the place that is told, on every change, which screen and which texts stand
   * (as ids; the controller decides what plays and when the silence for an instruction panel holds). Without it the shell is
   * silent and its sound switch reads off.
   */
  readonly sound?: SoundPort;
  /** A seed for a new game. */
  readonly newSeed: () => number;
  /** Changes the language and saves it as an option; the shell draws again afterwards. */
  readonly setLanguage: (language: 'en' | 'de') => void;
  /** The screen to open first, instead of the one `location.hash` names. */
  readonly initialScreen?: ScreenName;
  /** The game opens on the title, also with a game stored (the test hooks leave this off and open the play screen). */
  readonly titleFirst?: boolean;
  /** Test hook `panel=none` (with a fixture): the plan closed, no start texts, and a finished ark looked at directly. */
  readonly quiet?: boolean;
  /** Test hooks `hex=` or `zoom=` are given: the camera is where they put it, and the closing does not frame the ark. */
  readonly keepCamera?: boolean;
}

export interface Shell {
  /** Draws again, for example after the language changed. */
  refresh(): void;
  dispose(): void;
}

export function mountShell(app: HTMLElement, deps: ShellDeps): Shell {
  const { controller } = deps;
  // The title's picture is asked for now, whatever screen opens first, so that it is never fetched after the game has loaded.
  startTitleBackdrop();
  const palette = document.createElement('style');
  palette.textContent = deps.paletteCss;
  document.head.append(palette);
  document.documentElement.classList.add('map-page');

  const rotate = h('div', 'screen rotate-screen', t('ui.rotate_device'));
  rotate.setAttribute('role', 'status');
  const slot = h('div', 'shell-slot');
  app.replaceChildren(slot, rotate);
  keepReferencesWhole(app);

  let open: ScreenName = deps.initialScreen ?? (deps.titleFirst ? 'menu' : (parseHash(window.location.hash) ?? 'play'));
  /** The title came first and the player has not yet gone on to the game that was loaded. */
  let resume = deps.titleFirst === true;
  /** The part of the design that a failed season did not match: the design screen opens there. */
  let designAt: SectionId | undefined;
  /** Which closing panel opens first: the event, or (once the ark was looked at) the one on Genesis 6:22. */
  let closingPage: 'event' | 'did_so' = 'event';
  /** What had the focus when a side screen was opened, so that it has it again when the screen closes. */
  let opener: string | undefined;
  /** Where the earlier-years screen goes back to when it is closed without a return. */
  let restoreFrom: ScreenName = 'play';
  /** The content id of the text that a side screen shows (the design screen's instruction panel, the closing's page), for the sound. */
  let sideText: string | null = null;
  /** The screen that shows now, after the status has had its say. */
  let shown: ScreenName = open;
  let play: PlayScreen | null = null;
  let other: { key: string; node: HTMLElement; mounted: Mounted | DesignScreen } | null = null;

  function go(name: ScreenName): void {
    // The skills view, the menu and "Earlier years" over the game open and close with a short sound (never over the title).
    const covers = (screen: ScreenName): boolean => screen === 'skills' || screen === 'menu' || screen === 'restore';
    const atTitle = controller.status().kind === 'no_campaign' || resume;
    if (!atTitle) {
      if (open === 'play' && covers(name)) deps.sound?.sound('sound.panel_open');
      else if (covers(open) && name === 'play') deps.sound?.sound('sound.panel_close');
    }
    if (name === 'restore' && open !== 'restore') restoreFrom = open;
    if (open === 'play' && name !== 'play') {
      const active = document.activeElement;
      opener = active instanceof HTMLElement ? active.dataset['focus'] : undefined;
    }
    if (name !== 'menu' && name !== 'notes') resume = false;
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
        return mountDesignScreen(node, {
          host: controller,
          onPanel: (content) => {
            sideText = content;
            if (content !== null) report();
          },
          plan: deps.arkSketch,
          onClose: () => go('play'),
          // After a failure the design is read, with the reason; once the ark stands it is the finished design, with nothing to press.
          ...(controller.status().kind === 'failed' ? { readOnly: true, closeLabel: t('ui.notes.back'), ...(designAt ? { open: designAt } : {}) } : {}),
          ...(controller.status().kind === 'complete' ? { readOnly: true, readOnlyNote: false } : {}),
        });
      case 'notes':
        return mountNotes(node, { onBack: back });
      case 'skills':
        return mountSkills(node, {
          skills: controller.skillStatus() ?? [],
          focus: controller.plan().focusSkill,
          onFocus: (skill) => void controller.dispatch({ type: 'set_focus', skill }),
          onBack: () => go('play'),
          ...(controller.status().kind === 'complete' ? { readOnly: true } : {}),
        });
      case 'failure': {
        const failure = controller.report().failure;
        if (!failure) return mountNotes(node, { onBack: back });
        return mountFailure(node, {
          failure,
          available: controller.available(),
          onRestart: () => void controller.dispatch({ type: 'restart_season' }),
          onReturn: () => go('restore'),
          ...(failure.id === 'design_mismatch'
            ? {
                onDesign: () => {
                  designAt = failure.params['section'] as SectionId;
                  go('design');
                },
              }
            : {}),
        });
      }
      case 'complete':
        return mountComplete(node, {
          onTitle: () => go('menu'),
          onLook: () => {
            closingPage = 'did_so';
            go('play');
          },
          start: closingPage,
          onText: (content) => {
            sideText = content;
            if (content !== null) report();
          },
        });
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
          mode: controller.status().kind === 'no_campaign' || resume ? 'start' : 'menu',
          resume: resume && controller.status().kind !== 'no_campaign',
          current: spot,
          stored: () => controller.stored(),
          notice: () => controller.notice(),
          saving: () => controller.saving(),
          subscribe: (listener) => controller.subscribe(listener),
          sound: deps.sound?.enabled() ?? false,
          onSound: (on) => deps.sound?.setEnabled(on),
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
    const key = `${screen}:${getLanguage()}:${status.kind}:${String(resume)}:${screen === 'complete' ? closingPage : ''}:${state}`;
    if (other && other.key === key) return;
    closeOther();
    const node = h('div', screen === 'complete' ? 'shell-side closing' : 'shell-side');
    node.dataset['screen'] = screen;
    if (screen === 'design') node.className = 'screen game-screen design-screen';
    slot.append(node);
    other = { key, node, mounted: mountSide(screen, node) };
    // The closing stands over the map: the camera shows the whole ark in the part that the panel leaves free.
    if (screen === 'complete') play?.frameArk(node.querySelector<HTMLElement>('.panel-wrap'));
  }

  function newPlay(): PlayScreen {
    const made = mountPlayScreen({
      host: controller,
      mountMap: deps.mountMap,
      arkSketch: deps.arkSketch,
      openScreen: go,
      language: () => getLanguage(),
      ...(deps.quiet === true ? { quiet: true } : {}),
      ...(deps.keepCamera === true ? { keepCamera: true } : {}),
      onChange: report,
      ...(deps.sound ? { sound: (id: ShortSound) => deps.sound?.sound(id) } : {}),
    });
    slot.prepend(made.root);
    return made;
  }

  /** Tells the sound which screen and which texts stand now (ids, never words). */
  function report(): void {
    if (!deps.sound) return;
    const title = controller.status().kind === 'no_campaign' || resume;
    const onMap = shown === 'play' || shown === 'complete';
    const panel = play && onMap && !play.root.hidden ? play.texts() : { texts: [], lines: [] };
    const kind = controller.status().kind;
    const view = controller.view();
    deps.sound.situation({
      title,
      // The stage of the ark under way, as the view says it, for the stage piece.
      ...(view ? { build: { id: view.currentStage, stages: view.stages.map((stage) => ({ built: stage.built, finished: stage.finished })) }, season: view.turn } : {}),
      // A failed season and the finished ark have their own pieces; the notes view shows the instructions in full and holds the sound.
      ...(kind === 'failed' || kind === 'complete' ? { phase: kind } : {}),
      ...(shown === 'notes' ? { notes: true } : {}),
      map: !title && onMap,
      // The map's own panels (the commission, the report) stand on the play screen; a side screen has the one text it shows.
      texts: title ? [] : shown === 'play' ? panel.texts : sideText !== null && (shown === 'design' || shown === 'complete') ? [sideText] : [],
      lines: title || shown !== 'play' ? [] : panel.lines,
    });
  }

  function render(): void {
    document.title = t('ui.game_title');
    document.documentElement.lang = getLanguage() === 'xx' ? 'en' : getLanguage();
    const status = controller.status();
    if (open === 'failure' && status.kind !== 'failed') open = 'play';
    const screen = screenFor(status.kind, open);
    shown = screen;
    if (status.kind === 'no_campaign' && play) {
      play.dispose();
      play = null;
    }
    if (screen === 'complete') {
      // The map stays behind the closing; the play screen shows the finished ark.
      if (!play) play = newPlay();
      play.setActive(true);
      play.setClosing(true);
      mountOther(screen, status);
    } else if (screen === 'play') {
      closeOther();
      if (!play) play = newPlay();
      const wasActive = !play.root.hidden;
      play.setActive(true);
      play.setClosing(false);
      if (!wasActive && opener) {
        const key = opener;
        opener = undefined;
        play.root.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
      }
    } else {
      play?.setClosing(false);
      play?.setActive(false);
      mountOther(screen, status);
    }
    if (screen !== 'design') document.documentElement.classList.remove('design-page');
    report();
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
  render();

  return {
    refresh,
    dispose() {
      stop();
      window.removeEventListener('hashchange', onHash);
      closeOther();
      play?.dispose();
      palette.remove();
      app.replaceChildren();
    },
  };
}
