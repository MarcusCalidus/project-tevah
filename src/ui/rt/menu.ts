/**
 * What the title and the menu add in the game in real time (step 29c), set under their choices (`extra` of `mountTitle`): the way to the
 * options, deleting the saved game, and the games of the turn-based version that were kept (decision 175), in words, each with the one
 * thing that can be done with it here: deleting it. Nothing is deleted without a plain question first, and every action carries the
 * token of exactly the text it deletes (`stored()`, `kept()`): the controller refuses anything else.
 */
import { RT_CONTROLLER_REFUSALS } from '../../app/rt-interface.ts';
import type { RtController, RtControllerAction, RtControllerRefusal, RtRefusal } from '../../app/rt-interface.ts';
import { t } from '../../i18n/index.ts';
import type { Params, TextKey } from '../../i18n/index.ts';
import { seasonKey } from '../../i18n/keys.ts';
import { button, el } from '../panels/base.ts';
import type { Spot } from '../title/flow.ts';
import { rtControllerRefusalKey } from './keys.ts';
import { menuModel } from './shell-logic.ts';
import type { GameLine } from './shell-logic.ts';

export interface MenuExtraDeps {
  readonly controller: RtController;
  /** Opens the options. */
  onOptions(): void;
  /** Called after an action of this part was carried out (the shell draws again: a deleted game may end the game being played). */
  onDone(action: RtControllerAction): void;
}

export interface MenuExtra {
  readonly node: HTMLElement;
  /** Holds the part as it is drawn (the title's wait for the map, step 33: nothing under it changes or appears); `false` draws it again at once. */
  freeze(frozen: boolean): void;
  dispose(): void;
}

const spotParams = (spot: Spot): Params => ({ year: spot.year, season: t(seasonKey(spot.season)) });

/** A game in words: the stored one, or a kept one (with keys of its own, so that the two are never taken for each other). */
function lineText(line: GameLine, keys: { readonly game: TextKey; readonly unplaced: TextKey; readonly unreadable: TextKey; readonly newer: TextKey }): string {
  if (line.kind === 'unreadable') return t(keys.unreadable);
  if (line.kind === 'newer') return t(keys.newer);
  return line.spot ? t(keys.game, spotParams(line.spot)) : t(keys.unplaced);
}
const STORED_KEYS = { game: 'ui.title.stored_game', unplaced: 'ui.title.stored_game_unplaced', unreadable: 'ui.rt.menu.stored_unreadable', newer: 'ui.rt.menu.stored_newer' } as const;
const KEPT_KEYS = { game: 'ui.rt.kept.game', unplaced: 'ui.rt.kept.game_unplaced', unreadable: 'ui.rt.kept.unreadable', newer: 'ui.rt.kept.newer' } as const;

export function buildMenuExtra(deps: MenuExtraDeps): MenuExtra {
  const { controller } = deps;
  const node = el('div', 'rt-menu-extra');
  /** The question that stands: deleting the saved game, or the kept game with this token. */
  let asking: { readonly kind: 'stored'; readonly token: string } | { readonly kind: 'kept'; readonly token: string } | null = null;
  let message: string | null = null;
  let busy = false;
  let frozen = false;

  async function send(action: RtControllerAction, focus: string): Promise<void> {
    if (busy) return;
    busy = true;
    const result = await controller.dispatch(action);
    busy = false;
    asking = null;
    message = result.ok ? null : refusal(result.reason);
    render(focus);
    deps.onDone(action);
  }

  /** A refusal in words (these actions are the controller's own; anything else is a programming error, with the one plain line). */
  function refusal(reason: RtRefusal): string {
    const own = (RT_CONTROLLER_REFUSALS as readonly string[]).includes(reason);
    return t(own ? rtControllerRefusalKey(reason as RtControllerRefusal) : 'ui.controller_refusal.internal');
  }

  function question(lines: readonly string[], yes: () => void, roleBase: string): HTMLElement {
    const panel = el('div', 'aside-panel rt-menu-ask');
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-labelledby', `${roleBase}-heading`);
    const heading = el('h2', undefined, asking?.kind === 'kept' ? 'ui.rt.kept.ask_heading' : 'ui.rt.menu.delete_heading');
    heading.id = `${roleBase}-heading`;
    panel.append(heading);
    for (const line of lines) panel.append(Object.assign(el('p'), { textContent: line }));
    const actions = el('div', 'aside-actions');
    // Yes and No stand as equals: the question never tells which is wise.
    const confirm = button('aside-button', 'ui.rt.menu.delete_confirm', yes);
    confirm.dataset['role'] = `${roleBase}-confirm`;
    const cancel = button('aside-button', 'ui.title.ask_cancel', () => {
      asking = null;
      render(roleBase);
    });
    cancel.dataset['role'] = `${roleBase}-cancel`;
    actions.append(confirm, cancel);
    panel.append(actions);
    return panel;
  }

  function render(focus?: string): void {
    if (frozen) return;
    const focused = focus ?? (node.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset['role'] : undefined);
    const model = menuModel(controller.stored(), controller.kept(), controller.view() !== null);
    const parts: HTMLElement[] = [];
    if (message) {
      const status = el('p', 'aside-notice is-refusal');
      status.setAttribute('role', 'status');
      status.textContent = message;
      parts.push(status);
    }
    const actions = el('div', 'aside-actions');
    const options = button('aside-button', 'ui.rt.options.title', deps.onOptions);
    options.dataset['role'] = 'options';
    actions.append(options);
    const stored = model.deleteStored;
    if (stored && !(asking?.kind === 'stored' && asking.token === stored.token)) {
      const remove = button('aside-button', 'ui.rt.menu.delete_saved', () => {
        asking = { kind: 'stored', token: stored.token };
        render('delete_saved-cancel');
      });
      remove.dataset['role'] = 'delete_saved';
      actions.append(remove);
    }
    parts.push(actions);
    if (stored && asking?.kind === 'stored' && asking.token === stored.token) {
      const lines = [lineText(stored.line, STORED_KEYS), ...(stored.endsGame ? [t('ui.rt.menu.delete_ends')] : []), t('ui.rt.menu.delete_warning')];
      parts.push(question(lines, () => void send({ type: 'delete_save', token: stored.token }, 'delete_saved'), 'delete_saved'));
    }
    // The kept games of the turn-based version: only where there is one (`kept()` is null until read).
    if (model.kept && model.kept.length > 0) {
      const panel = el('section', 'aside-panel rt-kept');
      panel.setAttribute('aria-labelledby', 'rt-kept-heading');
      const heading = el('h2', undefined, 'ui.rt.kept.heading');
      heading.id = 'rt-kept-heading';
      panel.append(heading, el('p', undefined, 'ui.rt.kept.intro'));
      const list = el('ul', 'rt-kept-list');
      model.kept.forEach((game, index) => {
        const item = el('li', 'rt-kept-game');
        const line = el('p');
        line.id = `rt-kept-${index}`;
        line.textContent = lineText(game.line, KEPT_KEYS);
        item.append(line);
        if (asking?.kind === 'kept' && asking.token === game.token) {
          item.append(question([t('ui.rt.kept.ask_line')], () => void send({ type: 'delete_kept', token: game.token }, 'delete_kept-0'), `delete_kept-${index}`));
        } else {
          const remove = button('aside-button', 'ui.rt.kept.delete', () => {
            asking = { kind: 'kept', token: game.token };
            render(`delete_kept-${index}-cancel`);
          });
          remove.dataset['role'] = `delete_kept-${index}`;
          remove.setAttribute('aria-describedby', line.id);
          item.append(remove);
        }
        list.append(item);
      });
      panel.append(list);
      parts.push(panel);
    }
    node.replaceChildren(...parts);
    if (focused) (node.querySelector<HTMLElement>(`[data-role="${focused}"]`) ?? (focus ? node.querySelector<HTMLElement>('[data-role="options"]') : null))?.focus();
  }

  render();
  const stop = controller.subscribe(() => render());
  return {
    node,
    freeze: (next) => {
      frozen = next;
      if (!next) render();
    },
    dispose: () => {
      stop();
      node.remove();
    },
  };
}
