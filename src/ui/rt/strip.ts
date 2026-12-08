/**
 * The top strip of the game in real time: the six stocks with their pictures (names as on the turn-based screen: shown on the wide and
 * upright layouts, on a phone and a narrow window by a tap), family unity as its word, and the saving state in words where it needs the
 * player's eye. Built once; a stock's figure, the unity word and the saving state change in place. The buttons to the other screens
 * (design, skills, notes, earlier years, menu) are step 29c's.
 */
import { resourceKey, STORES_NOTE_KEY, unityHintKey, unityKey, UNITY_TITLE_KEY } from '../../i18n/keys.ts';
import { t } from '../../i18n/index.ts';
import type { ResourceId, RtView } from '../../sim/index.ts';
import { button, h, redraw } from '../dom.ts';
import { shownAmount } from '../play/logic.ts';
import { stockIcon } from '../play/stock-icons.ts';
import { number } from '../text.ts';
import type { RtCtx } from './ctx.ts';
import { savingLineKey, savingWordKey } from './keys.ts';

const STOCKS: readonly ResourceId[] = ['logs', 'beams', 'raw_tar', 'pitch', 'larder', 'stores'];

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
  time.append(unity, saving);
  const host = h('div', 'hud-popover-host');
  host.hidden = true;
  top.append(list, time, host);

  function togglePopover(name: NonNullable<RtCtx['ui']['popover']>): void {
    if (ctx.ui.popover === name) ctx.close(() => (ctx.ui.popover = null));
    else ctx.open(() => (ctx.ui.popover = name));
  }

  /** The card under the strip: rebuilt only when what it shows changed. */
  let shown = '';
  function popover(view: RtView): void {
    const name = ctx.ui.popover;
    for (const [key, node] of toggles) node.setAttribute('aria-expanded', String(key === name));
    const saved = ctx.host.saving();
    const key = name === null ? '' : `${name}|${name === 'unity' ? view.unity : name === 'saving' ? saved : ''}`;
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
    popover(view);
  }

  return { node: top, update };
}
