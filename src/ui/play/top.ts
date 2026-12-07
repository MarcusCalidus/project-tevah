/** The top strip: the stocks with their pictures, the year and its turn, the unity word, and the round buttons. */
import { savingKey } from '../controller-keys.ts';
import { memberKey, resourceKey, seasonKey, STORES_NOTE_KEY, unityHintKey, unityKey, UNITY_TITLE_KEY } from '../../i18n/keys.ts';
import { t } from '../../i18n/index.ts';
import type { PlayerView, ResourceId } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { number } from '../text.ts';
import type { Ctx } from './ctx.ts';
import { glyph } from './glyphs.ts';
import { shownAmount } from './logic.ts';
import { labelled, roundButton, seasonDisplay } from './parts.ts';
import { stockIcon } from './stock-icons.ts';
import { buildPlanLines, buildSeasonCard } from './season.ts';

const STOCKS: readonly ResourceId[] = ['logs', 'beams', 'raw_tar', 'pitch', 'larder', 'stores'];

function amountOf(view: PlayerView, id: ResourceId): number {
  const s = view.stock;
  return { logs: s.logs, beams: s.beams, raw_tar: s.rawTar, pitch: s.pitch, larder: s.larder, stores: s.stores }[id];
}

/** A round button of the strip with its name under it. */
const named = (button: HTMLButtonElement, name: string): HTMLElement => labelled(button, name);

function openYears(ctx: Ctx): void {
  ctx.ui.popover = null;
  ctx.openScreen('restore');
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
    node.dataset['stock'] = id;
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
      seasonDisplay(view, () => {
    ctx.ui.popover = ctx.ui.popover === 'turn' ? null : 'turn';
    ctx.render();
  }, ctx.ui.popover === 'turn'),
      named(roundButton('back', t('ui.bar.back_to_closing'), () => ctx.openScreen('complete'), 'closing'), t('ui.bar.back_to_closing')),
      named(roundButton('notes', t('ui.bar.notes'), () => ctx.openScreen('notes'), 'notes'), t('ui.bar.notes')),
      named(roundButton('menu', t('ui.bar.menu'), () => ctx.openScreen('menu'), 'menu'), t('ui.bar.menu')),
    );
    top.append(time);
    return top;
  }
  top.append(stocks(ctx, view));
  time.append(seasonDisplay(view, () => {
    ctx.ui.popover = ctx.ui.popover === 'turn' ? null : 'turn';
    ctx.render();
  }, ctx.ui.popover === 'turn'), unityButton(ctx, view));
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
  buttons.append(named(roundButton('design', t('ui.bar.design'), () => ctx.openScreen('design'), 'design'), t('ui.bar.design')));
  if (layout === 'full' || layout === 'compact' || layout === 'phone' || layout === 'mid') {
    // The window has room (or, on the phone, the menu offers the earlier years): skills and notes stand in the strip.
    buttons.append(named(roundButton('skills', t('ui.bar.skills'), () => ctx.openScreen('skills'), 'skills'), t('ui.bar.skills')), named(roundButton('notes', t('ui.bar.notes'), () => ctx.openScreen('notes'), 'notes'), t('ui.bar.notes')));
  }
  if ((layout === 'full' || layout === 'compact') && hasYears) buttons.append(named(roundButton('earlier', t('ui.bar.earlier_years'), () => openYears(ctx), 'years'), t('ui.bar.earlier_years')));
  if (layout === 'full' || layout === 'compact' || layout === 'phone') buttons.append(named(roundButton('menu', t('ui.bar.menu'), () => ctx.openScreen('menu'), 'menu'), t('ui.bar.menu')));
  if (layout === 'mid' || layout === 'narrow') {
    buttons.append(named(roundButton('more', t('ui.bar.more'), () => {
      ctx.ui.popover = ctx.ui.popover === 'more' ? null : 'more';
      ctx.render();
    }, 'more', ctx.ui.popover === 'more' ? 'is-open' : ''), t('ui.bar.more')));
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
/** What a key can reach inside a card, in the page's order. */
function focusablesOf(root: Element | null): HTMLElement[] {
  const found = root?.querySelectorAll<HTMLElement>('button, select, a[href], input, [tabindex]:not([tabindex="-1"])') ?? [];
  return [...found].filter((node) => !node.hasAttribute('disabled') && node.getClientRects().length > 0);
}

/** After the card of "this season" opened from the keyboard: the focus goes to its first control. */
export function focusSeasonCard(): void {
  focusablesOf(document.querySelector('.popover-season'))[0]?.focus({ preventScroll: true });
}

function buildPopover(ctx: Ctx, view: PlayerView): HTMLElement | null {
  const { ui } = ctx;
  if (ui.popover === null) return null;
  const host = h('div', 'hud-popover-host');
  const box = h('section', 'frame popover');
  // The card scrolls inside itself where the window is low (its overflow says so); its scroll place is kept across drawings.
  box.dataset['scroll'] = 'popover';
  box.setAttribute('role', 'region');
  const heading = (text: string): HTMLElement => h('h2', 'popover-title', text);
  if (ui.popover === 'unity') {
    host.dataset['side'] = 'right';
    box.append(heading(t(UNITY_TITLE_KEY)), h('p', 'popover-word', t(unityKey(view.unity))), h('p', undefined, t(unityHintKey(view.unity))));
  } else if (ui.popover === 'turn') {
    host.dataset['side'] = 'left';
    host.classList.add('is-turn');
    box.append(heading(t(seasonKey(view.season))), h('p', 'popover-word', t('ui.bar.season', { year: view.year, season: t(seasonKey(view.season)) })));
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
    if ((ctx.host.restoreYears() ?? []).length > 0) list.append(row('earlier', t('ui.bar.earlier_years'), () => openYears(ctx), 'more-years'));
    list.append(row('menu', t('ui.bar.menu'), () => ctx.openScreen('menu'), 'more-menu'));
    box.append(list);
  } else if (ui.popover === 'season') {
    host.dataset['side'] = 'right';
    box.classList.add('popover-season');
    box.append(heading(t('ui.hud.this_season')), buildSeasonCard(ctx, true), buildPlanLines(ctx, view));
    // The card sits in the strip and its round button in the dock: Tab walks through the card and then goes back to the button, whose next neighbour is the end button.
    box.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      const list = focusablesOf(box);
      const edge = event.shiftKey ? list[0] : list[list.length - 1];
      if (list.length === 0 || document.activeElement !== edge) return;
      event.preventDefault();
      document.querySelector<HTMLElement>('[data-focus="season"]')?.focus({ preventScroll: true });
    });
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
