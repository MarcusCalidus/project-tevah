/** The top strip: the stocks with their pictures, the year and its turn, the unity word, and the round buttons. */
import { savingKey } from '../controller-keys.ts';
import { memberKey, resourceKey, seasonKey, STORES_NOTE_KEY, unityHintKey, unityKey, UNITY_TITLE_KEY } from '../../i18n/keys.ts';
import { t } from '../../i18n/index.ts';
import type { PlayerView, ResourceId } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { number } from '../text.ts';
import type { Ctx } from './ctx.ts';
import { glyph, turnGlyph } from './glyphs.ts';
import { shownAmount } from './logic.ts';
import { roundButton } from './parts.ts';
import { stockIcon } from './stock-icons.ts';
import { buildPlanLines, buildSeasonCard } from './season.ts';

const STOCKS: readonly ResourceId[] = ['logs', 'beams', 'raw_tar', 'pitch', 'larder', 'stores'];

function amountOf(view: PlayerView, id: ResourceId): number {
  const s = view.stock;
  return { logs: s.logs, beams: s.beams, raw_tar: s.rawTar, pitch: s.pitch, larder: s.larder, stores: s.stores }[id];
}

function openYears(ctx: Ctx): void {
  ctx.ui.popover = null;
  ctx.openScreen('restore');
}

function seasonChip(view: PlayerView): HTMLElement {
  const full = t('ui.bar.season', { year: view.year, season: t(seasonKey(view.season)) });
  const chip = h('div', 'hud-season-chip');
  chip.dataset['season'] = view.season;
  // Where the strip is short only the year is shown; the whole line (with the turn) is the name of the group.
  chip.setAttribute('role', 'group');
  chip.setAttribute('aria-label', full);
  chip.append(glyph(turnGlyph(view.season)));
  // The whole line where there is room; the year alone where there is not (the turn's glyph stays).
  chip.append(h('span', 'chip-full', full), h('span', 'chip-short', t('ui.hud.year', { year: view.year })));
  return chip;
}

function stocks(ctx: Ctx, view: PlayerView): HTMLElement {
  const list = h('ul', 'hud-stocks');
  for (const id of STOCKS) {
    const item = h('li');
    const open = ctx.ui.popover === `stock:${id}`;
    const node = button('', () => {
      ctx.ui.popover = open ? null : `stock:${id}`;
      ctx.render();
    }, { className: 'hud-stock', focus: `stock:${id}` });
    node.setAttribute('aria-expanded', String(open));
    node.append(stockIcon(id), h('span', 'name', t(resourceKey(id))), h('span', 'hud-num', number(shownAmount(amountOf(view, id)))));
    item.append(node);
    list.append(item);
  }
  return list;
}

function unityButton(ctx: Ctx, view: PlayerView): HTMLElement {
  const unity = h('button', 'hud-unity');
  unity.type = 'button';
  unity.dataset['focus'] = 'unity';
  unity.setAttribute('aria-expanded', String(ctx.ui.popover === 'unity'));
  unity.append(h('small', undefined, t(UNITY_TITLE_KEY)), h('b', undefined, t(unityKey(view.unity))));
  unity.addEventListener('click', () => {
    ctx.ui.popover = ctx.ui.popover === 'unity' ? null : 'unity';
    ctx.render();
  });
  return unity;
}

export function buildTop(ctx: Ctx, view: PlayerView): HTMLElement {
  const { layout } = ctx;
  const top = h('header', 'hud-top');
  top.setAttribute('aria-label', t('ui.hud.strip_label'));
  const time = h('div', 'hud-time');
  if (ctx.viewing) {
    // The ark stands and the map is only looked at: the way back to the closing, the notes and the menu.
    time.append(
      seasonChip(view),
      roundButton('back', t('ui.bar.back_to_closing'), () => ctx.openScreen('complete'), 'closing'),
      roundButton('notes', t('ui.bar.notes'), () => ctx.openScreen('notes'), 'notes'),
      roundButton('menu', t('ui.bar.menu'), () => ctx.openScreen('menu'), 'menu'),
    );
    top.append(time);
    return top;
  }
  top.append(stocks(ctx, view));
  time.append(seasonChip(view), unityButton(ctx, view));
  const saving = ctx.host.saving();
  if (saving !== 'ok') {
    time.append(
      button(t(saving === 'conflict' ? 'ui.bar.saving_conflict' : 'ui.bar.saving_off'), () => {
        ctx.ui.popover = ctx.ui.popover === 'saving' ? null : 'saving';
        ctx.render();
      }, { className: 'btn hud-saving', focus: 'saving' }),
    );
  }
  const buttons = h('div', 'hud-buttons');
  const hasYears = (ctx.host.restoreYears() ?? []).length > 0;
  buttons.append(roundButton('design', t('ui.bar.design'), () => ctx.openScreen('design'), 'design'));
  if (layout === 'full' || layout === 'phone' || layout === 'mid') {
    // The window has room (or, on the phone, the menu offers the earlier years): skills and notes stand in the strip.
    buttons.append(roundButton('skills', t('ui.bar.skills'), () => ctx.openScreen('skills'), 'skills'), roundButton('notes', t('ui.bar.notes'), () => ctx.openScreen('notes'), 'notes'));
  }
  if (layout === 'full' && hasYears) buttons.append(roundButton('years', t('ui.bar.earlier_years'), () => openYears(ctx), 'years'));
  if (layout === 'full' || layout === 'phone') buttons.append(roundButton('menu', t('ui.bar.menu'), () => ctx.openScreen('menu'), 'menu'));
  if (layout === 'mid' || layout === 'narrow') {
    buttons.append(roundButton('more', t('ui.bar.more'), () => {
      ctx.ui.popover = ctx.ui.popover === 'more' ? null : 'more';
      ctx.render();
    }, 'more', ctx.ui.popover === 'more' ? 'is-open' : ''));
  }
  time.append(buttons);
  top.append(time);
  const pop = buildPopover(ctx, view);
  if (pop) top.append(pop);
  const banner = buildBanner(ctx);
  if (banner) top.append(banner);
  return top;
}

/** "Tap a place on the map for ...": while a member waits for a place, under the strip. */
function buildBanner(ctx: Ctx): HTMLElement | null {
  const { ui } = ctx;
  if (!ui.picking) return null;
  const host = h('div', 'hud-banner-host');
  const banner = h('div', 'frame banner');
  banner.append(
    h('p', undefined, t('ui.plan.picking', { member: t(memberKey(ui.picking)) })),
    button(t('ui.play.cancel'), () => {
      ui.picking = null;
      ctx.render();
    }, { focus: 'cancel-pick' }),
  );
  host.append(banner);
  return host;
}

/** The card that hangs under the strip, or null. */
function buildPopover(ctx: Ctx, view: PlayerView): HTMLElement | null {
  const { ui } = ctx;
  if (ui.popover === null) return null;
  const host = h('div', 'hud-popover-host');
  const box = h('section', 'frame popover');
  box.setAttribute('role', 'region');
  const heading = (text: string): HTMLElement => h('h2', 'popover-title', text);
  if (ui.popover === 'unity') {
    host.dataset['side'] = 'right';
    box.append(heading(t(UNITY_TITLE_KEY)), h('p', 'popover-word', t(unityKey(view.unity))), h('p', undefined, t(unityHintKey(view.unity))));
  } else if (ui.popover === 'saving') {
    host.dataset['side'] = 'right';
    const saving = ctx.host.saving();
    box.append(heading(t('ui.bar.saving_title')), h('p', undefined, t(savingKey(saving))));
    if (saving === 'conflict') box.append(button(t('ui.bar.open_menu'), () => ctx.openScreen('menu'), { focus: 'open-menu' }));
  } else if (ui.popover === 'more') {
    host.dataset['side'] = 'right';
    box.append(heading(t('ui.bar.more_title')));
    const list = h('div', 'stack');
    const row = (name: Parameters<typeof glyph>[0], text: string, go: () => void, focus: string): HTMLElement => {
      const node = button('', go, { className: 'btn more-row', focus });
      node.append(glyph(name), h('span', undefined, text));
      return node;
    };
    if (ctx.layout === 'narrow') {
      list.append(row('skills', t('ui.bar.skills'), () => ctx.openScreen('skills'), 'more-skills'), row('notes', t('ui.bar.notes'), () => ctx.openScreen('notes'), 'more-notes'));
    }
    if ((ctx.host.restoreYears() ?? []).length > 0) list.append(row('years', t('ui.bar.earlier_years'), () => openYears(ctx), 'more-years'));
    list.append(row('menu', t('ui.bar.menu'), () => ctx.openScreen('menu'), 'more-menu'));
    box.append(list);
  } else if (ui.popover === 'season') {
    host.dataset['side'] = 'right';
    box.classList.add('popover-season');
    box.append(heading(t('ui.hud.this_season')), buildSeasonCard(ctx, true), buildPlanLines(ctx, view));
  } else {
    // A stock: its name and what is in store (the ark stores also say what they are).
    host.dataset['side'] = 'left';
    const id = ui.popover.slice('stock:'.length) as ResourceId;
    box.classList.add('popover-stock');
    box.append(heading(t(resourceKey(id))), h('p', 'popover-word hud-num', number(shownAmount(amountOf(view, id)))));
    if (id === 'stores') box.append(h('p', undefined, t(STORES_NOTE_KEY)));
  }
  host.append(box);
  return host;
}
