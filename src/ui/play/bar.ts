/** The top bar and the panels that hang from it (unity, the "more" control, the saving state). */
import { savingKey } from '../controller-keys.ts';
import { resourceKey, seasonKey, stageKey, unityHintKey, unityKey, UNITY_TITLE_KEY } from '../../i18n/keys.ts';
import { t } from '../../i18n/index.ts';
import type { PlayerView } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { number } from '../text.ts';
import type { Ctx } from './ctx.ts';
import { shownAmount } from './logic.ts';

function cell(name: string, value: HTMLElement | string, className = 'cell'): HTMLElement {
  const node = h('span', className);
  node.append(h('span', 'cell-name', name));
  if (typeof value === 'string') node.append(h('span', 'cell-value', value));
  else node.append(value);
  return node;
}

function openYears(ctx: Ctx): void {
  ctx.ui.popover = null;
  ctx.openScreen('restore');
}

/** The line about the stage under way and how far it is. */
export function stageLine(view: PlayerView): string {
  const stage = view.stages.find((s) => s.current);
  if (!stage) return t('ui.bar.stage_none');
  if (stage.amount === null) return t('ui.bar.stage_design', { stage: t(stageKey(stage.stage)) });
  return t('ui.bar.stage_progress', { stage: t(stageKey(stage.stage)), built: Math.floor(stage.built), amount: stage.amount });
}

export function buildBar(ctx: Ctx, view: PlayerView): HTMLElement {
  const { ui, compact } = ctx;
  const bar = h('header', 'bar');
  bar.append(h('span', 'bar-season', t('ui.bar.season', { year: view.year, season: t(seasonKey(view.season)) })));
  if (ctx.viewing) {
    // The ark stands: the map is only looked at. What still makes sense: the closing, the notes, the menu.
    const looking = h('div', 'bar-actions');
    looking.append(
      button(t('ui.bar.back_to_closing'), () => ctx.openScreen('complete'), { focus: 'closing' }),
      button(t('ui.bar.notes'), () => ctx.openScreen('notes'), { focus: 'notes' }),
      button(t('ui.bar.menu'), () => ctx.openScreen('menu'), { focus: 'menu' }),
    );
    bar.append(looking);
    return bar;
  }

  const stocks = h('ul', 'bar-stocks');
  const amounts: readonly (readonly [Parameters<typeof resourceKey>[0], number])[] = [
    ['logs', view.stock.logs],
    ['beams', view.stock.beams],
    ['raw_tar', view.stock.rawTar],
    ['pitch', view.stock.pitch],
    ['larder', view.stock.larder],
    ['stores', view.stock.stores],
  ];
  for (const [id, value] of amounts) {
    const item = h('li', 'stock');
    item.append(cell(t(resourceKey(id)), number(shownAmount(value))));
    stocks.append(item);
  }
  bar.append(stocks);

  const unity = h('button', 'btn bar-unity');
  unity.type = 'button';
  unity.dataset['focus'] = 'unity';
  unity.setAttribute('aria-expanded', String(ui.popover === 'unity'));
  unity.append(h('span', 'cell-name', t(UNITY_TITLE_KEY)), h('span', 'cell-value', t(unityKey(view.unity))));
  unity.addEventListener('click', () => {
    ui.popover = ui.popover === 'unity' ? null : 'unity';
    ctx.render();
  });
  bar.append(unity);

  if (!compact) {
    // On one line the stage's text may be cut short with an ellipsis. It is a control like the unity word: a tap, a click or
    // Enter shows the whole line in a small panel (and the title, for the mouse). Hover is never the only way to read it.
    const line = stageLine(view);
    const stage = button(line, () => {
      ui.popover = ui.popover === 'stage' ? null : 'stage';
      ctx.render();
    }, { className: 'btn bar-stage', focus: 'stage' });
    stage.title = line;
    stage.setAttribute('aria-expanded', String(ui.popover === 'stage'));
    bar.append(stage);
  }

  const saving = ctx.host.saving();
  if (saving !== 'ok') {
    bar.append(
      button(t(saving === 'conflict' ? 'ui.bar.saving_conflict' : 'ui.bar.saving_off'), () => {
        ui.popover = ui.popover === 'saving' ? null : 'saving';
        ctx.render();
      }, { className: 'btn bar-saving', focus: 'saving' }),
    );
  }

  const actions = h('div', 'bar-actions');
  if (!ctx.wide || ctx.quiet) {
    actions.append(
      button(t('ui.bar.plan'), () => {
        ui.planOpen = !ui.planOpen;
        if (ui.planOpen) {
          ui.hexOpen = false;
          ui.popover = null;
        }
        ctx.render();
      }, { focus: 'plan-toggle', pressed: ui.planOpen }),
    );
  }
  actions.append(button(t('ui.bar.design'), () => ctx.openScreen('design'), { focus: 'design' }));
  if (compact) {
    actions.append(
      button(t('ui.bar.more'), () => {
        ui.popover = ui.popover === 'more' ? null : 'more';
        ctx.render();
      }, { focus: 'more', pressed: ui.popover === 'more' }),
    );
  } else {
    actions.append(
      button(t('ui.bar.skills'), () => ctx.openScreen('skills'), { focus: 'skills' }),
      button(t('ui.bar.notes'), () => ctx.openScreen('notes'), { focus: 'notes' }),
    );
    if ((ctx.host.restoreYears() ?? []).length > 0) actions.append(button(t('ui.bar.earlier_years'), () => openYears(ctx), { focus: 'years' }));
    actions.append(button(t('ui.bar.menu'), () => ctx.openScreen('menu'), { focus: 'menu' }));
  }
  bar.append(actions);
  return bar;
}

/** The panel under the bar, or null. */
export function buildPopover(ctx: Ctx, view: PlayerView): HTMLElement | null {
  const { ui } = ctx;
  if (ui.popover === null) return null;
  const box = h('section', 'popover');
  box.setAttribute('role', 'region');
  if (ui.popover === 'unity') {
    box.append(h('h2', 'popover-title', t(UNITY_TITLE_KEY)), h('p', 'popover-word', t(unityKey(view.unity))), h('p', undefined, t(unityHintKey(view.unity))));
  } else if (ui.popover === 'stage') {
    box.append(h('p', 'popover-stage', stageLine(view)));
  } else if (ui.popover === 'saving') {
    const saving = ctx.host.saving();
    box.append(h('h2', 'popover-title', t('ui.bar.saving_title')), h('p', undefined, t(savingKey(saving))));
    // The title's flow asks the right question for each state of the stored text; this panel only says so and opens it.
    if (saving === 'conflict') box.append(button(t('ui.bar.open_menu'), () => ctx.openScreen('menu'), { focus: 'open-menu' }));
  } else {
    box.append(h('h2', 'popover-title', t('ui.bar.more_title')), h('p', 'popover-stage', stageLine(view)));
    const list = h('div', 'stack');
    list.append(
      button(t('ui.bar.skills'), () => ctx.openScreen('skills'), { focus: 'more-skills' }),
      button(t('ui.bar.notes'), () => ctx.openScreen('notes'), { focus: 'more-notes' }),
    );
    if ((ctx.host.restoreYears() ?? []).length > 0) {
      list.append(
        button(t('ui.bar.earlier_years'), () => openYears(ctx), { focus: 'more-years' }),
      );
    }
    list.append(button(t('ui.bar.menu'), () => ctx.openScreen('menu'), { focus: 'more-menu' }));
    box.append(list);
  }
  if (ui.notice) box.append(h('p', 'notice-line', ui.notice));
  return box;
}
