/**
 * The shell of the game in real time (step 29c), mounted by `src/app/rt/page.ts`: what `src/ui/shell.ts` does for the turn-based game,
 * on the controller of the game in real time. It chooses the screen from the controller's status and one piece of interface state (the
 * screen that is open, reflected in `location.hash` as `#play`, `#design`, `#notes`, `#skills`, `#menu` or `#options`; `rtScreenFor` in
 * `shell-logic.ts`), keeps the play screen alive and hidden while another screen covers it (its focus, scroll and open card survive),
 * and mounts the turn-based game's own screens with `deps` made from this controller: the title and menu, the design, the skills, the
 * notes, the earlier years and the closing, beside the options of this game. A screen that covers the play screen pauses the game, and
 * closing it never starts time: the player does. Escape goes back, the focus returns to what opened a screen, and a polite live region
 * says which screen opened.
 */
import type { NarrationSwitch, RtController, RtControllerAction, RtSoundPort, ShortSound } from '../../app/rt-interface.ts';
import { getLanguage, t } from '../../i18n/index.ts';
import type { TextKey } from '../../i18n/index.ts';
import type { DesignValues, SectionId } from '../../sim/index.ts';
import { mountDesignScreen } from '../design/screen.ts';
import type { DesignScreen } from '../design/screen.ts';
import { h } from '../dom.ts';
import { mountNotes } from '../notes/screen.ts';
import type { Mounted } from '../panels/base.ts';
import { mountComplete } from '../panels/complete.ts';
import { mountRestore } from '../panels/restore.ts';
import { keepReferencesWhole } from '../references.ts';
import { mountSkills } from '../skills/screen.ts';
import { mountTitle } from '../title/screen.ts';
import type { RtMapPort } from './ctx.ts';
import { buildMenuExtra } from './menu.ts';
import type { MenuExtra } from './menu.ts';
import { mountOptions } from './options.ts';
import { mountRtScreen } from './screen.ts';
import type { RtScreen } from './screen.ts';
import { situationOf } from './sound.ts';
import { actionOnOpen, designSource, hashOf, parseRtHash, restoreSource, rtScreenFor, skillsSource, titleSource } from './shell-logic.ts';
import type { RtScreenName } from './shell-logic.ts';
import '../design/design.css';
import '../play/play.css';
import '../panels/frames.css';
import './rt.css';

export interface RtShellDeps {
  readonly controller: RtController;
  /** The sketch of the ark for a design, as SVG text (`arkPlan` of `src/art`). */
  readonly arkSketch: (design: DesignValues) => string;
  /**
   * The sound's port: the player's switch, and (step 30) the place that is told on every change which screen and texts stand and what has
   * happened (`realTime`), and the short sounds. Without it the switch reads off and nothing is told.
   */
  readonly sound?: RtSoundPort;
  /** The narration's own switch, shown in the options (decisions 164 and 177) only while something can be spoken (`available`). */
  readonly narration?: NarrationSwitch;
  /** Changes the language and stores it as an option; the shell draws again afterwards. */
  readonly setLanguage: (language: 'en' | 'de') => void;
  /** A game was loaded when the page opened: the title comes first and offers "Continue" (the test hooks leave this off). */
  readonly titleFirst?: boolean;
  /** The map behind the play screen (step 29b); without it, the play screen's empty stage. */
  readonly map?: RtMapPort;
}

export interface RtShell {
  /** The play screen while there is a game (for the page's hooks and tests). */
  play(): RtScreen | null;
  /** The screen that shows now. */
  shown(): RtScreenName;
  /** Draws again, for example after the language changed. */
  refresh(): void;
  dispose(): void;
}

/** The name a screen is announced by when it opens. */
const SCREEN_NAMES: Readonly<Record<RtScreenName, TextKey>> = {
  play: 'ui.rt.shell.play',
  design: 'ui.design.title',
  notes: 'ui.notes.heading',
  skills: 'ui.skills.heading',
  menu: 'ui.menu.heading',
  restore: 'ui.restore.heading',
  complete: 'ui.status.complete',
  options: 'ui.rt.options.title',
};

export function mountRtShell(host: HTMLElement, deps: RtShellDeps): RtShell {
  const { controller } = deps;
  const slot = h('div', 'shell-slot');
  // Which screen opened, said politely (the play screen has its own region for what pauses the game).
  const live = h('div', 'visually-hidden');
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  live.dataset['live'] = 'shell';
  host.append(slot, live);
  keepReferencesWhole(host);

  let open: RtScreenName = deps.titleFirst ? 'menu' : (parseRtHash(window.location.hash) ?? 'play');
  /** The title came first over the game that was loaded, and the player has not yet gone on to it. */
  let resume = deps.titleFirst === true;
  /** The section the design opens at (a notice or a failure names it); else the screen chooses. */
  let designAt: SectionId | undefined;
  /** The player went on from the closing to look at the ark: it does not open by itself again. */
  let closingSeen = false;
  /** Which closing panel opens first: the event, or (once the ark was looked at) the one on Genesis 6:22. */
  let closingPage: 'event' | 'did_so' = 'event';
  /** What had the focus on the play screen when another screen opened over it, so that it has it again when that screen closes. */
  let opener: string | undefined;
  /** Where the earlier years go back to when they are closed without a return. */
  let restoreFrom: RtScreenName = 'play';
  /** Where the options go back to. */
  let optionsFrom: RtScreenName = 'menu';
  let shown: RtScreenName = open;
  let play: RtScreen | null = null;
  let other: { key: string; node: HTMLElement; mounted: Mounted | DesignScreen; extra?: MenuExtra } | null = null;
  /** The content id of the text a screen over the game shows (the design's instruction panel, the closing's page), for the sound. */
  let sideText: string | null = null;

  function say(screen: RtScreenName): void {
    live.textContent = '';
    queueMicrotask(() => (live.textContent = t(SCREEN_NAMES[screen])));
  }

  function go(name: RtScreenName, section?: SectionId): void {
    const status = controller.status().kind;
    // The skills, the menu and the earlier years over the game open and close with a short sound, as on the turn-based page (never over
    // the title, and none from one of them to another).
    const covers = (screen: RtScreenName): boolean => screen === 'skills' || screen === 'menu' || screen === 'restore';
    if (status !== 'no_campaign' && !resume) {
      if (open === 'play' && covers(name)) deps.sound?.sound?.('sound.panel_open');
      else if (covers(open) && name === 'play') deps.sound?.sound?.('sound.panel_close');
    }
    const pause = actionOnOpen(name, status, controller.clock().running);
    if (pause) void controller.dispatch(pause);
    if (name === 'design') designAt = section;
    if (name === 'restore' && open !== 'restore') restoreFrom = shown === 'restore' ? 'play' : shown;
    if (name === 'options' && shown !== 'options') optionsFrom = shown;
    if (shown === 'play' && name !== 'play' && play) {
      const active = document.activeElement;
      opener = active instanceof HTMLElement && play.root.contains(active) ? active.dataset['focus'] : undefined;
    }
    if (name !== 'menu' && name !== 'notes' && name !== 'options') resume = false;
    if (shown === 'complete' && name !== 'complete') closingSeen = true;
    open = name;
    const hash = hashOf(name);
    if (window.location.hash !== `#${hash}`) window.history.replaceState(null, '', `#${hash}`);
    render();
    say(shown);
  }

  /** Back from a screen: to the game, or to the title while there is none. */
  const back = (): void => go(controller.status().kind === 'no_campaign' ? 'menu' : 'play');

  function closeOther(): void {
    if (!other) return;
    other.extra?.dispose();
    if ('dispose' in other.mounted) other.mounted.dispose();
    else other.mounted.destroy();
    other.node.remove();
    other = null;
  }

  /** A new game, or another game loaded: the play screen of the old one (its texts read, its notices dismissed) goes with it. */
  function afterAction(action: RtControllerAction, ok: boolean): void {
    if (!ok) return;
    if (action.type === 'new_campaign' || action.type === 'load_save' || action.type === 'delete_save') {
      play?.dispose();
      play = null;
    }
  }

  function mountSide(screen: RtScreenName, node: HTMLElement): { mounted: Mounted | DesignScreen; extra?: MenuExtra } {
    const status = controller.status().kind;
    switch (screen) {
      case 'design': {
        document.documentElement.classList.add('design-page');
        // After a failure the design is corrected here (rules section 13: the design changes made since are kept); once the ark stands it
        // is the finished design, with nothing to press.
        return {
          mounted: mountDesignScreen(node, {
            host: designSource(controller),
            onPanel: (content) => {
              sideText = content;
              if (content !== null) report();
            },
            plan: deps.arkSketch,
            onClose: () => go('play'),
            // Until the map is mounted under the game in real time, the design goes back to the game, not to a map.
            ...(deps.map ? {} : { closeLabel: t('ui.menu.back') }),
            ...(designAt ? { open: designAt } : {}),
            ...(status === 'complete' ? { readOnly: true, readOnlyNote: false } : {}),
          }),
        };
      }
      case 'notes':
        return { mounted: mountNotes(node, { onBack: back }) };
      case 'skills': {
        const source = skillsSource(controller);
        return {
          mounted: mountSkills(node, {
            skills: source.skills,
            focus: source.focus,
            onFocus: source.onFocus,
            onBack: () => go('play'),
            ...(source.readOnly ? { readOnly: true } : {}),
          }),
        };
      }
      case 'options':
        return {
          mounted: mountOptions(node, {
            controller,
            sound: deps.sound?.enabled() ?? false,
            onSound: (on) => deps.sound?.setEnabled(on),
            ...(deps.narration?.available() ? { narration: deps.narration.enabled(), onNarration: (on: boolean) => deps.narration?.setEnabled(on) } : {}),
            onLanguage: (language) => {
              deps.setLanguage(language);
              refresh();
            },
            onBack: () => go(optionsFrom === 'options' ? 'menu' : optionsFrom),
          }),
        };
      case 'complete':
        return {
          mounted: mountComplete(node, {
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
          }),
        };
      case 'restore': {
        const source = restoreSource(controller);
        return {
          mounted: mountRestore(node, {
            years: source.years,
            token: source.token,
            onRestore: source.onRestore,
            onCancel: () => go(restoreFrom === 'restore' ? 'play' : restoreFrom),
            onDone: () => go('play'),
          }),
        };
      }
      default: {
        // The title (no game yet, or a game loaded and not yet entered) and the menu (over a game).
        const source = titleSource(controller);
        const extra = buildMenuExtra({ controller, onOptions: () => go('options'), onDone: () => render() });
        const mounted = mountTitle(node, {
          mode: status === 'no_campaign' || resume ? 'start' : 'menu',
          resume: resume && status !== 'no_campaign',
          current: source.current,
          stored: source.stored,
          notice: source.notice,
          saving: source.saving,
          subscribe: source.subscribe,
          sound: deps.sound?.enabled() ?? false,
          onSound: (on) => deps.sound?.setEnabled(on),
          onLanguage: (language) => {
            deps.setLanguage(language);
            refresh();
          },
          dispatch: async (action) => {
            const result = await source.dispatch(action);
            afterAction(action, result.ok);
            return result;
          },
          onPlay: () => go('play'),
          onBack: () => go('play'),
          onRestore: () => go('restore'),
          onNotes: () => go('notes'),
          extra: extra.node,
        });
        return { mounted, extra };
      }
    }
  }

  function mountOther(screen: RtScreenName): void {
    const status = controller.status().kind;
    const state = screen === 'skills' ? JSON.stringify([controller.view()?.skills, controller.view()?.focus]) : screen === 'restore' ? JSON.stringify(controller.returnYears()) : '';
    const key = `${screen}:${getLanguage()}:${status}:${String(resume)}:${screen === 'complete' ? closingPage : ''}:${screen === 'design' ? (designAt ?? '') : ''}:${state}`;
    if (other && other.key === key) return;
    closeOther();
    const node = h('div', screen === 'complete' ? 'shell-side closing' : 'shell-side');
    node.dataset['screen'] = screen;
    if (screen === 'design') node.className = 'screen game-screen design-screen';
    if (screen === 'design') {
      // The design screen has no Escape of its own on the turn-based page: here Escape goes back to the game, as on every other screen.
      node.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        go('play');
      });
    }
    slot.append(node);
    other = { key, node, ...mountSide(screen, node) };
  }

  function newPlay(): RtScreen {
    const made = mountRtScreen(slot, {
      controller,
      ...(deps.map ? { map: deps.map } : {}),
      openScreen: (screen, section) => go(screen, section),
      // Not while it is being made (a new play screen is made only while there is none): the shell reports once it stands.
      onUpdate: () => {
        if (play) report();
      },
      sound: (id: ShortSound) => deps.sound?.sound?.(id),
    });
    // The play screen stands first in the slot, under every other screen.
    slot.prepend(made.root);
    return made;
  }

  /** Tells the sound which screen and texts stand and what has happened (ids, never words; `sound.ts`). */
  function report(): void {
    if (!deps.sound?.realTime) return;
    const title = controller.status().kind === 'no_campaign' || resume;
    deps.sound.realTime(situationOf(controller, { title, shown, playTexts: play && !play.root.hidden ? play.texts() : [], sideText }));
  }

  function render(): void {
    document.title = t('ui.game_title');
    document.documentElement.lang = getLanguage() === 'xx' ? 'en' : getLanguage();
    const status = controller.status().kind;
    if (status === 'no_campaign' && play) {
      play.dispose();
      play = null;
    }
    const screen = rtScreenFor(status, open, closingSeen);
    shown = screen;
    host.dataset['shown'] = screen;
    if (screen === 'play' || screen === 'complete') {
      if (screen === 'play') closeOther();
      const fresh = !play;
      if (!play) play = newPlay();
      const wasActive = !fresh && !play.root.hidden;
      play.setActive(true);
      play.setClosing(screen === 'complete');
      if (screen === 'complete') mountOther(screen);
      else if (!wasActive && opener) {
        const key = opener;
        opener = undefined;
        // A row of the strip's "more" card is gone with the card: the focus goes to the button that opens it.
        const target = play.root.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`) ?? (key.startsWith('more-') ? play.root.querySelector<HTMLElement>('[data-focus="more"]') : null);
        target?.focus({ preventScroll: true });
      }
    } else {
      // The play screen of a game stands under every other screen from the start (hidden), so that it is there, as it was, on return.
      if (!play && status !== 'no_campaign') play = newPlay();
      play?.setActive(false);
      mountOther(screen);
    }
    if (screen !== 'design') document.documentElement.classList.remove('design-page');
    report();
  }

  function refresh(): void {
    // The language changed: what the screens built is in the old language, so they are built again.
    closeOther();
    play?.refresh();
    render();
  }

  // The status decides the screen: a failure, the ark complete, a game deleted. The ark completed while it runs opens the closing.
  let lastStatus = controller.status().kind;
  const stop = controller.subscribe(() => {
    const status = controller.status().kind;
    if (status !== lastStatus) {
      if (status === 'complete') {
        closingSeen = false;
        closingPage = 'event';
      }
      lastStatus = status;
      render();
      say(shown);
      return;
    }
    // Only what a screen of the shell reads may have changed (the skills, the years): it is drawn again where its key changed.
    if (shown !== 'play') render();
  });
  const onHash = (): void => {
    const next = parseRtHash(window.location.hash);
    if (next && next !== open) go(next);
  };
  window.addEventListener('hashchange', onHash);
  render();

  return {
    play: () => play,
    shown: () => shown,
    refresh,
    dispose() {
      stop();
      window.removeEventListener('hashchange', onHash);
      closeOther();
      play?.dispose();
      host.replaceChildren();
    },
  };
}
