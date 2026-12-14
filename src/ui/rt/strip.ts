/**
 * The top strip of the game in real time: the six stocks with their pictures (names as on the turn-based screen: shown on the wide and
 * upright layouts, on a phone and a narrow window by a tap), family unity as its word, and the saving state in words where it needs the
 * player's eye, and the round buttons to the other screens (design, skills, notes, earlier years, menu; step 29c), with the pictures and
 * names of the turn-based strip and, where the window has no room for all, a "more" card (`stripButtons` in `shell-logic.ts`). Built
 * once; a stock's figure, the unity word, the saving state and which round buttons stand change in place.
 */
import { resourceKey, STORES_NOTE_KEY, unityHintKey, unityKey, UNITY_TITLE_KEY } from '../../i18n/keys.ts';
import { t } from '../../i18n/index.ts';
import type { ResourceId, RtView } from '../../sim/index.ts';
import { button, h, redraw } from '../dom.ts';
import { glyph } from '../play/glyphs.ts';
import type { GlyphName } from '../play/glyphs.ts';
import { shownAmount } from '../play/logic.ts';
import { labelled, roundButton } from '../play/parts.ts';
import { stockIcon } from '../play/stock-icons.ts';
import { number } from '../text.ts';
import type { RtCtx } from './ctx.ts';
import { foodLines } from './food.ts';
import { savingLineKey, savingWordKey, say } from './keys.ts';
import { stripButtons } from './shell-logic.ts';
import type { StripButton } from './shell-logic.ts';
import type { TextKey } from '../../i18n/index.ts';

/** The stocks that are food: the forecast of whether the food lasts is told on their cards (the larder and the ark's stores count together). */
const FOOD_STOCKS: readonly ResourceId[] = ['larder', 'stores'];

const STOCKS: readonly ResourceId[] = ['logs', 'beams', 'raw_tar', 'pitch', 'larder', 'stores'];

/** Each round button's picture and name (the turn-based strip's), and its `data-focus` (which also gives its colour, play.css). */
const ROUND: Readonly<Record<StripButton, { readonly glyph: GlyphName; readonly name: TextKey; readonly focus: string }>> = {
  design: { glyph: 'design', name: 'ui.bar.design', focus: 'design' },
  skills: { glyph: 'skills', name: 'ui.bar.skills', focus: 'skills' },
  notes: { glyph: 'notes', name: 'ui.bar.notes', focus: 'notes' },
  years: { glyph: 'earlier', name: 'ui.bar.earlier_years', focus: 'years' },
  menu: { glyph: 'menu', name: 'ui.bar.menu', focus: 'menu' },
  more: { glyph: 'more', name: 'ui.bar.more', focus: 'more' },
  closing: { glyph: 'back', name: 'ui.bar.back_to_closing', focus: 'closing' },
};

function amountOf(stock: RtView['stock'], id: ResourceId): number {
  return { logs: stock.logs, beams: stock.beams, raw_tar: stock.rawTar, pitch: stock.pitch, larder: stock.larder, stores: stock.stores }[id];
}

/** Sets a text only when it changed (so that nothing is written on a tick that did not change it). */
export function setText(node: Element, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

export interface Strip {
  readonly node: HTMLElement;
  update(view: RtView): void;
}

export function buildStrip(ctx: RtCtx): Strip {
  const top = h('header', 'hud-top rt-strip');
  top.setAttribute('aria-label', t('ui.hud.strip_label'));
  const list = h('ul', 'hud-stocks');
  const figures = new Map<ResourceId, HTMLElement>();
  const toggles = new Map<string, HTMLButtonElement>();
  for (const id of STOCKS) {
    const item = h('li');
    const node = button('', () => togglePopover(`stock:${id}`), { className: 'hud-stock', focus: `stock:${id}` });
    node.setAttribute('aria-expanded', 'false');
    node.dataset['stock'] = id;
    const figure = h('span', 'hud-num');
    figures.set(id, figure);
    toggles.set(`stock:${id}`, node);
    node.append(stockIcon(id), h('span', 'name', t(resourceKey(id))), figure);
    item.append(node);
    list.append(item);
  }
  const time = h('div', 'hud-time');
  const unity = h('button', 'hud-unity');
  unity.type = 'button';
  unity.dataset['focus'] = 'unity';
  unity.setAttribute('aria-expanded', 'false');
  const unityWord = h('b');
  unity.append(h('small', undefined, t(UNITY_TITLE_KEY)), unityWord);
  unity.addEventListener('click', () => togglePopover('unity'));
  toggles.set('unity', unity);
  const saving = button('', () => togglePopover('saving'), { className: 'btn hud-saving', focus: 'saving' });
  saving.setAttribute('aria-expanded', 'false');
  toggles.set('saving', saving);
  // The round buttons: all made once; which stand, and in which order, follows the layout and the game's status.
  const buttons = h('div', 'hud-buttons');
  const rounds = new Map<StripButton, HTMLElement>();
  for (const [id, entry] of Object.entries(ROUND) as [StripButton, (typeof ROUND)[StripButton]][]) {
    const node = roundButton(entry.glyph, t(entry.name), () => go(id), entry.focus);
    if (id === 'more') node.setAttribute('aria-expanded', 'false');
    rounds.set(id, labelled(node, t(entry.name)));
  }
  time.append(unity, saving, buttons);
  const host = h('div', 'hud-popover-host');
  host.hidden = true;
  top.append(list, time, host);

  /** What a round button (or a row of the "more" card) does. */
  function go(id: StripButton): void {
    if (id === 'more') {
      togglePopover('more');
      return;
    }
    ctx.ui.popover = null;
    ctx.openScreen(id === 'years' ? 'restore' : id === 'closing' ? 'complete' : id);
  }

  let roundsShown = '';
  function updateRounds(): void {
    const status = ctx.host.status().kind;
    const model = stripButtons(ctx.layout(), status, (ctx.host.returnYears() ?? []).length > 0);
    const key = JSON.stringify(model);
    if (key === roundsShown) return;
    roundsShown = key;
    moreRows = model.more;
    buttons.replaceChildren(...model.strip.map((id) => rounds.get(id)).filter((node): node is HTMLElement => node !== undefined));
    if (model.more.length === 0 && ctx.ui.popover === 'more') ctx.ui.popover = null;
  }
  let moreRows: readonly StripButton[] = [];

  function togglePopover(name: NonNullable<RtCtx['ui']['popover']>): void {
    if (ctx.ui.popover === name) ctx.close(() => (ctx.ui.popover = null));
    else ctx.open(() => (ctx.ui.popover = name));
  }

  /** The card under the strip: rebuilt only when what it shows changed. */
  let shown = '';
  function popover(view: RtView): void {
    const name = ctx.ui.popover;
    for (const [key, node] of toggles) node.setAttribute('aria-expanded', String(key === name));
    const more = rounds.get('more')?.querySelector('button');
    if (more) {
      more.setAttribute('aria-expanded', String(name === 'more'));
      more.classList.toggle('is-open', name === 'more');
    }
    const saved = ctx.host.saving();
    const key = name === null ? '' : `${name}|${name === 'unity' ? view.unity : name === 'saving' ? saved : name === 'more' ? moreRows.join(',') : name !== null && FOOD_STOCKS.some((id) => name === `stock:${id}`) ? JSON.stringify(foodLines(view.food)) : ''}`;
    if (key === shown) {
      if (name?.startsWith('stock:')) {
        const figure = host.querySelector('.popover-word');
        if (figure) setText(figure, number(shownAmount(amountOf(view.stock, name.slice(6) as ResourceId))));
      }
      return;
    }
    shown = key;
    host.hidden = name === null;
    redraw(host, () => {
      if (name === null) return [];
      const box = h('section', 'frame popover');
      box.dataset['scroll'] = 'popover';
      box.setAttribute('role', 'region');
      const heading = (text: string): HTMLElement => h('h2', 'popover-title', text);
      if (name === 'unity') {
        host.dataset['side'] = 'right';
        box.setAttribute('aria-label', t(UNITY_TITLE_KEY));
        box.append(heading(t(UNITY_TITLE_KEY)), h('p', 'popover-word', t(unityKey(view.unity))), h('p', undefined, t(unityHintKey(view.unity))));
      } else if (name === 'more') {
        // The round buttons that the strip has no room for, as rows with their pictures and names (as on the turn-based strip).
        host.dataset['side'] = 'right';
        box.setAttribute('aria-label', t('ui.bar.more_title'));
        const rows = h('div', 'stack');
        for (const id of moreRows) {
          const row = button('', () => go(id), { className: 'btn more-row', focus: `more-${ROUND[id].focus}` });
          row.append(glyph(ROUND[id].glyph), h('span', undefined, t(ROUND[id].name)));
          rows.append(row);
        }
        box.append(heading(t('ui.bar.more_title')), rows);
      } else if (name === 'saving') {
        host.dataset['side'] = 'right';
        box.setAttribute('aria-label', t('ui.bar.saving_title'));
        box.append(heading(t('ui.bar.saving_title')), h('p', undefined, t(savingLineKey(saved))));
      } else {
        const id = name.slice('stock:'.length) as ResourceId;
        host.dataset['side'] = 'left';
        box.classList.add('popover-stock');
        box.setAttribute('aria-label', t(resourceKey(id)));
        box.append(heading(t(resourceKey(id))), h('p', 'popover-word hud-num', number(shownAmount(amountOf(view.stock, id)))));
        if (id === 'stores') box.append(h('p', undefined, t(STORES_NOTE_KEY)));
        // Whether the food lasts until the next harvest, as the simulation tells it: on the card of each food stock (a tap or a press opens it).
        if (FOOD_STOCKS.includes(id)) for (const line of foodLines(view.food)) box.append(h('p', 'popover-forecast', say(line)));
      }
      return [box];
    });
  }

  function update(view: RtView): void {
    for (const id of STOCKS) {
      const figure = figures.get(id);
      if (figure) setText(figure, number(shownAmount(amountOf(view.stock, id))));
    }
    setText(unityWord, t(unityKey(view.unity)));
    const word = savingWordKey(ctx.host.saving());
    saving.hidden = word === null;
    if (word) setText(saving, t(word));
    if (word === null && ctx.ui.popover === 'saving') ctx.ui.popover = null;
    updateRounds();
    popover(view);
  }

  return { node: top, update };
}
