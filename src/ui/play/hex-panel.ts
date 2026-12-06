/** The hex panel: what a hex is, what lies on it, and what the chosen member can be ordered to do there. */
import { t } from '../../i18n/index.ts';
import { cargoKey, memberKey, orderKey, smithRepairKey, terrainKey } from '../../i18n/keys.ts';
import { MEMBERS, getMap } from '../../sim/index.ts';
import type { MemberId, Order, OrderCheck, PlayerView } from '../../sim/index.ts';
import { missingLine } from '../design/missing.ts';
import { button, h } from '../dom.ts';
import type { Ctx } from './ctx.ts';
import { shownAmount } from './logic.ts';
import { isExplored, orderText, regionTexts, sameOrder } from './places.ts';

function facts(view: PlayerView, hex: number): HTMLElement[] {
  const map = getMap();
  const mapHex = map.hexes[hex];
  if (!mapHex || !isExplored(view, hex)) return [];
  const out: HTMLElement[] = [];
  const add = (text: string): void => {
    out.push(h('li', 'fact', text));
  };
  const timber = view.timber.find((entry) => entry.hex === hex);
  if (mapHex.terrain === 'forest' && timber) add(t('ui.hex.timber', { logs: shownAmount(timber.logs) }));
  const pile = view.piles.find((entry) => entry.hex === hex);
  if (pile && pile.logs > 0) add(t('ui.hex.pile_logs', { amount: shownAmount(pile.logs) }));
  if (pile && pile.rawTar > 0) add(t('ui.hex.pile_tar', { amount: shownAmount(pile.rawTar) }));
  const field = view.fields.find((entry) => entry.hex === hex);
  if (field) add(field.household ? t('ui.hex.field_household', { sown: shownAmount(field.sown), tended: shownAmount(field.tended) }) : t('ui.hex.field_settlement'));
  if (mapHex.terrain === 'settlement') add(t(map.smiths.includes(hex) ? 'ui.hex.settlement_smith' : 'ui.hex.settlement_plain'));
  if (mapHex.terrain === 'home') add(t('ui.hex.home'));
  if (mapHex.terrain === 'ark') add(t('ui.hex.ark'));
  if (mapHex.terrain === 'tarpit') add(t('ui.hex.tarpit'));
  return out;
}

function orderRow(ctx: Ctx, member: MemberId, hex: number, order: Order, check: OrderCheck): HTMLElement {
  const current = ctx.host.plan().orders[member];
  const set = sameOrder(current, order);
  const row = button('', () => {
    if (!check.ok) return;
    void ctx.act({ type: 'set_order', member, order });
  }, { className: 'btn order-row', focus: `order:${order.task}`, disabled: !check.ok, pressed: set });
  row.dataset['task'] = order.task;
  row.dataset['possible'] = String(check.ok);
  row.append(h('span', 'order-name', t(orderKey(order.task))));
  if (order.task === 'haul') row.append(h('span', 'order-detail', t(cargoKey(order.cargo))));
  if (order.task === 'visit_smith') for (const set of order.sets) row.append(h('span', 'order-detail', t(smithRepairKey(set))));
  if (check.ok) {
    if (order.task !== 'stay') row.append(h('span', 'order-detail', t('ui.hex.travel', { cost: shownAmount(check.cost) })));
    if (ctx.host.isThreatened(hex) === true) row.append(h('span', 'order-detail order-warning', t('ui.hex.threatened_note')));
  } else {
    row.append(h('span', 'order-detail order-refusal', ctx.refusalText(check.reason)));
    // A design that is not set: say which part, and offer the design screen.
    if (check.reason === 'design_not_set') {
      const which = missingLine(ctx.host.view()?.designMissing ?? [], { one: 'ui.design.missing_one', two: 'ui.design.missing_two' });
      if (which !== null) row.append(h('span', 'order-detail', which));
    }
  }
  if (set) row.append(h('span', 'order-detail order-set', t('ui.hex.ordered')));
  return row;
}

export function buildHexPanel(ctx: Ctx, view: PlayerView): HTMLElement[] {
  const { ui } = ctx;
  const hex = ui.hex;
  if (hex === null) return [];
  const mapHex = getMap().hexes[hex];
  if (!mapHex) return [];
  const explored = isExplored(view, hex);
  const region = regionTexts(view, hex);

  const head = h('div', 'sheet-head');
  head.append(
    h('h2', 'sheet-title', explored ? t(terrainKey(mapHex.terrain)) : t('ui.region_state.unexplored')),
    button('×', () => ctx.closeHex(), { className: 'btn btn-close', focus: 'hex-close', label: t('ui.play.close') }),
  );

  const body = h('div', 'sheet-body');
  body.dataset['scroll'] = 'hex';
  if (region) {
    const box = h('section', 'group');
    box.append(h('p', 'region-line', explored ? t('ui.hex.region', { region: region.name, state: region.state }) : region.state), h('p', 'hint', region.hint));
    body.append(box);
  }
  const lies = facts(view, hex);
  if (lies.length > 0) {
    const list = h('ul', 'facts');
    list.append(...lies);
    body.append(list);
  }

  const orders = h('section', 'group');
  orders.append(h('h3', undefined, t('ui.hex.orders_for', { member: t(memberKey(ui.member)) })));
  const list = ctx.host.ordersAt(ui.member, hex) ?? [];
  const stack = h('div', 'stack');
  for (const { order, check } of list) {
    stack.append(orderRow(ctx, ui.member, hex, order, check));
    if (!check.ok && check.reason === 'design_not_set') stack.append(button(t('ui.plan.open_design'), () => ctx.openScreen('design'), { focus: `design:${order.task}` }));
  }
  orders.append(stack);
  if (ui.notice) orders.append(h('p', 'notice-line', ui.notice));
  body.append(orders);

  const who = h('section', 'group');
  who.append(h('h3', undefined, t('ui.hex.who')));
  const people = h('div', 'stack');
  for (const member of MEMBERS) {
    const order = ctx.host.plan().orders[member];
    const row = button('', () => {
      ui.member = member;
      ui.notice = null;
      ctx.render();
      // The orders for the member who was just chosen are at the top of the panel.
      document.querySelector<HTMLElement>('[data-scroll="hex"]')?.scrollTo({ top: 0 });
    }, { className: 'btn member-row', focus: `who:${member}`, pressed: ui.member === member });
    row.dataset['member'] = member;
    row.append(h('span', 'member-name', t(memberKey(member))), h('span', 'member-order', order ? orderText(view, order) : t('ui.plan.no_order')));
    people.append(row);
  }
  who.append(people);
  body.append(who);
  return [head, body];
}
