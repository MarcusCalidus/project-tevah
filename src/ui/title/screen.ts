/**
 * The title screen and the menu that opens over a running game. The flow rules are in `flow.ts`; this file
 * draws what they say. Nothing here deletes or replaces anything without the question on the screen.
 *
 * Mode `start` stands on the title's picture (`backdrop.ts`): a plaque of plaster and reed on the picture's free left part holds the
 * name, the prototype notice, the saved game's line and the choices, and the language and sound switches stand at the top right, over
 * the sky. Mode `menu` (over a running game) has the same plaque on the screens' calm ground and no picture. From either, the credits
 * (`../credits/screen.ts`) and "How to play" (`../howto/screen.ts`) open in the title's place and close back to it.
 */
import { allChecked } from '../../content/index.ts';
import { raisedNoticeKey, savingKey } from '../controller-keys.ts';
import { getLanguage, t } from '../../i18n/index.ts';
import type { Params } from '../../i18n/index.ts';
import { seasonKey } from '../../i18n/keys.ts';
import type { RaisedNoticeId, SavingStatus, Stored } from '../../app/controller-interface.ts';
import { refusalText } from '../refusal.ts';
import type { AnyRefusal } from '../refusal.ts';
import { button, el, externalLink, mountRoot } from '../panels/base.ts';
import { mountCredits } from '../credits/screen.ts';
import type { Credits } from '../credits/screen.ts';
import { mountHowToPlay } from '../howto/screen.ts';
import type { HowToPlay } from '../howto/screen.ts';
import { mountBackdrop } from './backdrop.ts';
import { PROJECT_PAGE } from './links.ts';
import type { Mounted } from '../panels/base.ts';
import { continueAction, keepThisAction, newGameStep, takeStoredAction, titleModel } from './flow.ts';
import type { NewGameStep, Spot, StoredLine, TitleAction, TitleInputs } from './flow.ts';
import './title.css';

export { PROJECT_PAGE } from './links.ts';

export type ActionOutcome = { readonly ok: true; readonly notice?: RaisedNoticeId } | { readonly ok: false; readonly refusal: AnyRefusal };

export interface TitleDeps {
  /** `start`: the title screen. `menu`: the same, opened over a running game. */
  readonly mode: 'start' | 'menu';
  /**
   * `start` mode only: a game was loaded when the page opened and has not been entered yet. "Continue" then goes
   * to it (`onPlay`) without any action, and "New game" asks before it drops it.
   */
  readonly resume?: boolean;
  /** The game being played, with its year and season, or null. */
  current(): Spot | null;
  stored(): Stored;
  notice(): { readonly id: RaisedNoticeId; readonly token: string } | null;
  saving(): SavingStatus;
  /** Optional: called when the controller's state changes, so that the screen redraws. Returns the way to stop. */
  subscribe?(listener: () => void): () => void;
  /** Whether sound is on; the screen keeps its own copy after a switch. */
  readonly sound: boolean;
  onSound(on: boolean): void;
  /** Sets the language (and stores the option); the screen redraws itself afterwards. */
  onLanguage(language: 'en' | 'de'): void;
  /** Sends an action to the controller. The seed of a new game is added by the caller. */
  dispatch(action: TitleAction): Promise<ActionOutcome>;
  /** A game was started or loaded: go to the play screen. */
  onPlay(): void;
  /**
   * `start` mode only (step 33): whether going on to the game will have to wait for the map to show whole. Asked at the press that leads to
   * the game: if so, that button's label becomes "Preparing the map…" at once and the title can be pressed no more until the shell
   * ends the wait (its node goes) or `release()` puts the title back. Left out: the title never waits.
   */
  waitsForMap?(): boolean;
  /** Told when the title begins to wait (true) and when it is put back (false), so that the shell can mark its page. */
  onWait?(waiting: boolean): void;
  /** In `menu` mode: back to the game. */
  onBack?(): void;
  /** In `menu` mode: open the return to an earlier year. */
  onRestore?(): void;
  onNotes(): void;
  /**
   * A part of the menu that the caller keeps and updates itself (the game in real time: its options, deleting the saved game, the kept
   * games of the turn-based version), set under the choices. Its controls carry `data-role`, so that the focus stays on them when the
   * screen draws again. The turn-based shell gives none.
   */
  readonly extra?: HTMLElement;
  /** Opens with the credits shown (the page's hook `screen=credits`); "Back" then shows the title. */
  readonly credits?: boolean;
}

const spotParams = (spot: Spot): Params => ({ year: spot.year, season: t(seasonKey(spot.season)) });

function storedText(line: StoredLine): string {
  switch (line.kind) {
    case 'none':
      return t('ui.title.stored_none');
    case 'unreachable':
      return t('ui.title.stored_unreachable');
    case 'game':
      return line.spot ? t('ui.title.stored_game', spotParams(line.spot)) : t('ui.title.stored_game_unplaced');
    case 'unreadable':
      return t(raisedNoticeKey('save_unreadable'));
    case 'newer':
      return t(raisedNoticeKey('save_newer'));
  }
}

/** What `mountTitle` hands the shell: the screen, and the wait of step 33. */
export interface TitleMounted extends Mounted {
  /** Whether a press has changed a label to "Preparing the map…" and the title stands waiting (nothing on it can be pressed). */
  waiting(): boolean;
  /** Puts the title back as it was before the press (the shell could not go on): its controls work again, and it draws itself again. */
  release(): void;
}

/** The buttons whose press leads to the game: the label of the one pressed is the one that turns into the wait's line. */
type GoingRole = 'continue' | 'new_game' | 'confirm_new' | 'take_stored';

export function mountTitle(host: HTMLElement, deps: TitleDeps): TitleMounted {
  let asking: NewGameStep | null = null;
  let message: string | null = null;
  let sound = deps.sound;
  let busy = false;
  let credits: Credits | null = null;
  let howto: HowToPlay | null = null;
  /** Step 33: the button that was pressed to go to the game while the map is not whole; set at the press, cleared on a refusal or a release. */
  let waiting: GoingRole | null = null;

  const inputs = (): TitleInputs => ({ current: deps.current(), stored: deps.stored(), notice: deps.notice(), saving: deps.saving() });

  const cancelAsk = (): void => {
    asking = null;
    render();
    mounted.root.querySelector<HTMLElement>('[data-role="new_game"]')?.focus();
  };
  const mounted = mountRoot(host, 'title', () => {
    if (credits) closeCredits();
    else if (howto) closeHowTo();
    else if (asking) cancelAsk();
    else if (deps.mode === 'menu') deps.onBack?.();
  });
  const { root } = mounted;
  root.dataset['mode'] = deps.mode;
  root.setAttribute('aria-labelledby', 'title-heading');
  // The picture stands only behind the title itself; the menu keeps the calm ground of the other screens.
  const backdrop = deps.mode === 'start' ? mountBackdrop(root) : null;
  if (!backdrop) root.dataset['layout'] = 'menu';
  const switches = el('div', 'title-switches');
  const stage = el('div', 'title-stage');
  // Said once, politely, when the wait begins (it stands here, not on the button, so that redrawing the plaque never says it again).
  const waitLine = el('div', 'visually-hidden');
  waitLine.setAttribute('role', 'status');
  waitLine.setAttribute('aria-live', 'polite');
  if (backdrop) root.append(backdrop.node);
  root.append(stage, switches, waitLine);

  /**
   * The press that leads to the game, while the map is not whole (step 33): the pressed button says so at once, before anything is sent, and
   * nothing on the title can be pressed or focused until the shell takes the title away. Nothing else changes: no redraw, no new node.
   */
  function beginWait(role: GoingRole): void {
    if (deps.mode !== 'start' || deps.waitsForMap?.() !== true) return;
    waiting = role;
    const line = t('ui.title.preparing_map');
    const pressed = root.querySelector<HTMLElement>(`[data-role="${role}"]`);
    if (pressed) pressed.textContent = line;
    // The plaque and the switches are made inert, not the root: the live region below stands in the root, and an inert subtree is out of the
    // accessibility tree, where a live region says nothing.
    stage.inert = true;
    switches.inert = true;
    const active = document.activeElement;
    if (active instanceof HTMLElement && root.contains(active)) active.blur();
    // Written after the inert parts are set, into a region that is not inside any of them.
    waitLine.textContent = line;
    deps.onWait?.(true);
  }

  function release(): void {
    if (waiting === null) return;
    const role = waiting;
    waiting = null;
    stage.inert = false;
    switches.inert = false;
    waitLine.textContent = '';
    deps.onWait?.(false);
    render();
    root.querySelector<HTMLElement>(`[data-role="${role}"]`)?.focus({ preventScroll: true });
  }

  async function send(action: TitleAction, then: 'play' | 'stay', role: GoingRole): Promise<void> {
    if (busy || waiting !== null) return;
    busy = true;
    if (then === 'play') beginWait(role);
    const result = await deps.dispatch(action);
    busy = false;
    asking = null;
    if (result.ok) {
      message = null;
      if (then === 'play') {
        deps.onPlay();
        return;
      }
    } else {
      message = refusalText(result.refusal);
    }
    // A refused action: the title is as before the press, with the refusal's message.
    if (waiting !== null) release();
    else render();
  }

  function openCredits(): void {
    if (credits || waiting !== null) return;
    stage.hidden = true;
    switches.hidden = true;
    root.dataset['credits'] = 'open';
    credits = mountCredits(root, { onBack: closeCredits });
  }

  function closeCredits(): void {
    if (!credits) return;
    credits.dispose();
    credits = null;
    stage.hidden = false;
    switches.hidden = false;
    delete root.dataset['credits'];
    root.querySelector<HTMLElement>('[data-role="credits"]')?.focus();
  }

  function openHowTo(): void {
    if (howto || credits || waiting !== null) return;
    stage.hidden = true;
    switches.hidden = true;
    root.dataset['howto'] = 'open';
    howto = mountHowToPlay(root, { onBack: closeHowTo });
  }

  function closeHowTo(): void {
    if (!howto) return;
    howto.dispose();
    howto = null;
    stage.hidden = false;
    switches.hidden = false;
    delete root.dataset['howto'];
    root.querySelector<HTMLElement>('[data-role="how_to_play"]')?.focus();
  }

  function askPanel(step: Extract<NewGameStep, { step: 'ask' }>): HTMLElement {
    const panel = el('div', 'aside-panel');
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-labelledby', 'title-ask-heading');
    const heading = el('h2', undefined, 'ui.title.ask_heading');
    heading.id = 'title-ask-heading';
    panel.append(heading);
    const { dropsCurrent, replacesStored } = step.question;
    if (dropsCurrent) panel.append(el('p', undefined, 'ui.title.ask_current', spotParams(dropsCurrent)));
    if (replacesStored) {
      switch (replacesStored.kind) {
        case 'game':
          panel.append(replacesStored.spot ? el('p', undefined, 'ui.title.ask_stored_game', spotParams(replacesStored.spot)) : el('p', undefined, 'ui.title.ask_stored_game_unplaced'));
          break;
        case 'unreadable':
          panel.append(el('p', undefined, 'ui.title.ask_stored_unreadable'));
          break;
        case 'newer':
          panel.append(el('p', undefined, 'ui.title.ask_stored_newer'));
          break;
        default:
          break;
      }
    }
    const actions = el('div', 'aside-actions');
    const confirm = button('aside-button is-main', 'ui.title.ask_confirm', () => void send(step.action, 'play', 'confirm_new'));
    confirm.dataset['role'] = 'confirm_new';
    const cancel = button('aside-button', 'ui.title.ask_cancel', cancelAsk);
    cancel.dataset['role'] = 'cancel_new';
    actions.append(confirm, cancel);
    panel.append(actions);
    return panel;
  }

  function conflictPanel(model: ReturnType<typeof titleModel>): HTMLElement | null {
    const { conflict } = model;
    const current = deps.current();
    if (!conflict || !current) return null;
    const panel = el('div', 'aside-panel');
    panel.dataset['role'] = 'conflict';
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-labelledby', 'title-conflict-heading');
    const heading = el('h2', undefined, 'ui.title.conflict_heading');
    heading.id = 'title-conflict-heading';
    const list = el('ul', 'conflict-games');
    list.append(el('li', undefined, 'ui.title.conflict_this', spotParams(current)));
    const stored = conflict.stored;
    const line = el('li');
    if (stored.kind === 'game' && stored.spot) line.textContent = t('ui.title.conflict_stored', spotParams(stored.spot));
    else if (stored.kind === 'game') line.textContent = t('ui.title.conflict_stored_unplaced');
    else line.textContent = storedText(stored);
    list.append(line);
    const actions = el('div', 'aside-actions');
    const keep = button('aside-button is-main', 'ui.title.conflict_keep', () => void send(keepThisAction(conflict), 'stay', 'continue'));
    keep.dataset['role'] = 'keep_this';
    actions.append(keep);
    const take = takeStoredAction(conflict);
    if (take) {
      const takeButton = button('aside-button', 'ui.title.conflict_take', () => void send(take, 'play', 'take_stored'));
      takeButton.dataset['role'] = 'take_stored';
      actions.append(takeButton);
    }
    panel.append(heading, list, actions);
    return panel;
  }

  function choices(): HTMLElement {
    const model = titleModel(inputs());
    const box = el('div', 'title-choices');
    if (asking && asking.step === 'ask') {
      box.append(askPanel(asking));
      return box;
    }
    const conflict = conflictPanel(model);
    if (conflict) box.append(conflict);
    const actions = el('div', 'aside-actions');
    if (deps.mode === 'menu' && deps.onBack) {
      const back = button('aside-button is-main', 'ui.menu.back', () => deps.onBack?.());
      back.dataset['role'] = 'back';
      actions.append(back);
    }
    const next = continueAction(inputs());
    const resume = deps.mode === 'start' && deps.resume === true;
    if ((next || resume) && deps.mode === 'start') {
      const cont = button('aside-button is-main', 'ui.title.continue', () => {
        if (waiting !== null) return;
        if (resume || !next) {
          beginWait('continue');
          deps.onPlay();
        } else void send(next, 'play', 'continue');
      });
      cont.dataset['role'] = 'continue';
      actions.append(cont);
    }
    const newGame = button(deps.mode === 'start' && !next && !resume ? 'aside-button is-main' : 'aside-button', 'ui.title.new_game', () => {
      if (waiting !== null) return;
      const step = newGameStep(inputs());
      if (step.step === 'go') void send(step.action, 'play', 'new_game');
      else {
        asking = step;
        render();
        root.querySelector<HTMLElement>('[data-role="cancel_new"]')?.focus();
      }
    });
    newGame.dataset['role'] = 'new_game';
    actions.append(newGame);
    if (deps.mode === 'menu' && deps.onRestore) {
      const restore = button('aside-button', 'ui.menu.restore', () => deps.onRestore?.());
      restore.dataset['role'] = 'restore';
      actions.append(restore);
    }
    // "How to play" has a row of its own (a new player's second stop); the notes and the credits side by side where both fit, one under
    // the other where they do not (the row wraps).
    const howToButton = button('aside-button', 'ui.title.how_to_play', openHowTo);
    howToButton.dataset['role'] = 'how_to_play';
    actions.append(howToButton);
    const pair = el('div', 'aside-actions is-pair');
    const notes = button('aside-button', 'ui.title.notes', () => {
      if (waiting === null) deps.onNotes();
    });
    notes.dataset['role'] = 'notes';
    const creditsButton = button('aside-button', 'ui.title.credits', openCredits);
    creditsButton.dataset['role'] = 'credits';
    pair.append(notes, creditsButton);
    actions.append(pair);
    box.append(actions);
    if (deps.extra) box.append(deps.extra);
    return box;
  }

  function options(): HTMLElement[] {
    const group = el('div', 'language-switch');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', t('ui.language_switch'));
    for (const language of ['en', 'de'] as const) {
      const b = button('aside-button', language === 'en' ? 'ui.language_name_en' : 'ui.language_name_de', () => {
        if (waiting !== null) return;
        deps.onLanguage(language);
        render();
      });
      b.lang = language;
      b.dataset['role'] = `language_${language}`;
      b.setAttribute('aria-pressed', String(getLanguage() === language));
      group.append(b);
    }
    const soundButton = button('aside-button sound-switch', sound ? 'ui.title.sound_on' : 'ui.title.sound_off', () => {
      if (waiting !== null) return;
      sound = !sound;
      deps.onSound(sound);
      render();
      root.querySelector<HTMLElement>('[data-role="sound"]')?.focus();
    });
    soundButton.dataset['role'] = 'sound';
    soundButton.setAttribute('aria-pressed', String(sound));
    return [group, soundButton];
  }

  function render(): void {
    // Waiting for the map (step 33): the title draws nothing new, whatever the controller's state does.
    if (waiting !== null) return;
    const model = titleModel(inputs());
    const active = document.activeElement as HTMLElement | null;
    const focusedRole = active && root.contains(active) ? active.dataset['role'] : undefined;
    const plaque = el('div', 'title-plaque');
    const crown = el('div', 'title-crown');
    crown.setAttribute('aria-hidden', 'true');
    const body = el('div', 'aside-body');
    const intro = el('div', 'title-intro');
    const heading = el('h1', undefined, 'ui.game_title');
    heading.id = 'title-heading';
    intro.append(heading);
    if (deps.mode === 'menu') intro.append(el('p', 'menu-heading', 'ui.menu.heading'));
    const rule = el('div', 'title-rule');
    rule.setAttribute('aria-hidden', 'true');
    rule.append(el('span', 'title-rule-mark'));
    intro.append(rule);
    const status = el('div', 'title-status');
    status.append(el('p', 'aside-notice prototype-notice', allChecked() ? 'ui.prototype_notice_checked' : 'ui.prototype_notice'));
    const stored = el('p', 'title-stored');
    stored.textContent = storedText(model.stored);
    status.append(stored);
    if (deps.saving() === 'unavailable') status.append(el('p', 'aside-notice', savingKey('unavailable')));
    if (message) {
      const refusal = el('p', 'aside-notice is-refusal');
      refusal.setAttribute('role', 'status');
      refusal.textContent = message;
      status.append(refusal);
    }
    intro.append(status);
    const foot = el('div', 'title-foot');
    const small = el('p', 'title-small');
    small.append(externalLink('aside-link', PROJECT_PAGE, 'ui.title.project_link'));
    foot.append(small, el('p', 'title-hint', 'ui.title.project_hint'));
    body.append(intro, choices(), foot);
    plaque.append(crown, body);
    stage.replaceChildren(plaque);
    switches.replaceChildren(...options());
    if (focusedRole) root.querySelector<HTMLElement>(`[data-role="${focusedRole}"]`)?.focus();
  }

  render();
  const stop = deps.subscribe?.(() => render());
  if (deps.credits) openCredits();
  // Focus the first thing to press, so that the keyboard starts in the right place.
  else root.querySelector<HTMLElement>('.title-choices button')?.focus({ preventScroll: true });
  return {
    waiting: () => waiting !== null,
    release,
    dispose(): void {
      stop?.();
      credits?.dispose();
      howto?.dispose();
      backdrop?.dispose();
      mounted.dispose();
    },
  };
}
