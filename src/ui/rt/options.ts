/**
 * The options of the game in real time (step 29c), opened from the menu: the language and the sound as the title has them, and the two
 * switches of when the game pauses by itself (rules section 15): when danger concerns the family (on until the player turns it off,
 * decision 174) and at each season's end (off until the player turns it on, decisions 200 and 201). Each switch has one line that says
 * what it does, and says nothing of which state is wise. The switches belong to the controller (`set_option`), so this screen and the
 * notice of a carried-over game show the same state at every moment. The turn-based game's option for its season's playback has no
 * meaning in real time and is not here.
 */
import type { RtController, RtOption } from '../../app/rt-interface.ts';
import { getLanguage, t } from '../../i18n/index.ts';
import type { TextKey } from '../../i18n/index.ts';
import { button, el, mountRoot } from '../panels/base.ts';
import type { Mounted } from '../panels/base.ts';
import { optionSwitches, switchAction } from './shell-logic.ts';

export interface OptionsDeps {
  readonly controller: RtController;
  /** Whether the sound is on (the title's switch, handed through: the sound itself is step 30's). */
  readonly sound: boolean;
  onSound(on: boolean): void;
  /** Whether narration is on, and its switch (decisions 164 and 177): shown only where the shell hands it in (something can be spoken). */
  readonly narration?: boolean;
  onNarration?(on: boolean): void;
  /** Sets the language (and stores the option); the shell draws again afterwards. */
  onLanguage(language: 'en' | 'de'): void;
  onBack(): void;
}

const SWITCH_KEYS: Readonly<Record<RtOption, { readonly name: TextKey; readonly line: TextKey }>> = {
  pause_on_alert: { name: 'ui.rt.options.pause_on_alert', line: 'ui.rt.options.pause_on_alert_line' },
  pause_at_season_end: { name: 'ui.rt.notice.carried_pause', line: 'ui.rt.options.pause_at_season_end_line' },
};

export function mountOptions(host: HTMLElement, deps: OptionsDeps): Mounted {
  const mounted = mountRoot(host, 'options', deps.onBack);
  const { root } = mounted;
  let sound = deps.sound;
  let narration = deps.narration ?? false;

  function render(): void {
    const focused = root.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset['role'] : undefined;
    const head = el('div', 'aside-head');
    const heading = el('h1', undefined, 'ui.rt.options.title');
    heading.id = 'options-heading';
    root.setAttribute('aria-labelledby', heading.id);
    const back = button('aside-button', 'ui.restore.back', deps.onBack);
    back.dataset['role'] = 'back';
    head.append(heading, back);

    const body = el('div', 'aside-body rt-options');
    // The language and the sound, as on the title.
    const general = el('div', 'aside-panel rt-options-general');
    const group = el('div', 'language-switch');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', t('ui.language_switch'));
    group.append(el('span', undefined, 'ui.language_switch'));
    for (const language of ['en', 'de'] as const) {
      const b = button('aside-button', language === 'en' ? 'ui.language_name_en' : 'ui.language_name_de', () => deps.onLanguage(language));
      b.lang = language;
      b.dataset['role'] = `lang-${language}`;
      b.setAttribute('aria-pressed', String(getLanguage() === language));
      group.append(b);
    }
    const soundButton = button('aside-button', sound ? 'ui.title.sound_on' : 'ui.title.sound_off', () => {
      sound = !sound;
      deps.onSound(sound);
      render();
    });
    soundButton.dataset['role'] = 'sound';
    soundButton.setAttribute('aria-pressed', String(sound));
    // One row, as on the title (`.title-options`).
    const row = el('div', 'title-options');
    row.append(group, soundButton);
    general.append(row);
    body.append(general);

    // The two switches of the game in real time, each with its line.
    for (const entry of optionSwitches(deps.controller.options())) {
      const keys = SWITCH_KEYS[entry.option];
      const panel = el('div', 'aside-panel rt-option');
      panel.dataset['option'] = entry.option;
      const line = el('p', 'rt-option-line', keys.line);
      line.id = `option-line-${entry.option}`;
      const toggle = el('button', 'aside-button rt-switch');
      toggle.type = 'button';
      toggle.setAttribute('role', 'switch');
      toggle.setAttribute('aria-checked', String(entry.on));
      toggle.setAttribute('aria-describedby', line.id);
      toggle.dataset['role'] = `option-${entry.option}`;
      // The switch's name is its name only: `aria-checked` says its state, so the word on it is hidden from assistive technology.
      const state = el('span', 'rt-switch-state', entry.on ? 'ui.plan.on' : 'ui.plan.off');
      state.setAttribute('aria-hidden', 'true');
      toggle.append(el('span', 'rt-switch-name', keys.name), state);
      toggle.addEventListener('click', () => void deps.controller.dispatch(switchAction(entry)));
      panel.append(toggle, line);
      body.append(panel);
    }
    // Narration's own switch (decision 164), apart from the sound. It belongs to the page, not to the controller: no rule of the game
    // depends on it. A scene without a spoken clip is shown as text whichever way it stands.
    const onNarration = deps.onNarration;
    if (onNarration) {
      const panel = el('div', 'aside-panel rt-option');
      panel.dataset['option'] = 'narration';
      const line = el('p', 'rt-option-line', 'ui.rt.options.narration_line');
      line.id = 'option-line-narration';
      const toggle = el('button', 'aside-button rt-switch');
      toggle.type = 'button';
      toggle.setAttribute('role', 'switch');
      toggle.setAttribute('aria-checked', String(narration));
      toggle.setAttribute('aria-describedby', line.id);
      toggle.dataset['role'] = 'option-narration';
      // The state word is seen; a screen reader hears the state from `aria-checked`, not the word as well.
      const state = el('span', 'rt-switch-state', narration ? 'ui.plan.on' : 'ui.plan.off');
      state.setAttribute('aria-hidden', 'true');
      toggle.append(el('span', 'rt-switch-name', 'ui.rt.options.narration'), state);
      toggle.addEventListener('click', () => {
        narration = !narration;
        onNarration(narration);
        render();
      });
      panel.append(toggle, line);
      body.append(panel);
    }
    root.replaceChildren(head, body);
    if (focused) root.querySelector<HTMLElement>(`[data-role="${focused}"]`)?.focus();
  }

  render();
  // A switch is the controller's: the screen draws again when it changed (here, or in the notice of a carried-over game).
  const stop = deps.controller.subscribe(() => render());
  root.querySelector<HTMLElement>('[data-role="back"]')?.focus({ preventScroll: true });
  return {
    dispose(): void {
      stop();
      mounted.dispose();
    },
  };
}
