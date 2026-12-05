/** A stand-in for the title screen: new game, continue, load, and the language. The real one replaces it in the registry of `src/ui/shell.ts`. */
import { t } from '../../i18n/index.ts';
import { button, h } from '../dom.ts';
import type { Mounted, TitleDeps } from '../slots.ts';

export function titleStandin(host: HTMLElement, deps: TitleDeps): Mounted {
  let confirming = false;
  let answer: string | null = null;

  function draw(): void {
    const focus = document.activeElement instanceof HTMLElement && host.contains(document.activeElement) ? document.activeElement.dataset['focus'] : undefined;
    const column = h('div', 'standin-column');
    column.append(h('h1', undefined, t('ui.game_title')), h('p', 'notice', t('ui.prototype_notice')));
    if (deps.notice) column.append(h('p', 'notice-line', deps.notice));

    const actions = h('div', 'stack standin-actions');
    if (deps.hasGame) actions.append(button(t('ui.title.continue'), deps.onContinue, { focus: 'continue', className: 'btn btn-primary' }));
    if (confirming) {
      actions.append(
        h('p', 'notice-line', t('ui.title.confirm_new')),
        button(t('ui.title.confirm_new_button'), () => void start(), { focus: 'confirm' }),
        button(t('ui.play.cancel'), () => {
          confirming = false;
          draw();
        }, { focus: 'cancel' }),
      );
    } else {
      actions.append(
        button(t('ui.title.new_game'), () => {
          if (deps.hasGame) {
            confirming = true;
            draw();
          } else void start();
        }, { focus: 'new', className: deps.hasGame ? 'btn' : 'btn btn-primary' }),
      );
    }
    if (deps.canLoad) {
      actions.append(
        button(t('ui.title.load'), () => {
          void deps.onLoad().then((text) => {
            answer = text;
            draw();
          });
        }, { focus: 'load' }),
      );
    }
    column.append(actions);
    if (answer) column.append(h('p', 'notice-line', answer));

    const switcher = h('div', 'language-switch');
    switcher.setAttribute('role', 'group');
    switcher.setAttribute('aria-label', t('ui.language_switch'));
    switcher.append(h('span', undefined, t('ui.language_switch')));
    for (const language of ['en', 'de'] as const) {
      const choice = button(t(language === 'en' ? 'ui.language_name_en' : 'ui.language_name_de'), () => deps.onLanguage(language), {
        className: 'btn',
        pressed: deps.language === language,
        focus: `language-${language}`,
      });
      choice.lang = language;
      switcher.append(choice);
    }
    column.append(switcher);
    host.replaceChildren(column);
    if (focus) host.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focus)}"]`)?.focus();
  }

  async function start(): Promise<void> {
    answer = await deps.onNewGame();
    confirming = false;
    draw();
  }

  draw();
  return { dispose: () => host.replaceChildren() };
}
