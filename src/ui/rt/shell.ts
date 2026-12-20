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
import type { TitleMounted } from '../title/screen.ts';
import { startTitleBackdrop } from '../title/backdrop.ts';
import type { RtMapPort } from './ctx.ts';
import { buildMenuExtra } from './menu.ts';
import type { MenuExtra } from './menu.ts';
import { mountOptions } from './options.ts';
import { mountRtScreen } from './screen.ts';
import type { RtScreen } from './screen.ts';
import { panelSound, situationOf } from './sound.ts';
import { actionOnOpen, covers, designSource, hashOf, parseRtHash, restoreSource, rtScreenFor, skillsSource, titleSource } from './shell-logic.ts';
import type { RtScreenName } from './shell-logic.ts';
import '../design/design.css';
import '../play/play.css';
import '../panels/frames.css';
import './rt.css';

/**
 * How long the title may stand in front of the play screen while the map is not whole (step 33), counted from the step that puts the play
 * screen under it. The lead measured 5 to 6.4 s on a software renderer at ordinary speed and 10.7 s with the processor slowed four times;
 * 20 s lies past both, so that a map that never marks itself whole (a context that was lost, a model that never arrives) cannot hold the
 * player at the title for ever.
 */
export const MAP_WAIT_LIMIT_MS = 20_000;
/** How often the shell asks the map's port whether it shows whole. */
const MAP_WAIT_POLL_MS = 100;
/** The title's new label is given two animation frames to be painted; a hidden tab gets no frames, so after this long the shell goes on anyway. */
const LABEL_PAINT_MS = 200;

/** The shell's clock and frames, so that a test drives them (the page's are the browser's). */
export interface RtShellTime {
  /** Calls `fn` after `ms` milliseconds; returns the way to cancel it. */
  after(fn: () => void, ms: number): () => void;
  /** Calls `fn` after two animation frames; returns the way to cancel it. */
  frames(fn: () => void): () => void;
}

const browserTime: RtShellTime = {
  after: (fn, ms) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
  frames: (fn) => {
    if (typeof requestAnimationFrame !== 'function') return () => undefined;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(fn);
    });
    return () => {
      cancelAnimationFrame(first);
      if (second) cancelAnimationFrame(second);
    };
  },
};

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
  /**
   * The finished ark opens as it is looked at, with the closing already read (the page's hook `panel=none` with a fixture, for the tests
   * and the checkpoint's pictures); the closing's button in the strip opens its panel on Genesis 6:22. Nothing else changes.
   */
  readonly lookFirst?: boolean;
  /** The map behind the play screen (step 29b); without it, the play screen's empty stage. */
  readonly map?: RtMapPort;
  /** The clock and the frames of the title's wait for the map (step 33); the browser's by default. */
  readonly time?: RtShellTime;
}

export interface RtShell {
  /** The play screen while there is a game (for the page's hooks and tests). */
  play(): RtScreen | null;
  /** The screen that shows now. */
  shown(): RtScreenName;
  /** Opens a screen as a button of the strip or a notice would (the tests'; a screen the status refuses changes nothing). */
  open(screen: RtScreenName, section?: SectionId): void;
  /** Draws again, for example after the language changed. */
  refresh(): void;
  dispose(): void;
}

/** Whether a mounted side screen is a title that has been pressed and waits (`TitleMounted.waiting`). */
const isWaitingTitle = (mounted: Mounted | DesignScreen): boolean => 'waiting' in mounted && typeof mounted.waiting === 'function' && mounted.waiting() === true;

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
  // The title's picture is asked for now, whatever screen opens first, so that it is never fetched after the game has loaded.
  startTitleBackdrop();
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
  let closingSeen = deps.lookFirst === true;
  /** Which closing panel opens first: the event, or (once the ark was looked at) the one on Genesis 6:22. */
  let closingPage: 'event' | 'did_so' = deps.lookFirst === true ? 'did_so' : 'event';
  /** The closing's page the player left it on (the way to the title opens the menu): going back opens the closing there. */
  let closingLeftOn: 'event' | 'did_so' | null = null;
  /** Where each screen was opened from, and what had the focus there: going back returns to that screen and that control. */
  const openers: Partial<Record<RtScreenName, { readonly screen: RtScreenName; readonly key: string | undefined }>> = {};
  /** The control that takes the focus once the screen going back to is drawn. */
  let pendingFocus: { readonly screen: RtScreenName; readonly key: string | undefined } | null = null;
  let shown: RtScreenName = open;
  let play: RtScreen | null = null;
  let other: { key: string; node: HTMLElement; mounted: Mounted | DesignScreen; extra?: MenuExtra } | null = null;
  /** The content id of the text a screen over the game shows (the design's instruction panel, the closing's page), for the sound. */
  let sideText: string | null = null;

  // ---- The title's wait for the map (step 33)
  const time = deps.time ?? browserTime;
  /** The title that stands in front of the play screen until the map shows whole: its node is kept above everything in the slot, outside `other`. */
  interface MapWait {
    readonly held: { readonly node: HTMLElement; readonly title: TitleMounted; readonly extra: MenuExtra | undefined };
    /** The screen the title leads to (the play screen, or the closing over it). */
    readonly target: RtScreenName;
    /** False while the title's new label is being painted (the title is still `other`); true once the play screen is under it. */
    started: boolean;
    stopFrames: (() => void) | null;
    stopPoll: (() => void) | null;
    stopLimit: (() => void) | null;
    /** The play screen was made under this wait (a new game): the line it queued as it was made went into a region out of reach. */
    madeHere: boolean;
  }
  let wait: MapWait | null = null;
  /** The shell was disposed: nothing that was still on its way (a dispatch that resolves, a title's press) does anything any more. */
  let disposed = false;
  /** The wait itself is showing its screen (`show` ends a wait for every other request). */
  let starting = false;
  /** Whether the map exists and does not yet show whole; a page without a map, or a port that cannot say, has nothing to wait for. */
  const mapPending = (): boolean => deps.map?.whole !== undefined && !deps.map.whole();
  /** Whether the title mounted as `other` has been pressed and waits (from the press, before `enter` sets `wait`). */
  const titleWaits = (): boolean => other !== null && isWaitingTitle(other.mounted);
  /** `data-rt-wait` on the host: from the press that waits until the title is taken away (the tests wait for it to go). */
  const setWaitMark = (on: boolean): void => {
    if (on && !disposed) host.dataset['rtWait'] = '1';
    else delete host.dataset['rtWait'];
  };
  /** While the title waits no key reaches the play screen or the closing under it (the screens listen on the document; this comes first). */
  const blockKeys = (event: KeyboardEvent): void => event.stopImmediatePropagation();

  /** The name the screen shown is said by: the title (no game, or a game loaded and not yet entered) by the game's title, not "Game menu". */
  const nameOf = (screen: RtScreenName): TextKey => (screen === 'menu' && (resume || controller.status().kind === 'no_campaign') ? 'ui.game_title' : SCREEN_NAMES[screen]);
  let announced: TextKey | null = null;
  /** Says the screen shown once, when it changed (not on every change of the status, and not when the page opens). */
  function announce(): void {
    const name = nameOf(shown);
    if (announced === null || name === announced) {
      announced = name;
      return;
    }
    announced = name;
    live.textContent = '';
    queueMicrotask(() => (live.textContent = t(name)));
  }

  /** The `data-focus` (play screen) or `data-role` (other screens) of the control that has the focus now. */
  function focusedKey(): string | undefined {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return undefined;
    if (play && play.root.contains(active)) return active.dataset['focus'];
    if (other && other.node.contains(active)) return active.dataset['role'] ?? active.dataset['focus'];
    return undefined;
  }

  /**
   * Shows a screen if the controller's status lets it show (`rtScreenFor`); a request the status refuses changes nothing: no hash, no
   * word in the live region, nothing kept for later. Returns whether the screen shows now.
   */
  function show(name: RtScreenName, section: SectionId | undefined, focus: { readonly screen: RtScreenName; readonly key: string | undefined } | null): boolean {
    const status = controller.status().kind;
    const seen = closingSeen || (shown === 'complete' && name !== 'complete');
    if (rtScreenFor(status, name, seen) !== name) return false;
    // Another screen is asked for while the title waits (a hash change, a request of a test): the wait ends and the title goes.
    if (wait && !starting) dropWait(wait);
    // The skills, the menu and the earlier years over the game open and close with a short sound (`panelSound`); a refused request has none.
    const stroke = panelSound(shown, name, status === 'no_campaign' || resume);
    if (stroke) deps.sound?.sound?.(stroke);
    closingSeen = seen;
    if (name === 'design') designAt = section;
    if (name !== 'menu' && name !== 'notes' && name !== 'options') resume = false;
    pendingFocus = focus;
    open = name;
    render();
    return true;
  }

  /** Opens a screen from the one shown; going back from it returns there, to the control that opened it. */
  function go(name: RtScreenName, section?: SectionId): boolean {
    const from = { screen: shown, key: focusedKey() };
    if (!show(name, section, null)) return false;
    if (from.screen !== name) openers[name] = from;
    return true;
  }

  /** Back from a screen: to where it was opened from (if that may show now), else to the game, or to the title while there is none. */
  function back(from: RtScreenName = shown): void {
    const opener = openers[from];
    delete openers[from];
    if (opener && opener.screen !== from && show(opener.screen, opener.screen === 'design' ? designAt : undefined, opener)) return;
    show(controller.status().kind === 'no_campaign' ? 'menu' : 'play', undefined, null);
  }

  /** The title's node and what it holds, taken away (as `closeOther` does for `other`). */
  function disposeHeld(held: MapWait['held']): void {
    held.extra?.dispose();
    held.title.dispose();
    held.node.remove();
  }

  /** Ends a wait by whatever way: its timers, its key block, its mark; the title goes if it stands apart, else it is released. */
  function dropWait(w: MapWait, release = true): void {
    if (wait === w) wait = null;
    w.stopFrames?.();
    w.stopPoll?.();
    w.stopLimit?.();
    w.stopFrames = w.stopPoll = w.stopLimit = null;
    window.removeEventListener('keydown', blockKeys, true);
    setWaitMark(false);
    // Started: the title stands apart, and goes. Not yet: it is still `other`, and the screen that is asked for takes it (or it is put back).
    if (w.started) disposeHeld(w.held);
    else if (release) w.held.title.release();
    if (play) play.root.inert = false;
    if (other) other.node.inert = false;
  }

  /** Keeps the waiting title last in the slot (above the closing too), and the screens under it out of reach. */
  function holdOrder(): void {
    if (!wait?.started) return;
    const kids = slot.children;
    if (kids[kids.length - 1] !== wait.held.node) slot.append(wait.held.node);
    if (play) play.root.inert = true;
    if (other) other.node.inert = true;
  }

  /** The press that leads to the game: with the map not whole, the title's label is painted first, then the screen goes under it. */
  function enter(held: MapWait['held']): void {
    if (disposed) return;
    const target = rtScreenFor(controller.status().kind, 'play', closingSeen);
    const stands = other?.node === held.node;
    if (!stands || !held.title.waiting() || !mapPending()) {
      // No wait: none is needed, or the title that calls is no longer the one on the screen (another screen was asked for while the action
      // was under way): the screen changes as it did before the wait existed.
      setWaitMark(false);
      if (stands) {
        if (!go(target)) held.title.release();
      } else goWithoutTitle(target);
      return;
    }
    const w: MapWait = { held, target, started: false, stopFrames: null, stopPoll: null, stopLimit: null, madeHere: false };
    wait = w;
    setWaitMark(true);
    window.addEventListener('keydown', blockKeys, true);
    // Two animation frames paint the new label; a hidden tab gets none, so after LABEL_PAINT_MS the shell goes on anyway.
    let gone = false;
    const proceed = (): void => {
      if (gone) return;
      gone = true;
      stopFrames();
      stopTimer();
      w.stopFrames = null;
      beginWait(w);
    };
    const stopFrames = time.frames(proceed);
    const stopTimer = time.after(proceed, LABEL_PAINT_MS);
    w.stopFrames = () => {
      stopFrames();
      stopTimer();
    };
  }

  /**
   * The title that went on is gone (another screen was asked for while the action was under way): the game still has to show. The screen
   * that was asked for stays unless it is the title's own or the one this leads to (the play screen was disposed under it by the new game
   * and is built again).
   */
  function goWithoutTitle(target: RtScreenName): void {
    if (shown === 'menu' || shown === target) go(target);
  }

  function beginWait(w: MapWait): void {
    if (wait !== w) return;
    const saved = other;
    if (!saved || saved.node !== w.held.node) {
      // The title is gone already (it took its mark with it): there is nothing to release.
      dropWait(w, false);
      goWithoutTitle(w.target);
      return;
    }
    other = null;
    w.madeHere = play === null;
    starting = true;
    let shownNow: boolean;
    try {
      shownNow = go(w.target);
    } finally {
      starting = false;
    }
    if (!shownNow) {
      other = saved;
      dropWait(w);
      return;
    }
    w.started = true;
    holdOrder();
    const poll = (): void => {
      if (wait !== w) return;
      if (deps.map?.whole?.() !== false) finishWait(w);
      else w.stopPoll = time.after(poll, MAP_WAIT_POLL_MS);
    };
    w.stopPoll = time.after(poll, MAP_WAIT_POLL_MS);
    w.stopLimit = time.after(() => {
      if (wait === w) finishWait(w);
    }, MAP_WAIT_LIMIT_MS);
  }

  /** The map shows whole (or the limit has passed): the title is taken away at once, and the player has what leaving the title gives. */
  function finishWait(w: MapWait): void {
    dropWait(w);
    if (shown === 'play' && play) {
      // The panel that stood under the title takes the focus now that it can be reached, as when the play screen is first shown.
      play.setActive(false);
      play.setActive(true);
      if (w.madeHere) play.sayPauses();
    } else if (shown === 'complete') {
      other?.node.querySelector<HTMLElement>('.step-back, [data-role="back"], button')?.focus({ preventScroll: true });
    }
    announce();
    report();
  }

  function closeOther(): void {
    if (!other) return;
    // A title that waits and is taken away by another screen takes the mark with it.
    if (isWaitingTitle(other.mounted)) setWaitMark(false);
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
            onClose: () => back('design'),
            // Until the map is mounted under the game in real time, the design goes back to the game, not to a map.
            ...(deps.map ? {} : { closeLabel: t('ui.menu.back') }),
            ...(designAt ? { open: designAt } : {}),
            ...(status === 'complete' ? { readOnly: true, readOnlyNote: false } : {}),
          }),
        };
      }
      case 'notes':
        return { mounted: mountNotes(node, { onBack: () => back('notes') }) };
      case 'skills': {
        const source = skillsSource(controller);
        return {
          mounted: mountSkills(node, {
            skills: source.skills,
            focus: source.focus,
            onFocus: source.onFocus,
            onBack: () => back('skills'),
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
            onBack: () => back('options'),
          }),
        };
      case 'complete':
        return {
          mounted: mountComplete(node, {
            onTitle: () => go('menu'),
            onLook: () => {
              closingPage = 'did_so';
              closingLeftOn = null;
              go('play');
            },
            start: closingLeftOn ?? closingPage,
            onPage: (page) => {
              closingLeftOn = page;
            },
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
            ...(source.season ? { season: { ...source.season, onRestore: source.onSeason } } : {}),
            onRestore: source.onRestore,
            onCancel: () => back('restore'),
            onDone: () => {
              delete openers.restore;
              show('play', undefined, null);
            },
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
          // "Continue" goes to the game as its status shows it: a complete game that was loaded opens on its closing (step 32c: a
          // request for the play screen there is refused by `rtScreenFor`, and the button did nothing).
          onPlay: () => enter({ node, title: mounted, extra }),
          waitsForMap: mapPending,
          onWait: (on) => {
            extra.freeze(on);
            setWaitMark(on);
          },
          onBack: () => back('menu'),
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
    const state = screen === 'skills' ? JSON.stringify([controller.view()?.skills, controller.view()?.focus]) : screen === 'restore' ? JSON.stringify([controller.returnYears(), controller.view()?.year, controller.view()?.season]) : '';
    const key = `${screen}:${getLanguage()}:${status}:${String(resume)}:${screen === 'complete' ? closingPage : ''}:${screen === 'design' ? (designAt ?? '') : ''}:${state}`;
    if (other && other.key === key) return;
    // A title that has been pressed and waits stays as it is while the controller's state changes under it (a new game changes the status
    // before the shell goes on): remounting it would show "Continue" under the wait and lose the wait.
    if (other && screen === 'menu' && isWaitingTitle(other.mounted)) return;
    closeOther();
    const node = h('div', screen === 'complete' ? 'shell-side closing' : 'shell-side');
    node.dataset['screen'] = screen;
    if (screen === 'design') node.className = 'screen game-screen design-screen';
    slot.append(node);
    other = { key, node, ...mountSide(screen, node) };
    // The closing stands over the map: the camera shows the whole ark in the part that the panel leaves free (step 32b, as the published
    // game's closing). The view's direction stays the player's.
    if (screen === 'complete') play?.frameArk(node.querySelector<HTMLElement>('.panel-wrap'));
    // Every covering screen takes the focus when it opens: the control it gave itself, else its way back (the design gives itself none).
    if (covers(screen) && !node.contains(document.activeElement)) node.querySelector<HTMLElement>('.step-back, [data-role="back"], button')?.focus({ preventScroll: true });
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
      // A button that opens a screen stands only while the status would show that screen (no "Choose a skill" after a failure).
      canOpen: (screen) => rtScreenFor(controller.status().kind, screen, true) === screen,
    });
    // The play screen stands first in the slot, under every other screen.
    slot.prepend(made.root);
    return made;
  }

  /** Tells the sound which screen and texts stand and what has happened (ids, never words; `sound.ts`). */
  function report(): void {
    if (!deps.sound?.realTime) return;
    // While the title waits for the map it stands in front: to the sound the situation is the title's, and the play screen's texts count only
    // once it is taken away (no music over the commission's instruction panel, no narration under the title).
    // The title that has been pressed counts from the press, not from `enter` (the action's dispatch changes the status first, and the shell
    // draws then): the sound must not hear a covering screen in between.
    const holding = wait !== null || titleWaits();
    const title = controller.status().kind === 'no_campaign' || resume || holding;
    deps.sound.realTime(situationOf(controller, { title, shown, playTexts: !holding && play && !play.root.hidden ? play.texts() : [], sideText }));
  }

  function render(): void {
    document.title = t('ui.game_title');
    document.documentElement.lang = getLanguage() === 'xx' ? 'en' : getLanguage();
    const status = controller.status().kind;
    if (status === 'no_campaign' && play) {
      play.dispose();
      play = null;
    }
    const before = shown;
    const screen = rtScreenFor(status, open, closingSeen);
    // `open` is always the screen shown, and the hash follows it (also when the status changed under a screen).
    open = screen;
    shown = screen;
    host.dataset['shown'] = screen;
    const hash = `#${hashOf(screen)}`;
    if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
    // Whenever a covering screen comes to show, by whatever way, a game that runs is paused (closing it never starts time).
    if (screen !== before || !rendered) {
      const pause = actionOnOpen(screen, status, controller.clock().running);
      if (pause) void controller.dispatch(pause);
    }
    rendered = true;
    if (screen === 'play' || screen === 'complete') {
      if (screen === 'play') closeOther();
      if (!play) play = newPlay();
      play.setActive(true);
      play.setClosing(screen === 'complete');
      if (screen === 'complete') mountOther(screen);
    } else {
      // The play screen of a game stands under every other screen from the start (hidden), so that it is there, as it was, on return.
      if (!play && status !== 'no_campaign') play = newPlay();
      play?.setActive(false);
      mountOther(screen);
    }
    if (screen !== 'design') document.documentElement.classList.remove('design-page');
    if (pendingFocus && pendingFocus.screen === screen) focusOpener(screen, pendingFocus.key);
    pendingFocus = null;
    holdOrder();
    // The screen is said when it can be reached: at the end of the title's wait (`finishWait`).
    if (!wait && !titleWaits()) announce();
    report();
  }
  let rendered = false;

  /** Gives the focus back to the control that opened a screen, on the screen it was opened from. */
  function focusOpener(screen: RtScreenName, key: string | undefined): void {
    if (key === undefined) return;
    const escaped = CSS.escape(key);
    if (screen === 'complete') {
      // The closing's own control (the way to the title) stands in its panel, not on the play screen under it.
      const own = other?.node.querySelector<HTMLElement>(`[data-role="${escaped}"], [data-focus="${escaped}"]`);
      if (own) {
        own.focus({ preventScroll: true });
        return;
      }
    }
    if (screen === 'play' || screen === 'complete') {
      if (!play) return;
      // A row of the strip's "more" card is gone with the card: the focus goes to the button that opens it.
      const target = play.root.querySelector<HTMLElement>(`[data-focus="${escaped}"]`) ?? (key.startsWith('more-') ? play.root.querySelector<HTMLElement>('[data-focus="more"]') : null);
      target?.focus({ preventScroll: true });
      return;
    }
    other?.node.querySelector<HTMLElement>(`[data-role="${escaped}"], [data-focus="${escaped}"]`)?.focus({ preventScroll: true });
  }

  function refresh(): void {
    // A title that is still being painted goes back to itself (a started one stands apart and is left as it is).
    if (wait && !wait.started) dropWait(wait);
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
      closingLeftOn = null;
      lastStatus = status;
      render();
      return;
    }
    // Only what a screen of the shell reads may have changed (the skills, the years): it is drawn again where its key changed.
    if (shown !== 'play') render();
  });
  const onHash = (): void => {
    const next = parseRtHash(window.location.hash);
    if (next && next !== open) go(next);
    // A hash that names no screen, or one the status refuses, gives way to the screen shown.
    const hash = `#${hashOf(shown)}`;
    if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
  };
  window.addEventListener('hashchange', onHash);
  // Escape closes a covering screen from wherever the focus is while it shows (a screen's own Escape, such as a question's, comes first).
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented || !covers(shown)) return;
    // The title (no game, or a game loaded and not yet entered) has nothing under it to go back to.
    if (shown === 'menu' && (resume || controller.status().kind === 'no_campaign')) return;
    event.preventDefault();
    back(shown);
  };
  document.addEventListener('keydown', onKey);
  render();

  return {
    play: () => play,
    shown: () => shown,
    open: (screen, section) => go(screen, section),
    refresh,
    dispose() {
      stop();
      window.removeEventListener('hashchange', onHash);
      document.removeEventListener('keydown', onKey);
      document.documentElement.classList.remove('design-page');
      disposed = true;
      if (wait) dropWait(wait);
      closeOther();
      setWaitMark(false);
      play?.dispose();
      host.replaceChildren();
    },
  };
}
